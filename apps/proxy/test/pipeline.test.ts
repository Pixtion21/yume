import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeAudioFrame, encodeAudioFrame } from "@whisper/protocol";
import { Chunker } from "../src/pipeline/chunker";
import { TagParser, type ParsedEvent } from "../src/pipeline/tag-parser";
import { buildMessages } from "../src/llm/provider";
import { RateLimiter } from "../src/limits/rate-limit";
import { createTokenVerifier } from "../src/auth/dev-tokens";

/** Feed text one character at a time, like a worst-case token stream. */
function streamChunks(text: string, chunker = new Chunker()): string[] {
  const out: string[] = [];
  for (const ch of text) out.push(...chunker.push(ch));
  const rest = chunker.flush();
  if (rest) out.push(rest);
  return out;
}

describe("Chunker", () => {
  it("cuts the first chunk early at a clause boundary", () => {
    const chunks = streamChunks("Mm, hello there, sleepy one. Let's take a slow breath together and let the day go.");
    assert.equal(chunks[0], "Mm, hello there,");
  });

  it("does not split decimals or abbreviations without trailing whitespace", () => {
    const chunks = streamChunks("The value is 3.14159 exactly, which is a lovely number to think about.");
    assert.ok(chunks.every((c) => !c.endsWith("3.")));
    assert.equal(chunks.join(" "), "The value is 3.14159 exactly, which is a lovely number to think about.");
  });

  it("waits for sentence boundaries after the first chunk", () => {
    const text =
      "Hello, friend. This is the second sentence, and it has a comma. And here is a third one to finish.";
    const chunks = streamChunks(text);
    assert.deepEqual(chunks, [
      "Hello, friend.",
      "This is the second sentence, and it has a comma.",
      "And here is a third one to finish.",
    ]);
  });

  it("forces a word-boundary cut on long unpunctuated text", () => {
    const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    const chunks = streamChunks(words);
    assert.ok(chunks.length > 1);
    for (const c of chunks) assert.ok(c.length <= 200, `chunk too long: ${c.length}`);
    assert.equal(chunks.join(" "), words);
  });

  it("keeps all text across chunks", () => {
    const text = "Shh... it's alright. You've done enough for today... just rest. Okay? Okay.";
    assert.equal(streamChunks(text).join(" "), text);
  });
});

describe("TagParser", () => {
  const parseAll = (deltas: string[]) => {
    const p = new TagParser();
    const evs: ParsedEvent[] = [];
    for (const d of deltas) evs.push(...p.feed(d));
    evs.push(...p.end());
    return evs;
  };
  const textOf = (evs: ParsedEvent[]) => evs.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("");

  it("extracts expression and pause tags split across deltas", () => {
    const evs = parseAll(["Hi <ex", "pr:smi", "le>there <pau", "se:long>", "friend"]);
    assert.deepEqual(
      evs.filter((e) => e.type !== "text"),
      [
        { type: "expression", name: "smile" },
        { type: "pause", length: "long" },
      ],
    );
    assert.equal(textOf(evs), "Hi there friend");
  });

  it("drops unknown markup but keeps non-tag angle brackets", () => {
    assert.equal(textOf(parseAll(["<b>bold</b> and 1 < 2 and <3 you"])), "bold and 1 < 2 and <3 you");
  });

  it("drops an unterminated tag at end of stream", () => {
    assert.equal(textOf(parseAll(["goodnight <expr:sle"])), "goodnight ");
  });

  it("ignores invalid pause values", () => {
    const evs = parseAll(["a<pause:forever>b"]);
    assert.equal(textOf(evs), "ab");
    assert.ok(evs.every((e) => e.type === "text"));
  });
});

describe("buildMessages", () => {
  it("starts with user, merges same-role runs and appends the new text", () => {
    const msgs = buildMessages({
      history: [
        { role: "assistant", content: "stray greeting" },
        { role: "user", content: "a" },
        { role: "user", content: "b" },
        { role: "assistant", content: "c" },
      ],
      text: "d",
    });
    assert.deepEqual(msgs, [
      { role: "user", content: "a\nb" },
      { role: "assistant", content: "c" },
      { role: "user", content: "d" },
    ]);
  });

  it("merges the new text into a trailing user message", () => {
    const msgs = buildMessages({ history: [{ role: "user", content: "hello?" }], text: "are you there" });
    assert.deepEqual(msgs, [{ role: "user", content: "hello?\nare you there" }]);
  });
});

describe("audio frames", () => {
  it("round-trips header and payload", () => {
    const pcm = new Uint8Array([1, 2, 3, 4]);
    const f = decodeAudioFrame(encodeAudioFrame(0xdeadbeef, 7, pcm));
    assert.equal(f.turnId, 0xdeadbeef);
    assert.equal(f.seq, 7);
    assert.deepEqual([...f.pcm], [1, 2, 3, 4]);
  });
});

describe("RateLimiter", () => {
  it("allows `limit` hits per window", () => {
    let t = 0;
    const rl = new RateLimiter(2, 1000, () => t);
    assert.equal(rl.take("a"), true);
    assert.equal(rl.take("a"), true);
    assert.equal(rl.take("a"), false);
    assert.equal(rl.take("b"), true);
    t = 1001;
    assert.equal(rl.take("a"), true);
  });
});

describe("token verifier", () => {
  it("accepts known tokens with a stable non-secret id", () => {
    const verify = createTokenVerifier(["a-very-long-dev-token-1", "a-very-long-dev-token-2"]);
    const id = verify("a-very-long-dev-token-2");
    assert.match(id ?? "", /^client_[0-9a-f]{12}$/);
    assert.ok(!id!.includes("token"));
    assert.equal(verify("a-very-long-dev-token-2"), id);
    assert.equal(verify("nope"), null);
  });
});

import { TagParser as EarParser } from "../src/pipeline/tag-parser";
import { describe as d2, it as i2 } from "node:test";
import assertEar from "node:assert/strict";
d2("ear tags", () => {
  i2("parses <ear:...> split across deltas and rejects bad sides", () => {
    const p = new EarParser();
    const evs = [...p.feed("<e"), ...p.feed("ar:ri"), ...p.feed("ght>hi <ear:up>x"), ...p.end()];
    assertEar.deepEqual(evs.filter((e) => e.type === "expression"), [{ type: "expression", name: "ear_right" }]);
    assertEar.equal(evs.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join(""), "hi x");
  });
});

import { cleanTranscript } from "../src/stt/provider";
d2("cleanTranscript", () => {
  i2("drops Whisper's silence hallucinations but keeps real speech", () => {
    assertEar.equal(cleanTranscript(" Thank you. "), "");
    assertEar.equal(cleanTranscript("Thanks for watching!"), "");
    assertEar.equal(cleanTranscript("Thank you for helping me sleep"), "Thank you for helping me sleep");
  });
});

import { redact } from "../src/log";
d2("redact", () => {
  i2("strips provider keys from log lines", () => {
    const line = redact('{"message":"401 bad key gsk_abcdefghijklmnop1234 and sk_0123456789abcdef0123456789 Bearer abc.def.ghi-jklmnop"}');
    assertEar.ok(!/gsk_|sk_0|abc\.def/.test(line), line);
    assertEar.equal((line.match(/\[redacted\]/g) ?? []).length, 3);
  });
});
