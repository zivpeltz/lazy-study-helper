// Small BM25 index with tokenization that copes with English and Hebrew course material.

const EN_STOP = new Set(
  "a an the and or of to in on for with by from at as is are was were be been being this that these those it its into than then there their they we you your our not no but if so such can may will would should could also which what when where who how why do does did have has had more most other some any each per via about over under between both all".split(
    " ",
  ),
);
const HE_STOP = new Set("של את על עם זה זו זאת הוא היא הם הן אם או גם כי לא יש אין כל מה אנו אנחנו אני אתה כמו רק עוד בין לפי אחר אחרי לכן כך כאשר אשר".split(" "));
const HE_PREFIXES = ["וה", "שה", "וב", "ול", "ומ", "וש", "וכ", "כש", "מה", "לה", "בה", "ו", "ה", "ב", "ל", "מ", "ש", "כ"];
const SOFIT: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };

function stemEn(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith("'s")) w = w.slice(0, -2);
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("sses")) return w.slice(0, -2);
  if (w.endsWith("ing") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("ed") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("es") && w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  return w;
}

export function tokenize(text: string): string[] {
  const out: string[] = [];
  const norm = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, ""); // Hebrew niqqud / cantillation
  for (const raw of norm.match(/[\p{L}\p{N}]+(?:'[\p{L}]+)?/gu) ?? []) {
    if (/^[א-ת]+$/.test(raw)) {
      const w = raw.replace(/[ךםןףץ]/g, (c) => SOFIT[c]);
      if (w.length < 2 || HE_STOP.has(raw)) continue;
      out.push(w);
      for (const p of HE_PREFIXES) {
        if (w.startsWith(p) && w.length - p.length >= 3) {
          out.push(w.slice(p.length));
          break;
        }
      }
    } else {
      if (raw.length < 2 && !/\d/.test(raw)) continue;
      if (EN_STOP.has(raw)) continue;
      out.push(stemEn(raw));
    }
  }
  return out;
}

export class BM25<T> {
  private docs: { item: T; tf: Map<string, number>; len: number }[] = [];
  private df = new Map<string, number>();
  private avgLen = 0;
  private totalLen = 0;
  constructor(
    private k1 = 1.4,
    private b = 0.75,
  ) {}

  add(item: T, text: string): void {
    const tokens = tokenize(text);
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.docs.push({ item, tf, len: tokens.length });
    this.totalLen += tokens.length;
    this.avgLen = this.totalLen / this.docs.length;
  }

  get size(): number {
    return this.docs.length;
  }

  search(query: string, scoreBoost?: (item: T) => number): { item: T; score: number }[] {
    const qTokens = [...new Set(tokenize(query))];
    if (!qTokens.length || !this.docs.length) return [];
    const N = this.docs.length;
    const results: { item: T; score: number }[] = [];
    for (const d of this.docs) {
      let score = 0;
      for (const q of qTokens) {
        const f = d.tf.get(q);
        if (!f) continue;
        const df = this.df.get(q) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        score += (idf * (f * (this.k1 + 1))) / (f + this.k1 * (1 - this.b + (this.b * d.len) / (this.avgLen || 1)));
      }
      if (score > 0) results.push({ item: d.item, score: score * (scoreBoost?.(d.item) ?? 1) });
    }
    return results.sort((a, b) => b.score - a.score);
  }
}
