"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestCreditTopUp } from "@/lib/actions/credits";
import { MaterialIcon } from "@/components/ui/MaterialIcon";

type CreditTopUpRequestFormProps = {
  whatsappUrl?: string | null;
};

const QUICK_PACKS = [
  { label: "50 Ahrefs Credits", pool: "AHREFS" as const, amount: 50 },
  { label: "150 Ahrefs Credits", pool: "AHREFS" as const, amount: 150 },
  { label: "500 Ahrefs Credits", pool: "AHREFS" as const, amount: 500 },
  { label: "100 General Credits", pool: "GENERAL" as const, amount: 100 },
];

export function CreditTopUpRequestForm({
  whatsappUrl,
}: CreditTopUpRequestFormProps) {
  const router = useRouter();
  const [pool, setPool] = useState<"AHREFS" | "GENERAL">("AHREFS");
  const [amount, setAmount] = useState("150");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      await requestCreditTopUp({
        pool,
        requestedAmount: Number(amount),
        note,
      });
      setMessage({
        type: "ok",
        text: "Top-up request sent to admin! You can track the reply under Support.",
      });
      setNote("");
      router.refresh();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Could not send request",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="dashboard-panel-modern p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-neutral-900">
            Request Credit Top-Up
          </h2>
          <p className="text-sm text-neutral-500">
            Need more Ahrefs or general tool credits? Send a top-up request and admin will activate them.
          </p>
        </div>
        {whatsappUrl && (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <MaterialIcon name="chat" className="text-base" />
            WhatsApp for instant top-up
          </a>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {QUICK_PACKS.map((pack) => (
          <button
            key={pack.label}
            type="button"
            onClick={() => {
              setPool(pack.pool);
              setAmount(String(pack.amount));
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              pool === pack.pool && Number(amount) === pack.amount
                ? "border-collab-dark bg-collab-yellow text-neutral-950"
                : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50"
            }`}
          >
            {pack.label}
          </button>
        ))}
      </div>

      {message && (
        <div
          className={`mb-4 rounded-xl px-4 py-3 text-sm font-medium ${
            message.type === "ok"
              ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-neutral-700">
            Credit type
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
            Credits needed
          </label>
          <input
            type="number"
            min={10}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="input-field !py-2 text-sm"
            required
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-neutral-700">
            Note (optional)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Payment reference or plan"
            className="input-field !py-2 text-sm"
          />
        </div>
      </div>

      <div className="mt-4">
        <button
          type="submit"
          disabled={submitting}
          className="btn-primary !px-5 !py-2.5 text-sm"
        >
          {submitting ? "Sending request..." : "Send Top-Up Request"}
        </button>
      </div>
    </form>
  );
}
