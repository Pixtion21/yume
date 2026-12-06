import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MouthEnvelope } from "../src/avatar/lipsync/envelope";

const FRAME = 1 / 60;

function run(env: MouthEnvelope, frames: number, rms: number, hf: number): number {
  let v = 0;
  for (let i = 0; i < frames; i++) v = env.update(rms, hf, FRAME);
  return v;
}

describe("MouthEnvelope", () => {
  it("stays closed in silence", () => {
    assert.equal(run(new MouthEnvelope(), 60, 0, 0), 0);
  });

  it("opens wide for a quiet whisper thanks to adaptive gain", () => {
    const env = new MouthEnvelope();
    // A whisper: tiny RMS, energy mostly in the high band.
    const open = run(env, 10, 0.01, 0.03);
    assert.ok(open > 0.6, `expected a clearly open mouth, got ${open}`);
  });

  it("opens fast and closes gently", () => {
    const env = new MouthEnvelope();
    const after3 = run(env, 3, 0.2, 0.2);
    assert.ok(after3 > 0.6, `attack too slow: ${after3}`);
    run(env, 30, 0.2, 0.2);
    const closing = run(env, 3, 0, 0);
    assert.ok(closing > 0.2, `release too abrupt: ${closing}`);
    const closed = run(env, 60, 0, 0);
    assert.ok(closed < 0.02, `should settle closed: ${closed}`);
  });

  it("varies with syllables instead of saturating", () => {
    const env = new MouthEnvelope();
    run(env, 30, 0.05, 0.08); // establish a peak
    const loud = run(env, 6, 0.05, 0.08);
    const soft = run(env, 6, 0.015, 0.025);
    assert.ok(loud - soft > 0.3, `loud ${loud} vs soft ${soft}`);
  });

  it("is framerate independent", () => {
    const a = new MouthEnvelope();
    const b = new MouthEnvelope();
    let va = 0;
    let vb = 0;
    for (let i = 0; i < 6; i++) va = a.update(0.1, 0.1, 1 / 60);
    for (let i = 0; i < 3; i++) vb = b.update(0.1, 0.1, 1 / 30);
    assert.ok(Math.abs(va - vb) < 0.02, `${va} vs ${vb}`);
  });
});
