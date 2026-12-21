"use client";

import React, { useState } from "react";
import { Banknote, CheckCircle2, Clock, Send, XCircle } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDateTime } from "@/lib/inventory";
import { useRiderCashQuery, useRiderSubmitHandoverMutation } from "@/lib/api/ordersApi";
import { apiErrorMessage } from "@/lib/api/types";
import { Badge, btn, Field, inputClass } from "@/components/ui";
import { useRiderData } from "@/components/rider/RiderShell";

export default function RiderCashPage() {
  const { rider, isAdminView, refetchRun } = useRiderData();
  const cashQ = useRiderCashQuery(isAdminView ? rider.id : undefined);
  const [submitHandover, { isLoading: submitting }] = useRiderSubmitHandoverMutation();

  const cashInHand = cashQ.data?.cashInHand ?? rider.cashInHand;
  const pendingTotal = cashQ.data?.pendingHandoverTotal ?? 0;
  const settlements = cashQ.data?.settlements ?? [];

  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const val = Number(amount || cashInHand);
    if (!(val > 0)) return setError("Enter the cash amount handed over.");
    try {
      const res = await submitHandover({ amount: val, note: note.trim() || undefined }).unwrap();
      setSuccess(`Handover ${res.settlementNumber} submitted (${formatCurrency(val)}). Waiting for admin to receive.`);
      setAmount("");
      setNote("");
      void cashQ.refetch();
      refetchRun();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not log handover."));
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl bg-brand-primary p-5 text-white shadow-sm">
        <p className="flex items-center gap-2 text-sm text-white/80">
          <Banknote className="size-4" aria-hidden /> Cash in hand
        </p>
        <p className="mt-1 text-3xl font-bold tabular-nums">{formatCurrency(cashInHand)}</p>
        {pendingTotal > 0 && (
          <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs">
            <Clock className="size-3" aria-hidden /> {formatCurrency(pendingTotal)} pending admin confirmation
          </p>
        )}
      </section>

      {!isAdminView && (
        <form onSubmit={(e) => void handleHandover(e)} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div>
            <h2 className="text-sm font-semibold text-apptext-primary">Hand over cash to admin</h2>
            <p className="text-xs text-apptext-secondary">Log the cash you gave to the admin desk. Admin will confirm once received.</p>
          </div>
          <Field label="Amount (৳)">
            {(id) => (
              <div className="flex gap-2">
                <input
                  id={id}
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  className={cn(inputClass, "tabular-nums")}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={cashInHand > 0 ? String(cashInHand) : "0"}
                />
                {cashInHand > 0 && (
                  <button type="button" onClick={() => setAmount(String(cashInHand))} className={btn.secondary}>
                    Full
                  </button>
                )}
              </div>
            )}
          </Field>
          <Field label="Note" hint="Optional (e.g. handed to Kamrul)">
            {(id) => <input id={id} className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who received the cash?" />}
          </Field>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
          {success && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{success}</p>}
          <button type="submit" disabled={submitting} className={cn(btn.primary, "w-full")}>
            <Send className="size-4" aria-hidden />
            {submitting ? "Submitting…" : "Log cash handover"}
          </button>
        </form>
      )}

      <section className="rounded-2xl bg-white shadow-sm">
        <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-apptext-primary">Handover &amp; settlement log</h2>
        <ul className="divide-y divide-slate-100">
          {settlements.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-mono text-xs text-apptext-secondary">{s.settlementNumber}</p>
                <p className="text-xs text-apptext-secondary">{formatDateTime(s.settledAt)}</p>
                {s.note && <p className="mt-0.5 text-xs text-slate-600">{s.note}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold tabular-nums">{formatCurrency(s.cashReceived)}</p>
                <Badge
                  className={cn(
                    "mt-1",
                    s.status === "BALANCED" && "border-emerald-200 bg-emerald-50 text-emerald-700",
                    s.status === "PENDING" && "border-amber-200 bg-amber-50 text-amber-800",
                    s.status === "SHORTAGE" && "border-rose-200 bg-rose-50 text-rose-700",
                    s.status === "REJECTED" && "border-slate-200 bg-slate-100 text-slate-600"
                  )}
                >
                  {s.status === "BALANCED" && <><CheckCircle2 className="size-3" aria-hidden /> Received</>}
                  {s.status === "PENDING" && <><Clock className="size-3" aria-hidden /> Pending</>}
                  {s.status === "SHORTAGE" && "Shortage"}
                  {s.status === "REJECTED" && <><XCircle className="size-3" aria-hidden /> Rejected</>}
                </Badge>
              </div>
            </li>
          ))}
          {settlements.length === 0 && <li className="px-4 py-5 text-center text-sm text-apptext-secondary">No cash handovers yet.</li>}
        </ul>
      </section>
    </div>
  );
}
