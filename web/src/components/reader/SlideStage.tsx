import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { api } from "../../lib/api";
import { holdImage } from "../../lib/data/hold";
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
  /** A one-finger sideways swipe: +1 for the next slide (finger moving left, like the → button), -1 for the previous. */
  onSwipe?: (step: 1 | -1) => void;
}

/** How far a finger must travel sideways, in CSS pixels, to change slides. */
const SWIPE_MIN = 50;

/** The slide, fitted to the available space, with numbered pointer overlays. */
export function SlideStage({ courseId, docId, page, aspect, pointers, active, showPointers, onPointer, onSwipe }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // Which slide has finished loading. Keyed by slide rather than reset in an effect:
  // a cached image can finish loading before such a reset runs, and then nothing
  // would ever mark it loaded again (stuck on the shimmer).
  const slideKey = `${docId}-${page}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loaded = loadedKey === slideKey;
  // The pointer whose popup is showing, and where: beside the mouse while it hovers, or where a
  // finger tapped (then it stays until the next tap elsewhere).
  const [hover, setHover] = useState<{ n: number; x: number; y: number; tapped?: boolean } | null>(null);
  const [tips] = usePointerTips();
  const hovered = hover && tips && showPointers && loaded ? pointers.find((p) => p.n === hover.n) : undefined;

  // Hover is for a mouse only: a tap also sends imitation mouse events, which must not count.
  const enter = (n: number) => (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    setHover({ n, x: e.clientX, y: e.clientY });
    onPointer(n);
  };
  const move = (n: number) => (e: PointerEvent) => e.pointerType === "mouse" && setHover({ n, x: e.clientX, y: e.clientY });
  const leave = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    setHover(null);
    onPointer(null);
  };
  const lastPointer = useRef<string>("mouse");
  const click = (n: number) => (e: MouseEvent) => {
    if (lastPointer.current !== "mouse") {
      // A tap shows the popup where it landed; tapping the same pointer again closes it.
      setHover((h) => (h?.tapped && h.n === n ? null : { n, x: e.clientX, y: e.clientY, tapped: true }));
    }
    onPointer(n, true);
  };
  const ptrEvents = (n: number) => ({
    onPointerEnter: enter(n),
    onPointerMove: move(n),
    onPointerLeave: leave,
    onPointerDown: (e: PointerEvent) => (lastPointer.current = e.pointerType),
    onClick: click(n),
  });

  // A tap anywhere but on a pointer closes a tapped popup.
  const tapped = Boolean(hover?.tapped);
  useEffect(() => {
    if (!tapped) return;
    const onDown = (e: globalThis.PointerEvent) => {
      if (!(e.target as Element).closest?.(".ptr-box, .ptr-badge")) setHover(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [tapped]);

  // Swipes: only one finger, mostly sideways, and not while the page is pinch-zoomed (then a
  // sideways drag pans the zoomed page).
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const touchStart = (e: React.TouchEvent) => {
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
    swipe.current = e.touches.length === 1 && !zoomed ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  const touchEnd = (e: React.TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    const t = e.changedTouches[0];
    if (!start || !t || !onSwipe) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > 1.5 * Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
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
    const held = [page + 1, page + 2, page - 1]
      .filter((p) => p >= 1)
      .map((p) => holdImage(() => api.loadPageImage({ courseId, docId, page: p }), (url) => (new Image().src = url)));
    return () => held.forEach((letGo) => letGo());
  }, [courseId, docId, page]);

  return (
    <div
      ref={wrap}
      className="relative size-full grid place-items-center"
      onTouchStart={touchStart}
      // A second finger makes it a pinch, not a swipe.
      onTouchMove={(e) => e.touches.length > 1 && (swipe.current = null)}
      onTouchEnd={touchEnd}
      onTouchCancel={() => (swipe.current = null)}
    >
      <div
        key={`${docId}-${page}`}
        className="relative rounded-xl overflow-hidden bg-white shadow-pop ring-1 ring-line animate-slide"
        style={{ width: size.w, height: size.h }}
      >
        {!loaded && <div className="absolute inset-0 shimmer rounded-none" />}
        <PageImage
          key={`${docId}-${page}`}
          courseId={courseId}
          docId={docId}
          page={page}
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
                {...ptrEvents(p.n)}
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
                {...ptrEvents(p.n)}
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
