# Live Lab — Gemini Live 1 WebRTC Prototype

Feature-flagged lab prototype (`/lab/live`) evaluating direct browser-to-examiner Norwegian oral exam practice using **Gemini Live 1** (`gemini-live-1`, `nb-NO`, default voice `Fola`) over the Live Interactions API (`v1beta`, WebRTC + `"events"` DataChannel).

> **Important:** Disabled by default (`LIVE_LAB_ENABLED` unset → all routes and `/lab/live` return HTTP 404, and `/practice` shows no link). Direct Gemini Developer API (`generativelanguage.googleapis.com`) is for **local/teacher/personal beta evaluation only** and must NOT be enabled for EU/EEA production learners without moving to Vertex AI EU multi-region. `gemini-live-1` requires a **Paid-tier** `GEMINI_API_KEY`.

## Setup (local or Vercel preview/beta)

Add to `.env.local` (or Vercel Environment Variables; never commit secrets):

```bash
LIVE_LAB_ENABLED=true
GEMINI_API_KEY=<your-paid-tier-gemini-api-key>
GEMINI_LIVE_MODEL=gemini-live-1
GEMINI_LIVE_MAX_DURATION_SEC=300
# Optional preset voice name from GET /v1beta/voices?type=prebuilt (defaults to Fola)
GEMINI_LIVE_VOICE=Fola
```

Open `/practice` and click «Живой разговор (Beta)» (or open `/lab/live` directly).

## Stateless WebRTC architecture (Vercel serverless-safe)

The browser never receives `GEMINI_API_KEY` or any ephemeral `auth_token`:

1. Browser captures microphone audio (`echoCancellation`, `noiseSuppression`, `autoGainControl`), creates `RTCPeerConnection` + `"events"` `RTCDataChannel`, gathers ICE candidates, and sends a **single stateless request** to `POST /api/live/webrtc` with `{ scenarioId, level, l1, mode, sdp }`.
2. Inside that single serverless invocation, `POST /api/live/webrtc` validates input with Zod, checks auth/quota (if `AUTH_ENABLED=true`) and rate limit, creates a `store: false` interaction on `/v1beta/interactions` with `speech_config: [{ voice: "Fola", language: "nb-NO" }]`, and immediately exchanges `{ offer_sdp }` via `/v1beta/interactions/{id}:webrtc` using server-side `x-goog-api-key`. If `:webrtc` fails, the handler best-effort calls `:cancel`. This avoids cross-instance `sessionStore` 404s on Vercel.
3. The legacy 2-step flow (`POST /api/live/session` → `POST /api/live/webrtc` with `{ interactionId, sdp }`) remains available for backwards compatibility.
4. RTP carries bidirectional audio directly (muting uses `micTrack.enabled = false`). The `"events"` DataChannel handles official Live Interactions events (`output.transcript.start/delta/stop` keyed by `transcript_id` + `source`, `transcription_type: "interim" | "final"`, `output.audio.start/stop`, `output.interrupted`, `interaction.status_update`, `interaction.completed`, `interaction.cancelled`, `interaction.requires_reconnection`, `error`) as well as legacy `transcript.*` events.
5. On stop, timeout, unmount, or `pagehide`, the client sends `interaction.complete` over DataChannel and calls `POST /api/live/complete`, which revokes any locally cached token and always sends `POST /interactions/{id}:cancel` even on a cold serverless instance with an empty in-memory store.
6. After the call, «Разобрать ошибки» posts up to 40 transcript turns to `POST /api/live/evaluate`, which calls `GEMINI_MODEL` (default `gemini-3.8-flash` with fallback support on PR #86) with `thinkingConfig.thinkingLevel: "LOW"`, validates with `CoachFeedbackSchema`, runs `filterFeedbackErrorsByLearnerText`, and renders `<FeedbackCard l1={l1} />`.

## Teacher benchmark protocol (aligned with `docs/IDEA_VALIDATION.md §9`)

Run at least 8 learner turns per scenario across A2 and B1:

1. Check consent checkbox, pick scenario, level, L1, and mode (`Учёба` or `Экзамен`).
2. Conduct an 8-turn oral dialogue, deliberately inserting:
   - 2–3 second mid-sentence pauses (verify Nora does not interrupt prematurely);
   - 1 barge-in while Nora speaks (verify prompt stop);
   - 2 deliberate grammar errors (V2 inversion and noun article) for post-call feedback verification.
3. Click «Завершить звонок» → «Разобрать ошибки».
4. Rate (1–5):
   - **Естественность диалога** (turn-taking, pace, latency);
   - **Качество Bokmål** (zero Nynorsk/Swedish/Danish drift, level-appropriate vocabulary);
   - **Паузы и перебивания** (patience on learner hesitation, clean stop on barge-in).
5. Export the JSON report for comparison across scenarios.

## Cost estimate (`gemini-live-1`, Paid Tier)

- Audio input: ~$0.005/min ($3 / 1M tokens)
- Audio output: ~$0.018/min ($12 / 1M tokens)
- Implicit context caching: 95% discount
- Typical 5-minute call (`GEMINI_LIVE_MAX_DURATION_SEC=300`): ~$0.08–$0.12
- Typical 10-minute call: ~$0.15–$0.23 (~1.6–2.4 NOK)

## EU/EEA production migration checklist

Before enabling live voice for learners in Norway/EU:

- [ ] Move live inference to Vertex AI / Gemini Platform `eu` multi-region (`https://aiplatform.eu.rep.googleapis.com`) using server IAM credentials (Cloud Run EU or LiveKit EU relay — no browser Developer API tokens).
- [ ] Add explicit `connect-src` allowances if connecting directly to Google endpoints from the browser.
- [ ] Verify DPIA, processor DPA, and explicit learner audio consent copy.
- [ ] Replace in-memory `sessionStore.ts`, `rateLimit.ts`, and `inFlightByUser` with Redis/Upstash across server instances.
- [ ] Persist consented transcripts/scores only in EU Supabase tables under RLS.
- [ ] Add automated duration billing caps and per-plan daily live-minutes quota checks.
