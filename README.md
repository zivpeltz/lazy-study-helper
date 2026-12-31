<p align="center"><img src="web/public/logo.svg" width="112" alt="Lazy Study Helper logo"></p>

<h1 align="center">Lazy Study Helper</h1>

Catch up on a course from its slides alone. Open a lecture and read it slide by slide while an AI tutor explains each one next to it.

![The reader: a slide with numbered pointers, and its explanation beside it](docs/screenshots/reader.jpg)

What it does:

- **Plain-language explanation** of every slide, with a TL;DR and a "safe to skip" flag for title, agenda and admin slides.
- **Numbered pointers drawn on the slide** that link to the parts of the explanation that discuss them. Hover one (or tap it) to see what it points at right next to it; you can turn these popups off in Settings.
- **Citations from your own material.** Add the course book or summaries and explanations quote them with page numbers. Click a citation to open that page with the passage highlighted.
- **Lecture overview**: what the lecture covers, its key concepts, its parts, and which book pages go with it.
- **Ask**: one conversation per lecture. Each question goes with the slide you're on, and the tutor knows the whole lecture, so you can ask about this slide or how it connects to the rest. Answers stream in.
- **Homework summaries**: open a homework to see what it was about, what it taught, and each question with its answer in short. The AI picks a layout per exercise (cards, a staircase of steps, a proof chain, a blueprint for code, and more), uses the solution file when there is one, and marks the answers it worked out itself. A recall mode hides the answers.
- **Answers drawn the way they work**: a derivation you can uncover line by line, a calculation with its numbers, a plot, a comparison table, an algorithm trace you step through, a tree, or a model answer with the phrases that earn points marked.
- **Exam practice**: add a past exam and practise it at your own pace, with no clock. What a question is about, hints, the slides behind it and the answer all stay hidden until you ask, one at a time. Mark yourself against a marking guide or let the AI estimate it, then see what's weak and try those again.
- **Google Drive import**: paste a public course folder link. The AI sorts lectures, readings and homework into sections, you review the plan, and it imports everything.
- **Course dictionary**: key terms from every explanation are collected per course (Hebrew and English names merged). Hover a dotted term in any explanation to see its meaning and where it was taught. Terms are written in the language of your explanations, and terms left in another language can be translated in one click.
- **Your courses, organised your way**: rename, reorder and delete lectures and files, and change what kind of section each one is.
- **Works on touchscreens and small windows**: swipe between slides, tap pointers and terms, and in a narrow window the slide sits above its explanation with the slide list in a drawer.
- **Right-to-left aware**: Hebrew (or Arabic) explanations with English terms, code and math lay out correctly.
- **Everything is saved locally.** Each slide is explained once and kept, so you never pay twice.

**Bring your own AI.** It works with a Claude subscription (through Claude Code), or an API key from Anthropic, OpenAI or Google Gemini, or any OpenAI-compatible server: OpenRouter, Groq, DeepSeek, Mistral, or a local model in Ollama or LM Studio. Without one you can still upload and read slides, but you won't get explanations.

## Screenshots

| | |
|---|---|
| ![Hovering a dictionary term inside an explanation](docs/screenshots/dictionary-hover.jpg) | ![The lecture overview tab](docs/screenshots/lecture-overview.jpg) |
| **Dictionary hover cards**: a dotted term shows its meaning and the slides that teach it. | **Lecture overview**: what the lecture covers, its parts, and the matching book pages. |
| ![Asking a follow-up question about a slide](docs/screenshots/ask.jpg) | ![The course dictionary page](docs/screenshots/dictionary.jpg) |
| **Ask**: questions about the lecture, from the slide you're on. | **Course dictionary**: every key term, searchable and editable. |
| ![A course with its lectures and reading material](docs/screenshots/course.jpg) | ![Choosing an AI provider in settings](docs/screenshots/settings.jpg) |
| **A course**: lectures, readings and progress at a glance. | **Settings**: pick Claude, OpenAI, Gemini, or any OpenAI-compatible server. |

The course in these screenshots is a small sample deck made for the demo.

## Install

Download the installer for your computer from the [latest release](https://github.com/zivpeltz/lazy-study-helper/releases/latest), follow the steps for your system below, then open **Settings → AI provider** in the app and connect one (see [AI providers](#ai-providers)).

Two optional extras, on any system:

- **[LibreOffice](https://www.libreoffice.org/download/)**, to open PowerPoint and Word files (`.pptx`, `.ppt`, `.docx`, …). PDFs work without it. The app finds LibreOffice in its usual install location. On Windows, if Microsoft PowerPoint is installed, presentations are converted with it and don't need LibreOffice.
- **[Claude Code](https://code.claude.com/docs/en/setup)**, to use your Claude Pro/Max subscription instead of an API key. Install it, run `claude` once in a terminal and sign in. The app finds it on its own.

The installers aren't signed with a paid Apple or Microsoft certificate, so Windows and macOS ask you to confirm the first time you open the app.

### Windows

1. Download `Lazy-Study-Helper-<version>-win-x64.exe` and run it.
2. If Windows shows **"Windows protected your PC"**, click **More info → Run anyway**.
3. Choose where to install it. The installer adds Start menu and desktop shortcuts.
4. Open **Lazy Study Helper** from the Start menu.

To uninstall, go to **Settings → Apps → Installed apps → Lazy Study Helper → Uninstall**. Your library in `%USERPROFILE%\.lazy-study-helper` is kept.

### macOS

1. Pick the right file. Click the Apple menu → **About This Mac**: if the chip is **Apple M1** or later, download `…-mac-arm64.dmg`; if it's **Intel**, download `…-mac-x64.dmg`.
2. Open the `.dmg` and drag **Lazy Study Helper** into **Applications**.
3. Open it once. macOS will say it can't check the app for malware. Click **Done**, then open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to "Lazy Study Helper was blocked". (On macOS 14 and older you can instead Control-click the app in Applications and choose **Open**.)
4. If macOS says the app **"is damaged and can't be opened"**, that's the download quarantine flag. Run this in Terminal and open it again:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Lazy Study Helper.app"
   ```

LibreOffice on a Mac: `brew install --cask libreoffice`, or the download from libreoffice.org. To uninstall, drag the app from Applications to the Trash. Your library in `~/.lazy-study-helper` is kept.

### Linux

Pick one:

- **AppImage** (any distro, no install): download `…-linux-x86_64.AppImage`, then
  ```bash
  chmod +x Lazy-Study-Helper-*.AppImage
  ./Lazy-Study-Helper-*.AppImage
  ```
  If it complains about FUSE, run it with `--appimage-extract-and-run`, or install FUSE (`sudo apt install libfuse2` on Ubuntu/Debian).
- **Debian, Ubuntu, Mint**: `sudo apt install ./Lazy-Study-Helper-*-linux-amd64.deb`
- **Fedora, openSUSE**: `sudo dnf install ./Lazy-Study-Helper-*-linux-x86_64.rpm` (or `sudo zypper install …`)

The `.deb` and `.rpm` add **Lazy Study Helper** to your app menu. LibreOffice comes from your package manager: `sudo apt install libreoffice` or `sudo dnf install libreoffice`.

### Run from source (any system)

You need [Node.js](https://nodejs.org/) 22 or newer. Then, in a terminal (PowerShell on Windows):

```bash
git clone https://github.com/zivpeltz/lazy-study-helper.git
cd lazy-study-helper
npm install
npm start            # builds the UI, starts the server, opens http://localhost:4317 in your browser
npm run app          # or: the same thing in its own desktop window
```

To develop with hot reload, run `npm run dev` and open http://localhost:5317.

To try the app without real course files, generate a sample deck, textbook chapter, homework and exam:

```bash
npx tsx scripts/make-sample.ts ./sample
```

### Build the installers yourself

`npm run dist` builds the installers for the system you're on into `release/` (Windows: `.exe`; macOS: `.dmg`; Linux: AppImage, `.deb` and, if `rpmbuild` is installed, `.rpm`).

To publish a release for all three systems, bump `version` in `package.json`, commit, and push a tag:

```bash
git tag v0.2.0 && git push origin v0.2.0
```

[GitHub Actions](.github/workflows/release.yml) then builds on Windows, macOS and Linux and attaches every installer to a new release. **Run workflow** on the Actions tab builds them without publishing.

## Where your data lives

Everything goes in `~/.lazy-study-helper/` (on Windows `%USERPROFILE%\.lazy-study-helper`; override with `LSH_DATA_DIR`). That includes courses, your files converted to PDF, rendered slide images, and the AI explanations, overviews and chats as JSON. The desktop app and `npm start` share this folder, and the desktop app writes its log to `app.log` there. API keys are stored in `settings.json` with owner-only permissions and are only sent to the provider they belong to. The server listens on `127.0.0.1` only.

| Env var | Default | Meaning |
|---|---|---|
| `LSH_DATA_DIR` | `~/.lazy-study-helper` | Library location |
| `LSH_PORT` | `4317` | Server port (the desktop app moves to the next free port if it's taken) |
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

1. Every file is converted to PDF (presentations with PowerPoint on Windows when it's installed, other Office files with LibreOffice). pdf.js extracts each page's text **with positions** and groups it into blocks, which become exact anchors for pointers.
2. Reading material is chunked by page and indexed with BM25. The tokenizer handles English stemming and Hebrew prefixes, so no embeddings API is needed.
3. A **lecture overview** call reads the whole deck plus the material's table of contents. It picks the relevant page ranges and writes search terms in the material's language, which bridges e.g. Hebrew slides and an English textbook.
4. Each **slide explanation** gets the slide image, its text blocks, the neighbouring slides, and the best-matching material excerpts. It returns structured JSON: explanation, pointers (text-block ids or pixel boxes), citations, key terms and a self-check question. The image is sent at exactly the size Claude processes it at, so pixel boxes map back without rescaling.

```
server/   Express API, JSON storage, ingestion, retrieval, AI, Drive import, background jobs
web/      React + Vite + Tailwind UI
shared/   Types used by both
```
