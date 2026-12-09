/**
 * Last touch-ups to a chunk before it is sent to the voice. The chat still shows the
 * original text; only what she says out loud changes.
 */

/**
 * The "six seven" meme: "67", "6 7", "6-7" or "6, 7" standing on its own (start of the
 * chunk, a new sentence or inside quotes, and followed by punctuation or the end).
 * Read as digits the voice would say "sixty-seven". A real number in a sentence, such as
 * "I'm 67." or "67 years", doesn't match and is left alone.
 */
const SIX_SEVEN = /(^|[.!?…]\s+|["“‘'(]\s*)6(?:\s*[-–,]?\s*)7(?=\s*(?:[.!?…,"”’')]|$))/g;

export function speechText(chunk: string): string {
  return chunk.replace(SIX_SEVEN, "$1six seven");
}
