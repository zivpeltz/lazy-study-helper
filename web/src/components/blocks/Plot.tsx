import { useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "../Markdown";
import { parseExpr } from "../../../../shared/blocks/expr";
import type { BlockOf } from "../../../../shared/blocks";

const H = 260;
const PAD = { left: 48, right: 16, top: 14, bottom: 40 };
const SAMPLES = 240;

function ticks(lo: number, hi: number, want: number): number[] {
  const raw = (hi - lo) / want;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(k * step);
  return out;
}
const show = (n: number) => (n === 0 ? "0" : Math.abs(n) >= 1e5 || Math.abs(n) < 1e-3 ? n.toExponential(1) : String(Number(n.toPrecision(4))));

/** Curves from formulas or known points, with the spots that matter marked. */
export function PlotView({ block: b }: { block: BlockOf<"plot"> }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(560);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);

  const { curves, lo, hi } = useMemo(() => {
    const curves = b.curves.map((c) => {
      const f = c.formula.trim() ? parseExpr(c.formula) : null;
      const points = f ? Array.from({ length: SAMPLES + 1 }, (_, i) => b.x_min + ((b.x_max - b.x_min) * i) / SAMPLES).map((x) => ({ x, y: f(x) })) : [...c.points].sort((p, q) => p.x - q.x);
      return { label: c.label, points, measured: !f };
    });
    const ys = curves.flatMap((c) => c.points.map((p) => p.y)).filter(Number.isFinite).sort((p, q) => p - q);
    let lo = ys[0] ?? 0;
    let hi = ys.at(-1) ?? 1;
    // Next to an asymptote a few values are enormous: don't let them flatten the rest.
    const q1 = ys[Math.floor(ys.length * 0.1)];
    const q9 = ys[Math.floor(ys.length * 0.9)];
    if (hi - lo > 20 * (q9 - q1) && q9 > q1) {
      lo = q1 - (q9 - q1);
      hi = q9 + (q9 - q1);
    }
    for (const m of b.marks) {
      lo = Math.min(lo, m.y);
      hi = Math.max(hi, m.y);
    }
    const room = (hi - lo || 1) * 0.08;
    return { curves, lo: lo - room, hi: hi + room };
  }, [b]);

  const X = (x: number) => PAD.left + ((x - b.x_min) / (b.x_max - b.x_min)) * (w - PAD.left - PAD.right);
  const Y = (y: number) => PAD.top + ((hi - y) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const inside = (y: number) => Number.isFinite(y) && y >= lo && y <= hi;
  const line = (points: { x: number; y: number }[]) => points.map((p, i) => (inside(p.y) ? `${i > 0 && inside(points[i - 1].y) ? "L" : "M"}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}` : "")).join("");
  const nearest = (points: { x: number; y: number }[], x: number) => points.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best));
  const colour = (i: number) => `var(--series-${i + 1})`;
  const xs = ticks(b.x_min, b.x_max, w < 420 ? 4 : 7);
  const rows = xs.map((x) => ({ x, ys: curves.map((c) => nearest(c.points, x).y) }));

  return (
    <figure dir="ltr" className="rounded-xl bg-surface border border-line p-3">
      {b.title && <figcaption className="px-1 mb-1"><Markdown noTerms className="text-[13.5px]! font-semibold">{b.title}</Markdown></figcaption>}
      {curves.length > 1 && (
        <ul className="px-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
          {curves.map((c, i) => <li key={i} className="inline-flex items-center gap-1.5"><span className="w-4 h-0.5 rounded" style={{ background: colour(i) }} /><Markdown noTerms className="text-[12.5px]!">{c.label}</Markdown></li>)}
        </ul>
      )}
      <div ref={box} className="relative">
        <svg
          width={w}
          height={H}
          role="img"
          aria-label={`Plot: ${b.title}`}
          className="block max-w-full touch-pan-y"
          onPointerMove={(e) => {
            const x = b.x_min + ((e.clientX - e.currentTarget.getBoundingClientRect().left - PAD.left) / (w - PAD.left - PAD.right)) * (b.x_max - b.x_min);
            setAt(x >= b.x_min && x <= b.x_max ? x : null);
          }}
          onPointerLeave={() => setAt(null)}
        >
          {ticks(lo, hi, 5).map((y) => (
            <g key={y}>
              <line x1={PAD.left} x2={w - PAD.right} y1={Y(y)} y2={Y(y)} stroke="var(--line)" />
              <text x={PAD.left - 6} y={Y(y) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">{show(y)}</text>
            </g>
          ))}
          {xs.map((x) => <text key={x} x={X(x)} y={H - PAD.bottom + 16} textAnchor="middle" className="fill-muted text-[11px] tabular-nums">{show(x)}</text>)}
          {lo < 0 && hi > 0 && <line x1={PAD.left} x2={w - PAD.right} y1={Y(0)} y2={Y(0)} stroke="var(--line-2)" />}
          <text x={(PAD.left + w - PAD.right) / 2} y={H - 6} textAnchor="middle" className="fill-ink-2 text-[12px]">{b.x_label.replaceAll("$", "")}</text>
          {b.y_label && <text x={12} y={PAD.top + (H - PAD.top - PAD.bottom) / 2} textAnchor="middle" transform={`rotate(-90 12 ${PAD.top + (H - PAD.top - PAD.bottom) / 2})`} className="fill-ink-2 text-[12px]">{b.y_label.replaceAll("$", "")}</text>}
          {curves.map((c, i) => (
            <g key={i}>
              <path d={line(c.points)} fill="none" stroke={colour(i)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {c.measured && c.points.filter((p) => inside(p.y)).map((p, n) => <circle key={n} cx={X(p.x)} cy={Y(p.y)} r={4} fill={colour(i)} stroke="var(--surface)" strokeWidth={2} />)}
            </g>
          ))}
          {at !== null && <line x1={X(at)} x2={X(at)} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--muted)" strokeDasharray="3 3" />}
          {b.marks.map((m, i) => {
            const end = X(m.x) > w * 0.7;
            return (
              <g key={i}>
                <circle cx={X(m.x)} cy={Y(m.y)} r={5} fill="var(--ink)" stroke="var(--surface)" strokeWidth={2} />
                <text x={X(m.x) + (end ? -9 : 9)} y={Y(m.y) - 8} textAnchor={end ? "end" : "start"} className="fill-ink text-[12px] font-semibold" stroke="var(--surface)" strokeWidth={3} paintOrder="stroke">{m.label.replaceAll("$", "")}</text>
              </g>
            );
          })}
        </svg>
        {at !== null && (
          <div className="absolute top-2 pointer-events-none rounded-lg bg-surface border border-line-2 shadow-card px-2.5 py-1.5 text-[12px] tabular-nums" style={X(at) > w / 2 ? { right: w - X(at) + 10 } : { left: X(at) + 10 }}>
            <div className="text-muted">{b.x_label.replaceAll("$", "") || "x"} = {show(at)}</div>
            {curves.map((c, i) => <div key={i} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: colour(i) }} />{show(nearest(c.points, at).y)}</div>)}
          </div>
        )}
      </div>
      <details className="px-1 text-[12.5px]">
        <summary className="cursor-pointer text-muted hover:text-ink">As a table</summary>
        <table className="mt-1.5 tabular-nums">
          <thead><tr><th scope="col" className="pe-5 text-start font-semibold">{b.x_label.replaceAll("$", "") || "x"}</th>{curves.map((c, i) => <th key={i} scope="col" className="pe-5 text-start font-semibold">{c.label.replaceAll("$", "") || "y"}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.x}><td className="pe-5">{show(r.x)}</td>{r.ys.map((y, i) => <td key={i} className="pe-5">{Number.isFinite(y) ? show(y) : "–"}</td>)}</tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
