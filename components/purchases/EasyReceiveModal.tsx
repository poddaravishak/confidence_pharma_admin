"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, PackageCheck } from "lucide-react";
import type { PurchaseOrder } from "@/lib/types";
import { PURCHASE_TODAY, addDays, lineBaseCost, linePendingBase } from "@/lib/purchases";
import { formatBase } from "@/lib/inventory";
import { pluralUnit } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Modal, btn, inputClass } from "@/components/ui";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "./PurchaseProvider";

interface Row {
  lineId: string;
  /** Counted in `unitName` (the order's unit when it divides evenly, else the base unit) */
  qty: number;
  unitName: string;
  factor: number;
  batchNumber: string;
  expiryDate: string;
}

/**
 * One-click receiving: everything still pending is pre-filled, so most of the
 * time the user only presses "Add to stock". Batch and expiry are pre-filled
 * too and can be changed per medicine.
 */
export function EasyReceiveModal({ po, onClose, onDone }: { po: PurchaseOrder; onClose: () => void; onDone?: (grnId: string) => void }) {
  const { itemById, supplierById, notify } = useInventory();
  const { receivePurchaseOrder } = usePurchases();
  const autoBatch = `B${PURCHASE_TODAY.slice(2).replace(/-/g, "")}`;

  const [invoiceNo, setInvoiceNo] = useState("");
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>(() =>
    po.lines
      .filter((l) => linePendingBase(l) > 0)
      .map((l) => {
        const pending = linePendingBase(l);
        const even = pending % l.factor === 0;
        const factor = even ? l.factor : 1;
        const item = itemById[l.itemId];
        return {
          lineId: l.id,
          qty: pending / factor,
          unitName: even ? l.unitName : item?.baseUnit ?? "unit",
          factor,
          batchNumber: autoBatch,
          expiryDate: addDays(PURCHASE_TODAY, 730),
        };
      })
  );
  const [error, setError] = useState("");

  const setRow = (lineId: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.lineId === lineId ? { ...r, ...patch } : r)));

  const computed = rows.map((r) => {
    const pl = po.lines.find((l) => l.id === r.lineId)!;
    const item = itemById[pl.itemId];
    const pending = linePendingBase(pl);
    const base = r.qty * r.factor;
    const issue =
      base > pending
        ? `Ordered only ${formatBase(pending, item)} still to come`
        : base > 0 && !r.batchNumber.trim()
          ? "Enter batch no."
          : base > 0 && !r.expiryDate
            ? "Enter expiry date"
            : base > 0 && r.expiryDate <= PURCHASE_TODAY
              ? "Already expired"
              : "";
    return { r, pl, item, pending, base, value: base * lineBaseCost(pl), issue };
  });
  const totalValue = computed.reduce((s, c) => s + c.value, 0);
  const anything = computed.some((c) => c.base > 0);
  const allFull = computed.every((c) => c.base === c.pending);
  const hasIssue = computed.some((c) => c.issue);

  const submit = () => {
    if (!anything) return setError("Enter how much arrived for at least one medicine.");
    if (hasIssue) return setError("Fix the medicines marked in red.");
    const grnId = receivePurchaseOrder(po.id, {
      invoiceNo: invoiceNo.trim() || "No invoice",
      warehouseId: po.warehouseId,
      date: PURCHASE_TODAY,
      lines: computed
        .filter((c) => c.base > 0)
        .map((c) => ({ lineId: c.pl.id, batchNumber: c.r.batchNumber.trim(), expiryDate: c.r.expiryDate, quantity: c.base })),
    });
    if (!grnId) return setError("Could not receive this order. Please check the quantities and try again.");
    notify(`${po.id} received. ${formatCurrency(totalValue)} of stock added to inventory.`);
    onDone?.(grnId);
    onClose();
  };

  return (
    <Modal
      size="lg"
      title="Goods arrived?"
      subtitle={
        <span>
          {po.id} · {supplierById[po.supplierId]?.name ?? "No supplier"}. Check the quantities, then add to stock.
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={cn(btn.success, "h-11 px-5 text-base")} onClick={submit}>
            <PackageCheck className="size-5" aria-hidden />
            Add to stock · {formatCurrency(totalValue)}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-apptext-primary">Supplier invoice / challan no.</span>
          <input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} className={cn(inputClass, "h-11 font-mono")} placeholder="Optional" />
        </label>

        <ul className="space-y-3">
          {computed.map(({ r, pl, item, pending, base, issue }) => (
            <li key={r.lineId} className={cn("rounded-xl border p-3 sm:p-4", issue ? "border-rose-200 bg-rose-50/50" : base === pending ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60")}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-semibold text-apptext-primary">
                    {base === pending && !issue && <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />}
                    {item?.name ?? pl.itemId}
                  </p>
                  <p className="text-xs text-apptext-secondary">Waiting for {item ? formatBase(pending, item) : pending}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-apptext-secondary">Got</span>
                  <input
                    type="number"
                    min={0}
                    aria-label={`Quantity received of ${item?.name ?? ""}`}
                    value={r.qty}
                    onChange={(e) => setRow(r.lineId, { qty: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                    className={cn(inputClass, "h-11 w-24 text-center text-base font-semibold tabular-nums")}
                  />
                  <span className="w-16 text-sm text-apptext-secondary">{pluralUnit(r.unitName, r.qty)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenLine(openLine === r.lineId ? null : r.lineId)}
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-brand-primary"
                aria-expanded={openLine === r.lineId}
              >
                <ChevronDown className={cn("size-3.5 transition", openLine === r.lineId && "rotate-180")} aria-hidden />
                Batch {r.batchNumber || "—"} · Expiry {r.expiryDate || "—"}
              </button>
              {openLine === r.lineId && (
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-apptext-secondary">Batch no.</span>
                    <input value={r.batchNumber} onChange={(e) => setRow(r.lineId, { batchNumber: e.target.value })} className={cn(inputClass, "font-mono")} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-apptext-secondary">Expiry date</span>
                    <input type="date" min={PURCHASE_TODAY} value={r.expiryDate} onChange={(e) => setRow(r.lineId, { expiryDate: e.target.value })} className={inputClass} />
                  </label>
                </div>
              )}
              {issue && <p className="mt-2 text-xs font-medium text-rose-700">{issue}</p>}
            </li>
          ))}
        </ul>

        {anything && !allFull && !hasIssue && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            Some medicines are less than ordered. The order stays open so you can receive the rest later.
          </p>
        )}
        {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      </div>
    </Modal>
  );
}
