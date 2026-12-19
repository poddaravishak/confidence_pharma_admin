"use client";

import React, { useState } from "react";
import { Banknote, Building2, CheckCircle2, Smartphone, Wallet } from "lucide-react";
import { Order, PaymentChannel } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { PAYMENT_CHANNEL_LABEL } from "@/lib/orders";
import { useAppStore } from "@/lib/store/AppStore";
import { btn, Field, inputClass, Modal } from "@/components/ui";
import { CustomerAccount, previewAllocation } from "./account";

const METHODS: { id: PaymentChannel; icon: React.ElementType }[] = [
  { id: "CASH", icon: Banknote },
  { id: "BKASH", icon: Smartphone },
  { id: "NAGAD", icon: Smartphone },
  { id: "BANK", icon: Building2 },
];

/**
 * Take money from a customer. With `order` it pays that one invoice;
 * without, it settles the previous balance first and then the oldest invoices.
 */
export function CollectDueModal({ account, order, onClose }: { account: CustomerAccount; order?: Order; onClose: () => void }) {
  const { collectCustomerDue, recordPayment } = useAppStore();
  const max = order ? order.dueAmount : account.collectable;
  const [amount, setAmount] = useState<number>(order ? order.dueAmount : Math.min(account.totalDue || max, max));
  const [method, setMethod] = useState<PaymentChannel>("CASH");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");

  const tooMuch = amount > max;
  const needsRef = method !== "CASH" && ref.trim().length < 4;
  const valid = amount > 0 && !tooMuch && !needsRef;
  const plan = order ? [{ label: order.orderNumber, amount: Math.min(amount, max), clears: amount >= max }] : previewAllocation(account, Math.min(amount, max));
  const after = Math.max(0, max - amount);

  const save = () => {
    if (!valid) return;
    if (order) recordPayment(order.id, { amount, method, reference: ref.trim() || undefined });
    else collectCustomerDue(account.customer.id, { amount, method, reference: ref.trim() || undefined, note: note.trim() || undefined });
    onClose();
  };

  return (
    <Modal
      title={order ? `Collect for ${order.orderNumber}` : "Collect payment"}
      subtitle={account.customer.businessName}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button disabled={!valid} onClick={save} className={btn.success}>
            <CheckCircle2 className="size-4" aria-hidden /> Save {formatCurrency(Math.max(0, amount))}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between rounded-xl border border-rose-100 bg-rose-50/70 px-4 py-3">
          <div>
            <p className="text-xs font-medium text-rose-700">{order ? "Due on this invoice" : "Total due now"}</p>
            <p className="text-2xl font-bold tabular-nums text-rose-700">{formatCurrency(max)}</p>
          </div>
          <Wallet className="size-8 text-rose-300" aria-hidden />
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-apptext-primary">How did they pay?</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {METHODS.map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMethod(id)}
                aria-pressed={method === id}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-sm font-medium transition",
                  method === id ? "border-brand-primary bg-brand-light text-brand-primary ring-1 ring-brand-primary" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <Icon className="size-5" aria-hidden />
                {PAYMENT_CHANNEL_LABEL[id]}
              </button>
            ))}
          </div>
        </div>

        <Field label="Amount received (৳)" error={tooMuch ? `Cannot be more than ${formatCurrency(max)}.` : undefined}>
          {(id) => (
            <div className="space-y-2">
              <input
                id={id}
                type="number"
                inputMode="decimal"
                min={0}
                max={max}
                value={amount || ""}
                onChange={(e) => setAmount(Number(e.target.value) || 0)}
                className={cn(inputClass, "text-lg font-semibold tabular-nums")}
                placeholder="0"
              />
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setAmount(max)} className={btn.small}>
                  Full due {formatCurrency(max)}
                </button>
                {max >= 200 && (
                  <button type="button" onClick={() => setAmount(Math.round(max / 2))} className={btn.small}>
                    Half {formatCurrency(Math.round(max / 2))}
                  </button>
                )}
              </div>
            </div>
          )}
        </Field>

        {method !== "CASH" && (
          <Field label="Transaction ID / cheque no." hint="At least 4 characters." error={ref && needsRef ? "Too short." : undefined}>
            {(id) => <input id={id} value={ref} onChange={(e) => setRef(e.target.value)} className={inputClass} placeholder="e.g. 9KX27Q1M" />}
          </Field>
        )}

        {!order && (
          <Field label="Note (optional)">
            {(id) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="e.g. Paid by owner at the counter" />}
          </Field>
        )}

        {amount > 0 && !tooMuch && (
          <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">This payment will go to</p>
            <ul className="space-y-1 text-sm">
              {plan.map((p) => (
                <li key={p.label} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5">
                    {p.clears && <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden />}
                    {p.label}
                    {p.clears && <span className="text-xs text-emerald-700">fully paid</span>}
                  </span>
                  <span className="font-medium tabular-nums">{formatCurrency(p.amount)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 flex justify-between border-t border-emerald-100 pt-2 text-sm">
              <span className="text-apptext-secondary">Due after this payment</span>
              <span className="font-semibold tabular-nums">{formatCurrency(after)}</span>
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
}
