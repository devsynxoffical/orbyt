import { redirect } from "next/navigation";
import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { ModernStatCard } from "@/components/dashboard/ModernStatCard";
import { MaterialIcon } from "@/components/ui/MaterialIcon";
import { CreditTopUpRequestForm } from "@/components/dashboard/CreditTopUpRequestForm";
import { getUserCreditSummary } from "@/lib/data/credits";
import { getPlatformSettings } from "@/lib/data/platform-settings";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

export default async function DashboardCreditsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    redirect("/login?callbackUrl=/dashboard/credits");
  }

  const [credits, settings] = await Promise.all([
    getUserCreditSummary(session.user.id, 50),
    getPlatformSettings(),
  ]);

  const whatsappUrl = settings.whatsappNumber
    ? buildWhatsAppUrl(
        settings.whatsappNumber,
        `Hi Orbyt Rush, I would like to top up Ahrefs Credits for my account (${session.user.email}).`
      )
    : null;

  return (
    <DashboardShell
      variant="user"
      pageTitle="Credits & Ahrefs Balance"
      pageSubtitle="Track your Ahrefs credits, general credit wallet, and lookup history"
    >
      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <ModernStatCard
          label="Ahrefs Credits"
          value={credits.ahrefsCredits.toLocaleString()}
          accent="orange"
          icon={<MaterialIcon name="toll" className="text-2xl" />}
        />
        <ModernStatCard
          label="General Credits"
          value={credits.creditBalance.toLocaleString()}
          accent="blue"
          icon={<MaterialIcon name="account_balance_wallet" className="text-2xl" />}
        />
        <ModernStatCard
          label="Used Today (Ahrefs)"
          value={
            credits.ahrefsDailyLimit != null
              ? `${credits.usedTodayAhrefs} / ${credits.ahrefsDailyLimit}`
              : credits.usedTodayAhrefs.toLocaleString()
          }
          accent="purple"
          icon={<MaterialIcon name="trending_up" className="text-2xl" />}
        />
        <ModernStatCard
          label="Total Available"
          value={credits.totalCredits.toLocaleString()}
          accent="green"
          icon={<MaterialIcon name="savings" className="text-2xl" />}
        />
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-5 py-4">
        <div className="flex items-start gap-3">
          <MaterialIcon
            name="info"
            className="mt-0.5 text-xl text-amber-700"
          />
          <div>
            <p className="text-sm font-bold text-neutral-900">
              How Ahrefs Credits work
            </p>
            <p className="text-xs text-neutral-600">
              When you launch Ahrefs via your Orbyt Rush proxy session, each Site Explorer, Keywords Explorer, or report lookup deducts from your Ahrefs Credits first, then falls back to your General Credits wallet.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard"
          className="btn-primary !px-4 !py-2 text-xs"
        >
          Back to tools
        </Link>
      </div>

      <div className="mb-6">
        <CreditTopUpRequestForm whatsappUrl={whatsappUrl} />
      </div>

      <div className="dashboard-panel-modern overflow-hidden">
        <div className="border-b border-neutral-100 px-5 py-4">
          <h2 className="text-base font-bold text-neutral-900">
            Credit History
          </h2>
          <p className="text-xs text-neutral-500">
            Your latest credit grants, plan bonuses, and tool deductions.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-100 bg-neutral-50/70 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <th className="px-5 py-3">Pool</th>
                <th className="px-5 py-3">Type</th>
                <th className="px-5 py-3">Change</th>
                <th className="px-5 py-3">Balance After</th>
                <th className="px-5 py-3">Details</th>
                <th className="px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {credits.recentTransactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-10 text-center text-sm text-neutral-500"
                  >
                    No credit activity yet. Request a top-up above or subscribe to a plan that includes credits.
                  </td>
                </tr>
              ) : (
                credits.recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-neutral-50/60">
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          tx.pool === "AHREFS"
                            ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                            : "bg-blue-50 text-blue-800 ring-1 ring-blue-200"
                        }`}
                      >
                        {tx.pool === "AHREFS" ? "Ahrefs" : "General"}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold text-neutral-600">
                      {tx.type}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`font-bold ${
                          tx.amount >= 0 ? "text-emerald-700" : "text-red-600"
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-medium text-neutral-700">
                      {tx.balanceAfter.toLocaleString()}
                    </td>
                    <td className="px-5 py-3 text-xs text-neutral-600">
                      {tx.description || tx.toolName || "-"}
                    </td>
                    <td className="px-5 py-3 text-xs text-neutral-500">
                      {new Intl.DateTimeFormat("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(tx.createdAt))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardShell>
  );
}
