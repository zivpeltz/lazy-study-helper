// Formulas in x for the plot block: "2*x^2 - sin(x)/3". A small parser of its own, so nothing the
// AI writes is ever run as code.
const FUNCTIONS: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, log: Math.log10, log2: Math.log2, sqrt: Math.sqrt, abs: Math.abs,
  floor: Math.floor, ceil: Math.ceil, tanh: Math.tanh, sigmoid: (x) => 1 / (1 + Math.exp(-x)), relu: (x) => Math.max(0, x),
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

type Fn = (x: number) => number;

/** The formula as a function of x, or null when it can't be read. */
export function parseExpr(source: string): Fn | null {
  const tokens = source.replace(/\*\*/g, "^").match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+\d*|[-+*/^()]|\S/gi) ?? [];
  let i = 0;
  const take = (t: string) => tokens[i] === t && Boolean(++i);

  const sum = (): Fn => {
    let left = product();
    for (;;) {
      const l = left;
      if (take("+")) { const r = product(); left = (x) => l(x) + r(x); }
      else if (take("-")) { const r = product(); left = (x) => l(x) - r(x); }
      else return left;
    }
  };
  const product = (): Fn => {
    let left = signed();
    for (;;) {
      const l = left;
      if (take("*")) { const r = signed(); left = (x) => l(x) * r(x); }
      else if (take("/")) { const r = signed(); left = (x) => l(x) / r(x); }
      // "2x", "3(x+1)": a missing times sign.
      else if (tokens[i] === "(" || /^[a-z]/i.test(tokens[i] ?? "")) { const r = power(); left = (x) => l(x) * r(x); }
      else return left;
    }
  };
  const signed = (): Fn => {
    if (take("-")) { const f = signed(); return (x) => -f(x); }
    if (take("+")) return signed();
    return power();
  };
  const power = (): Fn => {
    const base = atom();
    if (!take("^")) return base;
    const p = signed();
    return (x) => base(x) ** p(x);
  };
  const atom = (): Fn => {
    const t = tokens[i++];
    if (t === undefined) throw new Error("ends early");
    if (t === "(") {
      const f = sum();
      if (!take(")")) throw new Error("missing )");
      return f;
    }
    if (/^[\d.]/.test(t)) { const n = Number(t); return () => n; }
    const name = t.toLowerCase();
    if (name === "x") return (x) => x;
    if (Object.hasOwn(CONSTANTS, name)) return () => CONSTANTS[name];
    if (Object.hasOwn(FUNCTIONS, name) && take("(")) {
      const f = sum();
      if (!take(")")) throw new Error("missing )");
      return (x) => FUNCTIONS[name](f(x));
    }
    throw new Error(`unknown: ${t}`);
  };

  try {
    const f = sum();
    return i === tokens.length ? f : null;
  } catch {
    return null;
  }
}
