// Development-only fake model (LSH_MOCK_AI=1): returns well-formed answers so the UI can be
// exercised without an API key or spending credits. Never used otherwise.
import type Anthropic from "@anthropic-ai/sdk";
import { mockHomework } from "./mockHomework.ts";
import { mockExam, mockMarks } from "./mockExam.ts";

export const MOCK = process.env.LSH_MOCK_AI === "1";

function lastText(params: { messages: Anthropic.Beta.BetaMessageParam[] }): string {
  const m = params.messages[params.messages.length - 1];
  if (typeof m.content === "string") return m.content;
  return (m.content ?? []).map((b) => (b.type === "text" ? b.text : "")).join("\n");
}

export async function mockJson(jsonSchema: Record<string, unknown>, params: { messages: Anthropic.Beta.BetaMessageParam[] }): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 900 + Math.random() * 900));
  const props = (jsonSchema.properties ?? {}) as Record<string, unknown>;
  const text = lastText(params);
  if ("slide_title" in props) {
    const blocks = [...text.matchAll(/^(b\d+) \((\d+),(\d+)\)-\((\d+),(\d+)\): (.*)$/gm)].map((m) => ({ id: m[1], text: m[6] }));
    const hasExcerpt = /<excerpt id="E1"/.test(text);
    const n = Number(/Explain slide (\d+)/.exec(text)?.[1] ?? 1);
    const title = blocks[0]?.text ?? `Slide ${n}`;
    const ptrs = blocks.slice(1, 4);
    if (ptrs.length === 0) {
      return {
        slide_title: title,
        importance: "skippable",
        tldr: "A transition slide: nothing new to learn here.",
        explanation: "This slide just frames what comes next. Move on.",
        pointers: [],
        citations: [],
        key_terms: [],
        check_yourself: { question: "", answer: "" },
      };
    }
    return {
      slide_title: title,
      importance: n % 3 === 0 ? "supporting" : "core",
      tldr: `**${title}**: the key idea is how each line builds on the previous slide.`,
      explanation: [
        `Start with ${ptrs[0] ? "[[p1]]" : "the title"}: it sets up the notation. In symbols, an update looks like $w_{t+1} = w_t - \\eta \\nabla L(w_t)$.`,
        ptrs[1] ? `Then [[p2]] tells you *why* this matters: small steps downhill reduce the loss.${hasExcerpt ? " The book makes the same point [[c1]]." : ""}` : "",
        ptrs[2] ? `Finally [[p3]] is the practical takeaway.` : "",
        "",
        "- Intuition first, details second",
        "- Watch the sign: we move *against* the gradient",
        "",
        "$$\\eta \\text{ too large} \\Rightarrow \\text{overshoot}$$",
      ]
        .filter((l) => l !== undefined)
        .join("\n"),
      pointers: ptrs.map((b, i) => ({ n: i + 1, label: b.text.slice(0, 24), note: `Notice what "${b.text.slice(0, 40)}" says.`, block_ids: [b.id], box: [] })),
      citations: hasExcerpt ? [{ n: 1, excerpt_id: "E1", quote: "Gradient descent takes a small step in the opposite direction", note: "Same rule, with more detail." }] : [],
      key_terms: [
        { term: "Learning rate ($\\eta$)", definition: "How big each step is." },
        { term: "Gradient", definition: "Direction of steepest increase of the loss." },
      ],
      check_yourself: { question: "What happens if the learning rate is far too large?", answer: "The steps overshoot the minimum and the loss can oscillate or diverge." },
    };
  }
  if ("minutes" in props || ("items" in props && /<exam /.test(text))) return mockExam(props, text);
  if ("marks" in props) return mockMarks(text);
  if ("items" in props || "plan" in props) {
    if (!("course_name" in props) && /<homework /.test(text)) return mockHomework(props, text);
  }
  if ("new_units" in props) {
    const ids = [...text.matchAll(/<lecture doc_id="([^"]+)"[^>]*file="([^"]*)"/g)].map((m) => ({ id: m[1], file: m[2] }));
    return {
      overview: "So far the course builds from **graph traversal** to **shortest paths**: each lecture reuses the previous one's ideas.",
      new_units: ids.map((l, i) => ({ doc_id: l.id, title: `About ${l.file}`, gist: `What ${l.file} adds to the course.`, builds_on: i ? [ids[i - 1].id] : [] })),
      themes: [{ name: "Graphs", description: "Every lecture works on graphs.", doc_ids: ids.map((l) => l.id) }],
    };
  }
  if ("summary" in props && "outline" in props) {
    const mat = /<material id="([^"]+)"/.exec(text)?.[1];
    return {
      title: "Gradient descent and how to tune it",
      summary: "This lecture introduces **gradient descent**, the workhorse optimizer of ML.\n\nYou'll see the update rule, why the learning rate matters, and the stochastic variant used in practice.",
      key_concepts: [
        { term: "Loss function", explanation: "Measures how wrong the model is." },
        { term: "Update rule", explanation: "$w \\leftarrow w - \\eta \\nabla L(w)$" },
        { term: "SGD", explanation: "Gradient estimated from a mini-batch." },
      ],
      prerequisites: ["Derivatives and partial derivatives", "Linear regression"],
      outline: [
        { page: 1, title: "Intro", search_terms: ["optimization"] },
        { page: 2, title: "Recap: loss", search_terms: ["loss function", "minimize"] },
        { page: 3, title: "The update rule", search_terms: ["gradient descent", "learning rate", "step"] },
        { page: 6, title: "Stochastic GD", search_terms: ["stochastic", "mini-batch"] },
      ],
      core_pages: [3, 4],
      relevant_material: mat ? [{ material_id: mat, from_page: 1, to_page: 3, why: "Chapter 4 covers exactly this lecture." }] : [],
    };
  }
  if ("course_name" in props) {
    const ids = [...text.matchAll(/^([A-Za-z0-9_-]{10,}) \| (.*?) \| (.*)$/gm)];
    const folders = [...new Set(ids.map((m) => (m[2].includes("/") ? m[2].slice(0, m[2].lastIndexOf("/")) : "")).filter(Boolean))];
    return {
      course_name: /Root folder: "([^"]+)"/.exec(text)?.[1] ?? "Imported course",
      sections: (folders.length ? folders : ["Lectures"]).map((f) => ({ title: f.split("/").pop(), kind: "lecture" })),
      items: ids.map((m) => {
        const folder = m[2].includes("/") ? m[2].slice(0, m[2].lastIndexOf("/")) : "";
        return { file_id: m[1], section_index: folders.length ? folders.indexOf(folder) : 0, role: /hw|homework/i.test(m[2]) ? "homework" : "slides" };
      }),
      notes: "Mock plan: one section per folder.",
    };
  }
  if ("terms" in props) {
    // Dictionary entries to translate: "Translate into X:\n\n[...]".
    const target = /Translate into ([^:]+):/.exec(text)?.[1] ?? "English";
    const entries = JSON.parse(text.slice(text.indexOf("["))) as { id: string; term: string; definition: string }[];
    return { terms: entries.map((e) => ({ id: e.id, term: `Mock ${target} term ${e.id}`, definition: `Mock definition in ${target}.` })) };
  }
  throw new Error("mock: unknown schema");
}

export async function mockStream(onText: (d: string) => void): Promise<string> {
  const answer =
    "Great question. Think of the loss as a **hilly landscape** and $w$ as your position.\n\n1. The gradient points uphill.\n2. So we step the *other* way: $w \\leftarrow w - \\eta g$.\n\nA tiny example: if $L(w) = w^2$ then $g = 2w$, and with $\\eta = 0.1$ from $w=1$ we go to $0.8$, then $0.64$, … towards 0.";
  for (const part of answer.match(/.{1,12}/gs) ?? []) {
    onText(part);
    await new Promise((r) => setTimeout(r, 25));
  }
  return answer;
}
