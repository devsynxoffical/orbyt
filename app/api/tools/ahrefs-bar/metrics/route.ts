import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMockMode } from "@/lib/config";
import { decryptCookiesToHeader } from "@/lib/crypto/cookies";
import { getUserCreditSummary } from "@/lib/data/credits";

export const dynamic = "force-dynamic";

type AhrefsMetrics = {
  dr: number | null;
  ur: number | null;
  backlinks: number | null;
  refDomains: number | null;
  organicTraffic: number | null;
  organicKeywords: number | null;
};

type CachedEntry = {
  metrics: AhrefsMetrics;
  expiresAt: number;
};

const metricsCache = new Map<string, CachedEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

function normalizeTargetUrl(raw: string): { url: URL; domain: string; cacheKey: string } | null {
  try {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    );
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!domain || domain === "localhost" || domain === "127.0.0.1") return null;
    return {
      url: parsed,
      domain,
      cacheKey: `${domain}${parsed.pathname}`.toLowerCase(),
    };
  } catch {
    return null;
  }
}

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function buildOpenInAhrefsUrl(
  tool: {
    slug: string;
    launchUrl: string | null;
    proxySubdomain: string | null;
    launchMode: string;
  } | null,
  targetUrl: string
): string {
  const encoded = encodeURIComponent(targetUrl);
  if (tool && tool.launchMode === "PROXY") {
    const sub = (tool.proxySubdomain || "ahr").toLowerCase();
    const baseDomain = (
      process.env.SESSION_TOOLS_BASE_DOMAIN || "orbytrush.com"
    )
      .toLowerCase()
      .replace(/^\./, "");
    return `https://${sub}.${baseDomain}/site-explorer/overview/v2/subdomains/live?target=${encoded}`;
  }
  if (tool?.launchUrl) {
    try {
      const origin = new URL(tool.launchUrl).origin;
      return `${origin}/site-explorer/overview/v2/subdomains/live?target=${encoded}`;
    } catch {
      // fall through
    }
  }
  return `https://ahr.orbytrush.com/site-explorer/overview/v2/subdomains/live?target=${encoded}`;
}

function extractNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return Math.round(v);
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) {
      return Math.round(Number(v));
    }
  }
  return null;
}

async function fetchUpstreamAhrefsMetrics(
  upstreamOrigin: string,
  cookieHeader: string,
  targetUrl: string
): Promise<{ metrics: AhrefsMetrics | null; reason?: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    const endpoint = `${upstreamOrigin}/v4/seGetMetrics?input=${encodeURIComponent(
      JSON.stringify({
        args: {
          url: targetUrl,
          mode: "subdomains",
          protocol: "both",
        },
      })
    )}`;

    const res = await fetch(endpoint, {
      method: "GET",
      headers: {
        cookie: cookieHeader,
        accept: "application/json, text/plain, */*",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        referer: `${upstreamOrigin}/site-explorer`,
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return {
          metrics: null,
          reason:
            "Upstream Ahrefs session requires refresh or Cloudflare verification. Click Open in Ahrefs to view full metrics.",
        };
      }
      return {
        metrics: null,
        reason: `Upstream Ahrefs returned HTTP ${res.status}. Click Open in Ahrefs to view full metrics.`,
      };
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) {
      return {
        metrics: null,
        reason:
          "Upstream returned non-JSON response (possible Cloudflare check). Click Open in Ahrefs to inspect directly.",
      };
    }

    const json = (await res.json()) as unknown;
    const payload = Array.isArray(json)
      ? ((json[1] ?? json[0]) as Record<string, unknown> | undefined)
      : (json as Record<string, unknown> | undefined);

    if (!payload || typeof payload !== "object") {
      return { metrics: null, reason: "No metrics returned for this URL." };
    }

    const nested =
      (payload.metrics as Record<string, unknown> | undefined) ??
      (payload.data as Record<string, unknown> | undefined) ??
      payload;

    const metrics: AhrefsMetrics = {
      dr: extractNumber(nested, ["domainRating", "domain_rating", "dr"]),
      ur: extractNumber(nested, ["urlRating", "url_rating", "ur"]),
      backlinks: extractNumber(nested, ["backlinks", "liveBacklinks", "backlinks_count"]),
      refDomains: extractNumber(nested, ["refdomains", "refDomains", "referring_domains"]),
      organicTraffic: extractNumber(nested, ["orgTraffic", "organicTraffic", "organic_traffic"]),
      organicKeywords: extractNumber(nested, ["orgKeywords", "organicKeywords", "organic_keywords"]),
    };

    const hasAny = Object.values(metrics).some((v) => v !== null);
    if (!hasAny) {
      return { metrics: null, reason: "Metrics unavailable for this URL." };
    }

    return { metrics };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      metrics: null,
      reason: isAbort
        ? "Upstream Ahrefs request timed out."
        : "Could not reach upstream Ahrefs right now.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Please sign in to Orbyt Rush first.", code: "UNAUTHENTICATED" },
      { status: 401 }
    );
  }

  let body: { url?: string };
  try {
    body = (await request.json()) as { url?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const target = normalizeTargetUrl(body.url ?? "");
  if (!target) {
    return NextResponse.json({ error: "Invalid target URL" }, { status: 400 });
  }

  if (isMockMode()) {
    return NextResponse.json({
      ok: true,
      cached: false,
      charged: false,
      metricsAvailable: true,
      domain: target.domain,
      metrics: {
        dr: 72,
        ur: 38,
        backlinks: 14200,
        refDomains: 840,
        organicTraffic: 28500,
        organicKeywords: 4120,
      },
      openInAhrefsUrl: `https://ahr.orbytrush.com/site-explorer/overview/v2/subdomains/live?target=${encodeURIComponent(
        target.url.toString()
      )}`,
      credits: {
        ahrefsCredits: 100,
        creditBalance: 50,
        totalAvailable: 150,
        usedToday: 0,
        dailyLimit: 50,
      },
    });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      role: true,
      status: true,
      ahrefsCredits: true,
      creditBalance: true,
      ahrefsDailyLimit: true,
    },
  });

  if (!user || user.status !== "ACTIVE") {
    return NextResponse.json(
      { error: "Your account is not active." },
      { status: 403 }
    );
  }

  const ahrefsTool = await prisma.tool.findFirst({
    where: {
      OR: [
        { slug: "ahrefs" },
        { proxySubdomain: "ahr" },
        { slug: { contains: "ahref", mode: "insensitive" } },
      ],
      active: true,
    },
    include: {
      accounts: {
        where: { active: true },
        orderBy: { updatedAt: "desc" },
        take: 1,
      },
    },
  });

  if (user.role !== "ADMIN" && ahrefsTool) {
    const now = new Date();
    const access = await prisma.userToolAccess.findFirst({
      where: {
        userId: user.id,
        toolId: ahrefsTool.id,
        status: "ACTIVE",
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    if (!access) {
      return NextResponse.json(
        {
          error: "You do not have active Ahrefs access. Subscribe or purchase Ahrefs in your dashboard.",
          code: "NO_TOOL_ACCESS",
        },
        { status: 403 }
      );
    }
  }

  const openInAhrefsUrl = buildOpenInAhrefsUrl(
    ahrefsTool
      ? {
          slug: ahrefsTool.slug,
          launchUrl: ahrefsTool.launchUrl,
          proxySubdomain: ahrefsTool.proxySubdomain,
          launchMode: ahrefsTool.launchMode,
        }
      : null,
    target.url.toString()
  );

  // Return cached metrics without charging again
  const cached = metricsCache.get(target.cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    const summary = await getUserCreditSummary(user.id, 1);
    return NextResponse.json({
      ok: true,
      cached: true,
      charged: false,
      metricsAvailable: true,
      domain: target.domain,
      metrics: cached.metrics,
      openInAhrefsUrl,
      credits: {
        ahrefsCredits: summary.ahrefsCredits,
        creditBalance: summary.creditBalance,
        totalAvailable: summary.totalCredits,
        usedToday: summary.usedTodayAhrefs,
        dailyLimit: user.ahrefsDailyLimit ?? ahrefsTool?.dailyCreditLimit ?? null,
      },
    });
  }

  const cost = Math.max(1, ahrefsTool?.creditCostPerAction ?? 1);
  const dayStart = startOfUtcDay();
  const usedAgg = await prisma.creditTransaction.aggregate({
    where: {
      userId: user.id,
      pool: "AHREFS",
      type: "DEDUCT",
      createdAt: { gte: dayStart },
    },
    _sum: { amount: true },
  });
  const usedToday = Math.abs(usedAgg._sum.amount ?? 0);
  const dailyLimit = user.ahrefsDailyLimit ?? ahrefsTool?.dailyCreditLimit ?? null;
  const totalAvailable = user.ahrefsCredits + user.creditBalance;

  if (dailyLimit != null && usedToday + cost > dailyLimit) {
    return NextResponse.json(
      {
        error: `Daily Ahrefs limit reached (${usedToday}/${dailyLimit}). Resets at 00:00 UTC.`,
        code: "DAILY_LIMIT_REACHED",
        openInAhrefsUrl,
        credits: {
          ahrefsCredits: user.ahrefsCredits,
          creditBalance: user.creditBalance,
          totalAvailable,
          usedToday,
          dailyLimit,
        },
      },
      { status: 402 }
    );
  }

  if (totalAvailable < cost) {
    return NextResponse.json(
      {
        error: "Insufficient Ahrefs credits. Top up in your Orbyt Rush dashboard.",
        code: "INSUFFICIENT_CREDITS",
        openInAhrefsUrl,
        credits: {
          ahrefsCredits: user.ahrefsCredits,
          creditBalance: user.creditBalance,
          totalAvailable,
          usedToday,
          dailyLimit,
        },
      },
      { status: 402 }
    );
  }

  // Attempt upstream Ahrefs fetch using active ToolAccount cookies
  const account = ahrefsTool?.accounts[0];
  let upstreamOrigin: string | null = null;
  if (ahrefsTool?.launchUrl) {
    try {
      upstreamOrigin = new URL(ahrefsTool.launchUrl).origin;
    } catch {
      upstreamOrigin = null;
    }
  }

  if (!account || !upstreamOrigin) {
    return NextResponse.json({
      ok: true,
      cached: false,
      charged: false,
      metricsAvailable: false,
      reason:
        "No active Ahrefs account configured yet. Admin must add Ahrefs cookies under Admin -> Tools -> Accounts.",
      domain: target.domain,
      metrics: null,
      openInAhrefsUrl,
      credits: {
        ahrefsCredits: user.ahrefsCredits,
        creditBalance: user.creditBalance,
        totalAvailable,
        usedToday,
        dailyLimit,
      },
    });
  }

  let cookieHeader: string;
  try {
    cookieHeader = decryptCookiesToHeader(account.cookieDataEnc);
  } catch {
    return NextResponse.json({
      ok: true,
      cached: false,
      charged: false,
      metricsAvailable: false,
      reason: "Ahrefs account cookies are invalid. Admin must refresh cookies.",
      domain: target.domain,
      metrics: null,
      openInAhrefsUrl,
      credits: {
        ahrefsCredits: user.ahrefsCredits,
        creditBalance: user.creditBalance,
        totalAvailable,
        usedToday,
        dailyLimit,
      },
    });
  }

  const upstreamResult = await fetchUpstreamAhrefsMetrics(
    upstreamOrigin,
    cookieHeader,
    target.url.toString()
  );

  // Never charge a credit if upstream could not return metrics
  if (!upstreamResult.metrics) {
    return NextResponse.json({
      ok: true,
      cached: false,
      charged: false,
      metricsAvailable: false,
      reason: upstreamResult.reason ?? "Could not fetch Ahrefs metrics.",
      domain: target.domain,
      metrics: null,
      openInAhrefsUrl,
      credits: {
        ahrefsCredits: user.ahrefsCredits,
        creditBalance: user.creditBalance,
        totalAvailable,
        usedToday,
        dailyLimit,
      },
    });
  }

  // Deduct 1 credit atomically
  const poolToCharge: "AHREFS" | "GENERAL" =
    user.ahrefsCredits >= cost ? "AHREFS" : "GENERAL";

  const updated = await prisma.$transaction(async (tx) => {
    const fresh = await tx.user.findUnique({
      where: { id: user.id },
      select: { ahrefsCredits: true, creditBalance: true },
    });
    if (!fresh) throw new Error("User not found");

    const nextAhrefs =
      poolToCharge === "AHREFS"
        ? Math.max(0, fresh.ahrefsCredits - cost)
        : fresh.ahrefsCredits;
    const nextGeneral =
      poolToCharge === "GENERAL"
        ? Math.max(0, fresh.creditBalance - cost)
        : fresh.creditBalance;
    const balanceAfter = poolToCharge === "AHREFS" ? nextAhrefs : nextGeneral;

    await tx.user.update({
      where: { id: user.id },
      data:
        poolToCharge === "AHREFS"
          ? { ahrefsCredits: nextAhrefs }
          : { creditBalance: nextGeneral },
    });

    await tx.creditTransaction.create({
      data: {
        userId: user.id,
        toolId: ahrefsTool?.id ?? null,
        pool: poolToCharge,
        type: "DEDUCT",
        amount: -cost,
        balanceAfter,
        description: `Ahrefs Bar lookup: ${target.domain}`,
        metadata: { url: target.url.toString(), source: "ahrefs-bar" },
      },
    });

    return { nextAhrefs, nextGeneral };
  });

  metricsCache.set(target.cacheKey, {
    metrics: upstreamResult.metrics,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return NextResponse.json({
    ok: true,
    cached: false,
    charged: true,
    metricsAvailable: true,
    domain: target.domain,
    metrics: upstreamResult.metrics,
    openInAhrefsUrl,
    credits: {
      ahrefsCredits: updated.nextAhrefs,
      creditBalance: updated.nextGeneral,
      totalAvailable: updated.nextAhrefs + updated.nextGeneral,
      usedToday: usedToday + cost,
      dailyLimit,
    },
  });
}
