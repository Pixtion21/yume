import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decay, HALF_LIFE_MS, loadMood, moodInput, saveMood, setMood } from "../src/shared/mood";
import { ExpressionBlender, NO_EFFECTS } from "../src/avatar/expressions";
import { ASMR_MOOD, computePose, MOOD_POSES, moodPose, restingWeights } from "../src/avatar/svg/pose";

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("mood state", () => {
  it("starts strong and halves every half-life", () => {
    const s = setMood("happy", 0);
    assert.equal(s.intensity, 1);
    const later = decay(s, HALF_LIFE_MS);
    assert.equal(later.name, "happy");
    assert.ok(Math.abs(later.intensity - 0.5) < 1e-9);
  });

  it("settles back to calm once faint", () => {
    const s = decay(setMood("sad", 0), HALF_LIFE_MS * 2.1);
    assert.deepEqual({ name: s.name, intensity: s.intensity }, { name: "calm", intensity: 0 });
  });

  it("setting calm clears the mood", () => {
    assert.equal(setMood("calm", 5).intensity, 0);
  });

  it("survives a restart, minus the time that passed", () => {
    const storage = memoryStorage();
    saveMood(setMood("shy", 1_000), storage);
    const back = loadMood(1_000 + HALF_LIFE_MS, storage);
    assert.equal(back.name, "shy");
    assert.ok(Math.abs(back.intensity - 0.5) < 1e-9);
    assert.equal(loadMood(1_000 + HALF_LIFE_MS * 5, storage).name, "calm", "hours later she's calm again");
  });

  it("ignores junk or unknown moods in storage", () => {
    const storage = memoryStorage();
    storage.setItem("yume.mood", '{"name":"furious","intensity":1,"at":0}');
    assert.equal(loadMood(0, storage).name, "calm");
    storage.setItem("yume.mood", "not json");
    assert.equal(loadMood(0, storage).name, "calm");
  });

  it("a clock that went backwards doesn't strengthen her mood", () => {
    const storage = memoryStorage();
    saveMood({ name: "sad", intensity: 0.6, at: 10_000 }, storage);
    assert.equal(loadMood(0, storage).intensity, 0.6);
  });

  it("rounds what it sends with a turn", () => {
    assert.deepEqual(moodInput({ name: "happy", intensity: 0.4567, at: 0 }), { name: "happy", intensity: 0.46 });
  });
});

describe("mood on the avatar", () => {
  const pose = (blender: ExpressionBlender, at: number, mood = ASMR_MOOD) =>
    computePose({ timeSec: 0, blink: 1, lookX: 0, lookY: 0, mouthOpen: 0, mouthForm: 0, expr: blender.sample(at), mood, speaking: false });

  it("calm at full intensity is the default ASMR posture; other moods move away from it", () => {
    assert.deepEqual(moodPose("calm", 1), ASMR_MOOD);
    assert.deepEqual(moodPose("sleepy", 0), ASMR_MOOD);
    assert.ok(moodPose("sleepy", 1).sleepy > ASMR_MOOD.sleepy);
    assert.ok(moodPose("excited", 1).idleSpeed > ASMR_MOOD.idleSpeed);
    assert.equal(moodPose("shy", 0.5).blush, (ASMR_MOOD.blush + MOOD_POSES.shy.blush) / 2);
  });

  it("relaxes back to the mood's face at partial strength, not neutral", () => {
    const b = new ExpressionBlender();
    b.setResting("smile", 0.5, 0);
    const resting = pose(b, 1000);
    const full = new ExpressionBlender();
    full.set("smile", 0);
    assert.ok(resting.lowerLid > 0.1, "a faint smile");
    assert.ok(resting.lowerLid < pose(full, 1000).lowerLid, "but softer than a full smile");

    // A sentence expression plays on top, then fades back to the mood's face.
    b.set("surprised", 2000);
    assert.ok(pose(b, 2500).eyeOpen > 1);
    b.sample(9000); // hold expired
    assert.ok(Math.abs(pose(b, 10_000).lowerLid - resting.lowerLid) < 1e-9);
  });

  it("only shows a mood's tear when the feeling is strong", () => {
    assert.equal(restingWeights(0.5).effects, 0);
    assert.ok(restingWeights(1).effects > 0.5);
    const b = new ExpressionBlender();
    const w = restingWeights(1);
    b.setResting("sad", w.face, 0, w.effects);
    assert.ok(pose(b, 1000).effects.tear > 0.5);
  });
});

describe("new expressions", () => {
  const p = (name: Parameters<ExpressionBlender["set"]>[0]) => {
    const b = new ExpressionBlender();
    b.set(name, 0);
    return computePose({ timeSec: 0.1, blink: 1, lookX: 0, lookY: 0, mouthOpen: 0, mouthForm: 0, expr: b.sample(1000), mood: ASMR_MOOD, speaking: false });
  };

  it("each draws its effect, and neutral draws none", () => {
    assert.deepEqual(p("neutral").effects, NO_EFFECTS);
    assert.equal(p("sad").effects.tear, 1);
    assert.equal(p("pouty").effects.anger, 1);
    assert.equal(p("excited").effects.sparkle, 1);
    assert.equal(p("embarrassed").effects.sweat, 1);
  });

  it("laughing closes the eyes into smiles and bounces", () => {
    const laugh = p("laugh");
    assert.ok(laugh.eyeOpen < 0.12 && laugh.eyeSmile > 0.3, "^ ^ eyes");
    assert.ok(laugh.headY < p("neutral").headY, "bounced up");
  });

  it("sad and pouty turn the mouth down", () => {
    const cornerY = (d: string) => Number(d.split(" ")[2]);
    const neutral = cornerY(p("neutral").mouthPath);
    assert.ok(cornerY(p("sad").mouthPath) > neutral);
    assert.ok(cornerY(p("pouty").mouthPath) > neutral);
  });
});
