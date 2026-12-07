import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Vad } from "../src/voice/vad";
import { floatToPcm16 } from "../src/audio/pcm16";

function feed(v: Vad, ms: number, rms: number): string[] {
  const evs: string[] = [];
  for (let t = 0; t < ms; t += 20) {
    const e = v.update(rms, 20);
    if (e) evs.push(e);
  }
  return evs;
}

describe("Vad", () => {
  it("ignores steady room noise", () => {
    const v = new Vad();
    assert.deepEqual(feed(v, 3000, 0.004), []);
  });

  it("detects speech after a moment and ends after a pause", () => {
    const v = new Vad();
    feed(v, 1000, 0.004);
    assert.deepEqual(feed(v, 1200, 0.08), ["start"]);
    assert.deepEqual(feed(v, 300, 0.004), [], "a short pause between words keeps listening");
    feed(v, 400, 0.08);
    assert.deepEqual(feed(v, 1000, 0.004), ["end"]);
  });

  it("discards a cough-length blip", () => {
    const v = new Vad();
    feed(v, 1000, 0.004);
    assert.deepEqual(feed(v, 160, 0.1), ["start"]);
    assert.deepEqual(feed(v, 1000, 0.004), ["discard"]);
  });

  it("needs a louder voice when sensitivity is raised (echo guard)", () => {
    const v = new Vad();
    feed(v, 1000, 0.004);
    v.sensitivity = 2.5;
    assert.deepEqual(feed(v, 600, 0.02), []);
    assert.deepEqual(feed(v, 600, 0.1), ["start"]);
  });
});

describe("floatToPcm16", () => {
  it("clips and converts little-endian", () => {
    const b = floatToPcm16(new Float32Array([0, 1, -1, 2]));
    const v = new DataView(b.buffer);
    assert.deepEqual([v.getInt16(0, true), v.getInt16(2, true), v.getInt16(4, true), v.getInt16(6, true)], [0, 32767, -32768, 32767]);
  });
});

import { normalizeProxyUrl } from "../src/shared/settings";
describe("normalizeProxyUrl", () => {
  it("accepts hosts, https and ws urls", () => {
    assert.equal(normalizeProxyUrl("yume-proxy.onrender.com"), "wss://yume-proxy.onrender.com/v1/session");
    assert.equal(normalizeProxyUrl("https://x.onrender.com"), "wss://x.onrender.com/v1/session");
    assert.equal(normalizeProxyUrl("ws://localhost:8787/v1/session"), "ws://localhost:8787/v1/session");
    assert.equal(normalizeProxyUrl("  "), null);
    assert.equal(normalizeProxyUrl("ftp://nope"), null);
  });
});

import { HOSTED_PROXY_URL, pickClientToken } from "../src/shared/settings";
describe("pickClientToken", () => {
  const builtIn = "built-in-token-0123456789";
  it("prefers a token the user saved", () => {
    assert.equal(pickClientToken("mine-0123456789abcdef", HOSTED_PROXY_URL, builtIn), "mine-0123456789abcdef");
  });
  it("uses the built-in token for the hosted server", () => {
    assert.equal(pickClientToken(null, HOSTED_PROXY_URL, builtIn), builtIn);
    assert.equal(pickClientToken(null, normalizeProxyUrl("yume-proxy.onrender.com")!, builtIn), builtIn);
  });
  it("never sends the built-in token to another server", () => {
    assert.equal(pickClientToken(null, "wss://someone-else.example/v1/session", builtIn), null);
    assert.equal(pickClientToken(null, "ws://localhost:8787/v1/session", builtIn), null);
  });
  it("needs a saved token when the build has none", () => {
    assert.equal(pickClientToken(null, HOSTED_PROXY_URL, null), null);
  });
});
