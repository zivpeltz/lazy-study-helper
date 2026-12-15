import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { pageImage } from "../../lib/api";
import { cx } from "../../lib/util";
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
                onMouseEnter={() => onPointer(p.n)}
                onMouseLeave={() => onPointer(null)}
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
                onMouseEnter={() => onPointer(p.n)}
                onMouseLeave={() => onPointer(null)}
                onClick={() => onPointer(p.n, true)}
                title={p.label}
              >
                {p.n}
              </button>
            );
          })}
      </div>
    </div>
  );
}
