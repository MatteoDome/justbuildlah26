# PersonaPulse

**PersonaPulse** is an autonomous UX stress-testing studio built on **Google Gemini 4**, **Gemini 4 Live Audio**, **Playwright**, and Google DeepMind's **Concordia** cognitive architecture.

Point realistic customer personas at any live URL and watch them navigate real headless Chromium, think out loud in character, react to broken flows or UI friction, export narrated `.mp4` journey reels, and join live voice-to-voice debrief interviews after the run.

---

## Core Capabilities

- **Multimodal Computer Use (`gemini-4-hydrogen`):** Inspects live `1440x900` (or mobile) Chromium screenshots each turn via the Gemini Interactions API (`interactions.create`) and executes grounded actions (`click`, `type`, `scroll`, `press_key`, `wait`) with visual click reticles.
- **Concordia Cognitive Grounding:** Each persona runs an explicit cognitive loop (`Identity`, `Goal`, `Perception`, `AssociativeMemory`, and `AffectState`) where real browser telemetry (HTTP 4xx/5xx errors, console exceptions, dead clicks, and horizontal overflow) drives live frustration against their `patienceBudget`.
- **Synchronized Neural Voiceover (`gemini-4-live`):** Speaks in-character 1-sentence reactions (`Aoede`, `Charon`, `Kore`, `Puck`) synchronized step-by-step with browser actions, including spoken abandonment monologues when frustration hits `100`.
- **Live Voice-to-Voice Persona Debrief:** Click **Talk with Mic** after any run to speak directly with a persona over a bidirectional `gemini-4-live` WebSocket (`v1alpha` ephemeral auth tokens, `16 kHz` mic capture, hybrid VAD, barge-in interruption, and a `60 fps` audio-reactive orb).
- **Story Mode & Fast Mode:**
  - **Story Mode** runs personas sequentially and pauses for each spoken voiceover.
  - **Fast Mode** runs up to 3 personas concurrently in isolated browser contexts with zero audio wait while synthesizing voiceovers in the background.
- **Narrated MP4 Video Export:** Normalizes captured Chromium video at `15 fps`, trims idle pauses, and muxes every `gemini-4-live` step narration into a downloadable `.mp4` via `ffmpeg`.
- **Custom Persona Generator (`gemini-4-argon`):** Turns plain-English descriptions into structured personas with custom patience budgets, device chaos profiles, and abandonment triggers.
- **Built-In Demo Store (`/demo-store`):** An interactive coffee storefront intentionally seeded with realistic conversion traps (blocking newsletter modal, pre-selected recurring auto-ship dark pattern, and an HTTP `500` promo code trap).

---

## Tech Stack

- **Framework:** Next.js 15 (`App Router`, React 19, TypeScript)
- **AI & Audio:** `@google/genai` (`gemini-4-hydrogen`, `gemini-4-argon`, `gemini-4-live`)
- **Browser Automation:** Playwright (`chromium`, warmed eagerly at server boot via `src/instrumentation.ts`)
- **Video Processing:** `ffmpeg` (`libx264` + `aac` muxing)
- **Validation & Testing:** Zod, Vitest (`npm run test`), Playwright E2E (`npm run test:e2e`)

---

## Prerequisites

1. Node.js 20+ and npm.
2. `ffmpeg` installed on `PATH` (for narrated `.mp4` video export).
3. Playwright Chromium browser binaries (`npx playwright install chromium`).
4. A Gemini API key with access to Gemini 4 and Gemini 4 Live models.

---

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Install Playwright Chromium if not already installed:
   ```bash
   npx playwright install chromium
   ```
3. Create `.env.local` in the project root with your Gemini API key:
   ```bash
   GEMINI_API_KEY="your-gemini-api-key"
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000` in your browser.
   - Tip: Click **Demo Store** in the setup bar (or enter `http://localhost:3000/demo-store`) to test against the built-in storefront immediately.

---

## Architecture Overview

| Layer | Key Files | Responsibility |
| :--- | :--- | :--- |
| **Agent Loop & Concordia** | `src/lib/concordia/agentLoop.ts`, `components.ts`, `memory.ts`, `presets.ts` | Drives the per-step `interactions.create` loop, associative memory retrieval, frustration/abandonment math, and SSE event streaming |
| **Browser GameMaster** | `src/lib/browser/gameMaster.ts`, `videoProcessor.ts` | Manages warm headless Chromium, isolated persona contexts, device chaos, XHR/console/overflow telemetry, and FFmpeg MP4 muxing |
| **Gemini & Live Audio** | `src/lib/gemini/client.ts`, `voices.ts`, `personaGenerator.ts`, `src/lib/audio/liveAudioBridge.ts` | Handles `v1beta`/`v1alpha` clients, `gemini-4-live` voiceover synthesis, ephemeral Live debrief tokens, and browser `16 kHz` mic / `24 kHz` playback |
| **API Routes** | `src/app/api/runs/...`, `personas/generate`, `browser/warmup` | Run orchestration, SSE streaming, live mode/step control, MP4 download, and debrief sessions |
| **Studio UI** | `src/app/page.tsx`, `SetupBar.tsx`, `ViewportStage.tsx`, `ReasoningSidePanel.tsx`, `PostRunScorecard.tsx`, `DebriefDrawer.tsx` | Live stage with click reticles, Concordia Chain-of-Thought panel, triggered bug inspector with step deep-links, and voice debrief drawer |

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | *(required)* | Gemini API key (can also be supplied per-request via UI header `x-gemini-api-key`) |
| `GEMINI_AGENT_MODEL` | `gemini-4-hydrogen` | Multimodal Computer Use model |
| `GEMINI_FAST_MODEL` | `gemini-4-argon` | Fast model for custom persona synthesis and text debrief fallback |
| `GEMINI_TTS_MODEL` | `gemini-4-live` | Neural voiceover and live bidirectional debrief model |
| `DEFAULT_MAX_STEPS` | `12` | Default step budget per persona |
| `STORY_MODE_ACK_TIMEOUT_MS` | `8000` | Safety timeout waiting for browser audio playback acknowledgment |
| `ABANDONMENT_FRUSTRATION_THRESHOLD` | `100` | Frustration score triggering persona abandonment |
| `GEMINI_SCREENSHOT_RESOLUTION` | `medium` | Screenshot detail sent to `interactions.create` (`low`, `medium`, `high`) |
| `GEMINI_SERVICE_TIER` | *(unset)* | Optional Gemini tier override (`priority`, `standard`, `flex`) |

---

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
npm run test:e2e
```
