import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Presentation formats Microsoft PowerPoint can open. */
export const POWERPOINT_EXTS = new Set([".pptx", ".ppt", ".pps", ".ppsx", ".odp"]);

const TIMEOUT_MS = 5 * 60_000;
const system32 = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const POWERSHELL = path.join(system32, "WindowsPowerShell", "v1.0", "powershell.exe");

let available = false;
/** Whether the PowerPoint desktop app is installed (Windows only). A miss isn't cached, so installing Office is noticed. */
export function hasPowerPoint(): boolean {
  if (available || process.platform !== "win32") return available;
  try {
    execFileSync(path.join(system32, "reg.exe"), ["query", "HKCR\\PowerPoint.Application\\CLSID", "/ve"], {
      stdio: "ignore",
      timeout: 10_000,
      windowsHide: true,
    });
    available = true;
  } catch {
    /* not installed */
  }
  return available;
}

// Paths arrive in environment variables, so no file name can be read as code.
// Keep double quotes out of the script: it is passed as a command-line argument.
//
// PowerPoint runs as a single instance: if the user has it open, we get their window.
// So quit only an instance we started, and only if nothing else was opened in it meanwhile.
export const EXPORT_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$session = (Get-Process -Id $PID).SessionId
$wasRunning = [bool](Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | Where-Object { $_.SessionId -eq $session })
$app = $null; $deck = $null; $alerts = $null; $security = $null; $code = 0
try {
  $app = New-Object -ComObject PowerPoint.Application
  $alerts = $app.DisplayAlerts
  $security = $app.AutomationSecurity
  $app.DisplayAlerts = 1       # ppAlertsNone
  $app.AutomationSecurity = 3  # msoAutomationSecurityForceDisable: never run macros
  $deck = $app.Presentations.Open($env:LSH_PPT_IN, -1, 0, 0)  # read-only, titled, no window
  $deck.SaveAs($env:LSH_PPT_OUT, 32)  # ppSaveAsPDF
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  $code = 1
} finally {
  if ($deck) { try { $deck.Close() } catch {} }
  if ($app) {
    try { if ($null -ne $alerts) { $app.DisplayAlerts = $alerts } } catch {}
    try { if ($null -ne $security) { $app.AutomationSecurity = $security } } catch {}
    try { if (-not $wasRunning -and $app.Presentations.Count -eq 0) { $app.Quit() } } catch {}
  }
  $deck = $null; $app = $null
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
exit $code
`;

/** Password-protected .pptx files are an OLE container holding an "EncryptedPackage" stream. */
export function isEncryptedOoxml(file: string): boolean {
  const bytes = fs.readFileSync(file);
  return bytes.length > 4 && bytes.readUInt32BE(0) === 0xd0cf11e0 && bytes.includes(Buffer.from("EncryptedPackage", "utf16le"));
}

/** Export a presentation to PDF with the installed PowerPoint. Run one at a time. */
export async function powerPointToPdf(input: string, outPdf: string): Promise<void> {
  // PowerPoint would wait for a password in a dialog nobody expects.
  if (isEncryptedOoxml(input)) throw new Error("This presentation is password-protected. Remove the password and import it again.");
  try {
    await run(POWERSHELL, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", EXPORT_SCRIPT], {
      timeout: TIMEOUT_MS,
      windowsHide: true,
      env: { ...process.env, LSH_PPT_IN: path.resolve(input), LSH_PPT_OUT: path.resolve(outPdf) },
    });
  } catch (e) {
    const err = e as Error & { killed?: boolean; stderr?: string };
    if (err.killed) throw new Error("PowerPoint took too long to convert this file. Check whether it is showing a dialog, close it, and try again.");
    throw new Error(`PowerPoint couldn't convert this file: ${err.stderr?.trim() || "unknown error"}`);
  }
  if (!fs.existsSync(outPdf)) throw new Error("PowerPoint did not produce a PDF");
}
