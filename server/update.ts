// "Update": look up the newest release on GitHub, download the installer for this kind of
// install, check it against GitHub's checksum, install it and restart.
// Installing needs the desktop app (it restarts the window); from source it's `git pull`.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { APP_VERSION, paths } from "./config.ts";
import type { UpdateInfo, UpdateStatus, InstallKind } from "../shared/types.ts";

const REPO = "zivpeltz/lazy-study-helper";

/** What the desktop app lends the server: set by electron/main.ts, missing when run from source. */
export interface DesktopHooks {
  /** Restart the app; `execPath` when the binary to start moved (AppImage). */
  relaunch(execPath?: string): void;
  /** Quit without restarting (the Windows installer restarts the app itself). */
  quit(): void;
  /** Open a file with the system's default app. */
  openPath(file: string): Promise<string>;
}
let desktop: DesktopHooks | null = null;
export function setDesktopHooks(h: DesktopHooks): void {
  desktop = h;
}

// ---------- which installer this copy came from ----------

const run = (cmd: string, args: string[]) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    execFile(cmd, args, { timeout: 15000 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: `${stdout}${stderr}` }),
    );
  });

let kindCache: InstallKind | undefined;
async function installKind(): Promise<InstallKind> {
  if (kindCache) return kindCache;
  let kind: InstallKind = "manual";
  if (!desktop) kind = "source";
  else if (process.platform === "win32") kind = "exe";
  else if (process.platform === "darwin") kind = "dmg";
  else if (process.env.APPIMAGE) kind = "appimage";
  else if ((await run("rpm", ["-qf", process.execPath])).code === 0) kind = "rpm";
  else if ((await run("dpkg", ["-S", process.execPath])).code === 0) kind = "deb";
  kindCache = kind;
  return kind;
}

/** The release file for this computer: by installer type, and by chip on a Mac. */
function pickAsset(kind: InstallKind, assets: GhAsset[]): GhAsset | undefined {
  const ends: Partial<Record<InstallKind, RegExp>> = {
    exe: /-win-x64\.exe$/,
    dmg: process.arch === "arm64" ? /-mac-arm64\.dmg$/ : /-mac-x64\.dmg$/,
    appimage: /\.AppImage$/,
    rpm: /\.rpm$/,
    deb: /\.deb$/,
  };
  const re = ends[kind];
  return re ? assets.find((a) => re.test(a.name)) : undefined;
}

// ---------- versions ----------

/** -1, 0 or 1, for plain x.y.z versions (a leading "v" is fine). */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/, "").split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0) ? 1 : -1;
  return 0;
}

interface GhAsset {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string | null;
}
interface GhRelease {
  tag_name: string;
  html_url: string;
  published_at: string;
  assets: GhAsset[];
}

/** What each release publishes as `latest.json` (see .github/workflows/release.yml). */
interface Manifest {
  version: string;
  tag: string;
  publishedAt: string;
  assets: { name: string; size: number; sha256: string }[];
}

const releaseUrl = (tag: string) => `https://github.com/${REPO}/releases/tag/${tag}`;

/** The newest release, from the `latest.json` file attached to it. That's a plain download
 *  from github.com, which isn't counted against the API's 60 requests an hour per address
 *  (shared by everyone on the same network, e.g. a university's Wi-Fi). Null when the latest
 *  release has no such file (releases before 0.1.8). */
async function fromManifest(): Promise<GhRelease | null> {
  const res = await fetch(`https://github.com/${REPO}/releases/latest/download/latest.json`, {
    headers: { "User-Agent": "lazy-study-helper-updater" },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Couldn't reach GitHub (${res.status}).`);
  const m = (await res.json()) as Manifest;
  return {
    tag_name: m.tag,
    html_url: releaseUrl(m.tag),
    published_at: m.publishedAt,
    assets: m.assets.map((a) => ({
      name: a.name,
      size: a.size,
      browser_download_url: `https://github.com/${REPO}/releases/download/${m.tag}/${encodeURIComponent(a.name)}`,
      digest: `sha256:${a.sha256}`,
    })),
  };
}

/** Until when the GitHub API refused us for its rate limit: no point asking again before. */
let apiBlockedUntil = 0;

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Fallback: GitHub's API (rate limited). */
async function fromApi(): Promise<GhRelease> {
  if (Date.now() < apiBlockedUntil) throw new Error(`GitHub is limiting requests from your network. Try again after ${clock(apiBlockedUntil)}.`);
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "lazy-study-helper-updater" },
    signal: AbortSignal.timeout(15000),
  });
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
    apiBlockedUntil = reset > Date.now() ? reset : Date.now() + 15 * 60_000;
    throw new Error(`GitHub is limiting requests from your network. Try again after ${clock(apiBlockedUntil)}.`);
  }
  if (!res.ok) throw new Error(`Couldn't reach GitHub (${res.status}).`);
  return (await res.json()) as GhRelease;
}

let cached: { at: number; info: UpdateInfo; asset?: GhAsset } | null = null;

/** Never fails: when GitHub can't be asked, the answer still says which version this is,
 *  with `error` set. */
export async function checkForUpdate(force = false): Promise<UpdateInfo> {
  if (!force && cached && Date.now() - cached.at < 30 * 60_000) return cached.info;
  const kind = await installKind();
  let rel: GhRelease;
  try {
    rel = (await fromManifest().catch(() => null)) ?? (await fromApi());
  } catch (err) {
    const message = err instanceof Error && err.name !== "TimeoutError" ? err.message : "Couldn't reach GitHub. Check your internet connection.";
    return { current: APP_VERSION, latest: "", available: false, publishedAt: "", releaseUrl: `https://github.com/${REPO}/releases/latest`, kind, canInstall: false, size: null, error: message };
  }
  const latest = rel.tag_name.replace(/^v/, "");
  const asset = pickAsset(kind, rel.assets);
  const info: UpdateInfo = {
    current: APP_VERSION,
    latest,
    available: compareVersions(latest, APP_VERSION) > 0,
    publishedAt: rel.published_at,
    releaseUrl: rel.html_url,
    kind,
    canInstall: Boolean(asset) && kind !== "source" && kind !== "manual",
    size: asset?.size ?? null,
  };
  cached = { at: Date.now(), info, asset };
  return info;
}

// ---------- download and install ----------

let status: UpdateStatus = { state: "idle" };
export const updateStatus = (): UpdateStatus => status;

export function startUpdate(): UpdateStatus {
  if (status.state === "downloading" || status.state === "installing") return status;
  status = { state: "downloading", received: 0, total: 0 };
  doUpdate().catch((err: Error) => {
    status = { state: "error", error: err.message || String(err) };
  });
  return status;
}

async function doUpdate(): Promise<void> {
  const info = await checkForUpdate(true);
  if (info.error) throw new Error(info.error);
  const asset = cached?.asset;
  if (!info.available) throw new Error("You already have the latest version.");
  if (!info.canInstall || !asset || !desktop) throw new Error("This copy can't update itself: download the new version from GitHub.");

  const dir = path.join(paths.tmp(), "update");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, asset.name);
  await download(asset, file);

  status = { state: "installing" };
  const kind = info.kind;
  if (kind === "exe") {
    // The installer runs on its own once we quit: silent, then it starts the new version.
    spawn(file, ["/S", "--updated", "--force-run"], { detached: true, stdio: "ignore" }).unref();
    setTimeout(() => desktop!.quit(), 300);
  } else if (kind === "appimage") {
    const target = process.env.APPIMAGE!;
    const next = `${target}.new`;
    fs.copyFileSync(file, next);
    fs.chmodSync(next, 0o755);
    fs.renameSync(next, target); // a running AppImage can be replaced; it keeps its old copy open
    fs.rmSync(dir, { recursive: true, force: true });
    relaunchSoon(target);
  } else if (kind === "rpm" || kind === "deb") {
    // pkexec shows the system's password prompt.
    // The rpm isn't signed, and rpm 6 (this Fedora 45 has 6.1) refuses unsigned packages: "does not
    // verify: no signature". The download was already checked against the release's SHA-256
    // above, and rpm still checks the package's own digests.
    const r = await run("pkexec", kind === "rpm" ? ["rpm", "-U", "--replacepkgs", "--nosignature", file] : ["dpkg", "-i", file]);
    if (r.code === 126 || r.code === 127) throw new Error("The update needs your password to install; it was cancelled.");
    if (r.code !== 0) throw new Error(`Installing the update failed: ${r.out.trim().split("\n").slice(-3).join(" ") || `exit ${r.code}`}`);
    fs.rmSync(dir, { recursive: true, force: true });
    relaunchSoon();
  } else if (kind === "dmg") {
    // Unsigned Mac apps can't replace themselves: open the disk image to drag the new app over.
    const err = await desktop.openPath(file);
    if (err) throw new Error(err);
    status = { state: "opened", file };
  }
}

function relaunchSoon(execPath?: string) {
  status = { state: "restarting" };
  // Give the UI a moment to show "Restarting".
  setTimeout(() => desktop!.relaunch(execPath), 800);
}

async function download(asset: GhAsset, file: string): Promise<void> {
  const res = await fetch(asset.browser_download_url, { headers: { "User-Agent": "lazy-study-helper-updater" } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`);
  const total = Number(res.headers.get("content-length")) || asset.size;
  status = { state: "downloading", received: 0, total };
  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(file);
  let received = 0;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      received += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      status = { state: "downloading", received, total };
    }
  } finally {
    await new Promise<void>((r) => out.end(() => r()));
  }
  if (received !== asset.size) throw new Error("The download was cut short. Try again.");
  const want = asset.digest?.startsWith("sha256:") ? asset.digest.slice(7) : null;
  if (want && hash.digest("hex") !== want) {
    fs.rmSync(file, { force: true });
    throw new Error("The download doesn't match GitHub's checksum, so it wasn't installed. Try again.");
  }
}
