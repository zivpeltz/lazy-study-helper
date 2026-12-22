import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { PDFDocument } from "pdf-lib";
import { findSoffice, paths } from "../config.ts";
import { hasPowerPoint, powerPointToPdf, POWERPOINT_EXTS } from "./powerpoint.ts";

const run = promisify(execFile);

export const OFFICE_EXTS = new Set([".pptx", ".ppt", ".odp", ".key", ".docx", ".doc", ".odt", ".rtf", ".pps", ".ppsx"]);
export const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg"]);
export const TEXT_EXTS = new Set([".txt", ".md", ".markdown"]);
export const SUPPORTED_EXTS = new Set([".pdf", ...OFFICE_EXTS, ...IMAGE_EXTS, ...TEXT_EXTS]);

/** The installed programs that can convert this kind of file, best first. PowerPoint draws its own slides most faithfully. */
function converters(ext: string): { name: string; toPdf: (input: string, outDir: string) => Promise<string> }[] {
  const soffice = findSoffice();
  return [
    ...(POWERPOINT_EXTS.has(ext) && hasPowerPoint() ? [{ name: "PowerPoint", toPdf: viaPowerPoint }] : []),
    ...(soffice ? [{ name: "LibreOffice", toPdf: (input: string, outDir: string) => viaSoffice(soffice, input, outDir) }] : []),
  ];
}

async function viaPowerPoint(input: string, outDir: string): Promise<string> {
  const out = path.join(outDir, "powerpoint.pdf");
  await powerPointToPdf(input, out);
  return out;
}

async function viaSoffice(soffice: string, input: string, outDir: string): Promise<string> {
  const profile = pathToFileURL(path.join(paths.tmp(), "lo-profile")).href;
  await run(soffice, [`-env:UserInstallation=${profile}`, "--headless", "--convert-to", "pdf", "--outdir", outDir, input], {
    timeout: 5 * 60_000,
    windowsHide: true,
  });
  const produced = path.join(outDir, `${path.basename(input, path.extname(input))}.pdf`);
  if (!fs.existsSync(produced)) throw new Error("LibreOffice did not produce a PDF");
  return produced;
}

// PowerPoint is a single instance and LibreOffice can only run one conversion per profile at a time; queue them.
let queue: Promise<unknown> = Promise.resolve();

/** Convert an Office file to PDF, trying each installed program until one succeeds. */
export function officeToPdf(input: string, outPdf: string, onProgress?: (message: string) => void): Promise<void> {
  const job = queue.then(async () => {
    const ext = path.extname(input).toLowerCase();
    const available = converters(ext);
    if (!available.length) {
      const wanted = process.platform === "win32" && POWERPOINT_EXTS.has(ext) ? "Microsoft PowerPoint or LibreOffice" : "LibreOffice";
      throw new Error(
        `${wanted} is needed to read this file. Install LibreOffice from libreoffice.org (or \`brew install --cask libreoffice\` on a Mac, your package manager on Linux), or export the file to PDF.`,
      );
    }
    let firstError: unknown;
    for (const { name, toPdf } of available) {
      const outDir = fs.mkdtempSync(path.join(paths.tmp(), "conv-"));
      try {
        onProgress?.(`Converting to PDF with ${name}…`);
        fs.copyFileSync(await toPdf(input, outDir), outPdf);
        return;
      } catch (e) {
        console.warn(`[convert] ${name} failed:`, e instanceof Error ? e.message : e);
        firstError ??= e;
      } finally {
        fs.rmSync(outDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
    throw firstError;
  });
  queue = job.catch(() => {});
  return job;
}

export async function imageToPdf(input: string, outPdf: string): Promise<void> {
  const bytes = fs.readFileSync(input);
  const pdf = await PDFDocument.create();
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const img = isPng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const page = pdf.addPage([img.width, img.height]);
  page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  fs.writeFileSync(outPdf, await pdf.save());
}
