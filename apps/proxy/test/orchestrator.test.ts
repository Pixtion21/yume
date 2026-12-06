import { MockStt } from "../src/stt/mock";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { decodeAudioFrame, encodeAudioFrame, FRAME_MIC, type ServerMessage } from "@whisper/protocol";
import { MockLlm } from "../src/llm/mock";
import { MockTts } from "../src/tts/mock";
import type { LlmHandle, LlmProvider } from "../src/llm/provider";
import type { TtsProvider } from "../src/tts/provider";
import { REFUSAL_LINE, Turn, type ClientSink } from "../src/ws/turn-orchestrator";
import { ClientSession } from "../src/ws/session";
import { RateLimiter } from "../src/limits/rate-limit";

function recordingSink() {
  const json: ServerMessage[] = [];
  const frames: ReturnType<typeof decodeAudioFrame>[] = [];
  const sink: ClientSink = {
    json: (m) => json.push(m),
    binary: (f) => frames.push(decodeAudioFrame(f)),
  };
  return { sink, json, frames };
}

const fastLlm = () => new MockLlm({ firstTokenMs: 5, perTokenMs: 1 });
const fastTts = () => new MockTts({ firstByteMs: 5, msPerChar: 1 });

/** LLM that emits fixed deltas then finishes with the given stop reason (or throws). */
function scriptedLlm(deltas: string[], stopReason: string | Error = "end_turn"): LlmProvider {
  return {
    start(_req, onText): LlmHandle {
      const done = (async () => {
        for (const d of deltas) {
          await sleep(1);
          onText(d);
        }
        if (stopReason instanceof Error) throw stopReason;
        return {
          stopReason,
          usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 },
        };
      })();
      return { done, abort() {} };
    },
  };
}

describe("Turn", () => {
  it("streams text, expressions, audio and alignment, then turn_end", async () => {
    const { sink, json, frames } = recordingSink();
    const turn = new Turn(1, { llm: fastLlm(), tts: fastTts(), sink });
    await turn.run({ text: "hi", history: [] });

    const types = json.map((m) => m.type);
    assert.ok(types.includes("text_delta"));
    assert.ok(types.includes("expression"));
    assert.ok(types.includes("alignment"));
    assert.equal(types.at(-1), "turn_end");
    assert.ok(frames.length > 0);
    assert.deepEqual(
      frames.map((f) => f.seq),
      frames.map((_, i) => i),
    );

    const spoken = json.flatMap((m) => (m.type === "text_delta" ? [m.text] : [])).join("");
    assert.ok(!spoken.includes("<"), "tags must not reach subtitles");

    const end = json.at(-1) as Extract<ServerMessage, { type: "turn_end" }>;
    assert.equal(end.reason, "complete");
    assert.ok(end.timings.llmFirstTokenMs! <= end.timings.firstChunkMs!);
    assert.ok(end.timings.firstChunkMs! <= end.timings.ttsFirstAudioMs!);
    assert.ok(end.usage!.ttsChars > 0);
  });

  it("flushes only the first TTS chunk", async () => {
    const sent: { text: string; flush?: boolean }[] = [];
    const tts: TtsProvider = {
      sampleRate: 24_000,
      open(cb) {
        return {
          send: (text, opts) => sent.push({ text, flush: opts?.flush }),
          end: () => setImmediate(() => cb.onDone()),
          abort() {},
        };
      },
    };
    const { sink } = recordingSink();
    await new Turn(1, {
      llm: scriptedLlm(["Hello there, friend. ", "This is a second sentence that is long enough. ", "End."]),
      tts,
      sink,
    }).run({ text: "x", history: [] });
    assert.ok(sent.length >= 2);
    assert.equal(sent[0]!.flush, true);
    assert.ok(sent.slice(1).every((s) => !s.flush));
  });

  it("cancel stops all output except a single cancelled turn_end", async () => {
    const { sink, json, frames } = recordingSink();
    const turn = new Turn(9, { llm: new MockLlm({ firstTokenMs: 5, perTokenMs: 10 }), tts: fastTts(), sink });
    const running = turn.run({ text: "hi", history: [] });
    await sleep(60);
    turn.cancel();
    const countJson = json.length;
    const countFrames = frames.length;
    await running;
    await sleep(80);
    assert.equal(json.length, countJson, "no JSON after cancel");
    assert.equal(frames.length, countFrames, "no audio after cancel");
    const ends = json.filter((m) => m.type === "turn_end");
    assert.equal(ends.length, 1);
    assert.equal((ends[0] as Extract<ServerMessage, { type: "turn_end" }>).reason, "cancelled");
  });

  it("speaks a gentle line when the model refuses before saying anything", async () => {
    const { sink, json } = recordingSink();
    await new Turn(2, { llm: scriptedLlm([], "refusal"), tts: fastTts(), sink }).run({ text: "x", history: [] });
    const said = json.flatMap((m) => (m.type === "text_delta" ? [m.text] : [])).join("");
    assert.equal(said, REFUSAL_LINE);
    assert.equal((json.at(-1) as Extract<ServerMessage, { type: "turn_end" }>).reason, "refusal");
  });

  it("reports an LLM failure without leaking upstream details", async () => {
    const { sink, json } = recordingSink();
    await new Turn(3, {
      llm: scriptedLlm(["Hi"], new Error("401 secret-ish upstream detail")),
      tts: fastTts(),
      sink,
    }).run({ text: "x", history: [] });
    const err = json.find((m) => m.type === "error") as Extract<ServerMessage, { type: "error" }>;
    assert.equal(err.code, "llm_failed");
    assert.ok(!err.message.includes("secret"));
    assert.equal((json.at(-1) as Extract<ServerMessage, { type: "turn_end" }>).reason, "error");
  });
});

describe("ClientSession", () => {
  function makeSession(limit = 10) {
    const { sink, json, frames } = recordingSink();
    const closes: [number, string][] = [];
    const session = new ClientSession({
      verifyToken: (t) => (t === "good-token-xxxxxxxx" ? "client_1" : null),
      limiter: new RateLimiter(limit, 60_000),
      llm: fastLlm(),
      tts: fastTts(),
      stt: new MockStt(),
      sink,
      close: (code, reason) => closes.push([code, reason]),
      log: () => {},
    });
    return { session, json, frames, closes };
  }
  const hello = (token = "good-token-xxxxxxxx") => JSON.stringify({ type: "hello", token, clientVersion: "test" });
  const say = (turnId: number, text = "hi") => JSON.stringify({ type: "user_message", turnId, text });

  it("rejects messages before hello and bad tokens", () => {
    const a = makeSession();
    a.session.handleText(say(1));
    assert.equal(a.closes[0]?.[0], 4003);
    a.session.onClose();

    const b = makeSession();
    b.session.handleText(hello("wrong"));
    assert.equal(b.closes[0]?.[0], 4003);
    b.session.onClose();
  });

  it("barge-in: a new user_message cancels the speaking turn", async () => {
    const { session, json } = makeSession();
    session.handleText(hello());
    assert.equal(json[0]?.type, "ready");
    session.handleText(say(1));
    await sleep(20);
    session.handleText(say(2));
    await sleep(400);
    const ends = json.filter((m): m is Extract<ServerMessage, { type: "turn_end" }> => m.type === "turn_end");
    assert.deepEqual(
      ends.map((e) => [e.turnId, e.reason]),
      [
        [1, "cancelled"],
        [2, "complete"],
      ],
    );
    session.onClose();
  });

  it("enforces increasing turn ids and the rate limit", async () => {
    const { session, json } = makeSession(1);
    session.handleText(hello());
    session.handleText(say(5));
    session.handleText(say(5));
    session.handleText(say(6));
    const errs = json.filter((m): m is Extract<ServerMessage, { type: "error" }> => m.type === "error");
    assert.deepEqual(
      errs.map((e) => e.code),
      ["bad_request", "rate_limited"],
    );
    session.onClose();
  });
});

describe("ClientSession voice turns", () => {
  async function voiceSession(sttText: string) {
    const { sink, json } = recordingSink();
    const session = new ClientSession({
      verifyToken: () => "client_1",
      limiter: new RateLimiter(10, 60_000),
      llm: fastLlm(),
      tts: fastTts(),
      stt: new MockStt(sttText),
      sink,
      close: () => {},
      log: () => {},
    });
    session.handleText(JSON.stringify({ type: "hello", token: "good-token-xxxxxxxx", clientVersion: "t" }));
    return { session, json };
  }
  const tone = (ms: number) => {
    const n = Math.round((16000 * ms) / 1000);
    const b = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 5) * 8000), i * 2);
    return new Uint8Array(b);
  };
  const settle = () => new Promise((r) => setTimeout(r, 300));

  it("transcribes mic audio, then replies to it", async () => {
    const { session, json } = await voiceSession("what time is it");
    session.handleBinary(encodeAudioFrame(1, 0, tone(400), FRAME_MIC));
    session.handleBinary(encodeAudioFrame(1, 1, tone(400), FRAME_MIC));
    session.handleText(JSON.stringify({ type: "voice_end", turnId: 1, history: [] }));
    await settle();
    const t = json.find((m) => m.type === "transcript") as { text: string } | undefined;
    assert.equal(t?.text, "what time is it");
    assert.ok(json.some((m) => m.type === "text_delta"), "a reply streams after the transcript");
  });

  it("sends an empty transcript and no reply for silence", async () => {
    const { session, json } = await voiceSession("ghost words");
    session.handleBinary(encodeAudioFrame(2, 0, new Uint8Array(16000), FRAME_MIC));
    session.handleText(JSON.stringify({ type: "voice_end", turnId: 2, history: [] }));
    await settle();
    assert.equal((json.find((m) => m.type === "transcript") as { text: string }).text, "");
    assert.ok(!json.some((m) => m.type === "text_delta"));
  });
});
