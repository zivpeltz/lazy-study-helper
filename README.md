# Lazy Study Helper

Catch up on a course from its slides alone. Open a lecture and read it slide by slide while an AI tutor explains each one next to it.

![The reader: a slide with numbered pointers, and its explanation beside it](docs/screenshots/reader.jpg)

What it does:

- **Plain-language explanation** of every slide, with a TL;DR and a "safe to skip" flag for title, agenda and admin slides.
- **Numbered pointers drawn on the slide** that link to the parts of the explanation that discuss them.
- **Citations from your own material.** Add the course book or summaries and explanations quote them with page numbers. Click a citation to open that page with the passage highlighted.
- **Lecture overview**: what the lecture covers, its key concepts, its parts, and which book pages go with it.
- **Ask**: follow-up questions about any slide, answered with streaming.
- **Google Drive import**: paste a public course folder link. The AI sorts lectures, readings and homework into sections, you review the plan, and it imports everything.
- **Course dictionary**: key terms from every explanation are collected per course (Hebrew and English names merged). Hover a dotted term in any explanation to see its meaning and where it was taught.
- **Right-to-left aware**: Hebrew (or Arabic) explanations with English terms, code and math lay out correctly.
- **Everything is saved locally.** Each slide is explained once and kept, so you never pay twice.

**Bring your own AI.** It works with a Claude subscription (through Claude Code), or an API key from Anthropic, OpenAI or Google Gemini, or any OpenAI-compatible server: OpenRouter, Groq, DeepSeek, Mistral, or a local model in Ollama or LM Studio. Without one you can still upload and read slides, but you won't get explanations.

## Screenshots

| | |
|---|---|
| ![Hovering a dictionary term inside an explanation](docs/screenshots/dictionary-hover.jpg) | ![The lecture overview tab](docs/screenshots/lecture-overview.jpg) |
| **Dictionary hover cards**: a dotted term shows its meaning and the slides that teach it. | **Lecture overview**: what the lecture covers, its parts, and the matching book pages. |
| ![Asking a follow-up question about a slide](docs/screenshots/ask.jpg) | ![The course dictionary page](docs/screenshots/dictionary.jpg) |
| **Ask**: follow-up questions about the slide you're on. | **Course dictionary**: every key term, searchable and editable. |
| ![A course with its lectures and reading material](docs/screenshots/course.jpg) | ![Choosing an AI provider in settings](docs/screenshots/settings.jpg) |
| **A course**: lectures, readings and progress at a glance. | **Settings**: pick Claude, OpenAI, Gemini, or any OpenAI-compatible server. |

The course in these screenshots is a small sample deck made for the demo.

## Run it

Requirements: Node.js 20+ and, for PowerPoint/Word files, [LibreOffice](https://www.libreoffice.org/) (`sudo dnf install libreoffice`, `sudo apt install libreoffice`, or `brew install --cask libreoffice`). PDFs work without it.

```bash
npm install
npm start            # builds the UI, starts the app, opens http://localhost:4317
```

Then open **Settings → AI provider** and connect one (see [AI providers](#ai-providers)).

To develop with hot reload, run `npm run dev` and open http://localhost:5317.

To try the app without real course files, generate a sample deck and textbook chapter:

```bash
npx tsx scripts/make-sample.ts ./sample
```

## Where your data lives

Everything goes in `~/.lazy-study-helper/` (override with `LSH_DATA_DIR`). That includes courses, your files converted to PDF, rendered slide images, and the AI explanations, overviews and chats as JSON. API keys are stored in `settings.json` with owner-only permissions and are only sent to the provider they belong to. The server listens on `127.0.0.1` only.

| Env var | Default | Meaning |
|---|---|---|
| `LSH_DATA_DIR` | `~/.lazy-study-helper` | Library location |
| `LSH_PORT` | `4317` | Server port |
| `LSH_SOFFICE` | auto-detected | Path to LibreOffice's `soffice` |
| `ANTHROPIC_API_KEY` | none | Used if no Anthropic key is saved in Settings |
| `OPENAI_API_KEY` | none | Used if no OpenAI key is saved in Settings |
| `GEMINI_API_KEY` | none | Used if no Gemini key is saved in Settings |
| `LSH_OPENAI_BASE_URL` | none | Default address for "Other / local" (e.g. `http://localhost:11434/v1`) |
| `LSH_CLAUDE` | auto-detected | Path to the `claude` command (subscription mode) |
| `LSH_MOCK_AI` | off | `1` = fake AI responses, for UI development only |

## AI providers

Pick one in **Settings → AI provider**. Each provider keeps its own key and model.

| Provider | What you need | Notes |
|---|---|---|
| **Claude subscription** | [Claude Code](https://claude.com/claude-code) installed and signed in with a Pro/Max plan | Runs `claude -p` on your computer with its tools turned off. Counts toward your plan's usage limits, no API credits. A usage meter in the top bar shows how much of your limits is used. Sonnet 5.5 is suggested because it lets your limits go further. |
| **Anthropic API** | A key from the [Anthropic Console](https://console.anthropic.com/settings/keys) | Pay per use, separate from a claude.ai subscription. Most precise slide pointers. On Claude Opus 5.5 a slide typically costs a few cents; "Explain all" shows an estimate first. |
| **OpenAI** | A key from the [OpenAI platform](https://platform.openai.com/api-keys) | GPT models with vision. |
| **Google Gemini** | A key from [Google AI Studio](https://aistudio.google.com/apikey) | Has a free tier. |
| **Other / local** | The server's base URL (ending in `/v1`) and a key if it needs one | Any OpenAI-compatible API: OpenRouter, Groq, DeepSeek, Mistral, or local models in [Ollama](https://ollama.com) (`http://localhost:11434/v1`) or LM Studio (`http://localhost:1234/v1`). |

Use a model that can read images, since slides are sent as pictures. Explanations need structured (JSON) answers: the app asks for schema-checked JSON and falls back to plain JSON mode on servers that don't support it, but very small local models may still struggle. Costs are tracked in dollars for the Anthropic API only; for other providers the app shows token counts.

## How it works

See [PLAN.md](PLAN.md) for the design and roadmap. In short:

1. Every file is converted to PDF. pdf.js extracts each page's text **with positions** and groups it into blocks, which become exact anchors for pointers.
2. Reading material is chunked by page and indexed with BM25. The tokenizer handles English stemming and Hebrew prefixes, so no embeddings API is needed.
3. A **lecture overview** call reads the whole deck plus the material's table of contents. It picks the relevant page ranges and writes search terms in the material's language, which bridges e.g. Hebrew slides and an English textbook.
4. Each **slide explanation** gets the slide image, its text blocks, the neighbouring slides, and the best-matching material excerpts. It returns structured JSON: explanation, pointers (text-block ids or pixel boxes), citations, key terms and a self-check question. The image is sent at exactly the size Claude processes it at, so pixel boxes map back without rescaling.

```
server/   Express API, JSON storage, ingestion, retrieval, AI, Drive import, background jobs
web/      React + Vite + Tailwind UI
shared/   Types used by both
```
