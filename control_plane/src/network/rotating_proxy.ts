import type { UpstreamProxy } from "../config/profile_schema";
import { validateDestinationUrl, type SsrfValidationOptions } from "./ssrf_policy";

export function redactProxyUrl(raw: string): string {
  const trimmed = raw.trim();
  const schemeIdx = trimmed.indexOf("://");
  const rest = schemeIdx === -1 ? trimmed : trimmed.slice(schemeIdx + 3);
  const scheme = schemeIdx === -1 ? "" : trimmed.slice(0, schemeIdx + 3);
  const qhIdx = rest.search(/[?#]/);
  const base = qhIdx === -1 ? rest : rest.slice(0, qhIdx);
  const querySuffix = qhIdx === -1 ? "" : rest.slice(qhIdx);

  const firstSlash = base.indexOf("/");
  const atBeforeSlash =
    firstSlash === -1 ? base.lastIndexOf("@") : base.lastIndexOf("@", firstSlash);
  const atIdx = atBeforeSlash !== -1 ? atBeforeSlash : base.lastIndexOf("@");
  if (atIdx === -1) return trimmed;

  const afterAt = base.slice(atIdx + 1);
  const hostSlash = afterAt.indexOf("/");
  const hostPart = hostSlash === -1 ? afterAt : afterAt.slice(0, hostSlash);
  const pathSuffix = hostSlash === -1 ? "" : afterAt.slice(hostSlash);
  return `${scheme}***:***@${hostPart}${pathSuffix}${querySuffix}`;
}

export function formatUpstreamProxyUrl(proxy: UpstreamProxy, includeCreds = true): string {
  const auth =
    includeCreds && (proxy.username || proxy.password)
      ? `${encodeURIComponent(proxy.username ?? "")}:${encodeURIComponent(proxy.password ?? "")}@`
      : "";
  const host =
    proxy.host.includes(":") && !proxy.host.startsWith("[") ? `[${proxy.host}]` : proxy.host;
  return `${proxy.protocol}://${auth}${host}:${proxy.port}`;
}

export async function triggerProxyRotation(
  rotationUrl: string,
  opts: SsrfValidationOptions & {
    fetchFn?:
      | ((
          url: string,
          init?: { redirect?: "manual" | "follow" | "error" }
        ) => Promise<{ ok: boolean; status: number; location?: string | undefined }>)
      | undefined;
  } = {}
): Promise<{ ok: boolean; status: number }> {
  const check = await validateDestinationUrl(rotationUrl, opts);
  if (!check.allowed) {
    throw new Error(`Blocked rotation URL by SSRF guard: ${check.reason}`);
  }
  const fn =
    opts.fetchFn ??
    (async (url: string, init?: { redirect?: "manual" | "follow" | "error" }) => {
      const r = await fetch(url, init);
      return { ok: r.ok, status: r.status, location: r.headers.get("location") ?? undefined };
    });
  const res = await fn(rotationUrl, { redirect: "manual" });
  if (res.status >= 300 && res.status < 400) {
    throw new Error(`Blocked HTTP redirect (${res.status}) during proxy rotation`);
  }
  return { ok: res.ok, status: res.status };
}

export function assertSafeManualLocale(locale: string, timezoneId: string): boolean {
  return locale.trim().length >= 2 && timezoneId.trim().includes("/");
}
