import { z } from "zod";

// JSON Schema helpers for structured outputs: every object is closed and every property required.
type JS = Record<string, unknown>;
const str = (description?: string): JS => ({ type: "string", ...(description ? { description } : {}) });
const int = (description?: string): JS => ({ type: "integer", ...(description ? { description } : {}) });
const arr = (items: JS, description?: string): JS => ({ type: "array", items, ...(description ? { description } : {}) });
const en = (values: string[], description?: string): JS => ({ type: "string", enum: values, ...(description ? { description } : {}) });
const obj = (properties: Record<string, JS>, description?: string): JS => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
  ...(description ? { description } : {}),
});

// ---------- slide explanation ----------

export const slideJsonSchema = obj({
  slide_title: str("Short title for the slide, in the explanation language."),
  importance: en(["core", "supporting", "skippable"]),
  tldr: str("One sentence: the single thing to take away from this slide."),
  explanation: str("Markdown. Use [[p1]] to refer to pointer 1 and [[c1]] to refer to citation 1."),
  pointers: arr(
    obj({
      n: int("1-based pointer number, matching [[pN]] in the explanation."),
      label: str("2-5 word label."),
      note: str("One or two sentences about what to notice in this region."),
      block_ids: arr(str(), "Ids of the text blocks this pointer covers (e.g. b3). Empty when pointing at a figure."),
      box: arr(int(), "Pixel box [x1, y1, x2, y2] on the slide image. Required when block_ids is empty, otherwise may be empty."),
    }),
  ),
  citations: arr(
    obj({
      n: int("1-based citation number, matching [[cN]] in the explanation."),
      excerpt_id: str("Id of the material excerpt, e.g. E2."),
      quote: str("A short verbatim quote (max ~25 words) from that excerpt."),
      note: str("What this passage adds to the slide."),
    }),
  ),
  key_terms: arr(obj({ term: str(), definition: str() })),
  check_yourself: obj({ question: str("Empty if the slide is skippable."), answer: str() }),
});

export const slideSchema = z.object({
  slide_title: z.string(),
  importance: z.enum(["core", "supporting", "skippable"]).catch("supporting"),
  tldr: z.string(),
  explanation: z.string(),
  pointers: z
    .array(
      z.object({
        n: z.number(),
        label: z.string(),
        note: z.string(),
        block_ids: z.array(z.string()).default([]),
        box: z.array(z.number()).default([]),
      }),
    )
    .default([]),
  citations: z.array(z.object({ n: z.number(), excerpt_id: z.string(), quote: z.string(), note: z.string() })).default([]),
  key_terms: z.array(z.object({ term: z.string(), definition: z.string() })).default([]),
  check_yourself: z.object({ question: z.string(), answer: z.string() }).nullable().default(null),
});

// ---------- lecture overview ----------

export const overviewJsonSchema = obj({
  title: str("The lecture's real topic, as a short title."),
  summary: str("Markdown, 120-250 words: what this lecture teaches and why it matters, for someone who skipped it."),
  key_concepts: arr(obj({ term: str(), explanation: str("One or two sentences.") })),
  prerequisites: arr(str(), "Things the student should already know."),
  outline: arr(
    obj({
      page: int("First slide number of this part."),
      title: str(),
      search_terms: arr(str(), "4-8 terms to search the written material for this part, written in the material's language."),
    }),
    "The lecture's parts in order, 3-10 entries.",
  ),
  skippable_pages: arr(int(), "Slides with nothing to learn: title, agenda, admin, 'Questions?', 'Thank you', section dividers with no content."),
  sequences: arr(
    obj({ first_page: int(), last_page: int(), title: str("What the sequence shows, e.g. 'Running Dijkstra step by step'.") }),
    "Runs of 3+ consecutive slides that build one thing step by step (an algorithm run, a pipeline's stages, a derivation, an animation split over slides). Empty if none.",
  ),
  relevant_material: arr(
    obj({ material_id: str(), from_page: int(), to_page: int(), why: str() }),
    "Page ranges of the written material that cover this lecture. Empty if none fits.",
  ),
});

export const overviewSchema = z.object({
  title: z.string(),
  summary: z.string(),
  key_concepts: z.array(z.object({ term: z.string(), explanation: z.string() })).default([]),
  prerequisites: z.array(z.string()).default([]),
  outline: z.array(z.object({ page: z.number(), title: z.string(), search_terms: z.array(z.string()).default([]) })).default([]),
  skippable_pages: z.array(z.number()).default([]),
  sequences: z.array(z.object({ first_page: z.number(), last_page: z.number(), title: z.string() })).default([]),
  relevant_material: z
    .array(z.object({ material_id: z.string(), from_page: z.number(), to_page: z.number(), why: z.string() }))
    .default([]),
});

// ---------- Google Drive import plan ----------

export const drivePlanJsonSchema = obj({
  course_name: str(),
  sections: arr(obj({ title: str(), kind: en(["lecture", "tutorial", "week", "topic", "other"]) }), "In teaching order."),
  items: arr(
    obj({
      file_id: str(),
      section_index: int("0-based index into sections, or -1 for course-wide material such as the course book or syllabus."),
      role: en(["slides", "reading", "homework", "exam", "other", "skip"]),
    }),
  ),
  notes: str("One or two sentences on how you organised things and anything the student should double-check."),
});

export const drivePlanSchema = z.object({
  course_name: z.string(),
  sections: z.array(z.object({ title: z.string(), kind: z.enum(["lecture", "tutorial", "week", "topic", "other"]).catch("other") })),
  items: z.array(
    z.object({
      file_id: z.string(),
      section_index: z.number(),
      role: z.enum(["slides", "reading", "homework", "exam", "other", "skip"]).catch("other"),
    }),
  ),
  notes: z.string().default(""),
});

/** Placing new Drive files into a course that already has sections. */
export const driveAddJsonSchema = obj({
  new_sections: arr(obj({ title: str(), kind: en(["lecture", "tutorial", "week", "topic", "other"]) }), "Only if a new file starts a unit the course doesn't have yet; otherwise empty."),
  items: arr(
    obj({
      file_id: str(),
      section_index: int("0-based: the existing sections first, then new_sections continue the numbering. -1 for course-wide material."),
      role: en(["slides", "reading", "homework", "exam", "other", "skip"]),
    }),
  ),
  notes: str("One sentence on where the new files went and anything to double-check. Refer to files by name, never by id."),
});

export const driveAddSchema = z.object({
  new_sections: z.array(z.object({ title: z.string(), kind: z.enum(["lecture", "tutorial", "week", "topic", "other"]).catch("other") })).default([]),
  items: z.array(
    z.object({
      file_id: z.string(),
      section_index: z.number(),
      role: z.enum(["slides", "reading", "homework", "exam", "other", "skip"]).catch("other"),
    }),
  ),
  notes: z.string().default(""),
});

// ---------- translating a saved explanation ----------

export const translateJsonSchema = obj({
  slide_title: str(),
  tldr: str(),
  explanation: str("The explanation in Markdown, translated; every [[p1]] / [[c1]] marker, LaTeX formula and code span kept as is."),
  pointers: arr(obj({ n: int(), label: str(), note: str() })),
  citation_notes: arr(obj({ n: int(), note: str() })),
  key_terms: arr(obj({ term: str(), definition: str() })),
  check_question: str(),
  check_answer: str(),
});

export const translateSchema = z.object({
  slide_title: z.string(),
  tldr: z.string(),
  explanation: z.string(),
  pointers: z.array(z.object({ n: z.number(), label: z.string(), note: z.string() })).default([]),
  citation_notes: z.array(z.object({ n: z.number(), note: z.string() })).default([]),
  key_terms: z.array(z.object({ term: z.string(), definition: z.string() })).default([]),
  check_question: z.string().default(""),
  check_answer: z.string().default(""),
});
