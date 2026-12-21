"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, FileText, PackageCheck, Phone, ShoppingBag } from "lucide-react";
import { InventoryItem } from "@/lib/types";
import { formatBase, formatDateTime, formatPacks, plural, suggestedReorderPacks } from "@/lib/inventory";
import { defaultPurchaseLevel, qtyText } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Card, CardHeader, EmptyState, btn } from "@/components/ui";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { LateTag, PoStatusBadge } from "@/components/purchases/shared";
import { linePendingBase, poTotals } from "@/lib/purchases";
import { useRouter } from "next/navigation";
import { StockStatusBadge } from "@/components/inventory/shared";
import { UnitQty, UnitQuantityInput, unitQtyToBase } from "@/components/units";
import { Pagination, usePagination } from "@/components/ui/pagination";

/**
 * Purchase orders are placed in the item's default purchase unit (Box,
 * Carton…). The order quantity can be typed in any unit; it is converted to
 * base units and rounded up to whole purchase units.
 */
function purchasePlan(item: InventoryItem, v: UnitQty | undefined) {
  const level = defaultPurchaseLevel(item);
  const base = v ? unitQtyToBase(item, v) : 0;
  const packs = Math.ceil(base / level.factor);
  return { level, base, packs, orderedBase: packs * level.factor, cost: packs * level.cost };
}

export default function ReorderPage() {
  return (
    <Suspense>
      <ReorderView />
    </Suspense>
  );
}

function ReorderView() {
  const params = useSearchParams();
  const focusItem = params.get("item");
  const router = useRouter();
  const { items, stockByItem, supplierById, itemById, notify } = useInventory();
  const { purchaseOrders, payments, createDraftsFromReorder } = usePurchases();

  const [showAll, setShowAll] = useState(() => !!focusItem && stockByItem[focusItem]?.status === "IN_STOCK");

  const candidates = useMemo(
    () => items.filter((i) => showAll || stockByItem[i.id].status !== "IN_STOCK" || i.id === focusItem),
    [items, stockByItem, showAll, focusItem]
  );

  const [orderQty, setOrderQty] = useState<Record<string, UnitQty>>(() =>
    Object.fromEntries(
      items.map((i) => [i.id, { qty: suggestedReorderPacks(i, stockByItem[i.id].sellable), levelId: defaultPurchaseLevel(i).id }])
    )
  );
  const plan = (i: InventoryItem) => purchasePlan(i, orderQty[i.id]);
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(items.map((i) => [i.id, stockByItem[i.id].status !== "IN_STOCK" || i.id === focusItem]))
  );

  const groups = useMemo(() => {
    const map: Record<string, InventoryItem[]> = {};
    for (const i of candidates) (map[i.supplierId] ||= []).push(i);
    return Object.entries(map).sort(([a], [b]) => (supplierById[a]?.name ?? "").localeCompare(supplierById[b]?.name ?? ""));
  }, [candidates, supplierById]);

  /** Open (draft / ordered / partly received) purchase orders */
  const openPos = useMemo(
    () => purchaseOrders.filter((p) => p.status === "DRAFT" || p.status === "ORDERED" || p.status === "PARTIALLY_RECEIVED"),
    [purchaseOrders]
  );
  /** Base units still to arrive per item, and the latest PO they are on */
  const onOrder = useMemo(() => {
    const map: Record<string, { base: number; po: string }> = {};
    for (const po of openPos)
      for (const l of po.lines) {
        const pending = linePendingBase(l);
        if (pending > 0) map[l.itemId] = { base: (map[l.itemId]?.base ?? 0) + pending, po: po.id };
      }
    return map;
  }, [openPos]);

  const groupPager = usePagination(groups, { itemLabel: "suppliers", resetKey: [showAll] });
  const poPager = usePagination(openPos, { itemLabel: "purchase orders" });

  const chosen = candidates.filter((i) => selected[i.id] && plan(i).packs > 0);
  const total = chosen.reduce((s, i) => s + plan(i).cost, 0);
  const supplierCount = new Set(chosen.map((i) => i.supplierId)).size;

  const create = async () => {
    const ids = await createDraftsFromReorder(chosen.map((i) => ({ itemId: i.id, packs: plan(i).packs })));
    if (ids.length === 0) return; // the reason is already shown
    notify(`${ids.length} draft purchase ${ids.length === 1 ? "order" : "orders"} created. Review and place ${ids.length === 1 ? "it" : "them"}.`);
    setSelected((s) => ({ ...s, ...Object.fromEntries(chosen.map((i) => [i.id, false])) }));
    if (ids.length === 1) router.push(`/purchases/${ids[0]}`);
  };

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader
          title="Items to reorder"
          description="Suggested quantity covers supplier lead time plus 30 days of sales, and at least twice the reorder level."
          actions={
            <label className="flex items-center gap-2 text-sm text-apptext-secondary">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => setShowAll(e.target.checked)}
                className="size-4 accent-brand-primary"
              />
              Show all products
            </label>
          }
        />

        {groups.length === 0 ? (
          <EmptyState icon={PackageCheck} title="Nothing to reorder" description="Every product is above its reorder level." />
        ) : (
          <div className="divide-y divide-slate-200">
            {groupPager.items.map(([supplierId, list]) => {
              const sup = supplierById[supplierId];
              const subtotal = list.filter((i) => selected[i.id]).reduce((s, i) => s + plan(i).cost, 0);
              return (
                <section key={supplierId}>
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-4 py-2.5 sm:px-5">
                    <div>
                      <p className="text-sm font-semibold text-apptext-primary">{sup?.name ?? "No preferred supplier"}</p>
                      {sup ? (
                        <p className="flex items-center gap-1 text-xs text-apptext-secondary">
                          <Phone className="size-3" aria-hidden />
                          {sup.contactPerson} · {sup.phone}
                        </p>
                      ) : (
                        <p className="text-xs text-apptext-secondary">In-house products. Choose a supplier on the draft before placing it.</p>
                      )}
                    </div>
                    <p className="text-sm tabular-nums text-apptext-secondary">
                      Subtotal <span className="font-semibold text-apptext-primary">{formatCurrency(subtotal)}</span>
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left text-sm">
                      <thead className="text-xs text-apptext-secondary">
                        <tr className="border-b border-slate-100">
                          <th className="w-10 py-2 pl-4 sm:pl-5">
                            <span className="sr-only">Select</span>
                          </th>
                          <th className="px-3 py-2 font-medium">Product</th>
                          <th className="px-3 py-2 font-medium">Stock / reorder level</th>
                          <th className="px-3 py-2 text-right font-medium">Cover / lead time</th>
                          <th className="px-3 py-2 text-right font-medium">Order qty</th>
                          <th className="px-4 py-2 text-right font-medium sm:pr-5">Line total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {list.map((i) => {
                          const s = stockByItem[i.id];
                          const p = plan(i);
                          const urgent = s.daysOfCover !== null && s.daysOfCover <= i.leadTimeDays;
                          return (
                            <tr key={i.id} className={cn(!selected[i.id] && "opacity-60", i.id === focusItem && "bg-brand-light/30")}>
                              <td className="py-3 pl-4 sm:pl-5">
                                <input
                                  type="checkbox"
                                  aria-label={`Include ${i.name}`}
                                  checked={!!selected[i.id]}
                                  onChange={(e) => setSelected((x) => ({ ...x, [i.id]: e.target.checked }))}
                                  className="size-4 accent-brand-primary"
                                />
                              </td>
                              <td className="px-3 py-3">
                                <p className="font-medium text-apptext-primary">{i.name}</p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                                  <StockStatusBadge status={s.status} />
                                  {onOrder[i.id] ? (
                                    <Badge className="border-blue-200 bg-blue-50 text-brand-primary">
                                      On order: {formatBase(onOrder[i.id].base, i)} ({onOrder[i.id].po})
                                    </Badge>
                                  ) : (
                                    urgent && <Badge className="border-rose-200 bg-rose-50 text-rose-700">Order today</Badge>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-3 tabular-nums">
                                <p className="font-medium text-apptext-primary">{formatBase(s.sellable, i)}</p>
                                <p className="text-xs text-slate-400">{formatPacks(s.sellable, i)}</p>
                                <p className="text-xs text-apptext-secondary">Reorder at {formatBase(i.reorderLevel, i)}</p>
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums">
                                <p className={cn("font-medium", urgent ? "text-rose-700" : "text-apptext-primary")}>
                                  {s.daysOfCover ?? "—"} days
                                </p>
                                <p className="text-xs text-apptext-secondary">Lead time {i.leadTimeDays} days</p>
                              </td>
                              <td className="px-3 py-3 text-right">
                                <UnitQuantityInput
                                  item={i}
                                  value={orderQty[i.id] ?? { qty: 0, levelId: p.level.id }}
                                  onChange={(v) => setOrderQty((x) => ({ ...x, [i.id]: v }))}
                                  className="ml-auto w-52 text-left"
                                />
                                {p.orderedBase !== p.base && (
                                  <p className="ml-auto mt-0.5 w-52 text-left text-xs text-amber-700">
                                    Ordered in whole {plural(p.level.name, 2).toLowerCase()}: {qtyText(p.packs, p.level.name)} (
                                    {formatBase(p.orderedBase, i)})
                                  </p>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right font-medium tabular-nums text-apptext-primary sm:pr-5">
                                {formatCurrency(p.cost)}
                                <p className="text-xs font-normal text-slate-500">
                                  {qtyText(p.packs, p.level.name)} × {formatCurrency(p.level.cost)}
                                </p>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        )}

        <Pagination {...groupPager.props} />

        {groups.length > 0 && (
          <div className="sticky bottom-0 flex flex-col gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-sm text-apptext-secondary">
              <span className="font-semibold text-apptext-primary">{chosen.length}</span> items from{" "}
              <span className="font-semibold text-apptext-primary">{supplierCount}</span> {plural("supplier", supplierCount)} ·{" "}
              <span className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(total)}</span>
            </p>
            <button className={btn.primary} disabled={chosen.length === 0} onClick={create}>
              <ShoppingBag className="size-4" aria-hidden />
              Create {supplierCount > 1 ? `${supplierCount} purchase orders` : "purchase order"}
            </button>
          </div>
        )}
      </Card>

      {/* Open POs */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Open purchase orders"
          description="Drafts to place and orders waiting for delivery. Receive and pay from the purchase order."
          actions={
            <Link href="/purchases" className={btn.secondary}>
              <FileText className="size-4" aria-hidden />
              All purchase orders
            </Link>
          }
        />
        {openPos.length === 0 ? (
          <EmptyState icon={FileText} title="No open purchase orders" description="Select items above and create a purchase order." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {poPager.items.map((po) => {
              const sup = supplierById[po.supplierId];
              const t = poTotals(po, payments);
              return (
                <li key={po.id}>
                  <Link href={`/purchases/${po.id}`} className="group flex flex-col gap-2 px-4 py-3 transition hover:bg-surface/70 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-brand-primary">{po.id}</span>
                        <PoStatusBadge po={po} />
                        <LateTag days={t.lateDays} />
                      </div>
                      <p className="text-sm text-apptext-primary">{sup?.name}</p>
                      <p className="truncate text-xs text-apptext-secondary">
                        {po.lines.map((l) => `${itemById[l.itemId]?.name} × ${qtyText(l.quantity, l.unitName)}`).join(" · ")}
                      </p>
                      <p className="text-xs text-slate-400">
                        Ordered {formatDateTime(po.createdAt)} · expected {po.expectedDate}
                      </p>
                    </div>
                    <span className="flex items-center gap-3">
                      <span className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(t.ordered)}</span>
                      <ArrowRight className="size-4 text-slate-400 transition group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <Pagination {...poPager.props} />
      </Card>
    </>
  );
}
