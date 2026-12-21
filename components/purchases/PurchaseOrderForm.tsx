"use client";

import { FormSelect } from "@/components/ui/select";
import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Plus, Send, Trash2, Save } from "lucide-react";
import type { PurchaseOrder } from "@/lib/types";
import { PURCHASE_TODAY, addDays, daysBetween, lastSupplierBaseRate, supplierItemIds } from "@/lib/purchases";
import { formatBase } from "@/lib/inventory";
import { defaultPurchaseLevel, findLevel, unitLevels } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Card, CardHeader, Field, btn, inputClass } from "@/components/ui";
import { UnitSelect } from "@/components/units";
import { StockStatusBadge } from "@/components/inventory/shared";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { PoInput, usePurchases } from "./PurchaseProvider";

interface Row {
  key: string;
  id?: string;
  itemId: string;
  levelId: string;
  quantity: number;
  rate: number;
}

let rowSeq = 0;
const newKey = () => `r-${++rowSeq}`;

/**
 * Create or edit (draft) a purchase order. Lines are in any unit of the
 * product (Box, Carton…) at the supplier's rate for that unit.
 */
export function PurchaseOrderForm({ existing, initialSupplierId }: { existing?: PurchaseOrder; initialSupplierId?: string }) {
  const router = useRouter();
  const { items, itemById, suppliers, supplierById, warehouses, stockByItem, notify } = useInventory();
  const { createPurchaseOrder, updatePurchaseOrder, placeOrder, purchaseOrders } = usePurchases();

  const primaryWarehouseId = (warehouses.find((w) => w.isPrimary) ?? warehouses[0])?.id ?? "";
  const [supplierId, setSupplierId] = useState(existing?.supplierId ?? initialSupplierId ?? "");
  const [warehouseId, setWarehouseId] = useState(existing?.warehouseId ?? "");
  useEffect(() => {
    if (warehouseId && warehouses.length > 0 && !warehouses.some((w) => w.id === warehouseId)) {
      setWarehouseId("");
    }
  }, [warehouses, warehouseId]);
  const [orderDate, setOrderDate] = useState(existing?.orderDate ?? PURCHASE_TODAY);
  const [expectedDate, setExpectedDate] = useState(existing?.expectedDate ?? addDays(PURCHASE_TODAY, 3));
  const [terms, setTerms] = useState(existing?.paymentTermsDays ?? (initialSupplierId ? supplierById[initialSupplierId]?.creditDays : undefined) ?? 30);
  const [supplierRef, setSupplierRef] = useState(existing?.supplierRef ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [touched, setTouched] = useState(false);

  const [rows, setRows] = useState<Row[]>(() =>
    existing
      ? existing.lines.map((l) => {
          const item = itemById[l.itemId];
          const level = item ? findLevel(item, { name: l.unitName, factor: l.factor }) ?? defaultPurchaseLevel(item) : undefined;
          return { key: newKey(), id: l.id, itemId: l.itemId, levelId: level?.id ?? "base", quantity: l.quantity, rate: l.rate };
        })
      : [{ key: newKey(), itemId: "", levelId: "base", quantity: 0, rate: 0 }]
  );

  const supplierRate = (itemId: string, factor: number) => {
    const base = lastSupplierBaseRate(purchaseOrders, supplierId, itemId);
    return base === null ? null : Math.round(base * factor * 100) / 100;
  };

  const setRow = (key: string, patch: Partial<Row>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const pickItem = (key: string, itemId: string) => {
    const item = itemById[itemId];
    if (!item) return setRow(key, { itemId: "", levelId: "base", rate: 0 });
    const level = defaultPurchaseLevel(item);
    // Same medicine can come from any supplier; use this supplier's last price when there is one.
    setRow(key, { itemId, levelId: level.id, rate: supplierRate(itemId, level.factor) ?? level.cost });
    // Lead time of the slowest product sets the expected date for a fresh order.
    if (!existing) {
      const lead = Math.max(item.leadTimeDays, ...rows.filter((r) => r.itemId && r.key !== key).map((r) => itemById[r.itemId].leadTimeDays));
      setExpectedDate(addDays(orderDate, lead));
    }
  };

  // Any product can be ordered from any supplier; ones bought from this supplier before are listed first.
  const usualIds = useMemo(() => new Set(supplierItemIds(purchaseOrders, supplierId)), [purchaseOrders, supplierId]);
  const isUsual = (i: { id: string; supplierId: string }) => !!supplierId && (usualIds.has(i.id) || i.supplierId === supplierId);
  const ownItems = useMemo(() => items.filter((i) => isUsual(i)), [items, supplierId, usualIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const otherItems = useMemo(() => items.filter((i) => !isUsual(i)), [items, supplierId, usualIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const computed = rows.map((r) => {
    const item = r.itemId ? itemById[r.itemId] : undefined;
    const level = item ? unitLevels(item).find((l) => l.id === r.levelId) ?? unitLevels(item)[0] : undefined;
    const dup = !!item && rows.some((o) => o.key !== r.key && o.itemId === r.itemId && o.levelId === r.levelId);
    const errors = {
      item: !item ? "Choose a product" : dup ? "Already on this order in the same unit" : "",
      qty: !(r.quantity > 0) ? "Quantity must be more than 0" : "",
      rate: !(r.rate > 0) ? "Enter the rate" : "",
    };
    return { row: r, item, level, amount: Math.round(r.quantity * r.rate * 100) / 100, errors, valid: Object.values(errors).every((e) => !e) };
  });

  const total = computed.reduce((s, c) => s + c.amount, 0);
  const headErrors = {
    supplier: !supplierId ? "Choose a supplier" : "",
    expected: expectedDate < orderDate ? "Can’t be before the order date" : "",
    terms: terms < 0 || terms > 365 ? "Between 0 and 365 days" : "",
  };
  const valid = computed.length > 0 && computed.every((c) => c.valid) && Object.values(headErrors).every((e) => !e);
  const otherSupplierLines = computed.filter((c) => c.item && supplierId && !isUsual(c.item)).length;

  const [saving, setSaving] = useState(false);
  const save = async (place: boolean) => {
    setTouched(true);
    if (!valid || saving) return;
    const input: PoInput = {
      supplierId,
      warehouseId: warehouseId || primaryWarehouseId,
      orderDate,
      expectedDate,
      paymentTermsDays: terms,
      supplierRef,
      note,
      lines: computed.map((c) => ({
        id: c.row.id,
        itemId: c.item!.id,
        unitName: c.level!.name,
        factor: c.level!.factor,
        quantity: c.row.quantity,
        rate: c.row.rate,
      })),
    };
    setSaving(true);
    let id: string | null;
    if (existing) {
      // Save the changes first, then place, so the server places the edited order.
      const ok = await updatePurchaseOrder(existing.id, input);
      if (ok && place) placeOrder(existing.id);
      id = ok ? existing.id : null;
    } else {
      id = await createPurchaseOrder(input, { place });
    }
    setSaving(false);
    if (!id) return; // the reason is already shown
    notify(place ? `Order placed with ${supplierById[supplierId]?.name ?? "the supplier"} · ${formatCurrency(total)}.` : "Saved as draft.");
    router.push(`/purchases/${id}`);
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Order details" description="Who you are buying from, where it should arrive and when." />
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
          <Field label="Supplier" error={touched ? headErrors.supplier : undefined}>
            {(id) => (
              <FormSelect
                id={id}
                value={supplierId}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  const s = supplierById[e.target.value];
                  if (s?.creditDays !== undefined) setTerms(s.creditDays);
                }}
                className={inputClass}
              >
                <option value="">Select supplier…</option>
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
              <FormSelect id={id} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputClass}>
                <option value="">Default warehouse (optional)</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label="Supplier quotation / ref." hint="Optional">
            {(id) => <input id={id} value={supplierRef} onChange={(e) => setSupplierRef(e.target.value)} className={cn(inputClass, "font-mono")} placeholder="e.g. BEX-Q-7781" />}
          </Field>
          <Field label="Order date">
            {(id) => <input id={id} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className={inputClass} />}
          </Field>
          <Field
            label="Expected delivery"
            error={touched ? headErrors.expected : undefined}
            hint={!headErrors.expected ? `${daysBetween(orderDate, expectedDate)} days after ordering` : undefined}
          >
            {(id) => <input id={id} type="date" min={orderDate} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className={inputClass} />}
          </Field>
          <Field label="Payment terms (days after delivery)" error={touched ? headErrors.terms : undefined} hint={terms === 0 ? "Pay on delivery" : `Bill due ${terms} days after goods arrive`}>
            {(id) => (
              <input id={id} type="number" min={0} max={365} value={terms} onChange={(e) => setTerms(Math.max(0, Math.floor(Number(e.target.value) || 0)))} className={cn(inputClass, "tabular-nums")} />
            )}
          </Field>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader
          title="Products"
          description={supplierId ? `${ownItems.length} products are usually bought from ${supplierById[supplierId]?.name}.` : "Choose the supplier first to see their products at the top."}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead className="bg-surface text-xs font-medium text-apptext-secondary">
              <tr>
                <th className="px-4 py-2.5">Product</th>
                <th className="px-3 py-2.5">Unit</th>
                <th className="px-3 py-2.5">Quantity</th>
                <th className="px-3 py-2.5">Rate (৳ per unit)</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="w-10 px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {computed.map(({ row: r, item, level, amount, errors }) => {
                const s = item ? stockByItem[item.id] : undefined;
                const err = (k: keyof typeof errors) => (touched ? errors[k] : "");
                return (
                  <tr key={r.key} className="align-top">
                    <td className="px-4 py-3">
                      <FormSelect
                        aria-label="Product"
                        value={r.itemId}
                        onChange={(e) => pickItem(r.key, e.target.value)}
                        className={cn(inputClass, "w-72", err("item") && "border-rose-300")}
                      >
                        <option value="">Select product…</option>
                        {ownItems.length > 0 && (
                          <optgroup label="Bought from this supplier before">
                            {ownItems.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label={supplierId ? "Other products" : "All products"}>
                          {otherItems.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name}
                            </option>
                          ))}
                        </optgroup>
                      </FormSelect>
                      {err("item") ? (
                        <p className="mt-1 text-xs text-rose-600">{err("item")}</p>
                      ) : item && s ? (
                        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-apptext-secondary">
                          In stock {formatBase(s.sellable, item)} · reorder at {formatBase(item.reorderLevel, item)}
                          {s.status !== "IN_STOCK" && <StockStatusBadge status={s.status} />}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3">
                      {item && level ? (
                        <UnitSelect
                          item={item}
                          value={level.id}
                          onChange={(levelId) => {
                            const l = unitLevels(item).find((x) => x.id === levelId);
                            setRow(r.key, { levelId, rate: (l && supplierRate(item.id, l.factor)) ?? l?.cost ?? r.rate });
                          }}
                        />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <input
                        type="number"
                        min={0}
                        aria-label="Quantity"
                        value={r.quantity || ""}
                        placeholder="0"
                        onChange={(e) => setRow(r.key, { quantity: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                        className={cn(inputClass, "w-24 tabular-nums", err("qty") && "border-rose-300")}
                      />
                      {item && level && r.quantity > 0 && !level.isBase && (
                        <p className="mt-1 text-xs text-apptext-secondary tabular-nums">= {formatBase(r.quantity * level.factor, item)}</p>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        aria-label="Rate"
                        value={r.rate || ""}
                        placeholder="0.00"
                        onChange={(e) => setRow(r.key, { rate: Math.max(0, Number(e.target.value) || 0) })}
                        className={cn(inputClass, "w-28 tabular-nums", err("rate") && "border-rose-300")}
                      />
                      {item && level && level.cost > 0 && r.rate > 0 && Math.abs(r.rate - level.cost) / level.cost > 0.1 && (
                        <p className="mt-1 text-xs text-amber-700">Last cost {formatCurrency(level.cost)}</p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-apptext-primary">{formatCurrency(amount)}</td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                        disabled={rows.length <= 1}
                        aria-label="Remove line"
                        className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-3 border-t border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <button type="button" className={btn.ghost} onClick={() => setRows((prev) => [...prev, { key: newKey(), itemId: "", levelId: "base", quantity: 0, rate: 0 }])}>
            <Plus className="size-4" aria-hidden />
            Add product
          </button>
          <p className="text-sm text-apptext-secondary">
            {computed.length} {computed.length === 1 ? "line" : "lines"} · Order total{" "}
            <span className="text-lg font-bold tabular-nums text-brand-primary">{formatCurrency(total)}</span>
          </p>
        </div>
      </Card>

      <Card>
        <div className="p-4 sm:p-5">
          <Field label="Note to supplier / internal note" hint="Optional — printed on the purchase order.">
            {(id) => <textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} placeholder="e.g. Deliver before 2 pm, cold items in ice box" />}
          </Field>
        </div>
      </Card>

      {otherSupplierLines > 0 && (
        <p className="flex items-center gap-2 rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          {otherSupplierLines} {otherSupplierLines === 1 ? "product is" : "products are"} new for this supplier. That is fine; just check the price.
        </p>
      )}
      {touched && !valid && (
        <p className="flex items-center gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          Fix the highlighted fields first.
        </p>
      )}

      <div className="sticky bottom-0 -mx-4 flex flex-col-reverse gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:flex-row sm:justify-end sm:rounded-xl sm:border">
        <Link href={existing ? `/purchases/${existing.id}` : "/purchases"} className={btn.secondary}>
          Cancel
        </Link>
        <button className={btn.secondary} onClick={() => save(false)} disabled={touched && !valid}>
          <Save className="size-4" aria-hidden />
          Save as draft
        </button>
        <button className={btn.primary} onClick={() => save(true)} disabled={touched && !valid}>
          <Send className="size-4" aria-hidden />
          Place order · {formatCurrency(total)}
        </button>
      </div>
    </div>
  );
}
