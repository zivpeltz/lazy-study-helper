import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { PDFDocument } from "pdf-lib";
import { findSoffice, paths } from "../config.ts";

const run = promisify(execFile);

export const OFFICE_EXTS = new Set([".pptx", ".ppt", ".odp", ".key", ".docx", ".doc", ".odt", ".rtf", ".pps", ".ppsx"]);
export const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg"]);
export const TEXT_EXTS = new Set([".txt", ".md", ".markdown"]);
export const SUPPORTED_EXTS = new Set([".pdf", ...OFFICE_EXTS, ...IMAGE_EXTS, ...TEXT_EXTS]);

// LibreOffice can only run one conversion per profile at a time; queue them.
let queue: Promise<unknown> = Promise.resolve();

export function officeToPdf(input: string, outPdf: string): Promise<void> {
  const job = queue.then(async () => {
    const soffice = findSoffice();
    if (!soffice) {
      throw new Error(
        "LibreOffice is needed to read PowerPoint/Word files. Install it from libreoffice.org (or `brew install --cask libreoffice` on a Mac, your package manager on Linux), or export the file to PDF.",
      );
    }
    const outDir = fs.mkdtempSync(path.join(paths.tmp(), "conv-"));
    const profile = pathToFileURL(path.join(paths.tmp(), "lo-profile")).href;
    try {
      await run(soffice, [`-env:UserInstallation=${profile}`, "--headless", "--convert-to", "pdf", "--outdir", outDir, input], {
        timeout: 5 * 60_000,
        windowsHide: true,
      });
      const produced = fs.readdirSync(outDir).find((f) => f.toLowerCase().endsWith(".pdf"));
      if (!produced) throw new Error("LibreOffice did not produce a PDF");
      fs.copyFileSync(path.join(outDir, produced), outPdf);
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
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
