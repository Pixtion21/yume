/**
 * Latency harness for the proxy: sends scripted prompts over the real WebSocket
 * protocol and reports time-to-first-audio (TTFA) plus the proxy's per-stage timings.
 *
 *   npm run ttfa -- --runs 20
 *   npm run ttfa -- --runs 5 --wav out      # also save each reply as out/turn-N.wav
 *   npm run ttfa -- --runs 3 --cancel-after 800   # barge-in test
 *
 * Token: WHISPER_CLIENT_TOKEN, else the first DEV_CLIENT_TOKENS entry in apps/proxy/.env.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import WebSocket from "ws";
import { decodeAudioFrame, type ClientMessageInput, type ServerMessage } from "@whisper/protocol";

const PROMPTS = [
  "Hi Yume, I just got home from a long day.",
  "Can you help me relax for a minute?",
  "What's a good way to stop overthinking before bed?",
  "Tell me something calming about the rain.",
  "I have an exam tomorrow and I'm nervous.",
  "What should I make for a cozy dinner?",
  "Can you count my breaths with me?",
  "Do you ever get tired?",
];

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "ws://localhost:8787/v1/session" },
    runs: { type: "string", default: "10" },
    wav: { type: "string" },
    "cancel-after": { type: "string" },
  },
});

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (!process.env.WHISPER_CLIENT_TOKEN && existsSync(envFile)) process.loadEnvFile(envFile);
const token = process.env.WHISPER_CLIENT_TOKEN ?? process.env.DEV_CLIENT_TOKENS?.split(",")[0]?.trim();
if (!token) {
  console.error("No client token: set WHISPER_CLIENT_TOKEN or DEV_CLIENT_TOKENS in apps/proxy/.env");
  process.exit(1);
}

const runs = Number(args.runs);
const cancelAfter = args["cancel-after"] ? Number(args["cancel-after"]) : undefined;
if (args.wav) mkdirSync(args.wav, { recursive: true });

interface Result {
  turnId: number;
  ttfa?: number;
  reason: string;
  server: Extract<ServerMessage, { type: "turn_end" }>["timings"];
  cacheRead?: number;
  audioMs: number;
  text: string;
}

const ws = new WebSocket(args.url);
ws.binaryType = "nodebuffer";
const send = (m: ClientMessageInput) => ws.send(JSON.stringify(m));
let sampleRate = 24_000;

const nextMessage = (() => {
  let waiter: ((m: ServerMessage | Buffer) => void) | null = null;
  const backlog: (ServerMessage | Buffer)[] = [];
  ws.on("message", (data, isBinary) => {
    const m = isBinary ? (data as Buffer) : (JSON.parse(data.toString()) as ServerMessage);
    if (waiter) {
      const w = waiter;
      waiter = null;
      w(m);
    } else backlog.push(m);
  });
  return () =>
    new Promise<ServerMessage | Buffer>((resolve) => {
      const m = backlog.shift();
      if (m) resolve(m);
      else waiter = resolve;
    });
})();

ws.on("close", (code, reason) => {
  if (code !== 1000) console.error(`socket closed: ${code} ${reason.toString()}`);
});

await new Promise<void>((resolve, reject) => {
  ws.once("open", () => resolve());
  ws.once("error", reject);
});

send({ type: "hello", token, clientVersion: "ttfa-cli/0.0.1" });
const ready = await nextMessage();
if (Buffer.isBuffer(ready) || ready.type !== "ready") {
  console.error("handshake failed:", ready);
  process.exit(1);
}
sampleRate = ready.sampleRate;

const results: Result[] = [];
const history: { role: "user" | "assistant"; content: string }[] = [];

for (let i = 0; i < runs; i++) {
  const turnId = i + 1;
  const text = PROMPTS[i % PROMPTS.length]!;
  const pcm: Buffer[] = [];
  let reply = "";
  let ttfa: number | undefined;

  const t0 = performance.now();
  send({ type: "user_message", turnId, text, history: history.slice(-10) });
  const cancelTimer = cancelAfter !== undefined ? setTimeout(() => send({ type: "cancel", turnId }), cancelAfter) : undefined;

  for (;;) {
    const m = await nextMessage();
    if (Buffer.isBuffer(m)) {
      const frame = decodeAudioFrame(m);
      if (frame.turnId !== turnId) continue;
      ttfa ??= performance.now() - t0;
      pcm.push(Buffer.from(frame.pcm));
      continue;
    }
    if ("turnId" in m && m.turnId !== undefined && m.turnId !== turnId) continue;
    if (m.type === "text_delta") reply += m.text;
    else if (m.type === "error") {
      console.error(`  [turn ${turnId}] error ${m.code}: ${m.message}`);
      // Rejected before the turn started (rate limit, bad request): no turn_end will follow.
      if (m.code === "rate_limited" || m.code === "bad_request" || m.code === "unauthorized") {
        clearTimeout(cancelTimer);
        results.push({ turnId, reason: m.code, server: { totalMs: 0 }, audioMs: 0, text: "" });
        break;
      }
    }
    else if (m.type === "turn_end") {
      clearTimeout(cancelTimer);
      const audioBytes = pcm.reduce((n, b) => n + b.length, 0);
      results.push({
        turnId,
        ttfa,
        reason: m.reason,
        server: m.timings,
        cacheRead: m.usage?.cacheReadTokens,
        audioMs: (audioBytes / 2 / sampleRate) * 1000,
        text: reply,
      });
      if (args.wav && audioBytes) writeFileSync(join(args.wav, `turn-${turnId}.wav`), wav(Buffer.concat(pcm), sampleRate));
      break;
    }
  }

  const r = results.at(-1)!;
  console.log(
    `#${String(turnId).padStart(2)} ${r.reason.padEnd(9)} TTFA ${fmt(r.ttfa)}  ` +
      `llm ${fmt(r.server.llmFirstTokenMs)} chunk1 ${fmt(r.server.firstChunkMs)} tts ${fmt(r.server.ttsFirstAudioMs)} ` +
      `total ${fmt(r.server.totalMs)}  audio ${(r.audioMs / 1000).toFixed(1)}s` +
      (r.cacheRead !== undefined ? `  cache_read ${r.cacheRead}` : "") +
      `\n     "${r.text.trim().slice(0, 110)}"`,
  );
  history.push({ role: "user", content: text }, { role: "assistant", content: reply });
}

ws.close(1000);

const pct = (xs: number[], p: number) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const col = (pick: (r: Result) => number | undefined) =>
  results.map(pick).filter((x): x is number => x !== undefined);

console.log("\nstage                p50       p95");
for (const [name, xs] of [
  ["TTFA (client)", col((r) => r.ttfa)],
  ["LLM first token", col((r) => r.server.llmFirstTokenMs)],
  ["first TTS chunk", col((r) => r.server.firstChunkMs)],
  ["TTS first audio", col((r) => r.server.ttsFirstAudioMs)],
] as const) {
  console.log(`${name.padEnd(18)} ${fmt(pct(xs, 50)).padStart(8)}  ${fmt(pct(xs, 95)).padStart(8)}`);
}
const p50 = pct(col((r) => r.ttfa), 50);
if (p50 !== undefined) console.log(`\nTarget p50 TTFA <= 1200 ms: ${p50 <= 1200 ? "PASS" : "MISS"}`);

function fmt(ms: number | undefined): string {
  return ms === undefined ? "  -  " : `${Math.round(ms)}ms`;
}

function wav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
