import { test } from "node:test";
import assert from "node:assert/strict";
import { speechText } from "../src/pipeline/speech-text";

test("the six seven meme is spoken as words", () => {
  assert.equal(speechText("67!!"), "six seven!!");
  assert.equal(speechText("67"), "six seven");
  assert.equal(speechText("6 7!"), "six seven!");
  assert.equal(speechText("6-7, that's the vibe."), "six seven, that's the vibe.");
  assert.equal(speechText("Ha. 67! How's your day?"), "Ha. six seven! How's your day?");
  assert.equal(speechText('You said "67" again.'), 'You said "six seven" again.');
});

test("ordinary numbers are left alone", () => {
  for (const s of ["I'm 67.", "That's 67 years.", "Room 167!", "670 steps.", "6 7 8 9.", "6-7 people came."]) {
    assert.equal(speechText(s), s);
  }
});
