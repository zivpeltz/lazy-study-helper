// The app's mascot: a sleepy mauve book with a peach bookmark (Catppuccin Macchiato colours).
// The sleeping one is also the app icon, web/public/logo.svg: keep the two drawings in step.
import { useId } from "react";
import { cx } from "../lib/util";

export type MascotMood = "sleepy" | "awake" | "confused";

const INK = "#24273a";
const PAPER = "#fff";

function Eyes() {
  return (
    <>
      <ellipse cx="28.5" cy="29" rx="2.3" ry="2.8" fill={INK} />
      <ellipse cx="43.5" cy="29" rx="2.3" ry="2.8" fill={INK} />
      <circle cx="29.3" cy="28" r=".9" fill="#fff" />
      <circle cx="44.3" cy="28" r=".9" fill="#fff" />
    </>
  );
}

export function Mascot({ mood = "sleepy", className }: { mood?: MascotMood; className?: string }) {
  // Several mascots can share a page, so each one names its own gradients.
  const uid = useId().replace(/[^\w-]/g, "");
  const id = (name: string) => `${name}-${uid}`;
  const url = (name: string) => `url(#${id(name)})`;
  return (
    <svg viewBox="0 0 64 64" className={cx("mascot", className)} aria-hidden="true">
      <defs>
        <linearGradient id={id("cover")} x1="0" y1="0" x2=".55" y2="1">
          <stop offset="0" stopColor="#d9bdfc" />
          <stop offset=".5" stopColor="#c19af3" />
          <stop offset="1" stopColor="#a57fdb" />
        </linearGradient>
        <linearGradient id={id("spine")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7d61a6" />
          <stop offset=".45" stopColor="#a988d4" />
          <stop offset="1" stopColor="#8568b0" />
        </linearGradient>
        <linearGradient id={id("back")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8d70b8" />
          <stop offset="1" stopColor="#664d8c" />
        </linearGradient>
        <linearGradient id={id("pages")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cfc6e4" />
          <stop offset=".4" stopColor="#f4f2fb" />
          <stop offset="1" stopColor="#e3ddf2" />
        </linearGradient>
        <linearGradient id={id("ribbon")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e88f66" />
          <stop offset=".25" stopColor="#f8b48d" />
          <stop offset="1" stopColor="#f29b6d" />
        </linearGradient>
        <radialGradient id={id("blush")}>
          <stop offset="0" stopColor="#ed8796" stopOpacity=".75" />
          <stop offset=".55" stopColor="#ed8796" stopOpacity=".5" />
          <stop offset="1" stopColor="#ed8796" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("ground")}>
          <stop offset="0" stopColor="#000" stopOpacity=".38" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="32" cy="58.5" rx="26" ry="3.5" fill={url("ground")} />
      <rect x="9" y="7" width="46" height="51" rx="5" fill={url("back")} />
      <path d="M13 46h40v7a2.5 2.5 0 0 1-2.5 2.5H13z" fill={url("pages")} />
      <path d="M15 51.2h37.8M15 53.3h37.3" stroke="#b9aed3" strokeWidth=".45" />
      <path d="M14 4h36a5 5 0 0 1 5 5v35a5 5 0 0 1-5 5H14z" fill={url("cover")} />
      <path d="M17 4.5h33A4.5 4.5 0 0 1 54.5 9v35" fill="none" stroke="#fff" strokeOpacity=".4" strokeWidth=".8" strokeLinecap="round" />
      <path d="M14 4h2.5v45H14a5 5 0 0 0-5 5V9a5 5 0 0 1 5-5z" fill={url("spine")} />
      <path d="M17.2 4v45" stroke="#6f5499" strokeOpacity=".5" strokeWidth=".9" />
      <path d="M18.1 4.8v44" stroke="#fff" strokeOpacity=".28" strokeWidth=".6" />
      <path d="M42 4h8v15.5l-4-3.2-4 3.2z" transform="translate(.7 .9)" fill="#4a3570" opacity=".28" />
      <path d="M42 4h8v14.8a.5.5 0 0 1-.8.4L46 16.5l-3.2 2.7a.5.5 0 0 1-.8-.4z" fill={url("ribbon")} />
      <path d="M43.2 4.5v12.6M48.8 4.5v12.6" stroke="#fff" strokeOpacity=".4" strokeWidth=".4" strokeDasharray="1.1 .7" />
      <circle cx="24" cy="34.8" r="3.6" fill={url("blush")} />
      <circle cx="48" cy="34.8" r="3.6" fill={url("blush")} />

      {mood === "sleepy" && (
        <>
          <g fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round">
            <path d="M25 28.5c1.8 2.5 5.2 2.5 7 0M40 28.5c1.8 2.5 5.2 2.5 7 0" />
            <path d="M33.5 36c1.3 1.5 3.7 1.5 5 0" />
          </g>
          <g className="mascot-z" fill="none" stroke={PAPER} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22.5 12.5h5.5l-5.5 6.5h5.5" />
            <path d="M32 8.8h3.4L32 12.9h3.4" strokeWidth="1.6" />
          </g>
        </>
      )}

      {mood === "awake" && (
        <>
          <Eyes />
          <path d="M32.5 35.5c2 2.2 5 2.2 7 0" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}

      {mood === "confused" && (
        <>
          <Eyes />
          <path d="M25.5 23.5l5-1.5M46.5 23.5l-5-1.5" stroke={INK} strokeWidth="2" strokeLinecap="round" />
          <path d="M32 37c1.5-1.5 3-1.5 4 0s2.5 1.5 4 0" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M22.5 11a2.8 2.8 0 1 1 3.6 2.7c-.8.3-1.1.8-1.1 1.6" fill="none" stroke={PAPER} strokeWidth="2" strokeLinecap="round" />
          <circle cx="25" cy="18.2" r="1.1" fill={PAPER} />
        </>
      )}
    </svg>
  );
}
