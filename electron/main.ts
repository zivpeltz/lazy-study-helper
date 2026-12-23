// The desktop app: starts the same local server `npm start` runs, inside the app,
// and shows the UI in its own window. Your library stays in ~/.lazy-study-helper,
// shared with the from-source version.
import { app, BrowserWindow, dialog, shell } from "electron";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Only one copy at a time: a second launch focuses the open window.
if (!app.requestSingleInstanceLock()) app.quit();

/** Apps started from the Dock or a desktop launcher get a bare PATH, so `claude` and
 *  LibreOffice installed by Homebrew, npm or the like aren't found. Borrow the PATH
 *  your login shell would have. */
function adoptShellPath() {
  if (process.platform === "win32") return;
  const shellBin = process.env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  try {
    // `env` prints PATH ":"-joined in every shell; fish would expand "$PATH" space-joined.
    const out = execFileSync(shellBin, ["-ilc", "echo __LSH_ENV__; env"], {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const env = out.slice(out.lastIndexOf("__LSH_ENV__"));
    const shellPath = /^PATH=(.*)$/m.exec(env)?.[1];
    if (shellPath) {
      const parts = [...shellPath.split(path.delimiter), ...(process.env.PATH ?? "").split(path.delimiter)];
      process.env.PATH = [...new Set(parts.filter(Boolean))].join(path.delimiter);
    }
  } catch {
    /* keep the PATH we have */
  }
}

/** When packaged there's no terminal: keep the server's output in a log file. */
function logToFile(dataDir: string) {
  if (!app.isPackaged) return;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, "app.log");
    if (fs.existsSync(file) && fs.statSync(file).size > 2_000_000) fs.renameSync(file, file + ".old");
    const stream = fs.createWriteStream(file, { flags: "a" });
    for (const level of ["log", "warn", "error"] as const) {
      const orig = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        stream.write(`${new Date().toISOString()} [${level}] ${args.map((a) => (a instanceof Error ? a.stack : typeof a === "string" ? a : JSON.stringify(a))).join(" ")}\n`);
        orig(...args);
      };
    }
  } catch {
    /* logging is best-effort */
  }
}

let serverUrl = "";
let win: BrowserWindow | null = null;

async function startBackend(): Promise<string> {
  adoptShellPath();
  logToFile(process.env.LSH_DATA_DIR ?? path.join(os.homedir(), ".lazy-study-helper"));
  // Loaded only now, so the server reads the environment set above.
  const { startServer } = await import("../server/app.ts");
  // Let the server's updater restart the app once an update is installed.
  const { setDesktopHooks } = await import("../server/update.ts");
  setDesktopHooks({
    relaunch: (execPath) => {
      app.relaunch(execPath ? { execPath, args: process.argv.slice(1) } : undefined);
      app.exit(0);
    },
    quit: () => app.quit(),
    openPath: (file) => shell.openPath(file),
  });
  const preferred = Number(process.env.LSH_PORT ?? 4317);
  // A fixed port keeps the UI's saved preferences (theme, panel sizes) between launches.
  // If `npm start` already holds it, try a few neighbours, then any free port.
  for (const port of [preferred, preferred + 1, preferred + 2, 0]) {
    try {
      const actual = await startServer(port);
      return `http://localhost:${actual}`;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
    }
  }
  throw new Error("No free port");
}

function windowIcon(): string | undefined {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "build", "icon.png");
  return process.platform === "linux" && fs.existsSync(file) ? file : undefined;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: "Lazy Study Helper",
    autoHideMenuBar: true,
    // Installed builds get their icon from the installer; this covers `npm run app` on Linux.
    ...(windowIcon() ? { icon: windowIcon() } : {}),
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.once("ready-to-show", () => win?.show());

  // Links to anything but the app itself open in your normal browser.
  const isApp = (url: string) => url === serverUrl || url.startsWith(`${serverUrl}/`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    // The app's own files ("Open PDF") open in the browser too: it reads them from this server.
    if ((!isApp(url) || url.startsWith(`${serverUrl}/api/`)) && /^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (isApp(url)) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  win.on("closed", () => (win = null));
  win.loadURL(serverUrl);
}

app.on("second-instance", () => {
  // macOS keeps the app running with no window: opening it again brings one back.
  if (!win) {
    if (serverUrl) createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.focus();
});

app.whenReady().then(async () => {
  try {
    serverUrl = await startBackend();
  } catch (err) {
    dialog.showErrorBox("Lazy Study Helper couldn't start", String((err as Error)?.stack ?? err));
    app.quit();
    return;
  }
  createWindow();
  // macOS: clicking the Dock icon with no window open brings one back.
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
