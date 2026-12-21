"use client";

import { FormSelect } from "@/components/ui/select";
import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  ChevronDown,
  CircleSlash,
  Clock,
  History,
  PackagePlus,
  PackageX,
  Pencil,
  Plus,
  ShieldAlert,
  ShoppingBag,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { InventoryItem } from "@/lib/types";
import {
  BATCH_STATE_META,
  batchState,
  daysUntil,
  fefoSort,
  formatBase,
  formatPacks,
} from "@/lib/inventory";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Card, EmptyState, FilterPills, SearchInput, StatCard, btn, inputClass } from "@/components/ui";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { AdjustStockModal } from "@/components/inventory/AdjustStockModal";
import { ReceiveStockModal } from "@/components/inventory/ReceiveStockModal";
import {
  ColdChainTag,
  ExpiryBadge,
  ItemCell,
  StockLevelBar,
  StockStatusBadge,
} from "@/components/inventory/shared";
import { ConversionLadder } from "@/components/units";

type Filter = "ALL" | "LOW" | "OUT" | "EXPIRING" | "COLD";
type Sort = "name" | "value" | "cover" | "expiry";

export default function InventoryOverviewPage() {
  return (
    <Suspense>
      <InventoryOverviewContent />
    </Suspense>
  );
}

function InventoryOverviewContent() {
  const searchParams = useSearchParams();
  const { items, stockByItem, scopedBatches, adjustments, transfers, warehouseById, supplierById, setWarehouseFilter } = useInventory();
  const { can } = useAppStore();

  const whParam = searchParams.get("warehouse");
  useEffect(() => {
    if (whParam) setWarehouseFilter(whParam);
  }, [whParam, setWarehouseFilter]);

  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("ALL");
  const [sort, setSort] = useState<Sort>("name");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adjustFor, setAdjustFor] = useState<{ itemId?: string; batchId?: string } | null>(null);
  /** "" = receive without a preselected product */
  const [receiveFor, setReceiveFor] = useState<string | null>(null);
  const canReceive = can("inventory", "create");
  const canEditCatalog = can("catalog", "edit");

  /* ---------- KPIs ---------- */

  const kpi = useMemo(() => {
    let value = 0;
    let low = 0;
    let out = 0;
    let expiringValue = 0;
    let expiringBatches = 0;
    let blockedValue = 0;
    for (const i of items) {
      const s = stockByItem[i.id];
      value += s.value;
      if (s.status === "LOW_STOCK") low++;
      if (s.status === "OUT_OF_STOCK") out++;
    }
    for (const b of scopedBatches) {
      if (b.availableQuantity <= 0) continue;
      const d = daysUntil(b.expiryDate);
      const st = batchState(b);
      if (st === "AVAILABLE" && d <= 90) {
        expiringBatches++;
        expiringValue += b.availableQuantity * b.unitCost;
      }
      if (st === "EXPIRED" || st === "ON_HOLD") blockedValue += b.availableQuantity * b.unitCost;
    }
    return { value, low, out, expiringValue, expiringBatches, blockedValue };
  }, [items, stockByItem, scopedBatches]);

  const categories = useMemo(() => Array.from(new Set(items.map((i) => i.category))), [items]);

  /* ---------- Needs attention ---------- */

  const attention = useMemo(() => {
    const list: { icon: React.ElementType; tone: string; text: string; href: string; cta: string }[] = [];
    const expired = scopedBatches.filter((b) => batchState(b) === "EXPIRED");
    if (expired.length)
      list.push({
        icon: PackageX,
        tone: "text-rose-600 bg-rose-50",
        text: `${expired.length} expired ${expired.length === 1 ? "batch is" : "batches are"} still on the shelf`,
        href: "/inventory/batches?view=EXPIRED",
        cta: "Dispose",
      });
    const pending = adjustments.filter((a) => a.status === "PENDING").length;
    if (pending)
      list.push({
        icon: ShieldAlert,
        tone: "text-amber-700 bg-amber-50",
        text: `${pending} stock ${pending === 1 ? "adjustment needs" : "adjustments need"} approval`,
        href: "/inventory/adjustments?status=PENDING",
        cta: "Review",
      });
    const held = scopedBatches.filter((b) => batchState(b) === "ON_HOLD");
    if (held.length)
      list.push({
        icon: CircleSlash,
        tone: "text-violet-700 bg-violet-50",
        text: `${held.length} ${held.length === 1 ? "batch is" : "batches are"} in quarantine awaiting QC`,
        href: "/inventory/batches?view=ON_HOLD",
        cta: "Check",
      });
    if (kpi.out + kpi.low)
      list.push({
        icon: ShoppingBag,
        tone: "text-brand-primary bg-brand-light",
        text: `${kpi.out + kpi.low} products are at or below reorder level`,
        href: "/inventory/reorder",
        cta: "Reorder",
      });
    const toReceive = transfers.filter((t) => t.status === "IN_TRANSIT").length;
    if (toReceive)
      list.push({
        icon: Boxes,
        tone: "text-brand-primary bg-brand-light",
        text: `${toReceive} ${toReceive === 1 ? "transfer is" : "transfers are"} in transit`,
        href: "/inventory/transfers",
        cta: "Track",
      });
    return list;
  }, [scopedBatches, adjustments, transfers, kpi.out, kpi.low]);

  /* ---------- Table rows ---------- */

  const counts = useMemo(() => {
    const c = { ALL: items.length, LOW: 0, OUT: 0, EXPIRING: 0, COLD: 0 };
    for (const i of items) {
      const s = stockByItem[i.id];
      if (s.status === "LOW_STOCK") c.LOW++;
      if (s.status === "OUT_OF_STOCK") c.OUT++;
      if (s.nearestExpiryDays !== null && s.nearestExpiryDays <= 90) c.EXPIRING++;
      if (i.isColdChain) c.COLD++;
    }
    return c;
  }, [items, stockByItem]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((i) => {
      const s = stockByItem[i.id];
      if (filter === "LOW" && s.status !== "LOW_STOCK") return false;
      if (filter === "OUT" && s.status !== "OUT_OF_STOCK") return false;
      if (filter === "EXPIRING" && (s.nearestExpiryDays === null || s.nearestExpiryDays > 90)) return false;
      if (filter === "COLD" && !i.isColdChain) return false;
      if (category !== "ALL" && i.category !== category) return false;
      if (!q) return true;
      return [i.name, i.genericName, i.brand, i.sku].some((f) => f.toLowerCase().includes(q));
    });
    const s = (i: InventoryItem) => stockByItem[i.id];
    return list.sort((a, b) => {
      if (sort === "value") return s(b).value - s(a).value;
      if (sort === "cover") return (s(a).daysOfCover ?? 9999) - (s(b).daysOfCover ?? 9999);
      if (sort === "expiry") return (s(a).nearestExpiryDays ?? 9999) - (s(b).nearestExpiryDays ?? 9999);
      return a.name.localeCompare(b.name);
    });
  }, [items, stockByItem, filter, category, query, sort]);

  const pager = usePagination(rows, { itemLabel: "items", resetKey: [filter, category, query, sort] });

  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "ALL", label: "All products", count: counts.ALL },
    { id: "LOW", label: "Low stock", count: counts.LOW },
    { id: "OUT", label: "Out of stock", count: counts.OUT },
    { id: "EXPIRING", label: "Expiring ≤ 90 days", count: counts.EXPIRING },
    { id: "COLD", label: "Cold chain", count: counts.COLD },
  ];

  return (
    <>
      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-4 xl:grid-cols-5">
        <StatCard label="Stock value" value={formatCurrency(kpi.value)} hint="At purchase cost" icon={Wallet} tone="blue" />
        <StatCard
          label="Low stock"
          value={kpi.low}
          hint="At or below reorder level"
          icon={AlertTriangle}
          tone={kpi.low ? "amber" : "slate"}
          active={filter === "LOW"}
          onClick={() => setFilter(filter === "LOW" ? "ALL" : "LOW")}
        />
        <StatCard
          label="Out of stock"
          value={kpi.out}
          hint="No sellable units"
          icon={PackageX}
          tone={kpi.out ? "rose" : "slate"}
          active={filter === "OUT"}
          onClick={() => setFilter(filter === "OUT" ? "ALL" : "OUT")}
        />
        <StatCard
          label="Expiring ≤ 90 days"
          value={formatCurrency(kpi.expiringValue)}
          hint={`${kpi.expiringBatches} sellable batches`}
          icon={Clock}
          tone={kpi.expiringBatches ? "amber" : "slate"}
          active={filter === "EXPIRING"}
          onClick={() => setFilter(filter === "EXPIRING" ? "ALL" : "EXPIRING")}
        />
        <StatCard
          label="Blocked stock"
          value={formatCurrency(kpi.blockedValue)}
          hint="Expired or on hold"
          icon={CircleSlash}
          tone={kpi.blockedValue ? "violet" : "slate"}
        />
      </div>

      {/* Needs attention */}
      {attention.length > 0 && (
        <Card>
          <div className="flex items-center justify-between px-4 pt-3 sm:px-5">
            <h2 className="text-sm font-semibold text-apptext-primary">Needs attention</h2>
          </div>
          <ul className="grid gap-px p-2 sm:grid-cols-2 xl:grid-cols-3">
            {attention.map((a) => (
              <li key={a.text}>
                <Link
                  href={a.href}
                  className="group flex items-center gap-3 rounded-lg px-3 py-2.5 transition hover:bg-surface"
                >
                  <span className={cn("rounded-lg p-2", a.tone)}>
                    <a.icon className="size-4" aria-hidden />
                  </span>
                  <span className="flex-1 text-sm text-apptext-primary">{a.text}</span>
                  <span className="flex items-center gap-1 text-sm font-medium text-brand-blue">
                    {a.cta}
                    <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Stock table */}
      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
          <FilterPills label="Filter products" value={filter} onChange={setFilter} options={filters} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search name, generic, brand or SKU"
              className="flex-1"
            />
            <FormSelect aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className={cn(inputClass, "sm:w-44")}>
              <option value="ALL">All categories</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </FormSelect>
            <FormSelect aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={cn(inputClass, "sm:w-48")}>
              <option value="name">Sort: Name</option>
              <option value="value">Sort: Stock value</option>
              <option value="cover">Sort: Days of cover (lowest)</option>
              <option value="expiry">Sort: Nearest expiry</option>
            </FormSelect>
            {canReceive && (
              <button onClick={() => setReceiveFor("")} className={cn(btn.primary, "shrink-0")}>
                <PackagePlus className="size-4" aria-hidden />
                Add stock
              </button>
            )}
            {can("catalog", "create") && (
              <Link href="/catalog/new" className={cn(btn.secondary, "shrink-0")}>
                <Plus className="size-4" aria-hidden />
                New product
              </Link>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            title="No products match"
            description="Try a different filter or search term."
            action={
              <button
                className={btn.ghost}
                onClick={() => {
                  setFilter("ALL");
                  setQuery("");
                  setCategory("ALL");
                }}
              >
                Clear filters
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                <tr>
                  <th className="w-8 py-2.5 pl-4" />
                  <th className="px-3 py-2.5">Product</th>
                  <th className="px-3 py-2.5">Sellable stock</th>
                  <th className="px-3 py-2.5 text-right">Days of cover</th>
                  <th className="px-3 py-2.5">Next expiry</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pager.items.map((item) => {
                  const s = stockByItem[item.id];
                  const open = expanded === item.id;
                  const itemBatches = scopedBatches
                    .filter((b) => b.itemId === item.id && b.availableQuantity > 0)
                    .sort(fefoSort);
                  const baseLabel = formatBase(s.sellable, item);
                  const packLabelText = formatPacks(s.sellable, item);
                  const showPackBreakdown = s.sellable > 0 && packLabelText !== baseLabel;
                  const reorderPct = item.reorderLevel > 0 ? Math.round((s.sellable / item.reorderLevel) * 100) : null;
                  const metaParts = [
                    item.genericName && item.genericName.trim().toLowerCase() !== item.name.trim().toLowerCase()
                      ? item.genericName
                      : null,
                    item.brand && item.brand !== "Unbranded" ? item.brand : null,
                  ].filter(Boolean) as string[];
                  const blockedQty = s.onHold + s.expired;
                  return (
                    <React.Fragment key={item.id}>
                      <tr className={cn("transition hover:bg-surface/60", open && "bg-surface/60")}>
                        <td className="py-3.5 pl-4 align-middle">
                          <button
                            onClick={() => setExpanded(open ? null : item.id)}
                            aria-expanded={open}
                            aria-label={`${open ? "Hide" : "Show"} batches for ${item.name}`}
                            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                          >
                            <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
                          </button>
                        </td>
                        <td className="px-3 py-3.5 align-middle">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-apptext-primary">{item.name}</p>
                            {metaParts.length > 0 && (
                              <p className="truncate text-xs text-apptext-secondary">{metaParts.join(" · ")}</p>
                            )}
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-500">
                                {item.sku}
                              </span>
                              {item.isColdChain && <ColdChainTag />}
                            </div>
                          </div>
                        </td>
                        <td className="w-64 px-3 py-3.5 align-middle">
                          <div className="space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <span
                                className={cn(
                                  "text-sm font-semibold tabular-nums",
                                  s.status === "OUT_OF_STOCK" ? "text-rose-600" : "text-apptext-primary"
                                )}
                              >
                                {baseLabel}
                              </span>
                              {reorderPct !== null && (
                                <span
                                  className={cn(
                                    "text-[11px] font-semibold tabular-nums",
                                    s.status === "OUT_OF_STOCK"
                                      ? "text-rose-600"
                                      : s.status === "LOW_STOCK"
                                      ? "text-amber-700"
                                      : "text-emerald-700"
                                  )}
                                >
                                  {reorderPct}%
                                </span>
                              )}
                            </div>
                            <StockLevelBar stock={s} item={item} />
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span className="truncate">
                                {showPackBreakdown ? (
                                  <span className="font-medium text-slate-600">{packLabelText}</span>
                                ) : s.sellable === 0 ? (
                                  <span className="text-rose-500">No stock available</span>
                                ) : (
                                  <span>{s.batchCount} {s.batchCount === 1 ? "batch" : "batches"}</span>
                                )}
                              </span>
                              <span className="shrink-0 tabular-nums">Min {formatBase(item.reorderLevel, item)}</span>
                            </div>
                            {blockedQty > 0 && (
                              <span className="inline-flex items-center rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-700">
                                +{formatBase(blockedQty, item)} blocked
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right align-middle tabular-nums">
                          {s.daysOfCover === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <>
                              <span
                                className={cn(
                                  "font-semibold",
                                  s.daysOfCover <= item.leadTimeDays + 3
                                    ? "text-rose-700"
                                    : s.daysOfCover <= 14
                                    ? "text-amber-700"
                                    : "text-apptext-primary"
                                )}
                              >
                                {s.daysOfCover} d
                              </span>
                              <p className="text-[11px] font-normal text-slate-500">{item.avgDailySales}/day</p>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-3.5 align-middle">
                          {s.nearestExpiryDays === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <ExpiryBadge date={itemBatches.find((b) => batchState(b) === "AVAILABLE")!.expiryDate} showDate />
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right align-middle font-semibold tabular-nums text-apptext-primary">
                          {formatCurrency(s.value)}
                        </td>
                        <td className="px-3 py-3.5 align-middle">
                          <StockStatusBadge status={s.status} />
                        </td>
                        <td className="py-3.5 pl-3 pr-4 text-right align-middle">
                          <div className="flex justify-end gap-1.5 whitespace-nowrap">
                            {canReceive && (
                              <button
                                onClick={() => setReceiveFor(item.id)}
                                className={cn(btn.small, "border-emerald-200 text-emerald-700 hover:bg-emerald-50")}
                                aria-label={`Add stock for ${item.name}`}
                              >
                                <PackagePlus className="size-3.5" aria-hidden />
                                Add stock
                              </button>
                            )}
                            <button onClick={() => setAdjustFor({ itemId: item.id })} className={btn.small}>
                              <SlidersHorizontal className="size-3.5" aria-hidden />
                              Adjust
                            </button>
                            {canEditCatalog && (
                              <Link
                                href={`/catalog/${item.id}/edit`}
                                className={btn.small}
                                title="Edit medicine info"
                                aria-label={`Edit ${item.name}`}
                              >
                                <Pencil className="size-3.5" aria-hidden />
                                Edit
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>

                      {open && (
                        <tr className="bg-surface/60">
                          <td />
                          <td colSpan={7} className="pb-4 pr-4">
                            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
                              <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                                <table className="w-full text-left text-sm">
                                  <thead className="border-b border-slate-100 text-xs text-apptext-secondary">
                                    <tr>
                                      <th className="px-3 py-2 font-medium">Batch (FEFO order)</th>
                                      <th className="px-3 py-2 font-medium">Warehouse · location</th>
                                      <th className="px-3 py-2 font-medium">Expiry</th>
                                      <th className="px-3 py-2 text-right font-medium">Quantity</th>
                                      <th className="px-3 py-2 font-medium">State</th>
                                      <th className="px-3 py-2" />
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {itemBatches.length === 0 && (
                                      <tr>
                                        <td colSpan={6} className="px-3 py-6 text-center text-sm text-apptext-secondary">
                                          No stock in this warehouse.
                                          {canReceive && (
                                            <button
                                              onClick={() => setReceiveFor(item.id)}
                                              className="ml-1.5 font-medium text-brand-blue hover:underline"
                                            >
                                              Add stock
                                            </button>
                                          )}
                                        </td>
                                      </tr>
                                    )}
                                    {itemBatches.map((b, idx) => {
                                      const st = batchState(b);
                                      return (
                                        <tr key={b.id}>
                                          <td className="px-3 py-2">
                                            <span className="font-mono text-xs font-semibold text-apptext-primary">{b.batchNumber}</span>
                                            {idx === 0 && st === "AVAILABLE" && (
                                              <span className="ml-1.5 rounded bg-brand-light px-1 py-px text-[11px] font-medium text-brand-primary">
                                                Pick first
                                              </span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 text-xs text-apptext-secondary">
                                            {warehouseById[b.warehouseId]?.code ?? "—"} · {b.location}
                                          </td>
                                          <td className="px-3 py-2">
                                            <ExpiryBadge date={b.expiryDate} />
                                          </td>
                                          <td className="px-3 py-2 text-right tabular-nums">
                                            <span className="font-medium text-apptext-primary">{formatBase(b.availableQuantity, item)}</span>
                                            <span className="block text-xs text-slate-500">{formatPacks(b.availableQuantity, item)}</span>
                                          </td>
                                          <td className="px-3 py-2">
                                            <Badge className={BATCH_STATE_META[st].badge}>{BATCH_STATE_META[st].label}</Badge>
                                          </td>
                                          <td className="px-3 py-2 text-right">
                                            <button
                                              onClick={() => setAdjustFor({ batchId: b.id })}
                                              className="text-xs font-medium text-brand-blue hover:underline"
                                            >
                                              Adjust
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>

                              <dl className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm">
                                <div>
                                  <dt className="mb-1 text-apptext-secondary">Pack size</dt>
                                  <dd>
                                    <ConversionLadder item={item} />
                                  </dd>
                                </div>
                                {[
                                  ["Reorder level", formatBase(item.reorderLevel, item)],
                                  ["Supplier", supplierById[item.supplierId]?.name ?? "—"],
                                  ["Lead time", `${item.leadTimeDays} days`],
                                  ["Storage", item.storageCondition],
                                  [
                                    "Cost / sell",
                                    `${formatCurrency(item.costPrice)} / ${formatCurrency(item.sellingPrice)} per ${item.baseUnit.toLowerCase()}`,
                                  ],
                                ].map(([k, v]) => (
                                  <div key={k} className="flex justify-between gap-3">
                                    <dt className="text-apptext-secondary">{k}</dt>
                                    <dd className="text-right font-medium text-apptext-primary">{v}</dd>
                                  </div>
                                ))}
                                <div className="flex gap-2 border-t border-slate-100 pt-2">
                                  <Link href={`/inventory/movements?item=${item.id}`} className={cn(btn.small, "flex-1")}>
                                    <History className="size-3.5" aria-hidden />
                                    History
                                  </Link>
                                  <Link href={`/inventory/reorder?item=${item.id}`} className={cn(btn.small, "flex-1")}>
                                    <ShoppingBag className="size-3.5" aria-hidden />
                                    Reorder
                                  </Link>
                                </div>
                                {canEditCatalog && (
                                  <Link href={`/catalog/${item.id}/edit`} className={cn(btn.small, "w-full justify-center")}>
                                    <Pencil className="size-3.5" aria-hidden />
                                    Edit medicine details
                                  </Link>
                                )}
                              </dl>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination {...pager.props} />
      </Card>

      {adjustFor && (
        <AdjustStockModal
          initialItemId={adjustFor.itemId}
          initialBatchId={adjustFor.batchId}
          onClose={() => setAdjustFor(null)}
        />
      )}

      {receiveFor !== null && (
        <ReceiveStockModal initialItemId={receiveFor || undefined} onClose={() => setReceiveFor(null)} />
      )}
    </>
  );
}
