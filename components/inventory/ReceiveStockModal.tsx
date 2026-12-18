"use client";

import { FormSelect } from "@/components/ui/select";
import React, { useMemo, useState } from "react";
import { AlertTriangle, Info, PackagePlus, Plus, Snowflake, Split, Trash2 } from "lucide-react";
import { PurchaseOrder } from "@/lib/types";
import { daysUntil, formatBase, formatDay } from "@/lib/inventory";
import { PURCHASE_TODAY, linePendingBase } from "@/lib/purchases";
import { defaultPurchaseLevel, findLevel, qtyText, unitLevels } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Field, Modal, btn, inputClass } from "@/components/ui";
import { UnitQty, UnitQuantityInput, unitQtyToBase } from "@/components/units";
import { findReceivingBatch, useInventory } from "./InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";

interface Line {
  key: string;
  /** PO line being received (PO mode) */
  poLineId?: string;
  itemId: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  location: string;
  qty: UnitQty;
  /** Cost of ONE of the chosen unit. null = the unit's catalog cost (direct mode). */
  rate: number | null;
}

let lineSeq = 0;
const blankLine = (patch: Partial<Line> = {}): Line => ({
  key: `ln-${++lineSeq}`,
  itemId: "",
  batchNumber: "",
  manufacturingDate: "",
  expiryDate: "",
  location: "",
  qty: { qty: 0, levelId: "base" },
  rate: null,
  ...patch,
});

/**
 * Goods receipt. Two modes:
 * - With `purchaseOrder`: receive what arrived against the PO (partial
 *   deliveries and several batches per line are fine). Rates come from the PO.
 * - Without: a direct purchase. A received PO is created behind the scenes so
 *   the supplier bill and due are still tracked.
 * Every line becomes a batch (or tops up the same batch no. + expiry).
 */
export function ReceiveStockModal({
  initialItemId,
  purchaseOrder,
  onClose,
  onReceived,
}: {
  initialItemId?: string;
  purchaseOrder?: PurchaseOrder;
  onClose: () => void;
  onReceived?: (ids: { poId: string; grnId: string }) => void;
}) {
  const { items, itemById, suppliers, supplierById, warehouses, warehouseById, warehouseFilter, batches, notify } =
    useInventory();
  const { receivePurchaseOrder, recordDirectPurchase } = usePurchases();
  const po = purchaseOrder;

  const [warehouseId, setWarehouseId] = useState(
    po?.warehouseId ??
      (warehouseFilter !== "ALL" ? warehouseFilter : (warehouses.find((w) => w.isPrimary) ?? warehouses[0]).id)
  );
  const [supplierId, setSupplierId] = useState(
    po?.supplierId ?? (initialItemId && itemById[initialItemId]?.supplierId) ?? suppliers[0]?.id ?? ""
  );
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(PURCHASE_TODAY);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);

  const poLineById = useMemo(() => Object.fromEntries((po?.lines ?? []).map((l) => [l.id, l])), [po]);

  const [lines, setLines] = useState<Line[]>(() => {
    if (po)
      return po.lines
        .filter((l) => itemById[l.itemId] && linePendingBase(l) > 0)
        .map((l) => {
          const item = itemById[l.itemId];
          const pending = linePendingBase(l);
          const level = findLevel(item, { name: l.unitName, factor: l.factor });
          // Default to "everything still pending", in the ordered unit when it divides evenly.
          const qty: UnitQty =
            level && pending % level.factor === 0
              ? { qty: pending / level.factor, levelId: level.id }
              : { qty: pending, levelId: "base" };
          return blankLine({ poLineId: l.id, itemId: item.id, qty, rate: l.rate });
        });
    const item = initialItemId ? itemById[initialItemId] : undefined;
    return [blankLine({ itemId: item?.id ?? "", qty: { qty: 0, levelId: item ? defaultPurchaseLevel(item).id : "base" } })];
  });

  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const warehouse = warehouseById[warehouseId];

  /* ---------- per-line derived values & validation ---------- */

  const rows = useMemo(() => {
    // Base units entered per PO line across all its batches (split deliveries).
    const perPoLine: Record<string, number> = {};
    for (const l of lines) {
      const item = itemById[l.itemId];
      if (l.poLineId && item) perPoLine[l.poLineId] = (perPoLine[l.poLineId] ?? 0) + unitQtyToBase(item, l.qty);
    }
    return lines.map((l) => {
      const item = l.itemId ? itemById[l.itemId] : undefined;
      const poLine = l.poLineId ? poLineById[l.poLineId] : undefined;
      const level = item ? unitLevels(item).find((x) => x.id === l.qty.levelId) ?? unitLevels(item)[0] : undefined;
      const base = item ? unitQtyToBase(item, l.qty) : 0;
      // PO mode: rate is fixed per ordered unit → value by base units.
      const baseCost = poLine ? poLine.rate / poLine.factor : level && level.factor > 0 ? (l.rate ?? level.cost) / level.factor : 0;
      const rate = poLine ? poLine.rate : l.rate ?? level?.cost ?? 0;
      const total = Math.round(base * baseCost * 100) / 100;
      const skipped = !!poLine && base === 0;
      const expDays = l.expiryDate ? daysUntil(l.expiryDate) : null;
      const pending = poLine ? linePendingBase(poLine) : null;

      const sameNo = item
        ? batches.filter(
            (b) =>
              b.itemId === item.id &&
              b.warehouseId === warehouseId &&
              b.batchNumber.trim().toLowerCase() === l.batchNumber.trim().toLowerCase()
          )
        : [];
      const topUp =
        item && l.batchNumber.trim() && l.expiryDate
          ? findReceivingBatch(batches, { itemId: item.id, batchNumber: l.batchNumber, expiryDate: l.expiryDate }, warehouseId)
          : undefined;
      const expiryClash = l.expiryDate ? sameNo.find((b) => b.expiryDate !== l.expiryDate) : undefined;

      const errors = skipped
        ? { item: "", batch: "", expiry: "", mfg: "", qty: "", rate: "", cold: "" }
        : {
            item: !item ? "Choose a product" : "",
            batch: !l.batchNumber.trim() ? "Enter the batch number from the box" : "",
            expiry: !l.expiryDate
              ? "Enter the expiry date"
              : expDays !== null && expDays <= 0
                ? "This batch is already expired"
                : expiryClash
                  ? `Batch ${expiryClash.batchNumber} already exists here with expiry ${formatDay(expiryClash.expiryDate)}`
                  : "",
            mfg:
              l.manufacturingDate && l.manufacturingDate > PURCHASE_TODAY
                ? "Manufacturing date is in the future"
                : l.manufacturingDate && l.expiryDate && l.manufacturingDate >= l.expiryDate
                  ? "Must be before the expiry date"
                  : "",
            qty:
              base <= 0
                ? "Enter a quantity greater than 0"
                : poLine && item && perPoLine[poLine.id] > (pending ?? 0)
                  ? `Only ${formatBase(pending ?? 0, item)} still pending on this order`
                  : "",
            rate: rate < 0 ? "Rate can’t be negative" : "",
            cold: item?.isColdChain && warehouse && !warehouse.hasColdRoom ? `${warehouse.name} has no cold room` : "",
          };
      const valid = Object.values(errors).every((e) => !e);
      return { line: l, item, poLine, level, rate, base, total, skipped, pending, expDays, topUp, errors, valid };
    });
  }, [lines, itemById, poLineById, batches, warehouseId, warehouse]);

  const active = rows.filter((r) => !r.skipped);
  const allValid = active.length > 0 && rows.every((r) => r.valid);
  const grandTotal = active.reduce((s, r) => s + r.total, 0);
  const refError = !reference.trim() ? "Enter the supplier invoice or challan number" : "";
  const dateError = date > PURCHASE_TODAY ? "Receipt date can’t be in the future" : po && date < po.orderDate ? "Before the order date" : "";

  const submit = () => {
    setTouched(true);
    if (!allValid || refError || dateError) return;
    let ids: { poId: string; grnId: string } | null = null;

    if (po) {
      const grnId = receivePurchaseOrder(po.id, {
        invoiceNo: reference,
        warehouseId,
        date,
        note,
        lines: active.map((r) => ({
          lineId: r.poLine!.id,
          batchNumber: r.line.batchNumber,
          manufacturingDate: r.line.manufacturingDate || undefined,
          expiryDate: r.line.expiryDate,
          location: r.line.location,
          quantity: r.base,
        })),
      });
      if (grnId) ids = { poId: po.id, grnId };
    } else {
      ids = recordDirectPurchase(
        {
          supplierId,
          warehouseId,
          date,
          paymentTermsDays: supplierById[supplierId]?.creditDays ?? 30,
          lines: active.map((r) => ({
            itemId: r.item!.id,
            unitName: r.level!.name,
            factor: r.level!.factor,
            quantity: r.line.qty.qty,
            rate: r.rate,
          })),
        },
        {
          invoiceNo: reference,
          warehouseId,
          note,
          lines: active.map((r, lineIndex) => ({
            lineIndex,
            batchNumber: r.line.batchNumber,
            manufacturingDate: r.line.manufacturingDate || undefined,
            expiryDate: r.line.expiryDate,
            location: r.line.location,
            quantity: r.base,
          })),
        }
      );
    }
    if (!ids) {
      notify("Could not receive this delivery — check the quantities and try again.", "warning");
      return;
    }
    const one = active.length === 1 ? active[0] : null;
    notify(
      one
        ? `${ids.grnId}: ${one.item!.name} +${formatBase(one.base, one.item!)} received into ${warehouse.code} · bill ${formatCurrency(grandTotal)}.`
        : `${ids.grnId}: ${active.length} lines received into ${warehouse.code} · bill ${formatCurrency(grandTotal)}.`
    );
    onReceived?.(ids);
    onClose();
  };

  return (
    <Modal
      title={po ? `Receive goods · ${po.id}` : "Receive stock (direct purchase)"}
      subtitle={
        po
          ? `${supplierById[po.supplierId]?.name ?? ""} — enter what actually arrived. Leave a line at 0 if it didn’t come in this delivery.`
          : "Goods that arrived without a purchase order. The supplier bill is recorded so you can track the due."
      }
      size="xl"
      onClose={onClose}
      footer={
        <>
          <p className="mr-auto self-center text-sm text-apptext-secondary">
            {active.length} {active.length === 1 ? "line" : "lines"} · bill{" "}
            <span className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(grandTotal)}</span>
          </p>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button onClick={submit} className={btn.primary} disabled={touched && (!allValid || !!refError || !!dateError)}>
            <PackagePlus className="size-4" aria-hidden />
            Receive into stock
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Header */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Supplier">
            {(id) =>
              po ? (
                <input id={id} value={supplierById[po.supplierId]?.name ?? ""} disabled className={inputClass} />
              ) : (
                <FormSelect id={id} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputClass}>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </FormSelect>
              )
            }
          </Field>
          <Field label="Warehouse">
            {(id) => (
              <FormSelect id={id} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputClass}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label="Supplier invoice / challan no." error={touched ? refError : undefined}>
            {(id) => (
              <input
                id={id}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. BEX-89012"
                className={cn(inputClass, "font-mono", touched && refError && "border-rose-300")}
              />
            )}
          </Field>
          <Field label="Received on" error={touched ? dateError : undefined}>
            {(id) => (
              <input id={id} type="date" value={date} max={PURCHASE_TODAY} onChange={(e) => setDate(e.target.value)} className={inputClass} />
            )}
          </Field>
        </div>

        {po && lines.length === 0 && (
          <p className="rounded-lg bg-surface p-4 text-sm text-apptext-secondary">Everything on this order has already been received.</p>
        )}

        {/* Lines */}
        <ul className="space-y-3">
          {rows.map((r, idx) => {
            const { line: l, item, errors, poLine } = r;
            const e = (k: keyof typeof errors) => (touched ? errors[k] || undefined : undefined);
            const siblings = lines.filter((x) => x.poLineId && x.poLineId === l.poLineId).length;
            return (
              <li
                key={l.key}
                className={cn("rounded-xl border p-3 sm:p-4", r.skipped ? "border-dashed border-slate-200 bg-slate-50/60" : "border-slate-200")}
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    {poLine && item ? (
                      <>
                        <p className="truncate text-sm font-semibold text-apptext-primary">{item.name}</p>
                        <p className="text-xs text-apptext-secondary">
                          Ordered {qtyText(poLine.quantity, poLine.unitName)} @ {formatCurrency(poLine.rate)} · still pending{" "}
                          <span className="font-medium text-apptext-primary">{formatBase(r.pending ?? 0, item)}</span>
                          {r.skipped && <span className="ml-1.5 text-slate-400">· not in this delivery</span>}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Line {idx + 1}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {poLine && (
                      <button
                        type="button"
                        onClick={() =>
                          setLines((prev) => {
                            const i = prev.findIndex((x) => x.key === l.key);
                            const copy = [...prev];
                            copy.splice(i + 1, 0, blankLine({ poLineId: l.poLineId, itemId: l.itemId, qty: { qty: 0, levelId: l.qty.levelId }, rate: l.rate }));
                            return copy;
                          })
                        }
                        className="flex items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-brand-blue hover:bg-brand-light/50"
                        title="This item came in more than one batch"
                      >
                        <Split className="size-3.5" aria-hidden />
                        Another batch
                      </button>
                    )}
                    {(!poLine ? lines.length > 1 : siblings > 1) && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label={`Remove line ${idx + 1}`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {!poLine && (
                    <Field label="Product" error={e("item") ?? e("cold")} className="sm:col-span-2">
                      {(id) => (
                        <FormSelect
                          id={id}
                          value={l.itemId}
                          onChange={(ev) => {
                            const nextItem = itemById[ev.target.value];
                            setLine(l.key, {
                              itemId: ev.target.value,
                              qty: { qty: l.qty.qty, levelId: nextItem ? defaultPurchaseLevel(nextItem).id : "base" },
                              rate: null,
                            });
                          }}
                          className={inputClass}
                        >
                          <option value="">Select product…</option>
                          {items.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name} — {i.sku}
                            </option>
                          ))}
                        </FormSelect>
                      )}
                    </Field>
                  )}
                  <Field label="Quantity received" error={e("qty") ?? (poLine ? e("cold") : undefined)}>
                    {(id) =>
                      item ? (
                        <UnitQuantityInput
                          item={item}
                          value={l.qty}
                          onChange={(qty) => setLine(l.key, { qty, rate: poLine || qty.levelId === l.qty.levelId ? l.rate : null })}
                          invalid={touched && !!errors.qty}
                        />
                      ) : (
                        <input id={id} disabled placeholder="Choose a product" className={inputClass} />
                      )
                    }
                  </Field>
                  {!poLine && (
                    <Field
                      label={`Rate per ${r.level ? r.level.name.toLowerCase() : "unit"} (৳)`}
                      error={e("rate")}
                      hint={r.total > 0 ? `Line total ${formatCurrency(r.total)}` : undefined}
                    >
                      {(id) => (
                        <input
                          id={id}
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          disabled={!item}
                          value={item ? (l.rate ?? r.level?.cost ?? 0) : ""}
                          onChange={(ev) => setLine(l.key, { rate: Math.max(0, Number(ev.target.value) || 0) })}
                          className={cn(inputClass, "tabular-nums")}
                        />
                      )}
                    </Field>
                  )}
                  <Field label="Batch no." error={e("batch")}>
                    {(id) => (
                      <input
                        id={id}
                        value={l.batchNumber}
                        onChange={(ev) => setLine(l.key, { batchNumber: ev.target.value.toUpperCase() })}
                        placeholder="e.g. NPX-2612"
                        className={cn(inputClass, "font-mono")}
                      />
                    )}
                  </Field>
                  <Field
                    label="Expiry date"
                    error={e("expiry")}
                    hint={
                      r.expDays !== null && r.expDays > 0 && r.expDays <= 180 ? (
                        <span className="text-amber-700">Short expiry — {r.expDays} days left</span>
                      ) : undefined
                    }
                  >
                    {(id) => (
                      <input
                        id={id}
                        type="date"
                        value={l.expiryDate}
                        min={PURCHASE_TODAY}
                        onChange={(ev) => setLine(l.key, { expiryDate: ev.target.value })}
                        className={inputClass}
                      />
                    )}
                  </Field>
                  <Field label="Mfg date" hint="Optional" error={e("mfg")}>
                    {(id) => (
                      <input
                        id={id}
                        type="date"
                        value={l.manufacturingDate}
                        onChange={(ev) => setLine(l.key, { manufacturingDate: ev.target.value })}
                        className={inputClass}
                      />
                    )}
                  </Field>
                  <Field label="Rack / location" hint={poLine && r.total > 0 ? `Value ${formatCurrency(r.total)}` : "Optional"}>
                    {(id) => (
                      <input
                        id={id}
                        value={l.location}
                        onChange={(ev) => setLine(l.key, { location: ev.target.value })}
                        placeholder="Receiving bay"
                        className={inputClass}
                      />
                    )}
                  </Field>
                </div>

                {item && !r.skipped && (r.topUp || item.isColdChain) && (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    {r.topUp && (
                      <p className="flex items-center gap-1.5 rounded-lg bg-brand-light/50 px-2.5 py-1.5 text-brand-primary">
                        <Info className="size-3.5 shrink-0" aria-hidden />
                        Adds to existing batch {r.topUp.batchNumber} (now {formatBase(r.topUp.availableQuantity, item)})
                      </p>
                    )}
                    {item.isColdChain && (
                      <p className="flex items-center gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1.5 text-sky-800">
                        <Snowflake className="size-3.5 shrink-0" aria-hidden />
                        Cold chain — store at {item.storageCondition}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {!po && (
          <button type="button" onClick={() => setLines((prev) => [...prev, blankLine()])} className={btn.ghost}>
            <Plus className="size-4" aria-hidden />
            Add another product
          </button>
        )}

        <Field label="Note" hint="Optional — goes into the stock ledger.">
          {(id) => (
            <input
              id={id}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. 2 cartons received, seal intact"
              className={inputClass}
            />
          )}
        </Field>

        {touched && (!allValid || refError || dateError) && (
          <p className="flex items-center gap-2 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700">
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            {active.length === 0 ? "Enter the quantity received for at least one item." : "Fix the highlighted fields before receiving."}
          </p>
        )}
      </div>
    </Modal>
  );
}
