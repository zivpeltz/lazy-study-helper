import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, UploadCloud, ImageOff, RotateCw } from "lucide-react";
import { Mascot, type MascotMood } from "./Mascot";
import { api, type PageImageRequest } from "../lib/api";
import { holdImage } from "../lib/data/hold";
import { cx } from "../lib/util";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";

export function Button({
  variant = "secondary",
  size = "md",
  loading,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg"; loading?: boolean; icon?: ReactNode }) {
  const v: Record<Variant, string> = {
    primary: "bg-accent text-white hover:brightness-110 shadow-[0_6px_16px_-8px_var(--accent)] dark:text-[oklch(0.18_0.02_265)]",
    secondary: "bg-surface text-ink border border-line-2 hover:bg-surface-2 shadow-card",
    ghost: "text-ink-2 hover:bg-bg-2 hover:text-ink",
    danger: "bg-bad/10 text-bad hover:bg-bad/15 border border-bad/20",
    soft: "bg-accent-soft text-accent-ink hover:brightness-[0.97] dark:hover:brightness-110",
  };
  const s = { sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg", md: "h-10 px-4 text-sm gap-2 rounded-xl", lg: "h-12 px-6 text-[15px] gap-2.5 rounded-2xl" }[size];
  return (
    <button
      className={cx(
        "inline-flex items-center justify-center font-medium transition-all select-none whitespace-nowrap",
        "disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        v[variant],
        s,
        className,
      )}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({ className, label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      title={label}
      aria-label={label}
      className={cx(
        "inline-grid place-items-center size-9 rounded-xl text-ink-2 hover:text-ink hover:bg-bg-2 transition-colors disabled:opacity-40 disabled:pointer-events-none",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("animate-spin text-muted", className ?? "size-5")} />;
}

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "good" | "warn" | "bad"; className?: string }) {
  const t = {
    neutral: "bg-bg-2 text-ink-2 border-line",
    accent: "bg-accent-soft text-accent-ink border-transparent",
    good: "bg-good/12 text-good border-good/20",
    warn: "bg-warn/15 text-[oklch(0.5_0.12_75)] dark:text-warn border-warn/25",
    bad: "bg-bad/10 text-bad border-bad/20",
  }[tone];
  return <span className={cx("inline-flex items-center gap-1 h-6 px-2 rounded-full text-[11.5px] font-semibold border whitespace-nowrap", t, className)}>{children}</span>;
}

export function ProgressBar({ value, className, tone = "accent" }: { value: number; className?: string; tone?: "accent" | "good" }) {
  return (
    <div className={cx("h-1.5 rounded-full bg-bg-2 overflow-hidden", className)}>
      <div
        className={cx("h-full rounded-full transition-[width] duration-500", tone === "good" ? "bg-good" : "bg-accent")}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean | "xl";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-4 overflow-y-auto">
      <div className="fixed inset-0 bg-[oklch(0.15_0.02_265/0.45)] backdrop-blur-[3px] animate-[rise_.2s_both]" onClick={onClose} />
      <div
        className={cx(
          "relative w-full bg-surface rounded-3xl shadow-pop border border-line animate-rise my-8",
          wide === "xl" ? "max-w-5xl" : wide ? "max-w-3xl" : "max-w-lg",
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <h2 className="font-display text-[22px] font-semibold leading-tight">{title}</h2>
            {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          </div>
          <IconButton label="Close" onClick={onClose} className="-mr-2 -mt-1">
            <X className="size-5" />
          </IconButton>
        </div>
        <div className="px-6 py-5">{children}</div>
        {footer && <div className="px-6 pb-6 flex items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-semibold text-ink-2 mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted mt-1.5">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full h-10 px-3 rounded-xl bg-surface-2 border border-line-2 text-sm text-ink placeholder:text-muted/70 outline-none focus:border-accent focus:ring-4 focus:ring-[var(--accent-line)]/30 transition";

/** Base classes overridden by size classes in `extra` (h-*, w-*) are dropped, so callers can resize inputs. */
function withSize(base: string, extra?: string): string {
  if (!extra) return base;
  const prefixes = ["h-", "w-"].filter((p) => extra.split(/\s+/).some((c) => c.startsWith(p)));
  return cx(base.split(/\s+/).filter((c) => !prefixes.some((p) => c.startsWith(p))).join(" "), extra);
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={withSize(inputCls, props.className)} />;
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} className={withSize(cx(inputCls, "pr-8 cursor-pointer"), className)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
}) {
  return (
    <div className="inline-flex p-1 rounded-xl bg-bg-2 border border-line gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx(
            "h-8 px-3 rounded-lg text-[13px] font-medium transition",
            value === o.value ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Dropzone({
  onFiles,
  accept,
  title = "Drop files here",
  hint,
  compact,
}: {
  onFiles: (files: File[]) => void;
  accept?: string;
  title?: string;
  hint?: ReactNode;
  compact?: boolean;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length) onFiles(files);
      }}
      onClick={() => input.current?.click()}
      className={cx(
        "cursor-pointer rounded-2xl border-2 border-dashed transition-all text-center",
        compact ? "px-4 py-4" : "px-6 py-8",
        over ? "border-accent bg-accent-soft scale-[1.01]" : "border-line-2 hover:border-accent/60 hover:bg-surface-2",
      )}
    >
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          if (files.length) onFiles(files);
          e.target.value = "";
        }}
      />
      <UploadCloud className={cx("mx-auto text-accent", compact ? "size-5 mb-1" : "size-7 mb-2")} />
      <div className="text-sm font-semibold">{title}</div>
      {hint && <div className="text-xs text-muted mt-1">{hint}</div>}
    </div>
  );
}

/** `mascot` shows the app's mascot in that mood in place of the icon. */
export function EmptyState({ icon, mascot, title, children, action }: { icon?: ReactNode; mascot?: MascotMood; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-14 px-6">
      {mascot ? (
        <Mascot mood={mascot} className="mx-auto mb-3 size-24" />
      ) : (
        <div className="mx-auto mb-4 size-14 rounded-2xl grid place-items-center bg-accent-soft text-accent-ink">{icon}</div>
      )}
      <h3 className="font-display text-xl font-semibold">{title}</h3>
      {children && <div className="mt-2 text-sm text-muted max-w-md mx-auto">{children}</div>}
      {action && <div className="mt-5 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

/** A dropdown menu. It is drawn above the page (in a portal), so no card or scroll area can cut it off,
 * and it opens upward, or shifts left, when there isn't room below or to the right. */
/** `label` names the trigger for screen readers (it is usually just an icon). */
export function Menu({ trigger, label, children }: { trigger: ReactNode; label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    // The menu is placed for where the trigger is now: close it rather than leave it behind.
    const onMove = (e: Event) => {
      if (!pop.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const t = ref.current?.getBoundingClientRect();
    const m = pop.current;
    if (!t || !m) return;
    const { width, height } = m.getBoundingClientRect();
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // Right-aligned with the trigger, as before; kept on screen.
    const left = Math.min(Math.max(8, t.right - width), vw - width - 8);
    const below = vh - t.bottom - gap - 8;
    const above = t.top - gap - 8;
    let top = t.bottom + gap;
    if (height > below && above > below) top = Math.max(8, t.top - gap - height);
    setPos({ left, top });
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <div
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {trigger}
      </div>
      {open &&
        createPortal(
          <div
            ref={pop}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            // Hidden until placed, so it never flashes at the wrong spot.
            style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
            className="fixed z-[70] min-w-48 max-h-[calc(100vh-16px)] overflow-y-auto p-1.5 rounded-2xl bg-surface border border-line shadow-pop animate-rise"
          >
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function MenuItem({ icon, children, onClick, danger }: { icon?: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      onClick={(e) => {
        // Menus can live inside links (course cards): don't navigate.
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={cx(
        "w-full flex items-center gap-2.5 px-3 h-9 rounded-xl text-sm text-left transition-colors",
        danger ? "text-bad hover:bg-bad/10" : "text-ink-2 hover:bg-bg-2 hover:text-ink",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-grid place-items-center min-w-5 h-5 px-1 rounded-md border border-line-2 bg-surface-2 text-[10.5px] font-semibold text-muted">{children}</kbd>;
}

/** A page of a document as an image. It retries by itself, then offers a reload button instead of
 *  a broken-image icon, and lets go of the image when it's no longer shown. */
export function PageImage({
  courseId,
  docId,
  page,
  width,
  className,
  loading,
  alt = "",
  onLoad,
}: Omit<PageImageRequest, "attempt"> & { className?: string; loading?: "lazy" | "eager"; alt?: string; onLoad?: () => void }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setAttempt(0);
    setFailed(false);
  }, [courseId, docId, page, width]);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onError = () => {
    // Pages are drawn on demand; give it two quiet retries first.
    if (attempt < 2) retry.current = setTimeout(() => setAttempt((a) => a + 1), 600 * (attempt + 1));
    else setFailed(true);
  };
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useEffect(() => {
    const letGo = holdImage(() => api.loadPageImage({ courseId, docId, page, width, attempt }), setUrl, () => onErrorRef.current());
    return () => {
      if (retry.current) clearTimeout(retry.current);
      setUrl(null);
      letGo();
    };
  }, [courseId, docId, page, width, attempt]);
  // An image straight from the cache can be complete before React listens for "load".
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;
  const imgRef = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) onLoadRef.current?.();
  }, []);
  if (failed)
    return (
      <div className="absolute inset-0 grid place-items-center bg-bg-2 text-muted">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
          className="flex flex-col items-center gap-1.5 text-xs hover:text-ink"
          title="Reload this page image"
        >
          <ImageOff className="size-5" />
          <span className="inline-flex items-center gap-1 font-medium"><RotateCw className="size-3" /> Reload</span>
        </button>
      </div>
    );
  if (!url) return null;
  return (
    <img
      key={url}
      ref={imgRef}
      src={url}
      alt={alt}
      loading={loading}
      draggable={false}
      className={className}
      onLoad={onLoad}
      onError={onError}
    />
  );
}
