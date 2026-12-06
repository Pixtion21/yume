import { cleanTranscript, pcmToWav, type SttProvider, type SttResult } from "./provider";

export interface GroqSttOptions {
  apiKey: string;
  model: string;
  /** ISO-639-1 hint (e.g. "en"); omit to auto-detect. */
  language?: string;
  baseUrl?: string;
}

interface VerboseJson {
  text?: string;
  segments?: { text: string; no_speech_prob?: number; avg_logprob?: number }[];
}

/** Groq-hosted Whisper (OpenAI-compatible /audio/transcriptions). */
export class GroqStt implements SttProvider {
  constructor(private readonly o: GroqSttOptions) {}

  async transcribe(pcm: Buffer, sampleRate: number, signal?: AbortSignal): Promise<SttResult> {
    const started = performance.now();
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(pcmToWav(pcm, sampleRate))], { type: "audio/wav" }), "voice.wav");
    form.append("model", this.o.model);
    form.append("response_format", "verbose_json");
    form.append("temperature", "0");
    if (this.o.language) form.append("language", this.o.language);

    const res = await fetch(`${this.o.baseUrl ?? "https://api.groq.com/openai/v1"}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.o.apiKey}` },
      body: form,
      signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Groq STT ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as VerboseJson;
    // Keep only segments Whisper believes contain speech.
    const text = json.segments
      ? json.segments.filter((s) => (s.no_speech_prob ?? 0) < 0.6).map((s) => s.text).join("")
      : (json.text ?? "");
    return { text: cleanTranscript(text), ms: Math.round(performance.now() - started) };
  }
}
