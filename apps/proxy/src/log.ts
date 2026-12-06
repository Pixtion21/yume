/** Patterns for provider secrets that must never reach logs, even inside error messages. */
const SECRET_PATTERNS = [
  /\bgsk_[A-Za-z0-9]{10,}/g, // Groq
  /\bsk-[A-Za-z0-9_-]{10,}/g, // Anthropic / OpenAI style
  /\bsk_[A-Za-z0-9]{20,}/g, // ElevenLabs
  /\b(?:bearer|xi-api-key[:=]?)\s+[A-Za-z0-9._-]{10,}/gi,
];

export function redact(text: string): string {
  let out = text;
  for (const re of SECRET_PATTERNS) out = out.replace(re, "[redacted]");
  return out;
}

/** One JSON line per event. Values are redacted; message content is never passed in. */
export function log(event: string, data: Record<string, unknown> = {}): void {
  console.log(redact(JSON.stringify({ t: new Date().toISOString(), event, ...data })));
}
