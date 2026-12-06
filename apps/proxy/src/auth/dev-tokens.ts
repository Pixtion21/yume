import { createHash, timingSafeEqual } from "node:crypto";

/**
 * M0 auth: static client tokens from DEV_CLIENT_TOKENS (comma-separated).
 * Replaced in M5 by short-lived JWT access tokens + rotating refresh tokens.
 *
 * Returns a stable, non-secret client id (token hash prefix) for rate limiting
 * and logs, or null if the token is not recognised.
 */
export function createTokenVerifier(tokens: string[]) {
  const digests = tokens.map((t) => sha256(t));
  return (presented: string): string | null => {
    const d = sha256(presented);
    // Compare against every token without early exit to keep timing uniform.
    let match = false;
    for (const known of digests) match = timingSafeEqual(known, d) || match;
    return match ? `client_${d.toString("hex").slice(0, 12)}` : null;
  };
}

function sha256(s: string): Buffer {
  return createHash("sha256").update(s, "utf8").digest();
}
