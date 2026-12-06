# Whisper proxy (M0)

Keeps provider keys off the desktop client and runs the voice pipeline:
**Claude stream → tag parser → chunker → ElevenLabs WebSocket → PCM + alignment → client.**

## Run

```powershell
npm install                       # from the repo root
copy apps\proxy\.env.example apps\proxy\.env   # then set DEV_CLIENT_TOKENS
npm run dev -w @whisper/proxy     # PIPELINE=mock by default: no keys needed
npm run ttfa -w @whisper/proxy -- --runs 20 --wav out
```

For the real pipeline, set `PIPELINE=live`, `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` (pick a natively soft or whispery voice), and an AI brain:

- **Groq** (default, free tier): `LLM_PROVIDER=groq` and `GROQ_API_KEY` from console.groq.com. Model defaults to `openai/gpt-oss-120b` at low reasoning effort; `qwen/qwen3.8-27b` is faster.
- **Claude**: `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` (or `ant auth login`).

## Layout

| Path | Role |
|---|---|
| `src/ws/session.ts` | Per-connection: hello/auth, rate limit, barge-in (a new message cancels the speaking turn) |
| `src/ws/turn-orchestrator.ts` | One turn: opens TTS in parallel with the LLM, streams frames, records stage timings |
| `src/pipeline/chunker.ts` | Early first chunk (clause boundary), sentence-sized chunks after |
| `src/pipeline/tag-parser.ts` | Strips `<expr:…>` / `<pause:…>` from speech and turns them into events |
| `src/llm/groq.ts` | Groq OpenAI-compatible streaming over plain fetch + SSE (free tier) |
| `src/llm/anthropic.ts` | `claude-opus-5-5`, low effort, cached system prompt, server-side refusal fallbacks |
| `src/tts/elevenlabs.ts` | Flash v2.5 input streaming, `pcm_24000`, character alignment |
| `src/{llm,tts}/mock.ts` | Offline stand-ins for tests and the harness |
| `scripts/ttfa-client.ts` | Latency harness: p50/p95 TTFA and per-stage timings, optional WAV dump |

The wire protocol lives in `packages/protocol`.

## Known M0 limits
- Auth uses static dev tokens. JWT access tokens and refresh rotation come in M5.
- The rate limiter is in memory, which only works with one instance.
- The persona prompt is shorter than the model's minimum cacheable prefix, so `cache_read` stays 0 until the prompt grows. Caching is wired and needs no code change.
- The Fish Audio provider is not written yet. The `TtsProvider` interface is ready for it.
