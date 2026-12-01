import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { ModernStatCard } from "@/components/dashboard/ModernStatCard";
import { MaterialIcon } from "@/components/ui/MaterialIcon";
import { AdminCreditsManager } from "@/components/admin/AdminCreditsManager";
import { getAdminCreditsOverview } from "@/lib/data/credits";

export default async function AdminCreditsPage() {
  const overview = await getAdminCreditsOverview();

  return (
    <DashboardShell
      variant="admin"
      pageTitle="Credits & Ahrefs Quotas"
      pageSubtitle="Manage user Ahrefs credits, general credit wallets, and usage logs"
    >
      <PageHeader
        title="Credits & Ahrefs Quotas"
        description="Grant, deduct, or audit Ahrefs and general tool credits across all users."
      />

      <div className="mb-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <ModernStatCard
          label="Total Ahrefs Credits"
          value={overview.totalAhrefsCredits.toLocaleString()}
          accent="orange"
          icon={<MaterialIcon name="toll" className="text-2xl" />}
        />
        <ModernStatCard
          label="Total General Credits"
          value={overview.totalGeneralCredits.toLocaleString()}
          accent="blue"
          icon={<MaterialIcon name="account_balance_wallet" className="text-2xl" />}
        />
        <ModernStatCard
          label="Credits Spent Today"
          value={overview.spentToday.toLocaleString()}
          accent="purple"
          icon={<MaterialIcon name="trending_down" className="text-2xl" />}
        />
        <ModernStatCard
          label="Users With Credits"
          value={overview.usersWithCredits}
          accent="green"
          icon={<MaterialIcon name="group" className="text-2xl" />}
        />
      </div>

      <AdminCreditsManager
        users={overview.users}
        recentTransactions={overview.recentTransactions}
      />
    </DashboardShell>
  );
}
