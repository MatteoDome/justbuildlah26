# PersonaPulse

PersonaPulse is an open-source UX stress-testing studio built on **Google Gemini 4**, **Gemini 4 Live Audio**, **Playwright**, and Google DeepMind's **Concordia** cognitive architecture.

Point realistic customer personas at a URL (or the built-in **CloudBean Demo Store** at `/demo-store`) and watch them navigate real headless Chromium, think out loud in character, flag broken flows or dark patterns, export narrated `.mp4` journey reels, compare regressions across builds, and join live voice-to-voice debrief interviews.

No payment gateway, no accounts, and no database setup required: clone, add a `GEMINI_API_KEY`, and run locally with Node's built-in SQLite.

---

## Core Capabilities

- **Multimodal Computer Use (`gemini-4-hydrogen`):** Drives headless Chromium via the Gemini Interactions API (`interactions.create`) with device presets (390px commuter phone, throttled networks, 150% retiree zoom, desktop revops) and destructive-action guardrails (`blockDestructiveSubmits`).
- **Concordia Cognitive Architecture:** Tracks `Identity`, `Goal`, `Perception`, `AssociativeMemory`, and `AffectState` alongside real browser telemetry (HTTP 4xx/5xx responses, console errors, dead clicks, horizontal overflow, Core Web Vitals, and accessibility checks).
- **Synchronized Neural Voiceover (`gemini-4-live`):** Streams in-character spoken reactions (`Aoede`, `Charon`, `Kore`, `Puck`, `Leda`, `Zephyr`, `Fenrir`, `Orus`) step by step, plus abandonment monologues when frustration hits `100`.
- **Live Voice Debriefs:** Open **Talk with Mic** after any run to interview a persona over bidirectional `gemini-4-live` audio provisioned via ephemeral tokens constrained with `liveConnectConstraints`.
- **Built-In Demo Store (`/demo-store`):** Ships with CloudBean Specialty Coffee Roasters - an intentionally flawed checkout with a newsletter popup trap, sticky header overlap on mobile/zoom, auto-renewing dark pattern copy, and an HTTP 500 promo code endpoint (`SAVE20`).
- **Narrated MP4 Reels & Dossiers:** Trims idle pauses, muxes per-step WAV audio into `15 fps` MP4 replays via `ffmpeg`, supports HTTP `Range` (`206`/`416`) streaming, exports GitHub/Linear/Jira/Markdown/JSON reports, and compares before/after runs (`/runs/compare`).
- **Dual Visual Themes:** Switch live between **Paper Lab** (`paper`) and **Obsidian Booth** (`booth`).

---

## Quick Start (Local)

1. Install **Node.js 22+**, **npm**, and **ffmpeg** on your `PATH`.
2. Clone and install dependencies plus Playwright Chromium:
   ```bash
   git clone https://github.com/<your-org>/personapulse.git
   cd personapulse
   npm install
   npx playwright install chromium
   ```
3. Configure your API key (copy `.env.example` or create `.env.local`):
   ```bash
   cp .env.example .env.local
   # Edit .env.local and set GEMINI_API_KEY="AIza..."
   ```
   *(Alternatively, leave `.env.local` empty and paste a key per browser tab inside Studio using **API Key (BYOK)**.)*
4. Start PersonaPulse:
   ```bash
   npm run dev
   ```
5. Open [http://localhost:3000/studio?demo=1](http://localhost:3000/studio?demo=1) and click **Launch** to watch personas stress-test the built-in Demo Store, or browse [http://localhost:3000/runs/showcase-cloudbean-v1](http://localhost:3000/runs/showcase-cloudbean-v1) for the pre-recorded specimen dossier.

---

## Docker Quick Start

```bash
docker build -t personapulse .
docker run --rm -p 8080:8080 -e GEMINI_API_KEY="your-key" personapulse
```

---

## Architecture & Security Controls

- **Local-First Persistence:** Stores runs, suites, custom personas, and debrief history in `node:sqlite` (`WAL` mode) at `PERSONAPULSE_DATA_DIR/personapulse.db` with externalized media under `PERSONAPULSE_DATA_DIR/assets/<runId>/`.
- **SSRF & Sandbox Containment:** Validates URLs against private IPv4/IPv6 ranges, pins resolved DNS IPs on outbound requests (`fetchPinnedBrowserResponse`), follows up to 5 redirect hops manually with `maxRedirects: 0`, isolates multi-tenant PaaS suffixes under `domainLock`, blocks unpinned WebSockets/service-workers/popups, and caps compressed response inflation at `10 MB`.
- **Memory & Concurrency Bounds:** Caps active browser runs (`MAX_CONCURRENT_RUNS=4`), evicts completed in-memory runs beyond `12` entries (hydrating from SQLite on demand), skips buffering transient PCM `step_audio_chunk` frames in SSE replay history, and caps per-run event replay at `100` events.
- **Prompt Injection Defense:** Enables `enable_prompt_injection_detection` when supported (falling back gracefully on legacy/incompatible endpoints) and blocks `require_confirmation` actions whenever `blockDestructiveSubmits` is enabled.

---

## Testing

```bash
npm run typecheck   # TypeScript compiler check
npm run lint        # ESLint across src, tests, e2e
npm run test        # Vitest unit, SSRF, Playwright, ffmpeg, and SQLite tests
npm run build       # Production Next.js build
npm run test:e2e    # Playwright end-to-end UI tests
```

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(required unless BYOK)* | Gemini API key (can also be supplied per tab via `x-gemini-api-key`) |
| `GEMINI_AGENT_MODEL` | `gemini-4-hydrogen` | Multimodal Computer Use model (`gemini-4-argon` is disallowed) |
| `GEMINI_FAST_MODEL` | `gemini-4-hydrogen` | Fast text synthesis, URL analyzer, custom persona, and debrief fallback model |
| `GEMINI_TTS_MODEL` | `gemini-4-live` | Neural voiceover and live bidirectional debrief model |
| `GEMINI_PROMPT_INJECTION_DETECTION` | `true` | Sends `enable_prompt_injection_detection` on `computer_use` calls |
| `GEMINI_SCREENSHOT_RESOLUTION` | `medium` | Screenshot detail sent to `interactions.create` (`low`, `medium`, `high`) |
| `GEMINI_SERVICE_TIER` | *(unset)* | Optional Gemini tier override (`priority`, `standard`, `flex`) |
| `DEFAULT_MAX_STEPS` | `12` | Default step budget per persona |
| `STORY_MODE_ACK_TIMEOUT_MS` | `8000` | Timeout waiting for browser audio playback ack in Story Mode |
| `ABANDONMENT_FRUSTRATION_THRESHOLD` | `100` | Frustration score triggering persona abandonment |
| `PERSONAPULSE_DATA_DIR` | `.data` | Directory holding `personapulse.db` and `assets/` |
| `ASSET_TTL_DAYS` | `14` | Days before old step assets and temp videos are pruned |
| `MAX_CONCURRENT_RUNS` | `4` | Maximum concurrent Playwright stress-test runs on this instance |
| `PERSONAPULSE_API_TOKEN` | *(unset)* | Optional Bearer token required on `POST /api/suites/[suiteId]/trigger` |
| `APP_BASE_URL` | `http://localhost:${PORT or 3000}` | Canonical application origin for Demo Store SSRF exceptions |
| `ALLOW_PRIVATE_NETWORK_TARGETS` | `false` | Allows private/loopback targets when `true` (local dev only) |
| `TRUST_PROXY_HEADERS` | `false` | Trusts proxy host headers when `true` behind a reverse proxy |

---

## License

MIT - see [LICENSE](LICENSE).
