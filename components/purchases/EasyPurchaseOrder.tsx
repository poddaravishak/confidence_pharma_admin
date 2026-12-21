"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, HandCoins, Minus, Pill, Plus, ReceiptText, Save, Search, Send, Trash2, Wallet } from "lucide-react";
import type { InventoryItem, SupplierPaymentMethod } from "@/lib/types";
import { PAYMENT_METHOD_META, PURCHASE_TODAY, addDays, lastSupplierBaseRate, supplierItemIds, supplierSummary } from "@/lib/purchases";
import { formatBase } from "@/lib/inventory";
import { defaultPurchaseLevel, pluralUnit, qtyText, unitLevels } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Field, btn, inputClass } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { UnitSelect } from "@/components/units";
import { StockStatusBadge } from "@/components/inventory/shared";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "./PurchaseProvider";
import { QuickAddMedicine } from "./QuickAddMedicine";

interface Line {
  key: string;
  itemId: string;
  levelId: string;
  quantity: number;
  rate: number;
}

let seq = 0;
const newKey = () => `ln-${++seq}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const PAY_METHODS: SupplierPaymentMethod[] = ["CASH", "BKASH", "NAGAD", "BANK_TRANSFER", "CHEQUE"];

/** Big numbered step card on a soft background. */
function StepCard({
  step,
  title,
  hint,
  tone,
  children,
}: {
  step: number;
  title: string;
  hint: string;
  tone: "blue" | "green" | "amber";
  children: React.ReactNode;
}) {
  const tones = {
    blue: { wrap: "bg-sky-50/80 border-sky-100", dot: "bg-sky-600" },
    green: { wrap: "bg-emerald-50/70 border-emerald-100", dot: "bg-emerald-600" },
    amber: { wrap: "bg-amber-50/70 border-amber-100", dot: "bg-amber-500" },
  }[tone];
  return (
    <section className={cn("rounded-2xl border p-4 sm:p-6", tones.wrap)}>
      <div className="mb-4 flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-base font-bold text-white", tones.dot)}>{step}</span>
        <div>
          <h2 className="text-lg font-semibold text-apptext-primary">{title}</h2>
          <p className="text-sm text-apptext-secondary">{hint}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/**
 * The simple "new purchase" screen: choose a supplier (optional), pick or add
 * medicines, place the order. Receiving happens later from the purchases list.
 */
export function EasyPurchaseOrder({ initialSupplierId }: { initialSupplierId?: string }) {
  const router = useRouter();
  const { items, itemById, suppliers, supplierById, warehouses, stockByItem, notify } = useInventory();
  const { createPurchaseOrder, purchaseOrders, payments } = usePurchases();

  const primaryWarehouseId = (warehouses.find((w) => w.isPrimary) ?? warehouses[0])?.id ?? "";
  const [supplierId, setSupplierId] = useState(initialSupplierId ?? "");
  const [warehouseId, setWarehouseId] = useState("");
  useEffect(() => {
    if (warehouseId && warehouses.length > 0 && !warehouses.some((w) => w.id === warehouseId)) {
      setWarehouseId("");
    }
  }, [warehouses, warehouseId]);
  const [expectedDate, setExpectedDate] = useState(addDays(PURCHASE_TODAY, 3));
  const [note, setNote] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);

  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [touched, setTouched] = useState(false);

  // Money given to the supplier with this order; the rest stays as due.
  const [paidNow, setPaidNow] = useState(0);
  const [payMethod, setPayMethod] = useState<SupplierPaymentMethod>("CASH");
  const [payRef, setPayRef] = useState("");

  /* ---------- search ---------- */
  // Any medicine can be bought from any supplier. Medicines already bought from
  // the chosen supplier just come first, with the price they charged last time.
  const boughtHere = useMemo(() => new Set(supplierItemIds(purchaseOrders, supplierId)), [purchaseOrders, supplierId]);
  const isUsual = (i: InventoryItem) => !!supplierId && (boughtHere.has(i.id) || i.supplierId === supplierId);
  /** This supplier's price for one unit of `level`, or null if never bought from them */
  const supplierRate = (item: InventoryItem, factor: number) => {
    const base = lastSupplierBaseRate(purchaseOrders, supplierId, item.id);
    return base === null ? null : round2(base * factor);
  };
  const [showAll, setShowAll] = useState(false);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const active = items.filter((i) => i.isActive !== false);
    const list = q ? active.filter((i) => [i.name, i.genericName, i.sku, i.brand, i.strength ?? ""].some((f) => f?.toLowerCase().includes(q))) : active;
    const usual = (i: InventoryItem) => !!supplierId && (boughtHere.has(i.id) || i.supplierId === supplierId);
    // Bought from this supplier before first, then low stock first.
    return list
      .sort((a, b) => {
        const own = Number(usual(b)) - Number(usual(a));
        if (own) return own;
        const rank = (i: InventoryItem) => ({ OUT_OF_STOCK: 0, LOW_STOCK: 1, IN_STOCK: 2 })[stockByItem[i.id]?.status ?? "IN_STOCK"];
        return rank(a) - rank(b) || a.name.localeCompare(b.name);
      })
      .slice(0, showAll ? 60 : 8);
  }, [items, query, supplierId, boughtHere, stockByItem, showAll]);
  const totalActive = useMemo(() => items.filter((i) => i.isActive !== false).length, [items]);

  const addLine = (item: InventoryItem) => {
    const existing = lines.find((l) => l.itemId === item.id);
    if (existing) {
      setLines((prev) => prev.map((l) => (l.key === existing.key ? { ...l, quantity: l.quantity + 1 } : l)));
    } else {
      const level = defaultPurchaseLevel(item);
      // Use what this supplier charged last time; otherwise the usual buying price.
      const rate = supplierRate(item, level.factor) ?? level.cost;
      setLines((prev) => [...prev, { key: newKey(), itemId: item.id, levelId: level.id, quantity: 1, rate }]);
    }
    setQuery("");
  };

  const setLine = (key: string, patch: Partial<Line>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  /* ---------- totals & checks ---------- */
  const computed = lines.map((l) => {
    const item = itemById[l.itemId];
    const level = item ? unitLevels(item).find((x) => x.id === l.levelId) ?? defaultPurchaseLevel(item) : undefined;
    const factor = level?.factor ?? 1;
    return {
      line: l,
      item,
      level,
      // Amount = how many units × price of one unit (e.g. 10 Boxes × ৳10 per Box = ৳100).
      amount: round2(l.quantity * l.rate),
      /** Total in the smallest unit, e.g. 10 Boxes of 100 = 1,000 Tablets */
      baseQty: l.quantity * factor,
      /** Price of one smallest unit, e.g. ৳10 per Box of 100 = ৳0.10 per Tablet */
      basePrice: factor > 0 ? l.rate / factor : l.rate,
      ok: !!item && l.quantity > 0 && l.rate > 0,
    };
  });
  const total = round2(computed.reduce((s, c) => s + c.amount, 0));
  const paying = round2(Math.max(0, paidNow || 0));
  const due = Math.max(0, round2(total - paying));
  const supplier = supplierById[supplierId];
  const supplierDueBefore = supplier ? supplierSummary(supplier, purchaseOrders, payments).balance : 0;
  const problem =
    lines.length === 0
      ? "Add at least one medicine."
      : computed.some((c) => !c.ok)
        ? "Every medicine needs a quantity and a price."
        : expectedDate < PURCHASE_TODAY
          ? "Delivery date can’t be in the past."
          : paying > total
            ? "Paid now can’t be more than the order total."
            : "";

  const [saving, setSaving] = useState(false);
  const save = async (place: boolean) => {
    setTouched(true);
    if (problem || saving) return;
    const lead = Math.max(0, ...computed.map((c) => c.item!.leadTimeDays));
    setSaving(true);
    const id = await createPurchaseOrder(
      {
        supplierId,
        warehouseId: warehouseId || primaryWarehouseId,
        orderDate: PURCHASE_TODAY,
        expectedDate: expectedDate || addDays(PURCHASE_TODAY, lead),
        paymentTermsDays: supplierById[supplierId]?.creditDays ?? 0,
        note,
        lines: computed.map((c) => ({
          itemId: c.item!.id,
          unitName: c.level!.name,
          factor: c.level!.factor,
          quantity: c.line.quantity,
          rate: c.line.rate,
        })),
      },
      { place, payNow: place && supplier && paying > 0 ? { amount: paying, method: payMethod, reference: payRef } : undefined }
    );
    setSaving(false);
    if (!id) return; // the reason is already shown
    const money = supplier ? ` · paid ${formatCurrency(place ? paying : 0)} · due ${formatCurrency(place ? due : total)}` : "";
    notify(
      place
        ? `Order placed · total ${formatCurrency(total)}${money}. Receive it from Purchase orders when the goods arrive.`
        : "Saved as draft."
    );
    router.push(place ? "/purchases?status=OPEN" : `/purchases/${id}`);
  };

  return (
    <div className="space-y-5 pb-4">
      {/* Step 1 */}
      <StepCard step={1} tone="blue" title="Who are you buying from?" hint="Optional. Skip it if you are buying from the local market.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Supplier">
            {(id) => (
              <FormSelect id={id} value={supplierId} onValueChange={setSupplierId} className={cn(inputClass, "h-12 bg-white text-base")}>
                <option value="">No supplier (local purchase)</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label="Warehouse" hint="Optional">
            {(id) => (
              <FormSelect id={id} value={warehouseId} onValueChange={setWarehouseId} className={cn(inputClass, "h-12 bg-white text-base")}>
                <option value="">Default warehouse (optional)</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label="When should it arrive?">
            {(id) => (
              <input id={id} type="date" min={PURCHASE_TODAY} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className={cn(inputClass, "h-12 text-base")} />
            )}
          </Field>
        </div>
        <button type="button" onClick={() => setMoreOpen((o) => !o)} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:underline" aria-expanded={moreOpen}>
          <ChevronDown className={cn("size-4 transition", moreOpen && "rotate-180")} aria-hidden />
          More options
        </button>
        {moreOpen && (
          <div className="mt-3">
            <Field label="Note" hint="Optional">
              {(id) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} className={cn(inputClass, "h-11")} placeholder="e.g. Deliver before 2 pm" />}
            </Field>
          </div>
        )}
      </StepCard>

      {/* Step 2 */}
      <StepCard step={2} tone="green" title="Which medicines?" hint="Search and tap a medicine to add it. Not in the list? Add it as new.">
        {!adding && (
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="relative block flex-1">
                <span className="sr-only">Search medicine</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Type medicine name, generic or SKU…"
                  className="h-12 w-full rounded-xl border border-emerald-200 bg-white pl-11 pr-3 text-base text-apptext-primary placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-200"
                />
              </label>
              <button type="button" className={cn(btn.secondary, "h-12 border-emerald-300 px-4 text-base text-emerald-800 hover:bg-emerald-100/60")} onClick={() => setAdding(true)}>
                <Plus className="size-5" aria-hidden />
                Add new medicine
              </button>
            </div>

            {(query.trim() || results.length > 0) && (
              <div className="overflow-hidden rounded-xl border border-emerald-100 bg-white">
                {!query.trim() && (
                  <p className="border-b border-slate-100 px-4 py-2 text-xs font-medium text-apptext-secondary">
                    {supplierId ? "All medicines · ones you bought from this supplier come first" : "All medicines"}
                  </p>
                )}
                {results.length === 0 ? (
                  <div className="flex flex-col items-start gap-2 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-apptext-secondary">No medicine called “{query.trim()}”.</p>
                    <button type="button" className={btn.success} onClick={() => setAdding(true)}>
                      <Plus className="size-4" aria-hidden />
                      Add “{query.trim()}” as new
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {results.map((i) => {
                      const s = stockByItem[i.id];
                      const onOrder = lines.some((l) => l.itemId === i.id);
                      const lvl = defaultPurchaseLevel(i);
                      const lastHere = supplierRate(i, lvl.factor);
                      return (
                        <li key={i.id}>
                          <button type="button" onClick={() => addLine(i)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-emerald-50/60">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                              <Pill className="size-4" aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium text-apptext-primary">{i.name}</span>
                              <span className="flex flex-wrap items-center gap-1.5 text-xs text-apptext-secondary">
                                {i.genericName && <span>{i.genericName} ·</span>}
                                <span>In stock {s ? formatBase(s.sellable, i) : "0"}</span>
                                {s && s.status !== "IN_STOCK" && <StockStatusBadge status={s.status} />}
                                {lastHere !== null ? (
                                  <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700">
                                    Last price here {formatCurrency(lastHere)} / {pluralUnit(lvl.name, 1)}
                                  </span>
                                ) : isUsual(i) ? (
                                  <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700">Usual supplier</span>
                                ) : null}
                              </span>
                            </span>
                            <span className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold", onOrder ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-800")}>
                              {onOrder ? "+1 more" : "Add"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {!query.trim() && totalActive > results.length && (
                  <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    className="w-full border-t border-slate-100 px-4 py-2.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50/60"
                  >
                    {showAll ? "Show fewer" : `Show more medicines (${totalActive})`}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {adding && (
          <QuickAddMedicine
            supplierId={supplierId}
            warehouseId={warehouseId || undefined}
            initialName={query.trim()}
            onCancel={() => setAdding(false)}
            onAdded={(item) => {
              setAdding(false);
              addLine(item);
            }}
          />
        )}

        {/* Order lines */}
        <div className="mt-4 space-y-3">
          {computed.length === 0 ? (
            <div className="rounded-xl border border-dashed border-emerald-200 bg-white/60 px-4 py-8 text-center text-sm text-apptext-secondary">
              No medicines yet. Search above or add a new one.
            </div>
          ) : (
            computed.map(({ line: l, item, level, amount, baseQty, basePrice, ok }) =>
              item && level ? (
                <div key={l.key} className={cn("rounded-xl border bg-white p-4 shadow-sm", touched && !ok ? "border-rose-300" : "border-slate-200/80")}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-apptext-primary">{item.name}</p>
                      <p className="text-xs text-apptext-secondary">
                        {item.genericName || item.medicineType}
                        {level.factor > 1 && ` · 1 ${level.name} = ${level.factor} ${item.baseUnit}`}
                      </p>
                    </div>
                    <button type="button" onClick={() => removeLine(l.key)} aria-label={`Remove ${item.name}`} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:items-end">
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-apptext-secondary">Quantity</p>
                      <div className="flex h-11 items-center rounded-lg border border-slate-200 bg-white">
                        <button type="button" aria-label="Less" onClick={() => setLine(l.key, { quantity: Math.max(0, l.quantity - 1) })} className="flex h-full w-10 items-center justify-center text-slate-500 hover:bg-slate-50">
                          <Minus className="size-4" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          aria-label="Quantity"
                          value={l.quantity || ""}
                          onChange={(e) => setLine(l.key, { quantity: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          className="h-full w-full min-w-0 border-x border-slate-200 text-center text-base font-semibold tabular-nums focus:outline-none"
                        />
                        <button type="button" aria-label="More" onClick={() => setLine(l.key, { quantity: l.quantity + 1 })} className="flex h-full w-10 items-center justify-center text-slate-500 hover:bg-slate-50">
                          <Plus className="size-4" />
                        </button>
                      </div>
                    </div>
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-apptext-secondary">Unit</p>
                      <UnitSelect
                        item={item}
                        value={level.id}
                        onChange={(levelId) => {
                          const nl = unitLevels(item).find((x) => x.id === levelId);
                          setLine(l.key, { levelId, rate: (nl && supplierRate(item, nl.factor)) ?? nl?.cost ?? l.rate });
                        }}
                      />
                    </div>
                    <div>
                      <p className="mb-1.5 text-xs font-medium text-apptext-secondary">Price per {level.name}</p>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        aria-label="Price"
                        value={l.rate || ""}
                        placeholder="৳ 0"
                        onChange={(e) => setLine(l.key, { rate: Math.max(0, Number(e.target.value) || 0) })}
                        className={cn(inputClass, "h-11 text-base tabular-nums")}
                      />
                    </div>
                    <div className="sm:text-right">
                      <p className="mb-1.5 text-xs font-medium text-apptext-secondary">Amount</p>
                      <p className="flex h-11 items-center text-lg font-bold tabular-nums text-apptext-primary sm:justify-end">{formatCurrency(amount)}</p>
                    </div>
                  </div>
                  {l.quantity > 0 && l.rate > 0 && (
                    <p className="mt-2 rounded-lg bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900 tabular-nums">
                      {qtyText(l.quantity, level.name)} × {formatCurrency(l.rate)} = <span className="font-semibold">{formatCurrency(amount)}</span>
                      {level.factor > 1 && (
                        <span className="text-emerald-800/80">
                          {" "}· you get {qtyText(baseQty, item.baseUnit)} · {formatCurrency(round2(basePrice))} per {pluralUnit(item.baseUnit, 1)}
                        </span>
                      )}
                    </p>
                  )}
                </div>
              ) : null
            )
          )}
        </div>
      </StepCard>

      {/* Step 3 */}
      <StepCard step={3} tone="amber" title="Total and payment" hint="Everything is added up for you. Enter what you pay the supplier now; the rest is kept as due.">
        <div className="space-y-4 rounded-xl bg-white p-4 shadow-sm">
          {/* Bill summary */}
          {computed.length > 0 && (
            <ul className="divide-y divide-slate-100 text-sm">
              {computed.map(({ line: l, item, level, amount }) =>
                item && level ? (
                  <li key={l.key} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0 truncate text-apptext-primary">
                      {item.name}{" "}
                      <span className="text-apptext-secondary tabular-nums">
                        · {qtyText(l.quantity, level.name)} × {formatCurrency(l.rate)}
                      </span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums">{formatCurrency(amount)}</span>
                  </li>
                ) : null
              )}
            </ul>
          )}

          <div className="grid gap-2 sm:grid-cols-3">
            <MoneyTile tone="slate" icon={<ReceiptText className="size-4" aria-hidden />} label={`Order total · ${lines.length} ${lines.length === 1 ? "medicine" : "medicines"}`} value={formatCurrency(total)} />
            <MoneyTile tone="emerald" icon={<HandCoins className="size-4" aria-hidden />} label="Paid now" value={formatCurrency(supplier ? paying : 0)} />
            <MoneyTile
              tone={supplier && due > 0 ? "amber" : "emerald"}
              icon={<Wallet className="size-4" aria-hidden />}
              label="Due to supplier"
              value={formatCurrency(supplier ? due : 0)}
              sub={!supplier ? "Local purchase" : due > 0 ? "Pay later" : total > 0 ? "Fully paid" : undefined}
            />
          </div>

          {supplier ? (
            <div className="space-y-3 rounded-xl border border-amber-100 bg-amber-50/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-apptext-primary">How much are you paying {supplier.name} now?</p>
                <div className="flex gap-1.5">
                  <button type="button" className={btn.small} onClick={() => setPaidNow(total)} disabled={total <= 0}>
                    Pay full
                  </button>
                  <button type="button" className={btn.small} onClick={() => setPaidNow(0)}>
                    Pay later
                  </button>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Amount paid now (৳)" error={touched && paying > total ? "More than the order total" : undefined}>
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={paidNow || ""}
                      placeholder="0"
                      onChange={(e) => setPaidNow(Math.max(0, Number(e.target.value) || 0))}
                      className={cn(inputClass, "h-11 bg-white text-base tabular-nums")}
                    />
                  )}
                </Field>
                <Field label="Paid by">
                  {(id) => (
                    <FormSelect
                      id={id}
                      value={payMethod}
                      onValueChange={(v) => setPayMethod(v as SupplierPaymentMethod)}
                      disabled={paying <= 0}
                      className={cn(inputClass, "h-11 bg-white")}
                    >
                      {PAY_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_META[m].label}
                        </option>
                      ))}
                    </FormSelect>
                  )}
                </Field>
                <Field label={PAYMENT_METHOD_META[payMethod].refLabel} hint="Optional">
                  {(id) => (
                    <input id={id} value={payRef} disabled={paying <= 0} onChange={(e) => setPayRef(e.target.value)} className={cn(inputClass, "h-11 bg-white font-mono")} />
                  )}
                </Field>
              </div>
              <p className="text-sm text-amber-900">
                Total due to {supplier.name}: <span className="tabular-nums">{formatCurrency(supplierDueBefore)}</span> now →{" "}
                <span className="font-semibold tabular-nums">{formatCurrency(round2(supplierDueBefore + due))}</span> after this order is delivered
              </p>
              <p className="text-xs text-apptext-secondary">The payment is saved when you press Place order (not for drafts).</p>
            </div>
          ) : (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-apptext-secondary">Choose a supplier in step 1 to record what you pay and what you still owe.</p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link href="/purchases" className={cn(btn.secondary, "h-12")}>
              Cancel
            </Link>
            <button type="button" className={cn(btn.secondary, "h-12")} onClick={() => void save(false)} disabled={saving}>
              <Save className="size-4" aria-hidden />
              Save as draft
            </button>
            <button type="button" className={cn(btn.primary, "h-12 px-6 text-base")} onClick={() => void save(true)} disabled={saving}>
              <Send className="size-5" aria-hidden />
              {saving ? "Saving…" : `Place order · ${formatCurrency(total)}`}
            </button>
          </div>
        </div>
        {touched && problem && (
          <p className="mt-3 flex items-center gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
            <AlertTriangle className="size-4 shrink-0" aria-hidden />
            {problem}
          </p>
        )}
      </StepCard>
    </div>
  );
}

function MoneyTile({
  tone,
  icon,
  label,
  value,
  sub,
}: {
  tone: "slate" | "emerald" | "amber";
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  const tones = {
    slate: "bg-slate-50 text-slate-700",
    emerald: "bg-emerald-50 text-emerald-800",
    amber: "bg-amber-50 text-amber-800",
  }[tone];
  return (
    <div className={cn("rounded-xl p-3", tones)}>
      <p className="flex items-center gap-1.5 text-xs font-medium">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {sub && <p className="text-xs opacity-80">{sub}</p>}
    </div>
  );
}
