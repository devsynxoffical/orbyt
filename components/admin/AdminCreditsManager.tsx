"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adminAdjustUserCredits } from "@/lib/actions/credits";
import { MaterialIcon } from "@/components/ui/MaterialIcon";
import { StatusBadge } from "@/components/ui/StatusBadge";

type CreditUserRow = {
  id: string;
  name: string;
  email: string;
  status: string;
  ahrefsCredits: number;
  creditBalance: number;
  ahrefsDailyLimit: number | null;
};

type CreditTransactionRow = {
  id: string;
  pool: "AHREFS" | "GENERAL";
  type: string;
  amount: number;
  balanceAfter: number;
  description: string | null;
  createdAt: Date | string;
  user: { id: string; name: string; email: string };
  tool: { name: string; slug: string } | null;
};

type AdminCreditsManagerProps = {
  users: CreditUserRow[];
  recentTransactions: CreditTransactionRow[];
};

export function AdminCreditsManager({
  users,
  recentTransactions,
}: AdminCreditsManagerProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState(users[0]?.id ?? "");
  const [pool, setPool] = useState<"AHREFS" | "GENERAL">("AHREFS");
  const [mode, setMode] = useState<"ADD" | "DEDUCT" | "SET">("ADD");
  const [amount, setAmount] = useState("100");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [quickBusyId, setQuickBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [users, search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await adminAdjustUserCredits({
        userId: selectedUserId,
        pool,
        mode,
        amount: Number(amount),
        description,
      });
      const targetUser = users.find((u) => u.id === selectedUserId);
      setFeedback({
        type: "ok",
        text: `Updated ${targetUser?.name ?? "user"} (${pool === "AHREFS" ? "Ahrefs" : "General"} Credits). New balance: ${res.balanceAfter.toLocaleString()}`,
      });
      setDescription("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update credits",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickGrant = async (
    user: CreditUserRow,
    grantPool: "AHREFS" | "GENERAL",
    grantAmount: number
  ) => {
    setQuickBusyId(`${user.id}-${grantPool}-${grantAmount}`);
    setFeedback(null);
    try {
      const res = await adminAdjustUserCredits({
        userId: user.id,
        pool: grantPool,
        mode: "ADD",
        amount: grantAmount,
        description: `Quick grant +${grantAmount} ${grantPool === "AHREFS" ? "Ahrefs" : "General"} credits`,
      });
      setFeedback({
        type: "ok",
        text: `Granted +${grantAmount} ${grantPool === "AHREFS" ? "Ahrefs" : "General"} credits to ${user.name}. New balance: ${res.balanceAfter.toLocaleString()}`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Quick grant failed",
      });
    } finally {
      setQuickBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Quick Grant Form */}
      <form onSubmit={handleSubmit} className="dashboard-panel p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2">
          <MaterialIcon name="add_circle" className="text-xl text-collab-dark" />
          <h2 className="text-base font-bold text-neutral-900">
            Grant or Adjust User Credits
          </h2>
        </div>

        {feedback && (
          <div
            className={`mb-4 rounded-xl px-4 py-3 text-sm font-medium ${
              feedback.type === "ok"
                ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-neutral-700">
              User
            </label>
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="input-field !py-2 text-sm"
              required
            >
              {users.length === 0 ? (
                <option value="">No users found</option>
              ) : (
                users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.email}) — Ahrefs: {u.ahrefsCredits} | General:{" "}
                    {u.creditBalance}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700">
              Credit pool
            </label>
            <select
              value={pool}
              onChange={(e) => setPool(e.target.value as "AHREFS" | "GENERAL")}
              className="input-field !py-2 text-sm"
            >
              <option value="AHREFS">Ahrefs Credits</option>
              <option value="GENERAL">General Credits</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700">
              Action
            </label>
            <select
              value={mode}
              onChange={(e) =>
                setMode(e.target.value as "ADD" | "DEDUCT" | "SET")
              }
              className="input-field !py-2 text-sm"
            >
              <option value="ADD">Add (+)</option>
              <option value="DEDUCT">Deduct (-)</option>
              <option value="SET">Set Exact</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700">
              Amount
            </label>
            <input
              type="number"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="input-field !py-2 text-sm"
              required
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional note (e.g. Paid PKR 1,500 for 200 Ahrefs credits)"
            className="input-field max-w-md flex-1 !py-2 text-sm"
          />
          <button
            type="submit"
            disabled={submitting || !selectedUserId}
            className="btn-primary !px-5 !py-2 text-sm"
          >
            {submitting ? "Applying..." : "Apply Credits"}
          </button>
        </div>
      </form>

      {/* User Credit Balances Table */}
      <div className="dashboard-panel overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-4">
          <h2 className="text-base font-bold text-neutral-900">
            User Credit Balances
          </h2>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or email..."
            className="input-field w-full max-w-xs !py-1.5 text-sm"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-100 bg-neutral-50/70 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Ahrefs Credits</th>
                <th className="px-5 py-3">General Credits</th>
                <th className="px-5 py-3">Daily Cap</th>
                <th className="px-5 py-3 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-8 text-center text-sm text-neutral-500"
                  >
                    No users match your search.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => (
                  <tr key={user.id} className="hover:bg-neutral-50/60">
                    <td className="px-5 py-3">
                      <Link
                        href={`/admin/users/${user.id}`}
                        className="font-semibold text-neutral-900 hover:underline"
                      >
                        {user.name}
                      </Link>
                      <p className="text-xs text-neutral-500">{user.email}</p>
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={user.status} />
                    </td>
                    <td className="px-5 py-3">
                      <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-800 ring-1 ring-amber-200">
                        {user.ahrefsCredits.toLocaleString()}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-blue-800 ring-1 ring-blue-200">
                        {user.creditBalance.toLocaleString()}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs text-neutral-600">
                      {user.ahrefsDailyLimit != null
                        ? `${user.ahrefsDailyLimit}/day`
                        : "Tool default"}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={quickBusyId !== null}
                          onClick={() => handleQuickGrant(user, "AHREFS", 50)}
                          className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                        >
                          +50 Ahrefs
                        </button>
                        <button
                          type="button"
                          disabled={quickBusyId !== null}
                          onClick={() => handleQuickGrant(user, "AHREFS", 200)}
                          className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                        >
                          +200 Ahrefs
                        </button>
                        <Link
                          href={`/admin/users/${user.id}`}
                          className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
                        >
                          Details
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Transactions Ledger */}
      <div className="dashboard-panel overflow-hidden">
        <div className="border-b border-neutral-100 px-5 py-4">
          <h2 className="text-base font-bold text-neutral-900">
            Recent Credit Transactions
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-100 bg-neutral-50/70 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">Pool</th>
                <th className="px-5 py-3">Type</th>
                <th className="px-5 py-3">Change</th>
                <th className="px-5 py-3">Balance After</th>
                <th className="px-5 py-3">Description</th>
                <th className="px-5 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {recentTransactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-8 text-center text-sm text-neutral-500"
                  >
                    No credit transactions recorded yet.
                  </td>
                </tr>
              ) : (
                recentTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-neutral-50/60">
                    <td className="px-5 py-3">
                      <Link
                        href={`/admin/users/${tx.user.id}`}
                        className="font-medium text-neutral-900 hover:underline"
                      >
                        {tx.user.name}
                      </Link>
                      <p className="text-xs text-neutral-400">{tx.user.email}</p>
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          tx.pool === "AHREFS"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-blue-50 text-blue-800"
                        }`}
                      >
                        {tx.pool}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-xs font-medium text-neutral-600">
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
                      {tx.description || tx.tool?.name || "-"}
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
    </div>
  );
}
