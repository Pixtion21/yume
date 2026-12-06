import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PlayerCore, pcm16ToFloat32 } from "../src/audio/player-core";

const SR = 24_000;
const ms = (n: number) => Math.round((SR * n) / 1000);
const tone = (n: number, v = 0.5) => new Float32Array(n).fill(v);

function renderMs(core: PlayerCore, n: number) {
  const out = new Float32Array(ms(n));
  const events = core.render(out);
  return { out, events };
}

describe("PlayerCore", () => {
  it("waits for the prebuffer, then fades in without a click", () => {
    const core = new PlayerCore({ sampleRate: SR, prebufferMs: 120, fadeInMs: 8 });
    core.push(tone(ms(100)));
    const quiet = renderMs(core, 20);
    assert.deepEqual(quiet.events, []);
    assert.ok(quiet.out.every((s) => s === 0), "silent while buffering");

    core.push(tone(ms(100)));
    const { out, events } = renderMs(core, 20);
    assert.deepEqual(events, ["playing"]);
    assert.ok(out[0]! < 0.01, "first sample is near silence");
    assert.ok(Math.abs(out[ms(10)]! - 0.5) < 1e-6, "full level after the fade-in");
  });

  it("starts a short final stream without waiting for the full prebuffer", () => {
    const core = new PlayerCore({ sampleRate: SR, prebufferMs: 120 });
    core.push(tone(ms(30)));
    core.end();
    const { events } = renderMs(core, 50);
    assert.deepEqual(events, ["playing", "drained"]);
    assert.equal(core.state, "idle");
  });

  it("fades to silence before an underrun instead of cutting off", () => {
    const core = new PlayerCore({ sampleRate: SR, prebufferMs: 20, underrunFadeMs: 10 });
    core.push(tone(ms(40)));
    const { out, events } = renderMs(core, 60);
    assert.deepEqual(events, ["playing", "underrun"]);
    const lastAudible = ms(40) - 1;
    assert.ok(Math.abs(out[lastAudible]!) < 0.01, "last queued sample is faded out");
    assert.equal(core.state, "buffering");
  });

  it("stop() fades the current audio over ~60 ms and drops the queue", () => {
    const core = new PlayerCore({ sampleRate: SR, prebufferMs: 20, stopFadeMs: 60 });
    core.push(tone(ms(500)));
    renderMs(core, 40);
    core.stop();
    assert.equal(core.buffered, 0);
    const { out, events } = renderMs(core, 80);
    assert.ok(out[0]! > 0.45, "continues from the current level");
    assert.ok(out[ms(30)]! < out[0]!, "is fading");
    assert.equal(out[ms(70)], 0, "silent after the fade");
    assert.deepEqual(events, ["stopped"]);
  });

  it("plays a new stream right after stop() while the old tail fades", () => {
    const core = new PlayerCore({ sampleRate: SR, prebufferMs: 10 });
    core.push(tone(ms(200), 0.5));
    renderMs(core, 30);
    core.stop();
    core.push(tone(ms(200), -0.5));
    const { events } = renderMs(core, 100);
    assert.ok(events.includes("playing"));
    assert.ok(events.includes("stopped"));
  });

  it("drops samples beyond capacity and counts them", () => {
    const core = new PlayerCore({ sampleRate: SR, capacitySec: 0.1 });
    core.push(tone(ms(150)));
    assert.equal(core.buffered, ms(100));
    assert.equal(core.dropped, ms(50));
  });
});

describe("pcm16ToFloat32", () => {
  it("decodes little-endian int16", () => {
    const bytes = new Uint8Array([0x00, 0x80, 0xff, 0x7f, 0x00, 0x00]);
    const f = pcm16ToFloat32(bytes);
    assert.deepEqual([...f], [-1, 32767 / 32768, 0]);
  });

  it("handles an unaligned subarray", () => {
    const backing = new Uint8Array([9, 0x00, 0x40]);
    assert.deepEqual([...pcm16ToFloat32(backing.subarray(1))], [0.5]);
  });
});

