# Live Lab — Gemini Live 1 WebRTC Prototype

Feature-flagged lab prototype (`/lab/live`) evaluating direct browser-to-examiner Norwegian oral exam practice using **Gemini Live 1** (`gemini-live-1`) over the Live Interactions API (`v1beta`, WebRTC + `"events"` DataChannel).

> **Important:** Disabled by default (`LIVE_LAB_ENABLED` unset → all routes and `/lab/live` return HTTP 404). Direct Gemini Developer API (`generativelanguage.googleapis.com`) is for **local/teacher lab evaluation only** and must NOT be enabled in EU/EEA production without moving to Vertex AI EU multi-region.

## Local setup

Add to `.env.local` (never commit secrets):

```bash
LIVE_LAB_ENABLED=true
GEMINI_API_KEY=<your-gemini-api-key>
GEMINI_LIVE_MODEL=gemini-live-1
GEMINI_LIVE_MAX_DURATION_SEC=300
# Optional preset voice name from GET /v1beta/voices?type=prebuilt
GEMINI_LIVE_VOICE=
```

Run `npm run dev` and open `/lab/live`.

## WebRTC server-proxy architecture

The browser never receives `GEMINI_API_KEY` or the ephemeral `auth_token`:

1. `POST /api/live/session` — validates request with Zod, checks auth/quota (if `AUTH_ENABLED=true`) and rate limit, creates a `store: false` interaction on `/v1beta/interactions`, mints an interaction-scoped `auth_token` expiring at `maxDurationSec + 60s`, stores `{ authToken, expiresAt, userId }` in server memory, and returns `{ interactionId, model, maxDurationSec, expiresAt, openingLine }`.
2. Browser creates `RTCPeerConnection`, attaches local microphone audio (`echoCancellation`, `noiseSuppression`, `autoGainControl`), opens `"events"` `RTCDataChannel`, gathers ICE candidates, and sends SDP offer to `POST /api/live/webrtc`.
3. `POST /api/live/webrtc` — validates `interactionId` regex and ownership, looks up the server-held `authToken`, forwards `{ offer_sdp }` to `/v1beta/interactions/{id}:webrtc`, and returns `{ sdp, type: "answer" }`.
4. RTP carries audio directly (muting uses `micTrack.enabled = false`). The `"events"` DataChannel delivers `transcript.start/delta/stop`, `output.audio.start/stop`, `output.interrupted`, `interaction.status_update`, and `interaction.requires_reconnection`.
5. On stop, timeout, unmount, or `pagehide`, the client sends `interaction.complete` over DataChannel and calls `POST /api/live/complete`, which revokes the `auth_token` (`DELETE .../auth_tokens/{token}`), best-effort cancels the interaction, and removes the session from memory.
6. After the call, «Разобрать ошибки» posts up to 40 transcript turns to `POST /api/live/evaluate`, which calls `gemini-3.8-flash` (`thinkingConfig.thinkingLevel: "LOW"`), validates with `CoachFeedbackSchema`, runs `filterFeedbackErrorsByLearnerText`, and renders `<FeedbackCard />`.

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
- [ ] Verify DPIA, processor DPA, and explicit learner audio consent copy.
- [ ] Replace in-memory `sessionStore.ts` and `rateLimit.ts` with Redis/Upstash across server instances.
- [ ] Persist consented transcripts/scores only in EU Supabase tables under RLS.
- [ ] Add automated duration billing caps and per-plan daily live-minutes quota checks.
