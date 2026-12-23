// A failed action that doesn't show its own error (rename, delete, move…) says so here,
// instead of silently doing nothing.
import { useEffect, useSyncExternalStore } from "react";
import { AlertCircle, X } from "lucide-react";

let message: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showError(err: unknown) {
  const text = err instanceof Error ? err.message : String(err);
  message = text.trim() || "Something went wrong.";
  emit();
}

function dismiss() {
  message = null;
  emit();
}

export function ErrorToast() {
  const text = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => message,
  );
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(dismiss, 7000);
    return () => clearTimeout(t);
  }, [text]);
  if (!text) return null;
  return (
    <div role="alert" className="fixed z-[90] bottom-[calc(1rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[min(32rem,calc(100vw-2rem))] flex items-start gap-2.5 rounded-2xl border border-bad/25 bg-surface shadow-pop px-4 py-3 text-sm">
      <AlertCircle className="size-4 mt-0.5 shrink-0 text-bad" />
      <div className="flex-1 min-w-0 break-words" dir="auto">{text}</div>
      <button className="shrink-0 text-muted hover:text-ink" aria-label="Dismiss" onClick={dismiss}>
        <X className="size-4" />
      </button>
    </div>
  );
}
