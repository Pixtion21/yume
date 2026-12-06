import { pcmRms, type SttProvider } from "./provider";

/** Offline stand-in: "hears" a fixed sentence whenever the audio isn't silent. */
export class MockStt implements SttProvider {
  constructor(private readonly text = "Hello, can you hear me?") {}

  async transcribe(pcm: Buffer): Promise<{ text: string; ms: number }> {
    return { text: pcmRms(pcm) > 0.005 ? this.text : "", ms: 5 };
  }
}
