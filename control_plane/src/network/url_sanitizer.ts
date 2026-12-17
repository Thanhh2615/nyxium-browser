import { validateDestinationUrl, type SsrfValidationOptions } from "./ssrf_policy";

export const TRACKING_QUERY_PARAMS: ReadonlySet<string> = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "gbraid",
  "wbraid",
  "msclkid",
  "mc_eid",
  "mc_cid",
  "igshid",
  "si",
  "yclid",
  "ttclid",
  "twclid",
  "s_kwcid",
  "_hsenc",
  "_hsmi",
  "_tok",
  "hubspot_tok",
  "vero_id",
  "oly_enc_id",
  "oly_anon_id",
]);

export interface SanitizedUrlResult {
  url: string;
  strippedCount: number;
}

export function sanitizeNavigationUrl(rawUrl: string): SanitizedUrlResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { url: rawUrl, strippedCount: 0 };
  }

  const proto = parsed.protocol.toLowerCase();
  if (proto !== "http:" && proto !== "https:") {
    return { url: rawUrl, strippedCount: 0 };
  }

  const keysToDelete = new Set<string>();
  let strippedCount = 0;
  for (const key of parsed.searchParams.keys()) {
    const low = key.toLowerCase();
    if (low.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(low)) {
      keysToDelete.add(key);
      strippedCount += 1;
    }
  }

  if (strippedCount === 0) {
    return { url: rawUrl, strippedCount: 0 };
  }

  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }

  return {
    url: parsed.toString(),
    strippedCount,
  };
}

export async function validateSafeStartUrl(
  rawUrl: string,
  opts: SsrfValidationOptions = {}
): Promise<string> {
  if (typeof rawUrl !== "string") {
    throw new Error("startUrl must be a string");
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    throw new Error("startUrl must not be empty");
  }
  if (trimmed.startsWith("-")) {
    throw new Error("startUrl must not start with '-' (CLI flag injection blocked)");
  }
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) {
    throw new Error("startUrl contains invalid control or backslash characters");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid startUrl: ${trimmed}`);
  }

  const proto = parsed.protocol.toLowerCase();
  if (proto !== "http:" && proto !== "https:") {
    throw new Error(`Unsupported startUrl scheme "${proto}": only http:// and https:// are allowed`);
  }

  const ssrf = await validateDestinationUrl(trimmed, opts);
  if (!ssrf.allowed) {
    throw new Error(`Blocked startUrl by SSRF guard: ${ssrf.reason}`);
  }
  return trimmed;
}
