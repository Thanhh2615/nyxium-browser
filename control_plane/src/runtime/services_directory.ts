export interface ServiceListing {
  slug: string;
  name: string;
  category: string;
  description: string;
  badge?: "pick" | "sponsored" | null;
  url?: string;
  deal?: string;
}

export interface ServicesResult {
  services: ServiceListing[];
  source: "bundled" | "live";
}

const BUNDLED_SERVICES: ServiceListing[] = [
  {
    slug: "local-api",
    name: "Nyxium Local API (AdsPower-compatible)",
    category: "api",
    description: "14 endpoint tương thích AdsPower cho /api/v1/browser/*, /api/v1/user/*, /api/v1/group/* và /api/v2/browser-profile/*. Bật khóa API trong Cài đặt → Developer.",
    badge: "pick",
  },
  {
    slug: "mcp-agent",
    name: "Nyxium MCP Agent",
    category: "automation",
    description: "Máy chủ MCP stdio + Streamable HTTP với 22 công cụ quản trị Nyxium và 31 công cụ Playwright MCP cho AI Agent.",
    badge: "pick",
  },
  {
    slug: "runtimes",
    name: "Kho trình duyệt (Runtime Store)",
    category: "runtime",
    description: "Tải và xác thực SHA-256 các runtime: Nyxium 154, Chromium 159, Firefox 159 (Camoufox), CloakBrowser.",
  },
  {
    slug: "lan-transfer",
    name: "Chuyển hồ sơ qua LAN / QR",
    category: "mobile",
    description: "Chia sẻ hồ sơ, cookie và cấu hình sang thiết bị khác trong cùng mạng LAN bằng mã QR an toàn.",
  },
  {
    slug: "proxy-tools",
    name: "Công cụ Proxy nâng cao",
    category: "proxies",
    description: "Thay proxy hàng loạt, đánh dấu proxy lỗi, kiểm tra IP/egress chi tiết và khớp múi giờ theo GeoIP.",
  },
];

function parseServices(value: unknown): ServiceListing[] | null {
  const raw = (value as { services?: unknown } | null)?.services;
  if (!Array.isArray(raw)) return null;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const out: ServiceListing[] = [];
  for (const item of raw) {
    const entry = item as Record<string, unknown> | null;
    const slug = text(entry?.slug);
    const name = text(entry?.name);
    const category = text(entry?.category);
    const description = text(entry?.description);
    if (!slug || !name || !category || !description) continue;
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) continue;
    const urlVal = text(entry?.url);
    const dealVal = text(entry?.deal);
    out.push({
      slug,
      name,
      category,
      description,
      ...(entry?.badge === "pick" || entry?.badge === "sponsored" ? { badge: entry.badge } : {}),
      ...(urlVal !== undefined ? { url: urlVal } : {}),
      ...(dealVal !== undefined ? { deal: dealVal } : {}),
    });
  }
  return out;
}

let cached: { services: ServiceListing[]; at: number; source: "bundled" | "live" } | null = null;

export async function loadServices(fetchFn: typeof fetch = fetch, now = Date.now()): Promise<ServicesResult> {
  const liveUrl = process.env.NYXIUM_SERVICES_URL;
  if (!liveUrl) return { services: BUNDLED_SERVICES, source: "bundled" };
  if (cached && now - cached.at < 15 * 60_000) return { services: cached.services, source: cached.source };
  try {
    const response = await fetchFn(liveUrl, { credentials: "omit", signal: AbortSignal.timeout(4_000) });
    const services = response.ok ? parseServices(await response.json()) : null;
    if (services && services.length > 0) {
      cached = { services, at: now, source: "live" };
      return { services, source: "live" };
    }
  } catch {
    // Offline: fall back to the bundled catalog.
  }
  return { services: BUNDLED_SERVICES, source: "bundled" };
}
