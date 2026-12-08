# Argus

Argus is a free, local Windows desktop app for technical SEO and AI-search readiness. Point it at a site, and it crawls the pages, checks the signals that classic search and answer engines use, and writes a prioritized fix list you can export as Markdown or hand to a model.

It does not call Semrush, Ahrefs, or DataForSEO. The crawl, the checks, and the rule-based recommendations work with no account. Optional pieces (PageSpeed, Search Console, a local Ollama model, or an xAI key) stay optional.

![Argus projects](docs/projects.png)

The project form. The address field is a placeholder (`example.com`) until a site is saved.

## Features

- Projects for a site and up to five competitors, with a lookup that fills the name, platform, sitemap, and seed queries before the audit runs.
- A polite crawler (default 500 pages) that respects `robots.txt`, follows normal trailing-slash and HTTPS redirects, and skips documents, images, and other non-HTML files.
- On-page and technical checks: status codes, redirect chains, broken links, canonicals, hreflang, titles measured in pixels, meta descriptions, headings, thin content, template-aware near-duplicates, hub and child structure, image alt text, JSON-LD, Open Graph, viewport, HTTPS, and mixed content.
- An AI-search score: `llms.txt`, common AI crawlers in `robots.txt`, FAQ / HowTo / Article schema, author and about signals, question headings, answer paragraphs, citations, and freshness.
- Keyword ideas from Google and Bing autocomplete, related searches, and Google Trends when those sources respond. Difficulty and interest are labeled as estimates. Gaps are kept only when the phrase is a real suggestion, not text stitched from a page.
- Backlinks only after a fetched page contains a real link, with the anchor, `rel`, and the time it was checked. Mentions without a link stay in a separate outreach list.
- An action plan grouped into quick wins, this week, and strategic work. Destructive steps are marked “review before applying.”
- Export to Markdown, a short model brief, JSON, and CSV. A localhost API on `127.0.0.1` can return the latest report or start an audit.
- History, so the next audit can be compared with the last one.

## Architecture

The interface and the audit engine are separate. The engine is plain TypeScript with no Electron imports, which is what the tests run.

```text
src/renderer     React UI. Talks to the local API.
src/main         Electron window, DPAPI key storage, JSON store, HTTP API.
src/core         Crawler, checks, scoring, keyword and link research, exporters.
src/preload      Small bridge for the folder picker and the clipboard.
```

On Windows the packaged app serves the UI from `127.0.0.1` next to the API, so the page and the API share an origin. API keys are encrypted with Electron `safeStorage` (DPAPI). They are not written as plaintext. Projects and audits live in a `data` folder next to `Argus.exe`.

![Argus overview](docs/overview.png)

Overview after crawling a local sample site at `workshop.example`. The scores are from that crawl.

## Tech stack

- Electron 33 and electron-builder, portable Windows x64 folder (no installer)
- React 19, TypeScript, Vite, Tailwind CSS
- Node’s fetch for the crawler and the optional HTTP sources
- Vitest for the crawler, checkers, exporters, and parsers

## Build and run

Requirements: Node.js 22.

```bash
npm install
npm run dev
```

`npm run dev` starts the Vite UI and Electron. `npm run build` writes `dist/`. A Windows portable folder, from Linux or Windows:

```bash
npm run pack:win
```

On Linux, stamping the exe icon uses Wine and the 64-bit `rcedit` that electron-builder downloads. The result is `release/Argus/Argus.exe`. Unzip or copy that folder anywhere. Audits are stored in `data` beside the executable, and exported briefs default to `outbox` beside it.

The local API listens on `127.0.0.1:47321`. The token is created on first launch and shown in Settings.

```bash
curl -H "Authorization: Bearer YOUR_TOKEN" http://127.0.0.1:47321/api/v1/reports/latest.md
curl -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"url\":\"https://example.com\"}" \
  http://127.0.0.1:47321/api/v1/audit
```

State-changing requests that send `Sec-Fetch-Site` with a value other than `same-origin` or `none` are refused.

## Tests

```bash
npm test
```

The suite covers robots rules, redirect handling, non-HTML files, template series, hub and child pages, title width, keyword validation, link extraction, the Markdown brief, and a short live audit of `https://example.com` when the network is up. That live audit is skipped if example.com cannot be reached.

## Limits

Argus does not have a paid link or keyword index. Competitor lists, difficulty, and Trends interest are estimates from public pages. A backlink count is only the links it actually fetched. Confirm a model’s drafts before publishing them.

## License

MIT. See [LICENSE](LICENSE).
