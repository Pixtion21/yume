import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { llmModel, loadConfig, loadSystemPrompt } from "./config";
import { createTokenVerifier } from "./auth/dev-tokens";
import { RateLimiter } from "./limits/rate-limit";
import { AnthropicLlm } from "./llm/anthropic";
import { GroqLlm } from "./llm/groq";
import { MockLlm } from "./llm/mock";
import type { LlmProvider } from "./llm/provider";
import { ElevenLabsTts } from "./tts/elevenlabs";
import { MockTts } from "./tts/mock";
import type { TtsProvider } from "./tts/provider";
import { ClientSession } from "./ws/session";
import type { SttProvider } from "./stt/provider";
import { GroqStt } from "./stt/groq";
import { MockStt } from "./stt/mock";
import { log } from "./log";

/** Server -> client ping so hosting proxies don't drop idle sockets. */
const KEEPALIVE_MS = 25_000;

const cfg = loadConfig();


function buildProviders(): { llm: LlmProvider; tts: TtsProvider; stt: SttProvider } {
  if (cfg.PIPELINE === "mock") return { llm: new MockLlm(), tts: new MockTts(), stt: new MockStt() };
  const systemPrompt = loadSystemPrompt();
  const llm: LlmProvider =
    cfg.LLM_PROVIDER === "groq"
      ? new GroqLlm({
          apiKey: cfg.GROQ_API_KEY!,
          model: llmModel(cfg),
          maxTokens: Math.min(cfg.LLM_MAX_TOKENS, 1_024), // short spoken replies; also covers gpt-oss reasoning at low effort
          temperature: cfg.LLM_TEMPERATURE,
          reasoningEffort: llmModel(cfg).startsWith("openai/gpt-oss") ? cfg.LLM_REASONING_EFFORT : undefined,
          systemPrompt,
        })
      : new AnthropicLlm({
          apiKey: cfg.ANTHROPIC_API_KEY,
          model: llmModel(cfg),
          effort: cfg.LLM_EFFORT,
          fastMode: cfg.LLM_FAST_MODE,
          maxTokens: cfg.LLM_MAX_TOKENS,
          systemPrompt,
        });
  return {
    llm,
    stt: new GroqStt({ apiKey: cfg.GROQ_API_KEY!, model: cfg.STT_MODEL, language: cfg.STT_LANGUAGE }),
    tts: new ElevenLabsTts({
      apiKey: cfg.ELEVENLABS_API_KEY!,
      voiceId: cfg.ELEVENLABS_VOICE_ID!,
      modelId: cfg.ELEVENLABS_MODEL_ID,
      sampleRate: 24_000,
      voiceSettings: {
        stability: cfg.TTS_STABILITY,
        similarity_boost: cfg.TTS_SIMILARITY,
        style: cfg.TTS_STYLE,
        use_speaker_boost: false,
        speed: cfg.TTS_SPEED,
      },
      chunkLengthSchedule: [50, 90, 120, 160],
    }),
  };
}

const { llm, tts, stt } = buildProviders();
const verifyToken = createTokenVerifier(cfg.DEV_CLIENT_TOKENS);
const limiter = new RateLimiter(cfg.TURNS_PER_MINUTE, 60_000);

const connectionsByIp = new Map<string, number>();
const app = new Hono<{ Bindings: { incoming: import("node:http").IncomingMessage } }>();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

app.get("/healthz", (c) => c.json({ ok: true, pipeline: cfg.PIPELINE }));

app.get(
  "/v1/session",
  async (c, next) => {
    // Defense in depth only (non-browser clients can forge Origin); auth is the hello token.
    const origin = c.req.header("origin");
    if (origin && !cfg.ALLOWED_ORIGINS.includes(origin)) return c.text("forbidden origin", 403);
    const ip = clientIp(c.req.header("x-forwarded-for"), c.env.incoming.socket.remoteAddress);
    if ((connectionsByIp.get(ip) ?? 0) >= cfg.MAX_CONNECTIONS_PER_IP) return c.text("too many connections", 429);
    c.set("ip" as never, ip as never);
    await next();
  },
  upgradeWebSocket((c) => {
    let session: ClientSession | null = null;
    let keepalive: NodeJS.Timeout | undefined;
    const ip = (c.get("ip" as never) as string | undefined) ?? "unknown";
    return {
      onOpen(_evt, ws) {
        connectionsByIp.set(ip, (connectionsByIp.get(ip) ?? 0) + 1);
        const raw = ws.raw as { ping?: () => void } | undefined;
        keepalive = setInterval(() => raw?.ping?.(), KEEPALIVE_MS);
        session = new ClientSession({
          verifyToken,
          limiter,
          llm,
          tts,
          stt,
          log,
          sink: {
            json: (msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg)),
            binary: (frame) => ws.readyState === 1 && ws.send(frame),
          },
          close: (code, reason) => ws.close(code, reason),
        });
      },
      onMessage(evt, _ws) {
        if (typeof evt.data === "string") session?.handleText(evt.data);
        else if (evt.data instanceof ArrayBuffer) session?.handleBinary(new Uint8Array(evt.data));
        else if (ArrayBuffer.isView(evt.data)) session?.handleBinary(new Uint8Array(evt.data.buffer, evt.data.byteOffset, evt.data.byteLength));
      },
      onClose() {
        clearInterval(keepalive);
        const n = (connectionsByIp.get(ip) ?? 1) - 1;
        if (n > 0) connectionsByIp.set(ip, n);
        else connectionsByIp.delete(ip);
        session?.onClose();
        session = null;
      },
      onError(err) {
        log("ws_error", { message: err instanceof Error ? err.message : String(err) });
      },
    };
  }),
);

const server = serve({ fetch: app.fetch, port: cfg.PORT }, (info) =>
  log("listening", { port: info.port, pipeline: cfg.PIPELINE, llm: cfg.PIPELINE === "live" ? `${cfg.LLM_PROVIDER}/${llmModel(cfg)}` : "mock" }),
);
injectWebSocket(server);

function clientIp(forwarded: string | undefined, remote: string | undefined): string {
  // Behind a hosting proxy, the left-most X-Forwarded-For entry is the client.
  if (cfg.TRUST_PROXY && forwarded) return forwarded.split(",")[0]!.trim();
  return remote ?? "unknown";
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    log("shutdown", { signal: sig });
    server.close();
    process.exit(0);
  });
}
