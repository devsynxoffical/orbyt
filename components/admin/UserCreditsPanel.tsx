"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  adminAdjustUserCredits,
  adminSetUserDailyLimit,
} from "@/lib/actions/credits";
import { MaterialIcon } from "@/components/ui/MaterialIcon";

type CreditTx = {
  id: string;
  pool: "AHREFS" | "GENERAL";
  type: string;
  amount: number;
  balanceAfter: number;
  description: string | null;
  toolName: string | null;
  createdAt: Date | string;
};

type UserCreditsPanelProps = {
  userId: string;
  ahrefsCredits: number;
  creditBalance: number;
  ahrefsDailyLimit: number | null;
  usedTodayAhrefs: number;
  usedTodayGeneral: number;
  recentTransactions: CreditTx[];
};

export function UserCreditsPanel({
  userId,
  ahrefsCredits,
  creditBalance,
  ahrefsDailyLimit,
  usedTodayAhrefs,
  usedTodayGeneral,
  recentTransactions,
}: UserCreditsPanelProps) {
  const router = useRouter();
  const [pool, setPool] = useState<"AHREFS" | "GENERAL">("AHREFS");
  const [mode, setMode] = useState<"ADD" | "DEDUCT" | "SET">("ADD");
  const [amount, setAmount] = useState("100");
  const [description, setDescription] = useState("");
  const [dailyLimitInput, setDailyLimitInput] = useState(
    ahrefsDailyLimit != null ? String(ahrefsDailyLimit) : ""
  );
  const [saving, setSaving] = useState(false);
  const [savingLimit, setSavingLimit] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await adminAdjustUserCredits({
        userId,
        pool,
        mode,
        amount: Number(amount),
        description,
      });
      setFeedback({
        type: "ok",
        text: `Updated ${pool === "AHREFS" ? "Ahrefs" : "General"} credits. New balance: ${res.balanceAfter}`,
      });
      setDescription("");
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update credits",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLimit(true);
    setFeedback(null);
    try {
      const parsed = dailyLimitInput.trim() === "" ? null : Number(dailyLimitInput);
      await adminSetUserDailyLimit({
        userId,
        ahrefsDailyLimit: parsed,
      });
      setFeedback({
        type: "ok",
        text:
          parsed == null
            ? "Daily Ahrefs limit cleared (uses tool default)."
            : `Daily Ahrefs limit set to ${parsed} credits/day.`,
      });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to update daily limit",
      });
    } finally {
      setSavingLimit(false);
    }
  };

  return (
    <div className="dashboard-panel mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <MaterialIcon name="toll" className="text-xl text-amber-600" />
          <h2 className="text-sm font-semibold text-neutral-900">
            Credits &amp; Ahrefs Quota
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-800 ring-1 ring-amber-200">
            Ahrefs: {ahrefsCredits.toLocaleString()}
          </span>
          <span className="rounded-full bg-blue-50 px-3 py-1 text-blue-800 ring-1 ring-blue-200">
            General: {creditBalance.toLocaleString()}
          </span>
          <span className="rounded-full bg-neutral-100 px-3 py-1 text-neutral-700">
            Used today: {usedTodayAhrefs + usedTodayGeneral}
          </span>
        </div>
      </div>

      <div className="grid gap-6 p-5 lg:grid-cols-2">
        <form onSubmit={handleAdjust} className="space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
            Adjust credit balance
          </p>

          {feedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium ${
                feedback.type === "ok"
                  ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border border-red-200 bg-red-50 text-red-700"
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700">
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
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Action
              </label>
              <select
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as "ADD" | "DEDUCT" | "SET")
                }
                className="input-field !py-2 text-sm"
              >
                <option value="ADD">Add credits</option>
                <option value="DEDUCT">Deduct credits</option>
                <option value="SET">Set exact balance</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700">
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
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700">
                Note (optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Monthly top-up"
                className="input-field !py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="btn-primary !px-4 !py-2 text-xs"
            >
              {saving ? "Saving..." : "Apply credits"}
            </button>
            {[50, 100, 500].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setMode("ADD");
                  setAmount(String(preset));
                }}
                className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
              >
                +{preset}
              </button>
            ))}
          </div>
        </form>

        <div className="space-y-4">
          <form onSubmit={handleSaveLimit} className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Daily Ahrefs limit override
            </p>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-neutral-700">
                  Max Ahrefs credits per day (leave blank for tool default)
                </label>
                <input
                  type="number"
                  min={1}
                  value={dailyLimitInput}
                  onChange={(e) => setDailyLimitInput(e.target.value)}
                  placeholder="Default (tool setting)"
                  className="input-field !py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingLimit}
                className="btn-secondary !px-4 !py-2 text-xs"
              >
                {savingLimit ? "Saving..." : "Save limit"}
              </button>
            </div>
          </form>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
              Recent credit activity
            </p>
            {recentTransactions.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No credit transactions yet.
              </p>
            ) : (
              <ul className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {recentTransactions.slice(0, 10).map((tx) => (
                  <li
                    key={tx.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-neutral-100 bg-neutral-50/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-neutral-800">
                        {tx.pool === "AHREFS" ? "Ahrefs" : "General"}
                      </span>
                      <span className="mx-1.5 text-neutral-300">|</span>
                      <span className="text-neutral-600">
                        {tx.description || tx.type}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-bold ${
                        tx.amount >= 0 ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
