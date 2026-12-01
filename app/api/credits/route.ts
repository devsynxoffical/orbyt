import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getUserCreditSummary } from "@/lib/data/credits";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await getUserCreditSummary(session.user.id, 10);
  return NextResponse.json({
    ahrefsCredits: summary.ahrefsCredits,
    creditBalance: summary.creditBalance,
    totalCredits: summary.totalCredits,
    ahrefsDailyLimit: summary.ahrefsDailyLimit,
    usedTodayAhrefs: summary.usedTodayAhrefs,
    usedTodayGeneral: summary.usedTodayGeneral,
  });
}
