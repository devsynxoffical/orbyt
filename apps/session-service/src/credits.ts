import { prisma } from "./db.js";

const STATIC_EXT_RE =
  /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|otf|mp4|webm|json)$/i;

/**
 * In-memory deduplication so a single Ahrefs report load (which triggers
 * multiple parallel API widget calls) only deducts 1 credit per lookup window.
 */
const recentCharges = new Map<string, number>();

setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [key, ts] of recentCharges.entries()) {
    if (ts < cutoff) recentCharges.delete(key);
  }
}, 60_000);

export type ToolCreditConfig = {
  id: string;
  slug: string;
  creditsEnabled: boolean;
  creditCostPerAction: number;
  dailyCreditLimit: number | null;
};

export type CreditStatus = {
  ahrefsCredits: number;
  creditBalance: number;
  totalAvailable: number;
  usedToday: number;
  dailyLimit: number | null;
  costPerAction: number;
};

export type CreditChargeResult =
  | ({
      allowed: true;
      charged: boolean;
      pool?: "AHREFS" | "GENERAL";
    } & CreditStatus)
  | ({
      allowed: false;
      reason: "INSUFFICIENT_CREDITS" | "DAILY_LIMIT_REACHED";
    } & CreditStatus);

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function isAhrefsSlug(slug: string): boolean {
  const s = slug.toLowerCase();
  return s === "ahrefs" || s.includes("ahref") || s === "ahr";
}

/**
 * Determines whether an incoming proxied request represents a billable
 * lookup/report action (and returns a dedup key + human description).
 */
export function classifyBillableAction(
  toolSlug: string,
  method: string,
  pathOnly: string,
  rawQuery: string
): { billable: boolean; dedupKey?: string; description?: string } {
  const lowerPath = pathOnly.toLowerCase();
  if (
    lowerPath.startsWith("/__orbyt/") ||
    lowerPath.startsWith("/static/") ||
    lowerPath.startsWith("/assets/") ||
    lowerPath.startsWith("/_next/") ||
    STATIC_EXT_RE.test(lowerPath)
  ) {
    return { billable: false };
  }

  const upperMethod = method.toUpperCase();
  if (upperMethod === "OPTIONS" || upperMethod === "HEAD") {
    return { billable: false };
  }

  const params = new URLSearchParams(rawQuery.replace(/^\?/, ""));

  if (isAhrefsSlug(toolSlug)) {
    const target =
      params.get("target") ||
      params.get("input") ||
      params.get("keywords") ||
      params.get("q") ||
      "";

    // Ahrefs Site Explorer / Keywords Explorer / Content Explorer / Batch Analysis
    const isAhrefsReportPath =
      lowerPath.includes("/site-explorer/") ||
      lowerPath.includes("/keywords-explorer/") ||
      lowerPath.includes("/content-explorer/") ||
      lowerPath.includes("/batch-analysis") ||
      lowerPath.includes("/v4/seget") ||
      lowerPath.includes("/v4/keget") ||
      lowerPath.includes("/v4/ceget") ||
      lowerPath.includes("/v4/baget") ||
      lowerPath.includes("/v3/site-explorer") ||
      lowerPath.includes("/export");

    if (!isAhrefsReportPath) {
      return { billable: false };
    }

    // Ignore empty home landing pages with no target/query unless it's an API/export call
    const isApiOrExport =
      lowerPath.includes("/v4/") ||
      lowerPath.includes("/v3/") ||
      lowerPath.includes("/export");
    if (!isApiOrExport && !target) {
      return { billable: false };
    }

    const section = lowerPath.includes("keywords-explorer") || lowerPath.includes("/keget")
      ? "Keywords Explorer"
      : lowerPath.includes("content-explorer") || lowerPath.includes("/ceget")
        ? "Content Explorer"
        : lowerPath.includes("batch-analysis") || lowerPath.includes("/baget")
          ? "Batch Analysis"
          : lowerPath.includes("export")
            ? "Export"
            : "Site Explorer";

    const cleanTarget = target.slice(0, 80);
    return {
      billable: true,
      dedupKey: `${section}:${cleanTarget || lowerPath}`,
      description: cleanTarget
        ? `Ahrefs ${section}: ${cleanTarget}`
        : `Ahrefs ${section} lookup`,
    };
  }

  // Generic credit-enabled tool: charge on main report/search GET or POST
  if (
    lowerPath.includes("/search") ||
    lowerPath.includes("/report") ||
    lowerPath.includes("/export") ||
    lowerPath.includes("/overview") ||
    lowerPath.includes("/analytics")
  ) {
    return {
      billable: true,
      dedupKey: `${lowerPath}:${rawQuery.slice(0, 60)}`,
      description: `${toolSlug} lookup (${lowerPath})`,
    };
  }

  return { billable: false };
}

export async function getLiveCreditStatus(
  userId: string,
  tool: ToolCreditConfig
): Promise<CreditStatus> {
  const dayStart = startOfUtcDay();
  const ahrefsMode = isAhrefsSlug(tool.slug);

  const [user, usedAgg] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        ahrefsCredits: true,
        creditBalance: true,
        ahrefsDailyLimit: true,
      },
    }),
    prisma.creditTransaction.aggregate({
      where: {
        userId,
        type: "DEDUCT",
        ...(ahrefsMode ? { pool: "AHREFS" } : { toolId: tool.id }),
        createdAt: { gte: dayStart },
      },
      _sum: { amount: true },
    }),
  ]);

  const ahrefsCredits = user?.ahrefsCredits ?? 0;
  const creditBalance = user?.creditBalance ?? 0;
  const dailyLimit = ahrefsMode
    ? user?.ahrefsDailyLimit ?? tool.dailyCreditLimit ?? null
    : tool.dailyCreditLimit ?? null;

  return {
    ahrefsCredits,
    creditBalance,
    totalAvailable: ahrefsMode ? ahrefsCredits + creditBalance : creditBalance,
    usedToday: Math.abs(usedAgg._sum.amount ?? 0),
    dailyLimit,
    costPerAction: Math.max(1, tool.creditCostPerAction || 1),
  };
}

export async function consumeToolCredit(params: {
  userId: string;
  tool: ToolCreditConfig;
  dedupKey: string;
  description: string;
  requestPath: string;
}): Promise<CreditChargeResult> {
  const dedupWindowMs = isAhrefsSlug(params.tool.slug) ? 8_000 : 15_000;
  const cacheKey = `${params.userId}:${params.tool.id}:${params.dedupKey}`;
  const lastCharge = recentCharges.get(cacheKey);
  if (lastCharge && Date.now() - lastCharge < dedupWindowMs) {
    const status = await getLiveCreditStatus(params.userId, params.tool);
    return { allowed: true, charged: false, ...status };
  }

  const cost = Math.max(1, params.tool.creditCostPerAction || 1);
  const ahrefsMode = isAhrefsSlug(params.tool.slug);
  const dayStart = startOfUtcDay();

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: params.userId },
      select: {
        ahrefsCredits: true,
        creditBalance: true,
        ahrefsDailyLimit: true,
      },
    });
    if (!user) {
      return {
        allowed: false as const,
        reason: "INSUFFICIENT_CREDITS" as const,
        ahrefsCredits: 0,
        creditBalance: 0,
        totalAvailable: 0,
        usedToday: 0,
        dailyLimit: null,
        costPerAction: cost,
      };
    }

    const usedAgg = await tx.creditTransaction.aggregate({
      where: {
        userId: params.userId,
        type: "DEDUCT",
        ...(ahrefsMode ? { pool: "AHREFS" } : { toolId: params.tool.id }),
        createdAt: { gte: dayStart },
      },
      _sum: { amount: true },
    });
    const usedToday = Math.abs(usedAgg._sum.amount ?? 0);
    const dailyLimit = ahrefsMode
      ? user.ahrefsDailyLimit ?? params.tool.dailyCreditLimit ?? null
      : params.tool.dailyCreditLimit ?? null;

    if (dailyLimit != null && usedToday + cost > dailyLimit) {
      return {
        allowed: false as const,
        reason: "DAILY_LIMIT_REACHED" as const,
        ahrefsCredits: user.ahrefsCredits,
        creditBalance: user.creditBalance,
        totalAvailable: ahrefsMode
          ? user.ahrefsCredits + user.creditBalance
          : user.creditBalance,
        usedToday,
        dailyLimit,
        costPerAction: cost,
      };
    }

    // Choose pool: for Ahrefs, spend AHREFS pool first, then fall back to GENERAL wallet
    let poolToCharge: "AHREFS" | "GENERAL" | null = null;
    if (ahrefsMode) {
      if (user.ahrefsCredits >= cost) {
        poolToCharge = "AHREFS";
      } else if (user.creditBalance >= cost) {
        poolToCharge = "GENERAL";
      }
    } else if (user.creditBalance >= cost) {
      poolToCharge = "GENERAL";
    }

    if (!poolToCharge) {
      return {
        allowed: false as const,
        reason: "INSUFFICIENT_CREDITS" as const,
        ahrefsCredits: user.ahrefsCredits,
        creditBalance: user.creditBalance,
        totalAvailable: ahrefsMode
          ? user.ahrefsCredits + user.creditBalance
          : user.creditBalance,
        usedToday,
        dailyLimit,
        costPerAction: cost,
      };
    }

    const nextAhrefs =
      poolToCharge === "AHREFS" ? user.ahrefsCredits - cost : user.ahrefsCredits;
    const nextGeneral =
      poolToCharge === "GENERAL" ? user.creditBalance - cost : user.creditBalance;
    const balanceAfter = poolToCharge === "AHREFS" ? nextAhrefs : nextGeneral;

    await tx.user.update({
      where: { id: params.userId },
      data:
        poolToCharge === "AHREFS"
          ? { ahrefsCredits: nextAhrefs }
          : { creditBalance: nextGeneral },
    });

    await tx.creditTransaction.create({
      data: {
        userId: params.userId,
        toolId: params.tool.id,
        pool: poolToCharge,
        type: "DEDUCT",
        amount: -cost,
        balanceAfter,
        description: params.description,
        metadata: { path: params.requestPath },
      },
    });

    return {
      allowed: true as const,
      charged: true,
      pool: poolToCharge,
      ahrefsCredits: nextAhrefs,
      creditBalance: nextGeneral,
      totalAvailable: ahrefsMode ? nextAhrefs + nextGeneral : nextGeneral,
      usedToday: usedToday + cost,
      dailyLimit,
      costPerAction: cost,
    };
  });

  if (result.allowed) {
    recentCharges.set(cacheKey, Date.now());
  }

  return result;
}
