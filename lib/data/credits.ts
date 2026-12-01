import type { CreditPool, CreditTransactionType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isMockMode } from "@/lib/config";

export type UserCreditSummary = {
  ahrefsCredits: number;
  creditBalance: number;
  totalCredits: number;
  ahrefsDailyLimit: number | null;
  usedTodayAhrefs: number;
  usedTodayGeneral: number;
  recentTransactions: {
    id: string;
    pool: CreditPool;
    type: CreditTransactionType;
    amount: number;
    balanceAfter: number;
    description: string | null;
    toolName: string | null;
    createdAt: Date;
  }[];
};

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function getUserCreditSummary(
  userId: string,
  txLimit = 30
): Promise<UserCreditSummary> {
  if (isMockMode()) {
    return {
      ahrefsCredits: 100,
      creditBalance: 50,
      totalCredits: 150,
      ahrefsDailyLimit: 50,
      usedTodayAhrefs: 0,
      usedTodayGeneral: 0,
      recentTransactions: [],
    };
  }

  const dayStart = startOfUtcDay();

  const [user, todayAhrefsAgg, todayGeneralAgg, transactions] = await Promise.all([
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
        pool: "AHREFS",
        type: "DEDUCT",
        createdAt: { gte: dayStart },
      },
      _sum: { amount: true },
    }),
    prisma.creditTransaction.aggregate({
      where: {
        userId,
        pool: "GENERAL",
        type: "DEDUCT",
        createdAt: { gte: dayStart },
      },
      _sum: { amount: true },
    }),
    prisma.creditTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: txLimit,
      include: {
        tool: { select: { name: true } },
      },
    }),
  ]);

  const ahrefsCredits = user?.ahrefsCredits ?? 0;
  const creditBalance = user?.creditBalance ?? 0;

  return {
    ahrefsCredits,
    creditBalance,
    totalCredits: ahrefsCredits + creditBalance,
    ahrefsDailyLimit: user?.ahrefsDailyLimit ?? null,
    usedTodayAhrefs: Math.abs(todayAhrefsAgg._sum.amount ?? 0),
    usedTodayGeneral: Math.abs(todayGeneralAgg._sum.amount ?? 0),
    recentTransactions: transactions.map((tx) => ({
      id: tx.id,
      pool: tx.pool,
      type: tx.type,
      amount: tx.amount,
      balanceAfter: tx.balanceAfter,
      description: tx.description,
      toolName: tx.tool?.name ?? null,
      createdAt: tx.createdAt,
    })),
  };
}

export async function applyCreditDelta(params: {
  userId: string;
  pool: CreditPool;
  delta: number;
  type: CreditTransactionType;
  description?: string;
  toolId?: string;
  metadata?: Prisma.InputJsonValue;
}): Promise<{ balanceAfter: number }> {
  if (isMockMode() || params.delta === 0) {
    return { balanceAfter: 0 };
  }

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: params.userId },
      select: { ahrefsCredits: true, creditBalance: true },
    });
    if (!user) throw new Error("User not found");

    const current =
      params.pool === "AHREFS" ? user.ahrefsCredits : user.creditBalance;
    const nextBalance = Math.max(0, current + params.delta);
    const actualDelta = nextBalance - current;

    await tx.user.update({
      where: { id: params.userId },
      data:
        params.pool === "AHREFS"
          ? { ahrefsCredits: nextBalance }
          : { creditBalance: nextBalance },
    });

    await tx.creditTransaction.create({
      data: {
        userId: params.userId,
        toolId: params.toolId ?? null,
        pool: params.pool,
        type: params.type,
        amount: actualDelta,
        balanceAfter: nextBalance,
        description: params.description ?? null,
        metadata: params.metadata ?? undefined,
      },
    });

    return { balanceAfter: nextBalance };
  });
}

export async function setCreditBalanceExact(params: {
  userId: string;
  pool: CreditPool;
  newBalance: number;
  type?: CreditTransactionType;
  description?: string;
  metadata?: Prisma.InputJsonValue;
}): Promise<{ balanceAfter: number }> {
  const safeBalance = Math.max(0, Math.floor(params.newBalance));
  if (isMockMode()) {
    return { balanceAfter: safeBalance };
  }

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: params.userId },
      select: { ahrefsCredits: true, creditBalance: true },
    });
    if (!user) throw new Error("User not found");

    const current =
      params.pool === "AHREFS" ? user.ahrefsCredits : user.creditBalance;
    const delta = safeBalance - current;

    await tx.user.update({
      where: { id: params.userId },
      data:
        params.pool === "AHREFS"
          ? { ahrefsCredits: safeBalance }
          : { creditBalance: safeBalance },
    });

    await tx.creditTransaction.create({
      data: {
        userId: params.userId,
        pool: params.pool,
        type: params.type ?? (safeBalance === 0 ? "RESET" : "GRANT"),
        amount: delta,
        balanceAfter: safeBalance,
        description: params.description ?? `Balance set to ${safeBalance}`,
        metadata: params.metadata ?? undefined,
      },
    });

    return { balanceAfter: safeBalance };
  });
}

export async function getAdminCreditsOverview() {
  if (isMockMode()) {
    return {
      totalAhrefsCredits: 0,
      totalGeneralCredits: 0,
      spentToday: 0,
      usersWithCredits: 0,
      users: [],
      recentTransactions: [],
    };
  }

  const dayStart = startOfUtcDay();

  const [totals, spentTodayAgg, users, recentTransactions] = await Promise.all([
    prisma.user.aggregate({
      where: { role: "USER" },
      _sum: { ahrefsCredits: true, creditBalance: true },
    }),
    prisma.creditTransaction.aggregate({
      where: {
        type: "DEDUCT",
        createdAt: { gte: dayStart },
      },
      _sum: { amount: true },
    }),
    prisma.user.findMany({
      where: { role: "USER" },
      orderBy: [{ ahrefsCredits: "desc" }, { creditBalance: "desc" }, { createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        ahrefsCredits: true,
        creditBalance: true,
        ahrefsDailyLimit: true,
      },
    }),
    prisma.creditTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        user: { select: { id: true, name: true, email: true } },
        tool: { select: { name: true, slug: true } },
      },
    }),
  ]);

  const usersWithCredits = users.filter(
    (u) => u.ahrefsCredits > 0 || u.creditBalance > 0
  ).length;

  return {
    totalAhrefsCredits: totals._sum.ahrefsCredits ?? 0,
    totalGeneralCredits: totals._sum.creditBalance ?? 0,
    spentToday: Math.abs(spentTodayAgg._sum.amount ?? 0),
    usersWithCredits,
    users,
    recentTransactions,
  };
}
