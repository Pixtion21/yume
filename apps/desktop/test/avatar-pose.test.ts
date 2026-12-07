import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ExpressionBlender, type ExpressionName } from "../src/avatar/expressions";
import { ASMR_MOOD, armPose, computePose, gestureTarget } from "../src/avatar/svg/pose";

function poseWith(name: ExpressionName) {
  const blender = new ExpressionBlender();
  blender.set(name, 0);
  return computePose({
    timeSec: 0,
    blink: 1,
    lookX: 0,
    lookY: 0,
    mouthOpen: 0,
    mouthForm: 0,
    expr: blender.sample(1000), // fully faded in, still within the hold
    mood: ASMR_MOOD,
    speaking: false,
  });
}

describe("SVG avatar expressions", () => {
  it("smiling raises the lower lids into crescent eyes", () => {
    assert.equal(poseWith("neutral").lowerLid, 0);
    assert.ok(poseWith("smile").lowerLid > 0.6);
  });

  it("surprise widens the eyes and shrinks the irises", () => {
    const p = poseWith("surprised");
    assert.ok(p.eyeOpen > 1);
    assert.ok(p.irisScale < 1);
    assert.ok(p.browY < poseWith("neutral").browY, "brows go up");
  });

  it("concern tilts the inner brows up and turns the mouth down", () => {
    const p = poseWith("concerned");
    assert.ok(p.browAngle < -5);
    // Closed mouth: corners (first point) sit below the neutral corners.
    const cornerY = (d: string) => Number(d.split(" ")[2]);
    assert.ok(cornerY(p.mouthPath) > cornerY(poseWith("neutral").mouthPath));
  });
});

describe("SVG avatar arms", () => {
  it("rests the hands together when quiet", () => {
    assert.equal(gestureTarget(3, false), 0);
    const a = armPose(0, 0, 0);
    assert.ok(Math.abs(a.L.fore) < 1 && Math.abs(a.R.fore) < 1);
  });

  it("lifts one hand while speaking", () => {
    const lifts = Array.from({ length: 40 }, (_, i) => gestureTarget(i * 0.5, true));
    assert.ok(lifts.some((v) => v === 1), "gestures sometimes");
    assert.ok(lifts.some((v) => v < 1), "and rests sometimes");
    assert.ok(armPose(0, 0, 1).L.fore < -20, "forearm rotates up");
  });
});
