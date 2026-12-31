// A block is one way to show (part of) an answer: a derivation, a plot, a tree. Each is defined
// in its own file here and drawn by a view in web/src/components/blocks/. To add one: write both,
// then list them in shared/blocks/index.ts and web/src/components/blocks/index.tsx. The AI's
// instructions, its answer format, validation, search, the fake AI and the tests follow from that.
import { z } from "zod";

export interface BlockDef<T extends string, S extends z.ZodObject> {
  type: T;
  subject: "any" | "maths" | "text" | "code";
  /** For the AI: when to use it. */
  when: string;
  /** The data. Give every field a default: models leave things out. */
  data: S;
  /** Repair what can be repaired; null when there's nothing worth showing. */
  clean: (d: z.infer<S>) => z.infer<S> | null;
  sample: z.input<S>;
}

export const defineBlock = <T extends string, S extends z.ZodObject>(def: BlockDef<T, S>) => def;

export const text = z.string().default("");
export const flag = z.boolean().default(false);
export const list = <T extends z.ZodType>(item: T) => z.array(item).default([]);

/** What structured outputs accept: closed objects, everything required, no defaults. */
export function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (!v || typeof v !== "object") return v;
    // Inside "properties" the keys are field names, which may well be called "default".
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => k !== "$schema" && k !== "default")
        .map(([k, x]) => [k, k === "properties" ? Object.fromEntries(Object.entries(x as object).map(([n, y]) => [n, strip(y)])) : strip(x)]),
    );
  };
  return strip(z.toJSONSchema(schema)) as Record<string, unknown>;
}
