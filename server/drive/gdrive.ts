import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { getSettings } from "../store/settings.ts";
import { SUPPORTED_EXTS } from "../ingest/convert.ts";
import type { DriveFile, DriveScan } from "../../shared/types.ts";

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const GSLIDES = "application/vnd.google-apps.presentation";
const GDOCS = "application/vnd.google-apps.document";
const MAX_FILES = 1500;
const MAX_BYTES = 400 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/msword": ".doc",
  "application/vnd.oasis.opendocument.presentation": ".odp",
  "application/vnd.oasis.opendocument.text": ".odt",
  "text/plain": ".txt",
  "text/markdown": ".md",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  [GSLIDES]: ".pdf",
  [GDOCS]: ".pdf",
};

export function parseFolderId(url: string): string | null {
  const s = url.trim();
  const m =
    /\/folders\/([A-Za-z0-9_-]{10,})/.exec(s) ??
    /[?&]id=([A-Za-z0-9_-]{10,})/.exec(s) ??
    /^([A-Za-z0-9_-]{20,})$/.exec(s);
  return m ? m[1] : null;
}

/** File extension we'll store the download under. */
export function extFor(f: { name: string; mimeType: string }): string {
  if (f.mimeType === GSLIDES || f.mimeType === GDOCS) return ".pdf";
  const fromName = path.extname(f.name).toLowerCase();
  if (SUPPORTED_EXTS.has(fromName)) return fromName;
  return MIME_EXT[f.mimeType] ?? fromName;
}

function isImportable(f: { name: string; mimeType: string }): boolean {
  return SUPPORTED_EXTS.has(extFor(f));
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));

// ---------- listing without a Google API key: the public embedded folder view ----------

async function listPublic(folderId: string): Promise<{ title: string; entries: { id: string; name: string; mimeType: string }[] }> {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`, {
    headers: { "User-Agent": UA, "Accept-Language": "en" },
  });
  if (!res.ok) throw new Error(`Google Drive answered ${res.status}. Is the folder shared as "Anyone with the link"?`);
  const html = await res.text();
  const title = decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "Drive folder");
  if (!html.includes("flip-entries") && /accounts\.google\.com|ServiceLogin/.test(html)) {
    throw new Error('This folder isn\'t public. Share it as "Anyone with the link can view", or add a Google API key in Settings.');
  }
  const entries: { id: string; name: string; mimeType: string }[] = [];
  for (const seg of html.split('class="flip-entry"').slice(1)) {
    const id = /id="entry-([A-Za-z0-9_-]+)"/.exec(seg)?.[1];
    const href = /<a href="([^"]+)"/.exec(seg)?.[1] ?? "";
    const name = decode(/flip-entry-title">([^<]*)</.exec(seg)?.[1] ?? "");
    const iconMime = /\/type\/([^"?]+)/.exec(seg)?.[1];
    if (!id || !name) continue;
    let mimeType = iconMime ? decodeURIComponent(iconMime) : "application/octet-stream";
    if (href.includes("/drive/folders/") || href.includes("/folderview")) mimeType = FOLDER_MIME;
    else if (href.includes("docs.google.com/presentation")) mimeType = GSLIDES;
    else if (href.includes("docs.google.com/document")) mimeType = GDOCS;
    else if (href.includes("docs.google.com/spreadsheets")) mimeType = "application/vnd.google-apps.spreadsheet";
    entries.push({ id, name, mimeType });
  }
  return { title, entries };
}

// ---------- listing with a Google API key (more reliable for big folders) ----------

async function listWithKey(folderId: string, key: string): Promise<{ title: string; entries: { id: string; name: string; mimeType: string }[] }> {
  const base = "https://www.googleapis.com/drive/v3/files";
  const meta = await fetch(`${base}/${folderId}?fields=name&supportsAllDrives=true&key=${encodeURIComponent(key)}`);
  if (!meta.ok) throw new Error(`Google Drive API: ${meta.status} ${(await meta.text()).slice(0, 200)}`);
  const title = ((await meta.json()) as { name: string }).name;
  const entries: { id: string; name: string; mimeType: string }[] = [];
  let pageToken = "";
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
    const url = `${base}?q=${q}&fields=nextPageToken,files(id,name,mimeType)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(key)}${pageToken ? `&pageToken=${pageToken}` : ""}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Google Drive API: ${r.status}`);
    const body = (await r.json()) as { files: { id: string; name: string; mimeType: string }[]; nextPageToken?: string };
    entries.push(...body.files);
    pageToken = body.nextPageToken ?? "";
  } while (pageToken);
  return { title, entries };
}

/** Walk the folder tree breadth-first. */
export async function scanFolder(url: string, onProgress?: (msg: string, count: number) => void, signal?: AbortSignal): Promise<DriveScan> {
  const rootId = parseFolderId(url);
  if (!rootId) throw Object.assign(new Error("That doesn't look like a Google Drive folder link."), { status: 400 });
  const key = getSettings().googleApiKey;
  const list = (id: string) => (key ? listWithKey(id, key) : listPublic(id));

  const root = await list(rootId);
  const files: DriveFile[] = [];
  const queue: { id: string; path: string; depth: number; entries?: typeof root.entries }[] = [{ id: rootId, path: "", depth: 0, entries: root.entries }];
  while (queue.length && files.length < MAX_FILES) {
    if (signal?.aborted) throw new Error("Cancelled");
    const cur = queue.shift()!;
    const entries = cur.entries ?? (await list(cur.id)).entries;
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      const isFolder = e.mimeType === FOLDER_MIME;
      files.push({ id: e.id, name: e.name, mimeType: e.mimeType, path: cur.path, isFolder, importable: !isFolder && isImportable(e) });
      if (isFolder && cur.depth < 6) queue.push({ id: e.id, path: cur.path ? `${cur.path}/${e.name}` : e.name, depth: cur.depth + 1 });
    }
    onProgress?.(`Found ${files.filter((f) => !f.isFolder).length} files…`, files.length);
  }
  return { rootId, rootName: root.title, url, files };
}

/** Download one Drive file to `dest`. Google Slides/Docs are exported as PDF. */
export async function downloadFile(f: { id: string; name: string; mimeType: string }, dest: string, signal?: AbortSignal): Promise<void> {
  const key = getSettings().googleApiKey;
  let url: string;
  if (f.mimeType === GSLIDES) url = `https://docs.google.com/presentation/d/${f.id}/export/pdf`;
  else if (f.mimeType === GDOCS) url = `https://docs.google.com/document/d/${f.id}/export?format=pdf`;
  else if (key) url = `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key)}`;
  else url = `https://drive.usercontent.google.com/download?id=${f.id}&export=download&confirm=t`;

  const res = await fetch(url, { headers: { "User-Agent": UA }, signal, redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("text/html")) throw new Error("Google returned a web page instead of the file (it may not be publicly downloadable).");
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new Error("File is too large to import (over 400 MB).");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await pipeline(Readable.fromWeb(res.body as never), fs.createWriteStream(dest), { signal });
}
