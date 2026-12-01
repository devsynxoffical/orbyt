"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import type { CreditPool } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMockMode } from "@/lib/config";
import { applyCreditDelta, setCreditBalanceExact } from "@/lib/data/credits";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session || session.user.role !== "ADMIN") {
    throw new Error("Unauthorized");
  }
  return session;
}

export async function adminAdjustUserCredits(data: {
  userId: string;
  pool: CreditPool;
  mode: "ADD" | "DEDUCT" | "SET";
  amount: number;
  description?: string;
}) {
  const admin = await requireAdmin();

  const amount = Math.floor(Number(data.amount));
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Amount must be a non-negative whole number");
  }
  if (data.mode !== "SET" && amount <= 0) {
    throw new Error("Amount must be greater than zero");
  }

  const label = data.pool === "AHREFS" ? "Ahrefs credits" : "General credits";
  const note =
    data.description?.trim() ||
    (data.mode === "ADD"
      ? `Admin granted ${amount} ${label}`
      : data.mode === "DEDUCT"
        ? `Admin deducted ${amount} ${label}`
        : `Admin set ${label} to ${amount}`);

  let result: { balanceAfter: number };
  if (data.mode === "SET") {
    result = await setCreditBalanceExact({
      userId: data.userId,
      pool: data.pool,
      newBalance: amount,
      type: amount === 0 ? "RESET" : "GRANT",
      description: note,
      metadata: { adminId: admin.user.id },
    });
  } else {
    const delta = data.mode === "ADD" ? amount : -amount;
    result = await applyCreditDelta({
      userId: data.userId,
      pool: data.pool,
      delta,
      type: data.mode === "ADD" ? "GRANT" : "DEDUCT",
      description: note,
      metadata: { adminId: admin.user.id },
    });
  }

  revalidatePath("/admin/credits");
  revalidatePath(`/admin/users/${data.userId}`);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/credits");
  return { success: true, balanceAfter: result.balanceAfter };
}

export async function adminSetUserDailyLimit(data: {
  userId: string;
  ahrefsDailyLimit: number | null;
}) {
  await requireAdmin();

  const limit =
    data.ahrefsDailyLimit == null || Number.isNaN(data.ahrefsDailyLimit)
      ? null
      : Math.max(1, Math.floor(data.ahrefsDailyLimit));

  if (!isMockMode()) {
    await prisma.user.update({
      where: { id: data.userId },
      data: { ahrefsDailyLimit: limit },
    });
  }

  revalidatePath("/admin/credits");
  revalidatePath(`/admin/users/${data.userId}`);
  revalidatePath("/dashboard/credits");
  return { success: true, ahrefsDailyLimit: limit };
}

export async function requestCreditTopUp(data: {
  pool: CreditPool;
  requestedAmount: number;
  note?: string;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    throw new Error("Please sign in to request credits");
  }

  const amount = Math.max(1, Math.floor(Number(data.requestedAmount)));
  if (!Number.isFinite(amount)) {
    throw new Error("Invalid credit amount");
  }

  if (isMockMode()) {
    return { success: true };
  }

  const poolName = data.pool === "AHREFS" ? "Ahrefs Credits" : "General Credits";
  const body = [
    `Credit Top-Up Request: ${amount} ${poolName}`,
    data.note?.trim() ? `Note: ${data.note.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  let thread = await prisma.supportThread.findFirst({
    where: { userId: session.user.id, status: "OPEN" },
    orderBy: { lastMessageAt: "desc" },
  });

  if (!thread) {
    thread = await prisma.supportThread.create({
      data: {
        userId: session.user.id,
        subject: "Credit Top-Up Request",
        status: "OPEN",
      },
    });
  }

  await prisma.$transaction([
    prisma.supportMessage.create({
      data: {
        threadId: thread.id,
        senderRole: "USER",
        senderId: session.user.id,
        body,
      },
    }),
    prisma.supportThread.update({
      where: { id: thread.id },
      data: {
        lastMessageAt: new Date(),
        adminUnreadCount: { increment: 1 },
      },
    }),
  ]);

  revalidatePath("/dashboard/credits");
  revalidatePath("/dashboard/support");
  revalidatePath("/admin/support");
  return { success: true };
}
