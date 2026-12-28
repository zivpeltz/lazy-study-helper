import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Moon, Sun, Settings, CloudDownload, Library, Activity, X, KeyRound, CheckCircle2, AlertCircle, Menu as MenuIcon } from "lucide-react";
import { useJobs, useSettings } from "../lib/hooks";
import { api, can, hasJobs } from "../lib/api";
import { cx, money } from "../lib/util";
import { IconButton, Menu, MenuItem, ProgressBar } from "./ui";
import { UsageMeter } from "./UsageMeter";
import { UpdateBadge } from "./UpdateCard";
import { Mascot } from "./Mascot";

export function Logo({ small }: { small?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 group">
      <Mascot className={cx("shrink-0 transition-transform group-hover:-rotate-6", small ? "size-8" : "size-9")} />
      <div className="leading-none">
        <div className={cx("font-display font-semibold tracking-tight", small ? "text-[15px]" : "text-[17px]")}>Lazy Study Helper</div>
        {!small && <div className="text-[11px] text-muted mt-1">catch up on any course</div>}
      </div>
    </Link>
  );
}

const isDark = () => document.documentElement.classList.contains("dark");
function setDarkMode(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  localStorage.setItem("lsh-theme", dark ? "dark" : "light");
}

export function ThemeToggle() {
  const [dark, setDark] = useState(isDark);
  // As before: showing the button saves the theme in use, so it stays put if the system's changes.
  useEffect(() => setDarkMode(isDark()), []);
  return (
    <IconButton label={dark ? "Light mode" : "Dark mode"} onClick={() => (setDarkMode(!dark), setDark(!dark))}>
      {dark ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </IconButton>
  );
}

/** The theme switch as an item of a menu, for headers too narrow for the button. */
export function ThemeMenuItem({ close }: { close: () => void }) {
  const dark = isDark();
  return (
    <MenuItem icon={dark ? <Sun className="size-4" /> : <Moon className="size-4" />} onClick={() => (close(), setDarkMode(!dark))}>
      {dark ? "Light mode" : "Dark mode"}
    </MenuItem>
  );
}

export function JobsTray() {
  const { data: jobs = [] } = useJobs();
  const [open, setOpen] = useState(false);
  const running = jobs.filter((j) => j.status === "running");
  const recent = jobs.slice(0, 8);
  if (!hasJobs || !jobs.length) return null;
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "h-9 pl-2.5 pr-3 rounded-xl flex items-center gap-2 text-[13px] font-medium transition-colors",
          running.length ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-bg-2",
        )}
      >
        <Activity className={cx("size-4", running.length > 0 && "animate-pulse")} />
        {running.length ? `${running.length} working` : "Activity"}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-[380px] z-50 rounded-2xl bg-surface border border-line shadow-pop p-2 animate-rise">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="text-[13px] font-semibold">Background work</span>
            <IconButton label="Close" className="size-7" onClick={() => setOpen(false)}>
              <X className="size-4" />
            </IconButton>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {recent.map((j) => (
              <div key={j.id} className="px-2.5 py-2.5 rounded-xl hover:bg-surface-2">
                <div className="flex items-center gap-2">
                  {j.status === "running" ? (
                    <span className="size-2 rounded-full bg-accent animate-pulse" />
                  ) : j.status === "done" ? (
                    <CheckCircle2 className="size-4 text-good" />
                  ) : (
                    <AlertCircle className="size-4 text-bad" />
                  )}
                  <span className="text-[13px] font-medium truncate flex-1">{j.title}</span>
                  {j.status === "running" && (
                    <button className="text-[11px] text-muted hover:text-bad" onClick={() => api.cancelJob(j.id)}>
                      Cancel
                    </button>
                  )}
                </div>
                <div className="text-xs text-muted mt-1 truncate pl-4">
                  {j.message}
                  {j.costUsd ? ` · ${money(j.costUsd)}` : ""}
                </div>
                {j.status === "running" && j.total > 0 && <ProgressBar className="mt-2 ml-4" value={(j.done / j.total) * 100} />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function KeyBanner() {
  const { data } = useSettings();
  if (!can.aiSettings || !data || data.aiReady) return null;
  return (
    <div className="mx-auto max-w-6xl px-6 mt-4">
      <Link
        to="/settings"
        className="flex items-center gap-3 rounded-2xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm hover:bg-warn/15 transition"
      >
        <KeyRound className="size-4 text-[oklch(0.55_0.13_75)] dark:text-warn shrink-0" />
        <span>
          <b>Connect an AI</b> (Claude, OpenAI, Gemini or a local model) to get explanations. You can still upload and read slides without it.
        </span>
        <span className="ml-auto font-semibold text-accent-ink">Settings →</span>
      </Link>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const go = useNavigate();
  const nav = ({ isActive }: { isActive: boolean }) =>
    cx("h-9 px-3 rounded-xl flex items-center gap-2 text-[13.5px] font-medium transition-colors", isActive ? "bg-bg-2 text-ink" : "text-muted hover:text-ink hover:bg-bg-2");
  return (
    <div className="min-h-full bg-grain">
      <header className="sticky top-[env(safe-area-inset-top)] z-30 backdrop-blur-xl bg-[color-mix(in_oklch,var(--bg)_82%,transparent)] border-b border-line">
        <div className="mx-auto max-w-6xl px-6 h-16 flex items-center gap-4">
          <Logo />
          <nav className="ml-6 hidden md:flex items-center gap-1">
            <NavLink to="/" end className={nav}>
              <Library className="size-4" /> Courses
            </NavLink>
            {can.driveImport && (
              <NavLink to="/import" className={nav}>
                <CloudDownload className="size-4" /> Import from Drive
              </NavLink>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            {/* The links above are hidden on narrow screens: reach them from here. */}
            <div className="md:hidden">
              <Menu label="Menu" trigger={<span className="size-9 grid place-items-center rounded-xl text-ink-2 hover:bg-bg-2 cursor-pointer"><MenuIcon className="size-[18px]" /></span>}>
                {(close) => (
                  <>
                    <MenuItem icon={<Library className="size-4" />} onClick={() => (close(), go("/"))}>Courses</MenuItem>
                    {can.driveImport && <MenuItem icon={<CloudDownload className="size-4" />} onClick={() => (close(), go("/import"))}>Import from Drive</MenuItem>}
                  </>
                )}
              </Menu>
            </div>
            <UpdateBadge />
            <UsageMeter />
            <JobsTray />
            <ThemeToggle />
            <NavLink to="/settings" className={({ isActive }) => cx("size-9 grid place-items-center rounded-xl transition-colors", isActive ? "bg-bg-2 text-ink" : "text-ink-2 hover:bg-bg-2")} title="Settings">
              <Settings className="size-[18px]" />
            </NavLink>
          </div>
        </div>
      </header>
      <KeyBanner />
      <main className="mx-auto max-w-6xl px-6 py-8">{children}</main>
    </div>
  );
}
