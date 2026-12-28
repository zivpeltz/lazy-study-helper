import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { ArrowUpCircle, CheckCircle2, AlertCircle, ExternalLink, RefreshCw, Download } from "lucide-react";
import { api, can } from "../lib/api";
import { Badge, Button, ProgressBar } from "./ui";
import type { InstallKind, UpdateStatus } from "../../../shared/types";

const UPDATE_KEY = ["update"] as const;

/** Checked at most every 30 minutes (the server caches GitHub's answer too). */
export function useUpdateInfo() {
  return useQuery({ queryKey: UPDATE_KEY, queryFn: () => api.update(), staleTime: 30 * 60_000, retry: false, refetchOnWindowFocus: false, enabled: can.appUpdate });
}

const HOW: Partial<Record<InstallKind, string>> = {
  exe: "The installer runs in the background, then reopens the app.",
  appimage: "Replaces this AppImage, then restarts the app.",
  rpm: "Installs the new package (your password is asked), then restarts the app.",
  deb: "Installs the new package (your password is asked), then restarts the app.",
  dmg: "Downloads the new version and opens it: quit this app, then drag the new one into Applications.",
};

const mb = (n: number) => `${(n / 1048576).toFixed(n > 100 * 1048576 ? 0 : 1)} MB`;

const busy = (s: UpdateStatus | undefined) => s?.state === "downloading" || s?.state === "installing" || s?.state === "restarting";

/** Settings → Updates: the version you have, the newest one, and a button to install it. */
export function UpdatePanel() {
  const qc = useQueryClient();
  const info = useUpdateInfo();
  const [polling, setPolling] = useState(false);
  const status = useQuery({ queryKey: ["update-status"], queryFn: api.updateStatus, refetchInterval: polling ? 500 : false });
  const s = status.data;
  useEffect(() => {
    // Keep watching while an update is under way (also after the page reloads mid-download).
    setPolling(busy(s));
  }, [s]);
  const check = useMutation({ mutationFn: () => api.update(true), onSuccess: (d) => qc.setQueryData(UPDATE_KEY, d) });
  const install = useMutation({
    mutationFn: api.installUpdate,
    onSuccess: (d) => {
      qc.setQueryData(["update-status"], d);
      setPolling(true);
    },
  });

  // Opened from the header's Update button: bring this card into view.
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === "#updates") document.getElementById("updates")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [hash]);

  const d = check.data ?? info.data;
  const err = (check.error ?? info.error) as Error | null;
  const checkError = err?.message ?? d?.error;

  if (s && busy(s)) {
    const pct = s.state === "downloading" && s.total ? Math.round((s.received / s.total) * 100) : 100;
    return (
      <div className="space-y-2">
        <div className="text-sm font-medium">
          {s.state === "downloading" ? `Downloading version ${d?.latest ?? ""}… ${s.total ? `${mb(s.received)} of ${mb(s.total)}` : ""}` : s.state === "installing" ? "Installing…" : "Restarting…"}
        </div>
        <ProgressBar value={pct} />
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          You have version <b>{d?.current ?? "…"}</b>
        </span>
        {d && !d.error && !d.available && (
          <Badge tone="good">
            <CheckCircle2 className="size-3" /> Up to date
          </Badge>
        )}
        {d?.available && (
          <Badge tone="warn">
            <ArrowUpCircle className="size-3" /> Version {d.latest} is out
          </Badge>
        )}
        <Button size="sm" variant="ghost" className="ml-auto" loading={check.isPending || info.isLoading} icon={<RefreshCw className="size-3.5" />} onClick={() => check.mutate()}>
          Check again
        </Button>
      </div>

      {checkError && (
        <p className="text-[13px] text-bad flex items-center gap-1.5">
          <AlertCircle className="size-4" /> {checkError}
        </p>
      )}
      {s?.state === "error" && (
        <p className="text-[13px] text-bad flex items-center gap-1.5">
          <AlertCircle className="size-4" /> {s.error}
        </p>
      )}
      {s?.state === "opened" && <p className="text-[13px] text-muted">The new version is open in Finder: quit Lazy Study Helper, then drag the app into Applications and replace the old one.</p>}

      {d?.available && (
        <div className="flex flex-wrap items-center gap-3">
          {d.canInstall ? (
            <Button variant="primary" icon={<Download className="size-4" />} loading={install.isPending} onClick={() => install.mutate()}>
              Update now{d.size ? ` (${mb(d.size)})` : ""}
            </Button>
          ) : (
            <a href={d.releaseUrl} target="_blank" rel="noreferrer">
              <Button variant="primary" icon={<Download className="size-4" />}>Download from GitHub</Button>
            </a>
          )}
          <a href={d.releaseUrl} target="_blank" rel="noreferrer" className="text-[13px] text-accent-ink inline-flex items-center gap-1 hover:underline">
            What's new <ExternalLink className="size-3.5" />
          </a>
        </div>
      )}
      {d?.available && (
        <p className="text-[12.5px] text-muted">
          {d.kind === "source" ? "Running from source: update with git pull, then npm install." : d.canInstall ? HOW[d.kind] : "This copy can't update itself: install the new version from GitHub."}
        </p>
      )}
    </div>
  );
}

/** A small "Update available" button for the header, linking to Settings. */
export function UpdateBadge() {
  const info = useUpdateInfo();
  if (!info.data?.available) return null;
  return (
    <Link
      to="/settings#updates"
      title={`Version ${info.data.latest} is out (you have ${info.data.current})`}
      className="h-8 px-2.5 mr-1 rounded-xl bg-accent-soft text-accent-ink text-[12.5px] font-semibold flex items-center gap-1.5 hover:brightness-95 transition"
    >
      <ArrowUpCircle className="size-4" /> Update
    </Link>
  );
}
