// The app's mascot: a sleepy mauve book with a peach bookmark (Catppuccin Macchiato colours).
// The sleeping one is also the app icon, web/public/logo.svg: keep the two drawings in step.
import { cx } from "../lib/util";

export type MascotMood = "sleepy" | "awake" | "confused";

const INK = "#24273a";
const PAPER = "#f4f2fb";

function Eyes() {
  return (
    <>
      <ellipse cx="26.5" cy="31" rx="2.4" ry="2.8" fill={INK} />
      <ellipse cx="39.5" cy="31" rx="2.4" ry="2.8" fill={INK} />
      <circle cx="27.3" cy="30" r=".9" fill="#fff" />
      <circle cx="40.3" cy="30" r=".9" fill="#fff" />
    </>
  );
}

export function Mascot({ mood = "sleepy", className }: { mood?: MascotMood; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cx("mascot", className)} aria-hidden="true">
      <ellipse cx="31" cy="58" rx="22" ry="2.5" fill="#000" opacity=".18" />
      <path d="M14 6h34a4 4 0 0 1 4 4v40a4 4 0 0 1-4 4H14z" fill="#c6a0f6" />
      <path d="M14 30h38v20a4 4 0 0 1-4 4H14z" fill="#b290dd" />
      <path d="M10 9a3 3 0 0 1 3-3h3v48h-3a3 3 0 0 1-3-3z" fill="#9478b8" />
      <path d="M16 50h36v4H16z" fill={PAPER} />
      <path d="M16 50h36" stroke="#dcd6ee" strokeWidth="1" />
      <path d="M40 6h7v14l-3.5-3-3.5 3z" fill="#f5a97f" />
      <circle cx="22" cy="36" r="2.4" fill="#ed8796" opacity=".5" />
      <circle cx="44" cy="36" r="2.4" fill="#ed8796" opacity=".5" />

      {mood === "sleepy" && (
        <>
          <g fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round">
            <path d="M23 31c2 2.2 5 2.2 7 0M36 31c2 2.2 5 2.2 7 0" />
            <path d="M30.5 39c1.4 1.1 3.6 1.1 5 0" />
          </g>
          <g className="mascot-z" fill="none" stroke={PAPER} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 12h5l-5 6h5" />
            <path d="M28 9.5h3l-3 3.6h3" strokeWidth="1.6" />
          </g>
        </>
      )}

      {mood === "awake" && (
        <>
          <Eyes />
          <path d="M29.5 38.5c2 2 5 2 7 0" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}

      {mood === "confused" && (
        <>
          <Eyes />
          <path d="M23.5 25.5l5-1.5M42.5 25.5l-5-1.5" stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <path d="M29 40c1.5-1.5 3-1.5 4 0s2.5 1.5 4 0" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M20.5 13.5a2.8 2.8 0 1 1 3.6 2.7c-.8.3-1.1.8-1.1 1.6" fill="none" stroke={PAPER} strokeWidth="2" strokeLinecap="round" />
          <circle cx="23" cy="20.6" r="1.1" fill={PAPER} />
        </>
      )}
    </svg>
  );
}
