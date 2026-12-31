// The list of blocks. See define.ts for how to add one.
import { z } from "zod";
import { jsonSchema } from "./define.ts";
import { textBlock } from "./text.ts";
import { derivation } from "./derivation.ts";
import { calculation } from "./calculation.ts";
import { plot } from "./plot.ts";
import { marked } from "./marked.ts";
import { mention } from "./mention.ts";
import { table } from "./table.ts";
import { trace } from "./trace.ts";
import { tree } from "./tree.ts";

export const BLOCKS = [textBlock, derivation, calculation, plot, marked, mention, table, trace, tree] as const;

type Def = (typeof BLOCKS)[number];
export type BlockType = Def["type"];
/** One block's data, tagged with its type. */
export type Block = { [D in Def as D["type"]]: { type: D["type"] } & z.infer<D["data"]> }[BlockType];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

export const BLOCK_TYPES = BLOCKS.map((b) => b.type) as BlockType[];
const chosen = (types: readonly string[]) => BLOCKS.filter((b) => types.includes(b.type));

/** The format of a list of blocks, for the AI. */
export function blocksJsonSchema(types: readonly string[] = BLOCK_TYPES): Record<string, unknown> {
  return { type: "array", items: { anyOf: chosen(types).map((b) => jsonSchema(z.object({ type: z.literal(b.type), ...b.data.shape }))) } };
}

/** When to use each block, for the AI. */
export const blocksGuide = (types: readonly string[] = BLOCK_TYPES): string => chosen(types).map((b) => `- ${b.type}: ${b.when}`).join("\n");

/** Check blocks from the AI: broken and unknown ones are left out. */
export function toBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return [];
  const out: Block[] = [];
  for (const r of raw as { type?: unknown }[]) {
    const def = BLOCKS.find((b) => b.type === r?.type);
    const parsed = def?.data.safeParse(r);
    if (!def || !parsed?.success) continue;
    const data = (def.clean as (d: unknown) => object | null)(parsed.data);
    if (data) out.push({ type: def.type, ...data } as Block);
  }
  // Words alone aren't worth a block: the answer already says it.
  return out.every((b) => b.type === "text") ? [] : out;
}

export const sampleBlocks = (): Block[] => toBlocks(BLOCKS.map((b) => ({ type: b.type, ...b.sample })));

const NOT_WORDS = new Set(["type", "id", "parent", "formula"]);
/** Every word in some blocks, for search. */
export function blocksText(blocks: Block[] | undefined): string {
  const words: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") words.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!NOT_WORDS.has(k)) walk(x);
  };
  walk(blocks ?? []);
  return words.filter(Boolean).join("\n");
}
