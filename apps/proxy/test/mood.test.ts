import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ClientMessage, type MoodInput, type ServerMessage } from "@whisper/protocol";
import { TagParser, type ParsedEvent } from "../src/pipeline/tag-parser";
import { moodLine, type LlmProvider, type LlmRequest } from "../src/llm/provider";
import { MOOD_VOICE, voiceSettingsFor } from "../src/tts/mood-voice";
import type { TtsOpenOptions, TtsProvider } from "../src/tts/provider";
import { MockTts } from "../src/tts/mock";
import { Turn } from "../src/ws/turn-orchestrator";

const feedAll = (parts: string[]): ParsedEvent[] => {
  const p = new TagParser();
  return [...parts.flatMap((x) => p.feed(x)), ...p.end()];
};
const text = (evs: ParsedEvent[]) => evs.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");

describe("mood tags", () => {
  it("turns <mood:happy> into a mood_happy event and never speaks it", () => {
    const evs = feedAll(["<mood:happy>Oh, ", "that's wonderful!"]);
    assert.deepEqual(evs[0], { type: "expression", name: "mood_happy" });
    assert.equal(text(evs), "Oh, that's wonderful!");
  });

  it("handles a mood tag split across deltas", () => {
    const evs = feedAll(["Hm <mo", "od:sl", "eepy>yes"]);
    assert.ok(evs.some((e) => e.type === "expression" && e.name === "mood_sleepy"));
    assert.equal(text(evs), "Hm yes");
  });

  it("drops unknown moods silently", () => {
    const evs = feedAll(["<mood:furious>Okay."]);
    assert.ok(!evs.some((e) => e.type === "expression"));
    assert.equal(text(evs), "Okay.");
  });

  it("drops a truncated mood tag at the end of the stream", () => {
    assert.equal(text(feedAll(["Bye <mood:ha"])), "Bye ");
  });
});

describe("voiceSettingsFor", () => {
  const base = { stability: 0.7, similarity_boost: 0.8, style: 0, use_speaker_boost: false, speed: 0.92 };

  it("leaves the voice alone when calm or without a mood", () => {
    assert.deepEqual(voiceSettingsFor(base, undefined), base);
    assert.deepEqual(voiceSettingsFor(base, { name: "calm", intensity: 1 }), base);
  });

  it("makes happy and excited livelier and sleepy slower, scaled by intensity", () => {
    const excited = voiceSettingsFor(base, { name: "excited", intensity: 1 });
    assert.ok(excited.stability < base.stability && excited.speed! > base.speed);
    const sleepy = voiceSettingsFor(base, { name: "sleepy", intensity: 1 });
    assert.ok(sleepy.speed! < base.speed && sleepy.stability > base.stability);
    const halfHappy = voiceSettingsFor(base, { name: "happy", intensity: 0.5 });
    assert.equal(halfHappy.stability, Math.round((0.7 + MOOD_VOICE.happy.stability * 0.5) * 1000) / 1000);
    assert.equal(halfHappy.similarity_boost, base.similarity_boost);
  });

  it("stays inside ElevenLabs' ranges", () => {
    const extreme = { ...base, stability: 0.02, style: 0.95, speed: 1.19 };
    const v = voiceSettingsFor(extreme, { name: "excited", intensity: 1 });
    assert.ok(v.stability >= 0 && v.style <= 1 && v.speed! <= 1.2);
  });
});

describe("moodLine", () => {
  it("says nothing when she's calm or the mood has nearly faded", () => {
    assert.equal(moodLine(undefined), null);
    assert.equal(moodLine({ name: "calm", intensity: 0 }), null);
    assert.equal(moodLine({ name: "sad", intensity: 0.1 }), null);
  });

  it("describes the mood and its strength", () => {
    assert.match(moodLine({ name: "happy", intensity: 0.9 })!, /strongly happy/);
    assert.match(moodLine({ name: "shy", intensity: 0.3 })!, /a little shy/);
  });
});

describe("protocol mood field", () => {
  it("accepts an optional mood on user_message and voice_end", () => {
    const m = ClientMessage.parse({ type: "user_message", turnId: 1, text: "hi", mood: { name: "sad", intensity: 0.5 } });
    assert.deepEqual(m.type === "user_message" && m.mood, { name: "sad", intensity: 0.5 });
    const v = ClientMessage.parse({ type: "voice_end", turnId: 2 });
    assert.equal(v.type === "voice_end" && v.mood, undefined);
  });

  it("rejects an unknown mood or an out-of-range intensity", () => {
    assert.throws(() => ClientMessage.parse({ type: "user_message", turnId: 1, text: "hi", mood: { name: "angry", intensity: 1 } }));
    assert.throws(() => ClientMessage.parse({ type: "user_message", turnId: 1, text: "hi", mood: { name: "sad", intensity: 2 } }));
  });
});

describe("Turn with a mood", () => {
  it("passes the mood to both the voice and the model", async () => {
    let ttsOpts: TtsOpenOptions | undefined;
    let llmReq: LlmRequest | undefined;
    const mock = new MockTts({ firstByteMs: 1, msPerChar: 1 });
    const tts: TtsProvider = { sampleRate: mock.sampleRate, open: (cb, opts) => ((ttsOpts = opts), mock.open(cb)) };
    const llm: LlmProvider = {
      start(req, onText) {
        llmReq = req;
        onText("<mood:happy>Yay!");
        return { done: Promise.resolve({ stopReason: "end_turn", usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } }), abort() {} };
      },
    };
    const json: ServerMessage[] = [];
    const mood: MoodInput = { name: "excited", intensity: 0.8 };
    await new Turn(1, { llm, tts, sink: { json: (m) => json.push(m), binary() {} } }).run({ text: "guess what", history: [], mood });
    assert.deepEqual(ttsOpts?.mood, mood);
    assert.deepEqual(llmReq?.mood, mood);
    const ev = json.find((m) => m.type === "expression");
    assert.deepEqual(ev && { name: ev.name, atChar: ev.atChar }, { name: "mood_happy", atChar: 0 });
  });
});

describe("model control tokens", () => {
  it("never shows or speaks tokens like <|eot|>", () => {
    assert.equal(text(feedAll(["How are you feeling?", "<|eot|>"])), "How are you feeling?");
    assert.equal(text(feedAll(["Hi<|e", "nd|> there"])), "Hi there");
    assert.equal(text(feedAll(["I <3 you"])), "I <3 you", "ordinary '<' text survives");
  });
});
