import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const bool = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const Env = z
  .object({
    PORT: z.coerce.number().int().default(8787),
    /** mock = canned LLM + synthetic audio, no provider keys needed. */
    PIPELINE: z.enum(["live", "mock"]).default("mock"),
    DEV_CLIENT_TOKENS: z
      .string()
      .min(1, "DEV_CLIENT_TOKENS must list at least one client token")
      .transform((s) => s.split(",").map((t) => t.trim()).filter((t) => t.length >= 16)),
    ALLOWED_ORIGINS: z
      .string()
      .default("http://tauri.localhost,tauri://localhost")
      .transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
    TURNS_PER_MINUTE: z.coerce.number().int().positive().default(12),
    MAX_CONNECTIONS_PER_IP: z.coerce.number().int().positive().default(4),
    /** Set on cloud hosts so the client IP comes from X-Forwarded-For. */
    TRUST_PROXY: bool,

    /** Which LLM serves live replies: groq (free tier) or anthropic. */
    LLM_PROVIDER: z.enum(["groq", "anthropic"]).default("groq"),
    /** Defaults per provider: groq -> openai/gpt-oss-120b, anthropic -> claude-opus-5-5. */
    LLM_MODEL: z.string().optional(),
    LLM_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.8),
    /** Groq gpt-oss reasoning models only. */
    LLM_REASONING_EFFORT: z.enum(["low", "medium", "high"]).default("low"),

    GROQ_API_KEY: z.string().optional(),
    ANTHROPIC_API_KEY: z.string().optional(),
    LLM_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
    LLM_FAST_MODE: bool,
    LLM_MAX_TOKENS: z.coerce.number().int().positive().default(4_000),

    /** Speech-to-text for voice input (Groq-hosted Whisper; uses GROQ_API_KEY). */
    STT_MODEL: z.string().default("whisper-large-v3-turbo"),
    /** Optional language hint, e.g. "en". Empty = auto-detect. */
    STT_LANGUAGE: z.string().optional().transform((v) => v || undefined),

    ELEVENLABS_API_KEY: z.string().optional(),
    ELEVENLABS_VOICE_ID: z.string().optional(),
    ELEVENLABS_MODEL_ID: z.string().default("eleven_flash_v2_5"),
    TTS_STABILITY: z.coerce.number().min(0).max(1).default(0.7),
    TTS_SIMILARITY: z.coerce.number().min(0).max(1).default(0.8),
    TTS_STYLE: z.coerce.number().min(0).max(1).default(0),
    TTS_SPEED: z.coerce.number().min(0.7).max(1.2).default(0.92),
  })
  .superRefine((env, ctx) => {
    if (env.DEV_CLIENT_TOKENS.length === 0) {
      ctx.addIssue({ code: "custom", path: ["DEV_CLIENT_TOKENS"], message: "tokens must be at least 16 characters" });
    }
    if (env.PIPELINE === "live") {
      if (!env.GROQ_API_KEY) {
        ctx.addIssue({ code: "custom", path: ["GROQ_API_KEY"], message: "GROQ_API_KEY is required (LLM on Groq, and voice input)" });
      }
      for (const key of ["ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID"] as const) {
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: `${key} is required when PIPELINE=live` });
      }
    }
  });

export type Config = z.infer<typeof Env>;

export const DEFAULT_MODELS = {
  groq: "openai/gpt-oss-120b",
  anthropic: "claude-opus-5-5",
} as const;

export function llmModel(cfg: Config): string {
  return cfg.LLM_MODEL || DEFAULT_MODELS[cfg.LLM_PROVIDER];
}

export function loadConfig(): Config {
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid proxy configuration:\n${issues}`);
  }
  return parsed.data;
}

export function loadSystemPrompt(): string {
  // Read once and never modified at runtime: a byte-identical prefix is what makes prompt caching hit.
  return readFileSync(new URL("./persona/system-prompt.md", import.meta.url), "utf8");
}
