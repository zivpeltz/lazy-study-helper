# Lazy Study Helper — Plan

Catch up on a course using only its presentations, with AI explanations next to every slide,
grounded in the course's written material (book, summaries) when it exists.

## Product

| Area | What it does |
|---|---|
| **Library** | Courses as cards with progress. Create a course or import one from a Google Drive link. |
| **Course** | Sections (lectures/weeks/topics), each holding slide decks, reading material, homework. Course-wide material (the course book) sits above the sections. |
| **New section** | Name it, drop in slides and optional written material (book chapters, summaries). |
| **Reader** | Slide in the middle, thumbnails on the left, AI panel on the right. Numbered pointers are drawn on the slide and linked to the explanation; citations open the exact page of the book. Keyboard navigation. |
| **Lecture overview** | One page per deck: what it covers, key concepts, prerequisites, which book pages go with it. |
| **Ask** | Follow-up questions about the current slide, streamed, saved per slide. |
| **Google Drive import** | Paste a public folder link → the app walks the folder tree → AI proposes sections and file roles (slides / reading / homework / exam / skip) → you review and edit → import. |
| **BYOK** | Uses the user's own Anthropic API key. No key, no explanations. |

## How the AI part works ("be smart about it")

1. **Ingest.** Every file becomes a PDF (PPTX/DOCX/ODP via LibreOffice, or presentations via PowerPoint on Windows, Google Slides/Docs exported as PDF).
   For each page we extract text *with positions* (pdf.js) and group it into blocks: these become
   precise anchors for pointers.
2. **Material index.** Reading material is chunked by page (~250 words), labeled with the chapter from the
   PDF outline, and indexed with BM25 (handles English stemming and Hebrew prefixes, no embeddings API needed).
3. **Lecture overview first.** Before explaining slides, one call reads the whole deck's text plus the
   material's table of contents and produces: summary, key concepts, *which material page ranges are
   relevant*, and search terms in the material's own language (this bridges Hebrew slides ↔ English book).
4. **Per-slide explanation.** The slide image (rendered at the exact size Claude processes, so pixel
   coordinates map back exactly) + its text blocks + neighbor slides + the top material chunks
   (BM25, boosted by the overview's page ranges and section-specific material) → structured JSON:
   TL;DR, markdown explanation with inline pointer/citation markers, pointers (text-block ids or pixel boxes),
   citations (chunk ids → page numbers), key terms, a "check yourself" question, and an importance flag
   (core / supporting / skippable) so a lazy student knows what to skip.
5. **Cache everything locally.** Explanations, overviews and chats are JSON files on disk. Nothing is
   generated twice unless you ask to regenerate. Prompt caching covers the shared per-deck prefix.

## Architecture

```
server/   Node + Express (tsx), JSON-file storage in ~/.lazy-study-helper (LSH_DATA_DIR to override)
  ai/         Anthropic client, prompts, schemas, explain/overview/chat/drive-plan
  ingest/     conversion, pdf.js text+render, chunking
  retrieval/  BM25 index + retrieval
  drive/      public-folder listing + download
  store/      courses, docs, settings, progress
  jobs.ts     background jobs (processing, Drive import, explain-all) with progress
shared/   types used by both sides
web/      React + Vite + Tailwind; TanStack Query for data
```

`features` are kept separate (one route file + one page per feature) so new ones slot in.

## Roadmap (room to grow)

- [x] v0.1: courses, sections, upload, reader with pointers + citations, overviews, chat, Drive import, BYOK settings
- [x] Homework summaries: what each exercise was, what it taught, and its answers in short, in a layout that suits the exercise (`server/ai/homework.ts`, `web/src/components/homework/`)
- [x] Answers in blocks (derivation, calculation, plot, table, trace, tree, marked answer, must-mention): one file each in `shared/blocks/`, drawn in `web/src/components/blocks/`; `shared/blocks/define.ts` says how to add one
- [x] Exam practice, untimed: board, help that opens a step at a time, marking and another go (`server/ai/exam.ts`, `web/src/pages/Exam.tsx`)
- [ ] More blocks: live formula, matrix steps, geometry, probability tree, proof skeleton, state machine, timeline
- [ ] More exam practice: timed runs, drills by topic, mixed mocks, answers by photo
- [ ] Exam prep: practice questions per section from "check yourself" items, spaced repetition
- [ ] Course-wide search across slides and material
- [ ] Glossary of key terms per course (already collected per slide)
- [x] More AI providers behind the same interface (Claude subscription, OpenAI, Gemini, OpenAI-compatible and local servers)
- [ ] Desktop packaging (Electron/Tauri) — the server already runs standalone
- [ ] Batch API for "explain whole course" at 50% cost
