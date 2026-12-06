export interface SttResult {
  text: string;
  /** Wall time of the transcription request. */
  ms: number;
}

export interface SttProvider {
  /** Transcribe mono PCM16LE audio. Resolves with "" when nothing was said. */
  transcribe(pcm: Buffer, sampleRate: number, signal?: AbortSignal): Promise<SttResult>;
}

/** RMS of PCM16LE audio, 0..1. */
export function pcmRms(pcm: Buffer): number {
  const n = Math.floor(pcm.byteLength / 2);
  if (!n) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = pcm.readInt16LE(i * 2) / 32768;
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

/** Minimal 44-byte WAV header + data. */
export function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.byteLength, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([h, pcm]);
}

/**
 * Whisper invents text on silence or breaths ("Thank you.", "Thanks for watching!").
 * Drop those when they are the whole utterance.
 */
const HALLUCINATIONS = [
  /^(thank you|thanks)( (so much|very much|for watching|for listening))?[.!]*$/i,
  /^(bye|bye-bye|you)[.!]*$/i,
  /^\[?(music|silence|blank_audio|inaudible)\]?$/i,
  /^[.\s…]*$/,
];

export function cleanTranscript(text: string): string {
  const t = text.trim().replace(/\s+/g, " ");
  return HALLUCINATIONS.some((re) => re.test(t)) ? "" : t;
}
