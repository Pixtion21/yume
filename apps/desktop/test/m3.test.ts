import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { charToShape, VisemeTrack } from "../src/avatar/lipsync/visemes";
import { ExpressionBlender } from "../src/avatar/expressions";
import { SpeechTimeline } from "../src/overlay/speech-timeline";
import { PlayerCore } from "../src/audio/player-core";

const SR = 24000;
const pcmBytes = (ms: number) => Math.round((SR * ms) / 1000) * 2;

describe("visemes", () => {
  it("maps letters to plausible shapes", () => {
    assert.ok(charToShape("a")!.open > charToShape("i")!.open);
    assert.ok(charToShape("o")!.form < 0 && charToShape("i")!.form > 0);
    assert.equal(charToShape("m")!.open, 0);
    assert.equal(charToShape(" "), null);
  });

  it("follows character timing and rests in gaps", () => {
    const t = new VisemeTrack();
    // "ma  o": m 0-80, a 80-200, (gap), o 400-520
    t.add(["m", "a", " ", " ", "o"], [0, 80, 200, 300, 400], [80, 120, 100, 100, 120], 0);
    assert.equal(t.sample(40)!.open, 0);
    assert.ok(t.sample(140)!.open > 0.8);
    assert.ok(t.sample(300)!.open < 0.1, "mouth closes in the pause");
    assert.ok(t.sample(460)!.form < -0.5, "rounded for o");
    assert.equal(t.sample(5000), null);
  });
});

describe("SpeechTimeline", () => {
  it("offsets each alignment chunk by where its audio starts", () => {
    const tl = new SpeechTimeline(SR);
    tl.audio(0, pcmBytes(1000));
    tl.alignment(0, ["h", "i"], [0, 100], [100, 200]);
    tl.audio(1, pcmBytes(1000));
    tl.alignment(1, ["o"], [50], [200]);
    assert.ok(tl.mouth(1100)!.form < -0.5, "second chunk's o lands at 1050ms+");
  });

  it("does not double-offset chunks whose times are already absolute", () => {
    const tl = new SpeechTimeline(SR);
    tl.audio(0, pcmBytes(1000));
    tl.alignment(0, ["a"], [0], [900]);
    tl.audio(1, pcmBytes(1000));
    tl.alignment(1, ["o"], [1050], [200]);
    assert.ok(tl.mouth(1100)!.form < -0.5);
  });

  it("releases expressions when playback reaches their character", () => {
    const tl = new SpeechTimeline(SR);
    tl.expression("smile", 0);
    tl.expression("shy", 3);
    tl.audio(0, pcmBytes(1000));
    tl.alignment(0, ["h", "i", " ", "y", "o"], [0, 100, 200, 300, 400], [100, 100, 100, 100, 100]);
    assert.deepEqual(tl.dueExpressions(0), ["smile"]);
    assert.deepEqual(tl.dueExpressions(250), []);
    assert.deepEqual(tl.dueExpressions(320), ["shy"]);
    assert.deepEqual(tl.dueExpressions(999), []);
  });
});

describe("ExpressionBlender", () => {
  it("fades in, holds, then relaxes back to neutral", () => {
    const b = new ExpressionBlender();
    b.set("smile", 0);
    assert.ok(b.sample(0).mouthForm < 0.05);
    assert.ok(b.sample(400).mouthForm > 0.75);
    b.sample(20000); // hold expired: starts relaxing here
    assert.ok(b.sample(20200).mouthForm < 0.75);
    assert.ok(Math.abs(b.sample(21000).mouthForm) < 0.05);
  });
});

describe("PlayerCore playback clock", () => {
  it("counts played samples and resets on stop", () => {
    const core = new PlayerCore({ sampleRate: SR, prebufferMs: 0 });
    core.push(new Float32Array(1000));
    core.render(new Float32Array(128));
    assert.equal(core.played, 128);
    core.stop();
    assert.equal(core.played, 0);
  });
});
