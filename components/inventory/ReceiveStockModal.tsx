"use client";

import { FormSelect } from "@/components/ui/select";
import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Boxes, HandCoins, Info, PackagePlus, Plus, ReceiptText, Snowflake, Split, Tag, Trash2, Wallet } from "lucide-react";
import { InventoryItem, PurchaseOrder, SupplierPaymentMethod } from "@/lib/types";
import { computeItemStock, daysUntil, formatBase, formatDay } from "@/lib/inventory";
import { PAYMENT_METHOD_META, PURCHASE_TODAY, linePendingBase, supplierSummary } from "@/lib/purchases";
import { availableIn, defaultPurchaseLevel, findLevel, qtyText, unitLevels } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Field, Modal, btn, inputClass } from "@/components/ui";
import { UnitQty, UnitQuantityInput, unitQtyToBase } from "@/components/units";
import { findReceivingBatch, useInventory } from "./InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { useCatalog } from "@/components/catalog/CatalogProvider";
import { useAppStore } from "@/lib/store/AppStore";

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Per-base prices keep 4 decimals so pack prices (base × factor) come back exact. */
const round4 = (n: number) => Math.round(n * 10000) / 10000;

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
  /** New selling price of ONE of the chosen unit. null = keep the current price. */
  sellPrice: number | null;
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
  sellPrice: null,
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
  const { items, itemById, suppliers, supplierById, warehouses, warehouseById, warehouseFilter, batches, notify, updateItem, receiveStock } =
    useInventory();
  const { receivePurchaseOrder, recordDirectPurchase, recordPayment, purchaseOrders, payments } = usePurchases();
  const { productById, recordPrice } = useCatalog();
  const { currentUser, logAudit } = useAppStore();
  const po = purchaseOrder;

  const primaryWhId = (warehouses.find((w) => w.isPrimary) ?? warehouses[0])?.id ?? "";
  const [warehouseId, setWarehouseId] = useState(
    po?.warehouseId ?? (warehouseFilter !== "ALL" ? warehouseFilter : primaryWhId)
  );
  useEffect(() => {
    if (!po?.warehouseId && !warehouses.some((w) => w.id === warehouseId) && primaryWhId) {
      setWarehouseId(warehouseFilter !== "ALL" ? warehouseFilter : primaryWhId);
    }
  }, [po?.warehouseId, warehouses, warehouseId, primaryWhId, warehouseFilter]);
  const [supplierId, setSupplierId] = useState(
    po?.supplierId ?? (initialItemId && itemById[initialItemId]?.supplierId) ?? ""
  );
  const isInHouse = !po && !supplierId;
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(PURCHASE_TODAY);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  // Payment to the supplier made at the time of receiving.
  const [paidNow, setPaidNow] = useState(0);
  const [payMethod, setPayMethod] = useState<SupplierPaymentMethod>("CASH");
  const [payRef, setPayRef] = useState("");

  /** Newest received purchase price per base unit, by item. */
  const lastPurchase = useMemo(() => {
    const map: Record<string, { baseCost: number; date: string }> = {};
    for (const order of purchaseOrders)
      for (const rc of order.receipts)
        for (const rl of rc.lines) {
          if (rl.quantity <= 0) continue;
          const cur = map[rl.itemId];
          if (!cur || rc.date >= cur.date) map[rl.itemId] = { baseCost: rl.value / rl.quantity, date: rc.date };
        }
    return map;
  }, [purchaseOrders]);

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
        ? { item: "", batch: "", expiry: "", mfg: "", qty: "", rate: "", cold: "", sell: "" }
        : {
            item: !item ? "Choose a product" : "",
            batch: !isInHouse && !l.batchNumber.trim() ? "Enter the batch number from the box" : "",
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
            sell: "",
          };
      // Prices as the catalog shows them (seeded pack prices included).
      const product: InventoryItem | undefined = item ? productById[item.id] ?? item : undefined;
      const priceLevel = product && level ? findLevel(product, { name: level.name, factor: level.factor }) : undefined;
      const currentSell = level ? priceLevel?.price ?? level.price : 0;
      const sell = l.sellPrice ?? currentSell;
      const mrp = level ? priceLevel?.mrp ?? level.mrp : 0;
      const factor = level?.factor ?? 1;
      const last = item ? lastPurchase[item.id] : undefined;
      const lastCost = item ? round2((last ? last.baseCost : item.costPrice) * factor) : 0;
      const inStock = item ? computeItemStock(item, batches).sellable : 0;
      const purchasePrice = poLine ? round2((poLine.rate / poLine.factor) * factor) : rate;
      if (!skipped) errors.sell = item && sell <= 0 ? "Enter the selling price" : "";

      const valid = Object.values(errors).every((e) => !e);
      return {
        line: l, item, poLine, level, rate, base, total, skipped, pending, expDays, topUp, errors, valid,
        product, currentSell, sell, mrp, lastCost, lastDate: last?.date, inStock, purchasePrice,
      };
    });
  }, [lines, itemById, poLineById, batches, warehouseId, warehouse, productById, lastPurchase, isInHouse]);

  const active = rows.filter((r) => !r.skipped);
  const allValid = active.length > 0 && rows.every((r) => r.valid);
  const grandTotal = active.reduce((s, r) => s + r.total, 0);
  const refError = !isInHouse && !reference.trim() ? "Enter the supplier invoice or challan number" : "";
  const dateError = date > PURCHASE_TODAY ? "Receipt date can’t be in the future" : po && date < po.orderDate ? "Before the order date" : "";

  /* ---------- payment ---------- */
  const billTotal = round2(grandTotal);
  const paying = isInHouse ? 0 : round2(Math.max(0, paidNow || 0));
  const dueNow = isInHouse ? 0 : Math.max(0, round2(billTotal - paying));
  const paySupplierId = po?.supplierId ?? supplierId;
  const paySupplier = paySupplierId ? supplierById[paySupplierId] : undefined;
  const supplierDueBefore = paySupplier ? supplierSummary(paySupplier, purchaseOrders, payments).balance : 0;
  const supplierDueAfter = round2(supplierDueBefore + dueNow);
  const payError = !isInHouse && paying > billTotal ? `Can’t pay more than the bill (${formatCurrency(billTotal)})` : "";
  const methodMeta = PAYMENT_METHOD_META[payMethod];

  /** Save the new purchase / selling price on each product (one update per product, last line wins). */
  const applyPrices = (grnId: string) => {
    const byItem = new Map<string, (typeof active)[number]>();
    for (const r of active) if (r.item && r.level) byItem.set(r.item.id, r);
    for (const r of byItem.values()) {
      const product = r.product!;
      const level = r.level!;
      const newBaseSell = round4(r.sell / level.factor);
      const newBaseCost = round4(r.purchasePrice / level.factor);
      const sellChanged = Math.abs(r.sell - r.currentSell) >= 0.005;
      const costChanged = Math.abs(newBaseCost - product.costPrice) >= 0.0001;
      if (!sellChanged && !costChanged) continue;

      const patch: Partial<InventoryItem> = { costPrice: newBaseCost };
      if (sellChanged) {
        // Every unit (strip, box, carton…) and quantity tier moves by the same ratio;
        // the unit entered here gets exactly the price typed.
        const ratio = r.currentSell > 0 ? r.sell / r.currentSell : 1;
        const scaleTiers = <T extends { unitPrice: number }>(tiers?: T[]) =>
          tiers?.map((t) => ({ ...t, unitPrice: round2(t.unitPrice * ratio) }));
        patch.sellingPrice = level.isBase ? r.sell : round4(product.sellingPrice * ratio);
        if (product.packSizes?.length)
          patch.packSizes = product.packSizes.map((ps) => ({
            ...ps,
            packSellingPrice:
              Math.round(ps.multiplierToBase) === level.factor
                ? r.sell
                : ps.packSellingPrice > 0
                  ? round2(ps.packSellingPrice * ratio)
                  : ps.packSellingPrice,
            pricingTiers: scaleTiers(ps.pricingTiers),
          }));
        if (product.pricingTiers?.length) patch.pricingTiers = scaleTiers(product.pricingTiers);
        // Legacy items without pack sizes derive pack prices from the base price.
        if (!product.packSizes?.length && !level.isBase) patch.sellingPrice = newBaseSell;
      }
      updateItem(product.id, patch);
      recordPrice(product.id, {
        at: new Date().toISOString(),
        by: currentUser?.name ?? "Staff",
        costPrice: newBaseCost,
        sellingPrice: patch.sellingPrice ?? product.sellingPrice,
        mrp: product.mrp,
        note: `Stock received (${grnId}). Was ${formatCurrency(r.lastCost)} buy / ${formatCurrency(r.currentSell)} sell per ${level.name.toLowerCase()}`,
      });
      if (sellChanged)
        logAudit(
          "PRICE_UPDATED",
          "CATALOG",
          `${product.name}: selling price per ${level.name.toLowerCase()} ${formatCurrency(r.currentSell)} → ${formatCurrency(r.sell)} on receiving ${grnId}.`
        );
    }
  };

  const submit = () => {
    setTouched(true);
    if (!allValid || refError || dateError || payError) return;

    if (isInHouse) {
      const ym = date.slice(2, 7).replace("-", "");
      const res = receiveStock({
        warehouseId,
        reference: reference.trim(),
        movementType: "OPENING_STOCK",
        note: note.trim() || "In-house stock added (no supplier)",
        lines: active.map((r, idx) => ({
          itemId: r.item!.id,
          batchNumber:
            r.line.batchNumber.trim().toUpperCase() ||
            `INH-${r.item!.sku}-${ym}-${String(idx + 1).padStart(2, "0")}`,
          manufacturingDate: r.line.manufacturingDate || undefined,
          expiryDate: r.line.expiryDate,
          location: r.line.location.trim() || undefined,
          quantity: r.base,
          unitCost: r.level && r.level.factor > 0 ? round4(r.purchasePrice / r.level.factor) : r.purchasePrice,
        })),
      });
      if (!res) {
        notify("Could not add in-house stock — check the quantities and expiry dates.", "warning");
        return;
      }
      applyPrices(res.reference);
      const one = active.length === 1 ? active[0] : null;
      const whCode = warehouse?.code ?? "warehouse";
      notify(
        one
          ? `${res.reference}: ${one.item!.name} +${formatBase(one.base, one.item!)} added to ${whCode} (in-house, no supplier bill).`
          : `${res.reference}: ${active.length} lines added to ${whCode} (in-house, no supplier bill).`
      );
      onClose();
      return;
    }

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
        },
        // Saved with the purchase, so it is linked to the order the server creates.
        { payNow: paying > 0 ? { amount: paying, method: payMethod, reference: payRef } : undefined }
      );
    }
    if (!ids) {
      notify("Could not receive this delivery — check the quantities and try again.", "warning");
      return;
    }
    applyPrices(ids.grnId);
    if (po && paying > 0)
      recordPayment({
        supplierId: paySupplierId,
        purchaseOrderId: ids.poId,
        date,
        amount: paying,
        method: payMethod,
        reference: payRef,
        note: `Paid when receiving ${ids.grnId}`,
      });
    const money = `bill ${formatCurrency(billTotal)} · paid ${formatCurrency(paying)} · due ${formatCurrency(dueNow)}`;
    const one = active.length === 1 ? active[0] : null;
    notify(
      one
        ? `${ids.grnId}: ${one.item!.name} +${formatBase(one.base, one.item!)} received into ${warehouse.code} · ${money}.`
        : `${ids.grnId}: ${active.length} lines received into ${warehouse.code} · ${money}.`
    );
    onReceived?.(ids);
    onClose();
  };

  return (
    <Modal
      title={po ? `Receive goods · ${po.id}` : "Add stock"}
      subtitle={
        po
          ? `${supplierById[po.supplierId]?.name ?? ""} — enter what actually arrived. Leave a line at 0 if it didn’t come in this delivery.`
          : isInHouse
            ? "In-house stock added directly to inventory. No supplier, purchase order, or bill is created."
            : "Goods that arrived without a purchase order. The supplier bill is recorded so you can track the due."
      }
      size="xl"
      onClose={onClose}
      footer={
        <>
          <p className="mr-auto self-center text-sm text-apptext-secondary">
            {active.length} {active.length === 1 ? "line" : "lines"} · {isInHouse ? "stock value" : "bill"}{" "}
            <span className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(billTotal)}</span>
            {isInHouse ? (
              <span className="ml-1.5 text-emerald-700">· in-house (no supplier bill)</span>
            ) : (
              billTotal > 0 && (
                <>
                  {" "}· due <span className="font-semibold tabular-nums text-amber-700">{formatCurrency(dueNow)}</span>
                </>
              )
            )}
          </p>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button onClick={submit} className={btn.primary} disabled={touched && (!allValid || !!refError || !!dateError || !!payError)}>
            <PackagePlus className="size-4" aria-hidden />
            {isInHouse ? "Add in-house stock" : "Add to stock"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Header */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={po ? "Supplier" : "Stock source / supplier"}>
            {(id) =>
              po ? (
                <input id={id} value={supplierById[po.supplierId]?.name ?? ""} disabled className={inputClass} />
              ) : (
                <FormSelect id={id} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputClass}>
                  <option value="">In-house stock (no supplier)</option>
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
          <Field label={isInHouse ? "Reference (optional)" : "Supplier invoice / challan no."} error={touched ? refError : undefined}>
            {(id) => (
              <input
                id={id}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder={isInHouse ? "e.g. INHOUSE-2026" : "e.g. BEX-89012"}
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
                              sellPrice: null,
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
                          onChange={(qty) =>
                            setLine(l.key, {
                              qty,
                              rate: poLine || qty.levelId === l.qty.levelId ? l.rate : null,
                              sellPrice: qty.levelId === l.qty.levelId ? l.sellPrice : null,
                            })
                          }
                          invalid={touched && !!errors.qty}
                        />
                      ) : (
                        <input id={id} disabled placeholder="Choose a product" className={inputClass} />
                      )
                    }
                  </Field>
                  <Field label="Batch no." hint={isInHouse ? "Optional — auto-generated if empty" : undefined} error={e("batch")}>
                    {(id) => (
                      <input
                        id={id}
                        value={l.batchNumber}
                        onChange={(ev) => setLine(l.key, { batchNumber: ev.target.value.toUpperCase() })}
                        placeholder={isInHouse ? "Auto-generated if empty" : "e.g. NPX-2612"}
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
                  <Field label="Rack / location" hint="Optional" className={poLine ? undefined : "lg:col-span-2"}>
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

                {item && r.level && !r.skipped && (
                  <PriceSection
                    unit={r.level.name}
                    inStock={r.inStock}
                    stockText={formatBase(r.inStock, item)}
                    perUnitFactor={r.level.factor}
                    lastCost={r.lastCost}
                    lastDate={r.lastDate}
                    currentSell={r.currentSell}
                    mrp={r.mrp}
                    purchasePrice={r.purchasePrice}
                    sell={r.sell}
                    lineTotal={r.total}
                    fromOrder={!!poLine}
                    sellError={e("sell")}
                    rateError={e("rate")}
                    onPurchasePrice={(v) => setLine(l.key, { rate: v })}
                    onSell={(v) => setLine(l.key, { sellPrice: v })}
                  />
                )}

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

        {!isInHouse && (active.length > 0 || !po) && (
          <PaymentSection
            supplierName={paySupplier?.name ?? "the supplier"}
            bill={billTotal}
            paying={paying}
            due={dueNow}
            dueBefore={supplierDueBefore}
            dueAfter={supplierDueAfter}
            paidNow={paidNow}
            onPaidNow={setPaidNow}
            method={payMethod}
            onMethod={setPayMethod}
            reference={payRef}
            onReference={setPayRef}
            refLabel={methodMeta.refLabel}
            error={payError}
          />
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

        {touched && (!allValid || refError || dateError || payError) && (
          <p className="flex items-center gap-2 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-700">
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            {active.length === 0 ? "Enter the quantity received for at least one item." : "Fix the highlighted fields before receiving."}
          </p>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Price info + new prices for one line                                */
/* ------------------------------------------------------------------ */

function Stat({
  icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone: "sky" | "violet" | "emerald" | "amber" | "slate" | "rose";
}) {
  const tones = {
    sky: "bg-sky-50 text-sky-700 ring-sky-100",
    violet: "bg-violet-50 text-violet-700 ring-violet-100",
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-100",
    amber: "bg-amber-50 text-amber-700 ring-amber-100",
    slate: "bg-slate-50 text-slate-600 ring-slate-100",
    rose: "bg-rose-50 text-rose-700 ring-rose-100",
  } as const;
  return (
    <div className={cn("rounded-xl p-3 ring-1", tones[tone])}>
      <p className="flex items-center gap-1.5 text-xs font-medium">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-apptext-primary">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-apptext-secondary">{sub}</p>}
    </div>
  );
}

const moneyInput = (value: number, onChange: (v: number) => void, props: { id: string; disabled?: boolean; invalid?: boolean }) => (
  <div className="relative">
    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">৳</span>
    <input
      id={props.id}
      type="number"
      min={0}
      step="0.01"
      inputMode="decimal"
      disabled={props.disabled}
      value={Number.isFinite(value) ? value : 0}
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
      className={cn(inputClass, "pl-7 tabular-nums", props.invalid && "border-rose-300")}
    />
  </div>
);

function PriceSection({
  unit,
  inStock,
  stockText,
  perUnitFactor,
  lastCost,
  lastDate,
  currentSell,
  mrp,
  purchasePrice,
  sell,
  lineTotal,
  fromOrder,
  sellError,
  rateError,
  onPurchasePrice,
  onSell,
}: {
  unit: string;
  inStock: number;
  stockText: string;
  perUnitFactor: number;
  lastCost: number;
  lastDate?: string;
  currentSell: number;
  mrp: number;
  purchasePrice: number;
  sell: number;
  lineTotal: number;
  fromOrder: boolean;
  sellError?: string;
  rateError?: string;
  onPurchasePrice: (v: number) => void;
  onSell: (v: number) => void;
}) {
  const u = unit.toLowerCase();
  const inUnit = availableIn(inStock, { factor: perUnitFactor } as Parameters<typeof availableIn>[1]);
  const profit = round2(sell - purchasePrice);
  const profitPct = purchasePrice > 0 ? Math.round((profit / purchasePrice) * 1000) / 10 : null;
  const sellChanged = Math.abs(sell - currentSell) >= 0.005;
  const costDiff = round2(purchasePrice - lastCost);

  return (
    <div className="mt-4 space-y-3 rounded-xl bg-slate-50/70 p-3 ring-1 ring-slate-100">
      {/* What we have now */}
      <div className="grid gap-2 sm:grid-cols-3">
        <Stat
          tone={inStock > 0 ? "sky" : "rose"}
          icon={<Boxes className="size-3.5" aria-hidden />}
          label="In stock now"
          value={qtyText(inUnit, unit)}
          sub={perUnitFactor > 1 ? stockText : inStock > 0 ? "Ready to sell" : "Nothing in stock"}
        />
        <Stat
          tone="violet"
          icon={<ReceiptText className="size-3.5" aria-hidden />}
          label="Last purchase price"
          value={formatCurrency(lastCost)}
          sub={`per ${u}${lastDate ? ` · ${formatDay(lastDate)}` : ""}`}
        />
        <Stat
          tone="emerald"
          icon={<Tag className="size-3.5" aria-hidden />}
          label="Current selling price"
          value={formatCurrency(currentSell)}
          sub={`per ${u}${mrp > 0 ? ` · MRP ${formatCurrency(mrp)}` : ""}`}
        />
      </div>

      {/* New prices */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          label={`New purchase price per ${u}`}
          error={rateError}
          hint={
            fromOrder
              ? "From the purchase order"
              : costDiff !== 0 && lastCost > 0 ? (
                  <span className={costDiff > 0 ? "text-rose-600" : "text-emerald-700"}>
                    {costDiff > 0 ? "▲" : "▼"} {formatCurrency(Math.abs(costDiff))} vs last time
                  </span>
                ) : (
                  "Same as last time"
                )
          }
        >
          {(id) => moneyInput(purchasePrice, onPurchasePrice, { id, disabled: fromOrder, invalid: !!rateError })}
        </Field>
        <Field
          label={`Selling price per ${u}`}
          error={sellError}
          hint={
            sellChanged ? (
              <span className="text-brand-blue">New price for this product everywhere (was {formatCurrency(currentSell)})</span>
            ) : (
              "Change it to update the product price"
            )
          }
        >
          {(id) => moneyInput(sell, onSell, { id, invalid: !!sellError })}
        </Field>
        <div
          className={cn(
            "flex flex-col justify-center rounded-xl px-3 py-2 ring-1",
            profit < 0 ? "bg-rose-50 ring-rose-100" : "bg-emerald-50/70 ring-emerald-100"
          )}
        >
          <p className={cn("text-xs font-medium", profit < 0 ? "text-rose-700" : "text-emerald-700")}>
            {profit < 0 ? "Loss" : "Profit"} per {u}
          </p>
          <p className="text-lg font-semibold tabular-nums text-apptext-primary">
            {formatCurrency(Math.abs(profit))}
            {profitPct !== null && <span className="ml-1.5 text-xs font-medium text-apptext-secondary">({profitPct}%)</span>}
          </p>
          <p className="text-xs text-apptext-secondary">Line total {formatCurrency(lineTotal)}</p>
        </div>
      </div>

      {mrp > 0 && sell > mrp && (
        <p className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
          Selling price is above the MRP ({formatCurrency(mrp)} per {u}).
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pay the supplier now / keep the rest as due                         */
/* ------------------------------------------------------------------ */

const METHODS: SupplierPaymentMethod[] = ["CASH", "BKASH", "NAGAD", "BANK_TRANSFER", "CHEQUE"];

function PaymentSection({
  supplierName,
  bill,
  paying,
  due,
  dueBefore,
  dueAfter,
  paidNow,
  onPaidNow,
  method,
  onMethod,
  reference,
  onReference,
  refLabel,
  error,
}: {
  supplierName: string;
  bill: number;
  paying: number;
  due: number;
  dueBefore: number;
  dueAfter: number;
  paidNow: number;
  onPaidNow: (v: number) => void;
  method: SupplierPaymentMethod;
  onMethod: (m: SupplierPaymentMethod) => void;
  reference: string;
  onReference: (v: string) => void;
  refLabel: string;
  error: string;
}) {
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-apptext-primary">
            <Wallet className="size-4 text-brand-blue" aria-hidden />
            Payment to {supplierName}
          </h3>
          <p className="text-xs text-apptext-secondary">Enter what you pay now. The rest is saved as due to this supplier.</p>
        </div>
        <div className="flex gap-1.5">
          <button type="button" className={btn.small} onClick={() => onPaidNow(bill)} disabled={bill <= 0}>
            Pay full
          </button>
          <button type="button" className={btn.small} onClick={() => onPaidNow(0)}>
            Pay later
          </button>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <Stat tone="slate" icon={<ReceiptText className="size-3.5" aria-hidden />} label="Bill total" value={formatCurrency(bill)} />
        <Stat tone="emerald" icon={<HandCoins className="size-3.5" aria-hidden />} label="Paying now" value={formatCurrency(paying)} />
        <Stat
          tone={due > 0 ? "amber" : "emerald"}
          icon={<Wallet className="size-3.5" aria-hidden />}
          label="Due on this bill"
          value={formatCurrency(due)}
          sub={due > 0 ? "Added to the supplier’s due" : bill > 0 ? "Fully paid" : undefined}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Amount paid now" error={error || undefined}>
          {(id) => moneyInput(paidNow, onPaidNow, { id, invalid: !!error })}
        </Field>
        <Field label="Paid by">
          {(id) => (
            <FormSelect
              id={id}
              value={method}
              onChange={(e) => onMethod(e.target.value as SupplierPaymentMethod)}
              className={inputClass}
              disabled={paying <= 0}
            >
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_META[m].label}
                </option>
              ))}
            </FormSelect>
          )}
        </Field>
        <Field label={refLabel} hint="Optional">
          {(id) => (
            <input
              id={id}
              value={reference}
              disabled={paying <= 0}
              onChange={(e) => onReference(e.target.value)}
              className={cn(inputClass, "font-mono")}
            />
          )}
        </Field>
      </div>

      <p className="rounded-lg bg-amber-50/70 px-3 py-2 text-sm text-amber-900">
        Total due to {supplierName}:{" "}
        <span className="tabular-nums text-amber-800">{formatCurrency(dueBefore)}</span> now →{" "}
        <span className="font-semibold tabular-nums">{formatCurrency(dueAfter)}</span> after this
      </p>
    </section>
  );
}
