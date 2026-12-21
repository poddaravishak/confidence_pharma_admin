"use client";

import { FormSelect } from "@/components/ui/select";
import React, { useMemo, useState } from "react";
import { AlertTriangle, Clock, Wallet } from "lucide-react";
import type { FinancialAccount, PurchaseOrder, SupplierPaymentMethod } from "@/lib/types";
import { useWalletsQuery } from "@/lib/api/financeApi";
import {
  PAYMENT_METHOD_META,
  PAYMENT_STATE_META,
  PO_STATUS_META,
  PURCHASE_TODAY,
  PaymentState,
  PoTotals,
  poLabel,
  poStatusLabel,
  poTotals,
  supplierSummary,
} from "@/lib/purchases";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Field, Modal, btn, inputClass } from "@/components/ui";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "./PurchaseProvider";

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

export function PoStatusBadge({ po }: { po: PurchaseOrder }) {
  const meta = PO_STATUS_META[po.status];
  return (
    <Badge className={po.closedShort ? "border-amber-200 bg-amber-50 text-amber-800" : meta.badge}>{poStatusLabel(po)}</Badge>
  );
}

export function PaymentBadge({ state }: { state: PaymentState }) {
  return <Badge className={PAYMENT_STATE_META[state].badge}>{PAYMENT_STATE_META[state].label}</Badge>;
}

export function LateTag({ days }: { days: number }) {
  if (days <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
      <Clock className="size-3" aria-hidden />
      Late {days}d
    </span>
  );
}

export function OverdueTag({ days }: { days: number }) {
  if (days <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700">
      <AlertTriangle className="size-3" aria-hidden />
      Overdue {days}d
    </span>
  );
}

export function ReceivedBar({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
        <div
          className={cn("h-full rounded-full", pct >= 100 ? "bg-emerald-500" : pct > 0 ? "bg-amber-500" : "bg-slate-200")}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-9 text-right text-xs tabular-nums text-apptext-secondary">{pct}%</span>
    </div>
  );
}

/** Bill / paid / due block used in tables. */
export function MoneyCell({ t }: { t: PoTotals }) {
  if (t.billed <= 0 && t.paid <= 0) return <span className="text-xs text-slate-400">Nothing billed yet</span>;
  return (
    <div className="text-xs tabular-nums">
      <p className="text-apptext-secondary">
        Paid <span className="font-medium text-apptext-primary">{formatCurrency(t.paid)}</span> of {formatCurrency(t.billed)}
      </p>
      {t.due > 0 ? (
        <p className="font-semibold text-rose-700">Due {formatCurrency(t.due)}</p>
      ) : t.advance > 0 ? (
        <p className="font-semibold text-violet-700">Advance {formatCurrency(t.advance)}</p>
      ) : (
        <p className="font-semibold text-emerald-700">Settled</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Reason prompt (cancel / close short)                                */
/* ------------------------------------------------------------------ */

export function ReasonModal({
  title,
  subtitle,
  confirmLabel,
  tone = "danger",
  placeholder,
  onConfirm,
  onClose,
}: {
  title: string;
  subtitle?: React.ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  placeholder?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const error = reason.trim().length < 5 ? "Give a short reason (at least 5 characters)" : "";
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Back
          </button>
          <button
            className={tone === "danger" ? btn.danger : btn.primary}
            onClick={() => {
              setTouched(true);
              if (error) return;
              onConfirm(reason.trim());
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <Field label="Reason" error={touched ? error : undefined} hint="Saved on the order and in the audit log.">
        {(id) => (
          <textarea id={id} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} className={inputClass} />
        )}
      </Field>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Record supplier payment                                             */
/* ------------------------------------------------------------------ */

const METHODS = Object.keys(PAYMENT_METHOD_META) as SupplierPaymentMethod[];

/** The real money accounts (cash, bank, bKash, Nagad) from the server. */
export function useMoneyAccounts(): FinancialAccount[] {
  const q = useWalletsQuery();
  return q.data ?? [];
}

/** Name of a money account, or "—" when none was used. */
export function AccountName({ id }: { id?: string }) {
  const accounts = useMoneyAccounts();
  return <>{(id && accounts.find((a) => a.id === id)?.accountName) || "—"}</>;
}

const defaultAccountFor = (accounts: FinancialAccount[], m: SupplierPaymentMethod) =>
  accounts.find((a) =>
    m === "CASH" ? a.accountType === "CASH" : m === "BKASH" ? a.accountType === "MFS_BKASH" : m === "NAGAD" ? a.accountType === "MFS_NAGAD" : a.accountType === "BANK"
  )?.id ?? accounts[0]?.id ?? "";

/**
 * Pay a supplier, either against one purchase order or "on account" (the
 * previous balance). Paying more than the order's due keeps the rest as an
 * advance on that order.
 */
export function RecordPaymentModal({
  supplierId: fixedSupplierId,
  purchaseOrderId,
  onClose,
  onSaved,
}: {
  supplierId?: string;
  purchaseOrderId?: string;
  onClose: () => void;
  onSaved?: (paymentId: string) => void;
}) {
  const { suppliers, supplierById, notify } = useInventory();
  const { purchaseOrders, payments, recordPayment, poById } = usePurchases();

  const [supplierId, setSupplierId] = useState(
    fixedSupplierId ?? (purchaseOrderId ? poById[purchaseOrderId]?.supplierId : undefined) ?? suppliers[0]?.id ?? ""
  );
  const supplier = supplierById[supplierId];
  const summary = useMemo(
    () => (supplier ? supplierSummary(supplier, purchaseOrders, payments) : null),
    [supplier, purchaseOrders, payments]
  );

  /** Orders of this supplier that can take a payment (billed with due, or open for an advance). */
  const options = useMemo(
    () =>
      purchaseOrders
        .filter((po) => po.supplierId === supplierId && po.status !== "CANCELLED" && po.status !== "DRAFT")
        .map((po) => ({ po, t: poTotals(po, payments) }))
        .filter(({ po, t }) => t.due > 0 || po.id === purchaseOrderId || po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED")
        .sort((a, b) => a.po.orderDate.localeCompare(b.po.orderDate)),
    [purchaseOrders, payments, supplierId, purchaseOrderId]
  );

  const [target, setTarget] = useState<string>(purchaseOrderId ?? "");
  const selected = options.find((o) => o.po.id === target);
  /** What "pay the full due" means for the selected target */
  const suggested = selected
    ? selected.t.due
    : summary
      ? Math.max(0, Math.min(summary.balance, summary.opening - payments.filter((p) => p.supplierId === supplierId && !p.purchaseOrderId).reduce((s, p) => s + p.amount, 0)))
      : 0;

  const [amount, setAmount] = useState<number>(() => {
    const po = purchaseOrderId ? poById[purchaseOrderId] : undefined;
    return po ? poTotals(po, payments).due : 0;
  });
  const [date, setDate] = useState(PURCHASE_TODAY);
  const [method, setMethod] = useState<SupplierPaymentMethod>("BANK_TRANSFER");
  const accounts = useMoneyAccounts();
  const [accountId, setAccountId] = useState("");
  // Pick the matching account once the list arrives from the server.
  React.useEffect(() => {
    if (!accountId && accounts.length) setAccountId(defaultAccountFor(accounts, method));
  }, [accounts, accountId, method]);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);

  const meta = PAYMENT_METHOD_META[method];
  const errors = {
    supplier: !supplier ? "Choose a supplier" : "",
    amount: !(amount > 0) ? "Enter an amount greater than 0" : "",
    date: date > PURCHASE_TODAY ? "Payment date can’t be in the future" : "",
    reference: meta.needsRef && !reference.trim() ? `Enter the ${meta.refLabel.toLowerCase()}` : "",
  };
  const valid = Object.values(errors).every((e) => !e);
  const extra = selected ? Math.max(0, amount - selected.t.due) : 0;

  const submit = () => {
    setTouched(true);
    if (!valid) return;
    const id = recordPayment({
      supplierId,
      purchaseOrderId: target || undefined,
      date,
      amount,
      method,
      accountId: accountId || undefined,
      reference,
      note,
    });
    notify(`${id}: ${formatCurrency(amount)} paid to ${supplier!.name}${target ? ` for ${poById[target] ? poLabel(poById[target]) : target}` : " on account"}.`);
    onSaved?.(id);
    onClose();
  };

  return (
    <Modal
      title="Record supplier payment"
      subtitle={supplier ? `${supplier.name} · balance ${formatCurrency(summary?.balance ?? 0)}` : undefined}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} onClick={submit} disabled={touched && !valid}>
            <Wallet className="size-4" aria-hidden />
            Save payment
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" error={touched ? errors.supplier : undefined}>
            {(id) => (
              <FormSelect
                id={id}
                value={supplierId}
                disabled={!!fixedSupplierId || !!purchaseOrderId}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  setTarget("");
                  setAmount(0);
                }}
                className={inputClass}
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label="Pay against">
            {(id) => (
              <FormSelect
                id={id}
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  const o = options.find((x) => x.po.id === e.target.value);
                  setAmount(o ? o.t.due : 0);
                }}
                className={inputClass}
              >
                <option value="">On account (previous balance)</option>
                {options.map(({ po, t }) => (
                  <option key={po.id} value={po.id}>
                    {poLabel(po)} · {t.due > 0 ? `due ${formatCurrency(t.due)}` : t.billed > 0 ? "settled" : "not delivered yet (advance)"}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
        </div>

        {/* What's owed */}
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-surface p-3 text-sm">
          {selected ? (
            <>
              <Stat label="Bill (received)" value={formatCurrency(selected.t.billed)} />
              <Stat label="Paid so far" value={formatCurrency(selected.t.paid)} />
              <Stat
                label={selected.t.advance > 0 ? "Advance" : "Due on order"}
                value={formatCurrency(selected.t.advance > 0 ? selected.t.advance : selected.t.due)}
                tone={selected.t.due > 0 ? "rose" : "emerald"}
              />
            </>
          ) : (
            <>
              <Stat label="Previous balance" value={formatCurrency(summary?.opening ?? 0)} />
              <Stat label="Total balance" value={formatCurrency(summary?.balance ?? 0)} tone={(summary?.balance ?? 0) > 0 ? "rose" : "emerald"} />
              <Stat label="Overdue on orders" value={formatCurrency(summary?.overdue ?? 0)} tone={(summary?.overdue ?? 0) > 0 ? "rose" : undefined} />
            </>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Amount (৳)"
            error={touched ? errors.amount : undefined}
            hint={
              extra > 0 ? (
                <span className="text-violet-700">{formatCurrency(extra)} more than the due — kept as advance on {selected ? poLabel(selected.po) : target}.</span>
              ) : suggested > 0 && amount !== suggested ? (
                <button type="button" className="font-medium text-brand-blue hover:underline" onClick={() => setAmount(Math.round(suggested * 100) / 100)}>
                  Pay full {formatCurrency(suggested)}
                </button>
              ) : undefined
            }
          >
            {(id) => (
              <input
                id={id}
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={amount || ""}
                placeholder="0"
                onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))}
                className={cn(inputClass, "tabular-nums")}
              />
            )}
          </Field>
          <Field label="Payment date" error={touched ? errors.date : undefined}>
            {(id) => <input id={id} type="date" max={PURCHASE_TODAY} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />}
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-apptext-primary">Method</legend>
          <div className="flex flex-wrap gap-2">
            {METHODS.map((m) => (
              <label
                key={m}
                className={cn(
                  "cursor-pointer rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                  method === m ? "border-brand-primary bg-brand-light/40 text-brand-primary ring-1 ring-brand-primary" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                )}
              >
                <input
                  type="radio"
                  name="method"
                  className="sr-only"
                  checked={method === m}
                  onChange={() => {
                    setMethod(m);
                    setAccountId(defaultAccountFor(accounts, m));
                  }}
                />
                {PAYMENT_METHOD_META[m].label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paid from">
            {(id) => (
              <FormSelect id={id} value={accountId} onChange={(e) => setAccountId(e.target.value)} className={inputClass}>
                {accounts.length === 0 && <option value="">No money account yet (add one in Accounts)</option>}
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.accountName} · {formatCurrency(a.currentBalance)}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label={meta.refLabel} error={touched ? errors.reference : undefined} hint={meta.needsRef ? undefined : "Optional"}>
            {(id) => (
              <input id={id} value={reference} onChange={(e) => setReference(e.target.value)} className={cn(inputClass, "font-mono")} />
            )}
          </Field>
        </div>

        <Field label="Note" hint="Optional">
          {(id) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="e.g. Paid to ASM Tanvir at depot" />}
        </Field>
      </div>
    </Modal>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "rose" | "emerald" }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs text-apptext-secondary">{label}</p>
      <p
        className={cn(
          "font-semibold tabular-nums",
          tone === "rose" ? "text-rose-700" : tone === "emerald" ? "text-emerald-700" : "text-apptext-primary"
        )}
      >
        {value}
      </p>
    </div>
  );
}
