"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, Info, PackagePlus, Plus, Snowflake, Trash2 } from "lucide-react";
import { PurchaseOrderDraft } from "@/lib/types";
import { DEMO_TODAY } from "@/lib/db/inventory-data";
import { daysUntil, formatBase, formatDay } from "@/lib/inventory";
import { defaultPurchaseLevel, findLevel, unitLevels } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Field, Modal, btn, inputClass } from "@/components/ui";
import { UnitQty, UnitQuantityInput, unitQtyToBase } from "@/components/units";
import { ReceiveStockResult, findReceivingBatch, useInventory } from "./InventoryProvider";

interface Line {
  key: string;
  itemId: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  location: string;
  qty: UnitQty;
  /** Cost of ONE of the chosen unit. null = the unit's catalog cost. */
  rate: number | null;
}

let lineSeq = 0;
const blankLine = (itemId = "", qty: UnitQty = { qty: 0, levelId: "base" }, rate: number | null = null): Line => ({
  key: `ln-${++lineSeq}`,
  itemId,
  batchNumber: "",
  manufacturingDate: "",
  expiryDate: "",
  location: "",
  qty,
  rate,
});

/**
 * Goods receipt for products that already exist in the catalog: a supplier
 * delivery becomes new batches (or tops up the same batch) in one warehouse.
 */
export function ReceiveStockModal({
  initialItemId,
  purchaseOrder,
  onClose,
  onReceived,
}: {
  initialItemId?: string;
  /** Prefill from a sent purchase order; the PO is marked received on save. */
  purchaseOrder?: PurchaseOrderDraft;
  onClose: () => void;
  onReceived?: (result: ReceiveStockResult) => void;
}) {
  const { items, itemById, suppliers, warehouses, warehouseById, warehouseFilter, batches, receiveStock, notify } =
    useInventory();

  const [warehouseId, setWarehouseId] = useState(
    warehouseFilter !== "ALL" ? warehouseFilter : (warehouses.find((w) => w.isPrimary) ?? warehouses[0]).id
  );
  const [supplierId, setSupplierId] = useState(
    purchaseOrder?.supplierId ?? (initialItemId && itemById[initialItemId]?.supplierId) ?? suppliers[0]?.id ?? ""
  );
  const [reference, setReference] = useState("");
  const [note, setNote] = useState(purchaseOrder ? `Received against ${purchaseOrder.id}` : "");
  const [touched, setTouched] = useState(false);

  const [lines, setLines] = useState<Line[]>(() => {
    if (purchaseOrder)
      return purchaseOrder.lines
        .filter((l) => itemById[l.itemId])
        .map((l) => {
          const item = itemById[l.itemId];
          const level =
            findLevel(item, { name: l.unitName, factor: l.unitsPerPack }) ?? defaultPurchaseLevel(item);
          return blankLine(item.id, { qty: l.packs, levelId: level.id }, l.unitCost);
        });
    const item = initialItemId ? itemById[initialItemId] : undefined;
    return [blankLine(item?.id ?? "", { qty: 0, levelId: item ? defaultPurchaseLevel(item).id : "base" })];
  });

  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const warehouse = warehouseById[warehouseId];

  /* ---------- per-line derived values & validation ---------- */

  const rows = useMemo(
    () =>
      lines.map((l) => {
        const item = l.itemId ? itemById[l.itemId] : undefined;
        const level = item ? unitLevels(item).find((x) => x.id === l.qty.levelId) ?? unitLevels(item)[0] : undefined;
        const rate = l.rate ?? level?.cost ?? 0;
        const base = item ? unitQtyToBase(item, l.qty) : 0;
        const total = (l.qty.qty || 0) * rate;
        const unitCost = level && level.factor > 0 ? rate / level.factor : 0;
        const expDays = l.expiryDate ? daysUntil(l.expiryDate) : null;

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

        const errors = {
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
            l.manufacturingDate && l.manufacturingDate > DEMO_TODAY
              ? "Manufacturing date is in the future"
              : l.manufacturingDate && l.expiryDate && l.manufacturingDate >= l.expiryDate
                ? "Must be before the expiry date"
                : "",
          qty: base <= 0 ? "Enter a quantity greater than 0" : "",
          rate: rate < 0 ? "Rate can’t be negative" : "",
          cold: item?.isColdChain && warehouse && !warehouse.hasColdRoom ? `${warehouse.name} has no cold room` : "",
        };
        const valid = Object.values(errors).every((e) => !e);
        return { line: l, item, level, rate, base, total, unitCost, expDays, topUp, errors, valid };
      }),
    [lines, itemById, batches, warehouseId, warehouse]
  );

  const allValid = rows.length > 0 && rows.every((r) => r.valid);
  const grandTotal = rows.reduce((s, r) => s + r.total, 0);
  const refError = !reference.trim() ? "Enter the supplier invoice or challan number" : "";

  const submit = () => {
    setTouched(true);
    if (!allValid || refError) return;
    const result = receiveStock({
      warehouseId,
      reference: reference.trim(),
      supplierId,
      purchaseOrderId: purchaseOrder?.id,
      note: note.trim() || undefined,
      lines: rows.map((r) => ({
        itemId: r.item!.id,
        batchNumber: r.line.batchNumber,
        manufacturingDate: r.line.manufacturingDate || undefined,
        expiryDate: r.line.expiryDate,
        location: r.line.location,
        quantity: r.base,
        unitCost: r.unitCost,
      })),
    });
    if (!result) return;
    const one = rows.length === 1 ? rows[0] : null;
    notify(
      one
        ? `${one.item!.name}: +${formatBase(one.base, one.item!)} received into ${warehouse.code} (batch ${one.line.batchNumber.trim()}).`
        : `${result.reference}: ${result.lines} lines received into ${warehouse.code} · ${formatCurrency(result.value)}.`
    );
    onReceived?.(result);
    onClose();
  };

  return (
    <Modal
      title={purchaseOrder ? `Receive ${purchaseOrder.id}` : "Receive stock"}
      subtitle="Add a supplier delivery to stock. Each line becomes a batch with its own expiry (FEFO)."
      size="xl"
      onClose={onClose}
      footer={
        <>
          <p className="mr-auto self-center text-sm text-apptext-secondary">
            {rows.length} {rows.length === 1 ? "line" : "lines"} ·{" "}
            <span className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(grandTotal)}</span>
          </p>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button onClick={submit} className={btn.primary} disabled={touched && (!allValid || !!refError)}>
            <PackagePlus className="size-4" aria-hidden />
            Receive into stock
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Header */}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Warehouse">
            {(id) => (
              <select id={id} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputClass}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Supplier">
            {(id) => (
              <select id={id} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputClass}>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Invoice / challan no." error={touched ? refError : undefined}>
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
        </div>

        {/* Lines */}
        <ul className="space-y-3">
          {rows.map((r, idx) => {
            const { line: l, item, errors } = r;
            const e = (k: keyof typeof errors) => (touched ? errors[k] || undefined : undefined);
            return (
              <li key={l.key} className="rounded-xl border border-slate-200 p-3 sm:p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Line {idx + 1}</p>
                  {lines.length > 1 && (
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

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Product" error={e("item") ?? e("cold")} className="sm:col-span-2">
                    {(id) => (
                      <select
                        id={id}
                        value={l.itemId}
                        onChange={(ev) => {
                          const next = itemById[ev.target.value];
                          setLine(l.key, {
                            itemId: ev.target.value,
                            qty: { qty: l.qty.qty, levelId: next ? defaultPurchaseLevel(next).id : "base" },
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
                      </select>
                    )}
                  </Field>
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
                  <Field label="Rack / location" hint="Optional">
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
                        min={DEMO_TODAY}
                        onChange={(ev) => setLine(l.key, { expiryDate: ev.target.value })}
                        className={inputClass}
                      />
                    )}
                  </Field>
                  <Field label="Quantity" error={e("qty")}>
                    {(id) =>
                      item ? (
                        <UnitQuantityInput
                          item={item}
                          value={l.qty}
                          onChange={(qty) => setLine(l.key, { qty, rate: qty.levelId === l.qty.levelId ? l.rate : null })}
                          invalid={touched && !!errors.qty}
                        />
                      ) : (
                        <input id={id} disabled placeholder="Choose a product" className={inputClass} />
                      )
                    }
                  </Field>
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
                </div>

                {item && (r.topUp || item.isColdChain) && (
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

        <button type="button" onClick={() => setLines((prev) => [...prev, blankLine()])} className={btn.ghost}>
          <Plus className="size-4" aria-hidden />
          Add another product
        </button>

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

        {touched && !allValid && (
          <p className="flex items-center gap-2 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700">
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            Fix the highlighted fields before receiving.
          </p>
        )}
      </div>
    </Modal>
  );
}
