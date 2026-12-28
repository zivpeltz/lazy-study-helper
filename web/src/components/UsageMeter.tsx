import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gauge } from "lucide-react";
import { api, can } from "../lib/api";
import { cx } from "../lib/util";

export const usageKey = ["plan-usage"] as const;

const NAMES: Record<string, string> = {
  five_hour: "5-hour window",
  seven_day: "This week",
  seven_day_opus: "This week (Opus)",
  seven_day_sonnet: "This week (Sonnet)",
};

function tone(u: number): string {
  if (u >= 0.9) return "bg-bad";
  if (u >= 0.7) return "bg-warn";
  return "bg-accent";
}

function resetIn(ts: number | null): string {
  if (!ts) return "";
  const mins = Math.round((ts * 1000 - Date.now()) / 60000);
  if (mins <= 0) return "resetting now";
  if (mins < 60) return `resets in ${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 48) return `resets in ${h}h ${mins % 60}m`;
  return `resets ${new Date(ts * 1000).toLocaleDateString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
}

/** How much of the Claude subscription's usage limits is used, as Claude Code last reported it. */
export function UsageMeter({ compact = false }: { compact?: boolean }) {
  const q = useQuery({ queryKey: usageKey, queryFn: api.planUsage, refetchInterval: 20_000, enabled: can.aiSettings });
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (q.data?.provider !== "claude-code") return null;
  const plan = q.data.plan;
  const windows = Object.entries(plan?.windows ?? {}).sort(([a], [b]) => (a === "five_hour" ? -1 : b === "five_hour" ? 1 : a.localeCompare(b)));
  const top = windows.reduce((m, [, w]) => Math.max(m, w.utilization), 0);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        title="Claude plan usage"
        className="h-9 px-2.5 rounded-xl flex items-center gap-2 text-ink-2 hover:bg-bg-2 transition-colors"
      >
        <Gauge className="size-[17px]" />
        {windows.length ? (
          <span className={cx("flex flex-col gap-[3px]", compact ? "w-12" : "w-16")}>
            {windows.slice(0, 2).map(([k, w]) => (
              <span key={k} className="h-[5px] rounded-full bg-bg-2 overflow-hidden ring-1 ring-line">
                <span className={cx("block h-full rounded-full transition-[width] duration-700", tone(w.utilization))} style={{ width: `${Math.max(3, w.utilization * 100)}%` }} />
              </span>
            ))}
          </span>
        ) : (
          <span className="text-[12px] text-muted">usage</span>
        )}
        {!compact && windows.length > 0 && <span className="text-[12px] tabular-nums font-semibold">{Math.round(top * 100)}%</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-50 w-72 rounded-2xl bg-surface border border-line shadow-pop p-4 animate-rise">
          <div className="text-sm font-semibold mb-0.5">Claude plan usage</div>
          <p className="text-[12px] text-muted mb-3">How much of your subscription's limits is used, across Claude and Claude Code.</p>
          {windows.length ? (
            <div className="space-y-3">
              {windows.map(([k, w]) => (
                <div key={k}>
                  <div className="flex items-baseline justify-between text-[12.5px] mb-1">
                    <span className="font-medium">{NAMES[k] ?? k.replace(/_/g, " ")}</span>
                    <span className="tabular-nums font-semibold">{Math.round(w.utilization * 100)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-bg-2 overflow-hidden">
                    <div className={cx("h-full rounded-full transition-[width] duration-700", tone(w.utilization))} style={{ width: `${Math.max(2, w.utilization * 100)}%` }} />
                  </div>
                  <div className="text-[11px] text-muted mt-1">{resetIn(w.resetsAt)}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-muted">No reading yet. It appears after the first explanation.</p>
          )}
          {plan && <p className="text-[11px] text-muted mt-3">Updated {new Date(plan.updatedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}, after the last request.</p>}
        </div>
      )}
    </div>
  );
}
