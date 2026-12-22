import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { pageImage } from "../../lib/api";
import { usePointerTips } from "../../lib/hooks";
import { cx, textDir } from "../../lib/util";
import { PageImage } from "../ui";
import type { Pointer } from "../../../../shared/types";

interface Props {
  courseId: string;
  docId: string;
  page: number;
  aspect: number;
  pointers: Pointer[];
  active: number | null;
  showPointers: boolean;
  onPointer: (n: number | null, pin?: boolean) => void;
}

/** The slide, fitted to the available space, with numbered pointer overlays. */
export function SlideStage({ courseId, docId, page, aspect, pointers, active, showPointers, onPointer }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // Which slide has finished loading. Keyed by slide rather than reset in an effect:
  // a cached image can finish loading before such a reset runs, and then nothing
  // would ever mark it loaded again (stuck on the shimmer).
  const slideKey = `${docId}-${page}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loaded = loadedKey === slideKey;
  // The pointer under the mouse, and where the mouse is, for the popup beside it.
  const [hover, setHover] = useState<{ n: number; x: number; y: number } | null>(null);
  const [tips] = usePointerTips();
  const hovered = hover && tips && showPointers && loaded ? pointers.find((p) => p.n === hover.n) : undefined;

  const enter = (n: number) => (e: MouseEvent) => {
    setHover({ n, x: e.clientX, y: e.clientY });
    onPointer(n);
  };
  const move = (n: number) => (e: MouseEvent) => setHover({ n, x: e.clientX, y: e.clientY });
  const leave = () => {
    setHover(null);
    onPointer(null);
  };

  // A new slide drops the popup of the old one.
  useEffect(() => setHover(null), [slideKey]);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => {
      const W = el.clientWidth;
      const H = el.clientHeight;
      if (!W || !H) return;
      const w = Math.min(W, H * aspect);
      setSize({ w, h: w / aspect });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  // Preload neighbours so paging feels instant.
  useEffect(() => {
    for (const p of [page + 1, page + 2, page - 1]) {
      if (p < 1) continue;
      const img = new Image();
      img.src = pageImage(courseId, docId, p);
    }
  }, [courseId, docId, page]);

  return (
    <div ref={wrap} className="relative size-full grid place-items-center">
      <div
        key={`${docId}-${page}`}
        className="relative rounded-xl overflow-hidden bg-white shadow-pop ring-1 ring-line animate-slide"
        style={{ width: size.w, height: size.h }}
      >
        {!loaded && <div className="absolute inset-0 shimmer rounded-none" />}
        <PageImage
          key={`${docId}-${page}`}
          src={pageImage(courseId, docId, page)}
          alt={`Slide ${page}`}
          onLoad={() => setLoadedKey(slideKey)}
          className={cx("absolute inset-0 size-full object-contain transition-opacity duration-200", loaded ? "opacity-100" : "opacity-0")}
        />
        {showPointers &&
          loaded &&
          pointers.map((p) =>
            p.boxes.map((b, i) => (
              <div
                key={`${p.n}-${i}`}
                className={cx("ptr-box animate-draw", active === p.n && "is-active", active !== null && active !== p.n && "opacity-30")}
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, animationDelay: `${150 + (p.n - 1) * 110}ms` }}
                onMouseEnter={enter(p.n)}
                onMouseMove={move(p.n)}
                onMouseLeave={leave}
                onClick={() => onPointer(p.n, true)}
              />
            )),
          )}
        {showPointers &&
          loaded &&
          pointers.map((p) => {
            const b = p.boxes[0];
            return (
              <button
                key={`badge-${p.n}`}
                className={cx("ptr-badge animate-pop transition-[scale]", active === p.n && "scale-125")}
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, animationDelay: `${250 + (p.n - 1) * 110}ms` }}
                onMouseEnter={enter(p.n)}
                onMouseMove={move(p.n)}
                onMouseLeave={leave}
                onClick={() => onPointer(p.n, true)}
                aria-label={p.label}
              >
                {p.n}
              </button>
            );
          })}
      </div>
      {hovered && hover && <PointerTip pointer={hovered} x={hover.x} y={hover.y} />}
    </div>
  );
}

/** What a pointer on the slide is, shown beside the mouse. */
function PointerTip({ pointer, x, y }: { pointer: Pointer; x: number; y: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + 16, top: y + 18 });

  // Sit below-right of the cursor, flipping to the other side near the window's edges.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const gap = 16;
    let left = x + gap;
    let top = y + gap + 2;
    if (left + width > window.innerWidth - 8) left = Math.max(8, x - gap - width);
    if (top + height > window.innerHeight - 8) top = Math.max(8, y - gap - height);
    setPos({ left, top });
  }, [x, y, pointer.n]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="fixed z-[80] pointer-events-none max-w-[300px] rounded-xl bg-surface border border-line shadow-pop px-3 py-2.5 flex gap-2.5"
      style={pos}
      dir={textDir(`${pointer.label} ${pointer.note}`)}
    >
      <span className="chip-ptr !m-0 shrink-0 mt-0.5">{pointer.n}</span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-semibold text-ink">{pointer.label}</span>
        {pointer.note && <span className="block text-[13px] text-ink-2 mt-0.5">{pointer.note}</span>}
      </span>
    </div>,
    document.body,
  );
}
