"use client";

import { FormSelect } from "@/components/ui/select";
import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, CalendarClock, ClipboardList, History, PackageCheck, PackagePlus, Plus, Truck, Wallet } from "lucide-react";
import { PurchaseOrder, PurchaseOrderStatus } from "@/lib/types";
import { PURCHASE_TODAY, isOpen, poLabel, poTotals } from "@/lib/purchases";
import { formatDay } from "@/lib/inventory";
import { cn, formatCurrency } from "@/lib/utils";
import { Card, EmptyState, FilterPills, PageHeader, SearchInput, StatCard, btn, inputClass } from "@/components/ui";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { ReceiveStockModal } from "@/components/inventory/ReceiveStockModal";
import { EasyReceiveModal } from "@/components/purchases/EasyReceiveModal";
import { LateTag, MoneyCell, OverdueTag, PaymentBadge, PoStatusBadge, ReceivedBar } from "@/components/purchases/shared";

type Filter = "ALL" | "OPEN" | "LATE" | "DUE" | PurchaseOrderStatus;

export default function PurchasesPage() {
  return (
    <Suspense>
      <PurchaseOrdersView />
    </Suspense>
  );
}

function PurchaseOrdersView() {
  const router = useRouter();
  const params = useSearchParams();
  const { supplierById, itemById, suppliers, warehouses, warehouseById } = useInventory();
  const { purchaseOrders, payments } = usePurchases();
  const { can } = useAppStore();

  const [filter, setFilter] = useState<Filter>((params.get("status") as Filter) ?? "ALL");
  const [query, setQuery] = useState("");
  const [supplier, setSupplier] = useState(params.get("supplier") ?? "ALL");
  const [warehouse, setWarehouse] = useState(params.get("warehouse") ?? "ALL");
  const [directOpen, setDirectOpen] = useState(false);
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const canReceive = can("purchases", "create");

  const rows = useMemo(
    () => purchaseOrders.map((po) => ({ po, t: poTotals(po, payments) })),
    [purchaseOrders, payments]
  );

  const waiting = useMemo(
    () =>
      rows
        .filter(({ po }) => isOpen(po))
        .sort((a, b) => b.t.lateDays - a.t.lateDays || a.po.expectedDate.localeCompare(b.po.expectedDate)),
    [rows]
  );

  /* ---------- KPIs ---------- */
  const kpi = useMemo(() => {
    let openCount = 0;
    let openValue = 0;
    let late = 0;
    let due = 0;
    let overdue = 0;
    let overdueOrders = 0;
    for (const { po, t } of rows) {
      if (isOpen(po)) {
        openCount++;
        openValue += t.pendingValue;
      }
      if (t.lateDays > 0) late++;
      due += t.due;
      if (t.overdueDays > 0) {
        overdue += t.due;
        overdueOrders++;
      }
    }
    const month = PURCHASE_TODAY.slice(0, 7);
    const paidThisMonth = payments.filter((p) => p.date.startsWith(month)).reduce((s, p) => s + p.amount, 0);
    return { openCount, openValue, late, due, overdue, overdueOrders, paidThisMonth };
  }, [rows, payments]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { ALL: rows.length, OPEN: 0, LATE: 0, DUE: 0, DRAFT: 0, ORDERED: 0, PARTIALLY_RECEIVED: 0, RECEIVED: 0, CANCELLED: 0 };
    for (const { po, t } of rows) {
      c[po.status]++;
      if (isOpen(po)) c.OPEN++;
      if (t.lateDays > 0) c.LATE++;
      if (t.due > 0) c.DUE++;
    }
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter(({ po, t }) => {
        if (filter === "OPEN" && !isOpen(po)) return false;
        if (filter === "LATE" && t.lateDays <= 0) return false;
        if (filter === "DUE" && t.due <= 0) return false;
        if (!["ALL", "OPEN", "LATE", "DUE"].includes(filter) && po.status !== filter) return false;
        if (supplier !== "ALL" && po.supplierId !== supplier) return false;
        if (warehouse !== "ALL" && po.warehouseId !== warehouse) return false;
        if (!q) return true;
        return [
          po.id,
          po.supplierRef ?? "",
          supplierById[po.supplierId]?.name ?? "",
          warehouseById[po.warehouseId]?.name ?? "",
          ...po.receipts.map((r) => r.invoiceNo),
          ...po.lines.map((l) => itemById[l.itemId]?.name ?? ""),
        ].some((f) => f.toLowerCase().includes(q));
      })
      .sort((a, b) => b.po.orderDate.localeCompare(a.po.orderDate) || b.po.id.localeCompare(a.po.id));
  }, [rows, filter, supplier, warehouse, query, supplierById, warehouseById, itemById]);

  const waitingPager = usePagination(waiting, { itemLabel: "orders waiting" });
  const pager = usePagination(visible, { itemLabel: "purchase orders", resetKey: [filter, supplier, warehouse, query] });

  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "ALL", label: "All", count: counts.ALL },
    { id: "DRAFT", label: "Draft", count: counts.DRAFT },
    { id: "OPEN", label: "Awaiting delivery", count: counts.OPEN },
    { id: "LATE", label: "Late", count: counts.LATE },
    { id: "RECEIVED", label: "Received", count: counts.RECEIVED },
    { id: "DUE", label: "Payment due", count: counts.DUE },
    { id: "CANCELLED", label: "Cancelled", count: counts.CANCELLED },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase orders"
        description="Order from suppliers, receive deliveries into stock and track what you have paid and still owe."
        actions={
          <>
            <Link href="/purchases/history" className={btn.secondary}>
              <History className="size-4" aria-hidden />
              Purchase history
            </Link>
            {can("purchases", "create") && (
              <button className={btn.secondary} onClick={() => setDirectOpen(true)}>
                <PackagePlus className="size-4" aria-hidden />
                Receive without PO
              </button>
            )}
            {can("purchases", "create") && (
              <Link href="/purchases/new" className={btn.primary}>
                <Plus className="size-4" aria-hidden />
                New purchase
              </Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label="Awaiting delivery"
          value={kpi.openCount}
          hint={`${formatCurrency(kpi.openValue)} still to arrive`}
          icon={Truck}
          tone="blue"
          active={filter === "OPEN"}
          onClick={() => setFilter(filter === "OPEN" ? "ALL" : "OPEN")}
        />
        <StatCard
          label="Late deliveries"
          value={kpi.late}
          hint="Past the expected date"
          icon={AlertTriangle}
          tone={kpi.late ? "rose" : "slate"}
          active={filter === "LATE"}
          onClick={() => setFilter(filter === "LATE" ? "ALL" : "LATE")}
        />
        <StatCard
          label="Due on orders"
          value={formatCurrency(kpi.due)}
          hint={kpi.overdue > 0 ? <span className="font-medium text-rose-700">{formatCurrency(kpi.overdue)} overdue on {kpi.overdueOrders} {kpi.overdueOrders === 1 ? "order" : "orders"}</span> : "Nothing overdue"}
          icon={Wallet}
          tone={kpi.overdue ? "rose" : kpi.due ? "amber" : "slate"}
          active={filter === "DUE"}
          onClick={() => setFilter(filter === "DUE" ? "ALL" : "DUE")}
        />
        <StatCard label="Paid this month" value={formatCurrency(kpi.paidThisMonth)} hint="All supplier payments" icon={ClipboardList} tone="slate" />
      </div>

      {waiting.length > 0 && (
        <section className="rounded-2xl border border-sky-100 bg-sky-50/70 p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-apptext-primary">Waiting to receive</h2>
              <p className="text-sm text-apptext-secondary">When the goods arrive, press “Mark as received”. The stock goes straight into inventory.</p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-sm font-medium text-sky-800 shadow-sm">
              {waiting.length} {waiting.length === 1 ? "order" : "orders"}
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {waitingPager.items.map(({ po, t }) => {
              const names = po.lines.map((l) => itemById[l.itemId]?.name ?? l.itemId);
              return (
                <div key={po.id} className={cn("flex flex-col rounded-xl border bg-white p-4 shadow-sm", t.lateDays > 0 ? "border-rose-200" : "border-slate-200/80")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-apptext-primary">{supplierById[po.supplierId]?.name ?? "No supplier"}</p>
                      <Link href={`/purchases/${po.id}`} className="font-mono text-xs text-brand-primary hover:underline">
                        {poLabel(po)}
                      </Link>
                    </div>
                    <PoStatusBadge po={po} />
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-apptext-secondary">
                    {names.slice(0, 3).join(", ")}
                    {names.length > 3 && ` +${names.length - 3} more`}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-apptext-secondary">
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock className="size-3.5" aria-hidden />
                      Expected {formatDay(po.expectedDate)}
                    </span>
                    <LateTag days={t.lateDays} />
                  </div>
                  {po.status === "PARTIALLY_RECEIVED" && <ReceivedBar pct={t.receivedPct} className="mt-2" />}
                  <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                    <span className="text-lg font-bold tabular-nums text-apptext-primary">{formatCurrency(t.ordered)}</span>
                    {canReceive && (
                      <button className={cn(btn.success, "h-10")} onClick={() => setReceiving(po)}>
                        <PackageCheck className="size-4" aria-hidden />
                        Mark as received
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination {...waitingPager.props} className="mt-3 rounded-xl border border-sky-100 bg-white" />
        </section>
      )}

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
          <FilterPills label="Filter purchase orders" value={filter} onChange={setFilter} options={filters} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Search PO no., supplier, invoice no. or product" className="flex-1" />
            <FormSelect aria-label="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} className={cn(inputClass, "sm:w-56")}>
              <option value="ALL">All suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </FormSelect>
            <FormSelect aria-label="Warehouse" value={warehouse} onChange={(e) => setWarehouse(e.target.value)} className={cn(inputClass, "sm:w-52")}>
              <option value="ALL">All warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </FormSelect>
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={rows.length === 0 ? "No purchase orders yet" : "No purchase orders match"}
            description={rows.length === 0 ? "Create your first purchase order to start tracking deliveries and dues." : "Try another filter or search."}
            action={
              rows.length === 0 ? (
                <Link href="/purchases/new" className={btn.primary}>
                  <Plus className="size-4" aria-hidden />
                  New purchase order
                </Link>
              ) : (
                <button
                  className={btn.ghost}
                  onClick={() => {
                    setFilter("ALL");
                    setQuery("");
                    setSupplier("ALL");
                    setWarehouse("ALL");
                  }}
                >
                  Clear filters
                </button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                <tr>
                  <th className="px-4 py-2.5">PO</th>
                  <th className="px-3 py-2.5">Supplier</th>
                  <th className="px-3 py-2.5">Ordered · expected</th>
                  <th className="px-3 py-2.5 text-right">Order total</th>
                  <th className="w-40 px-3 py-2.5">Received</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Payment</th>
                  <th className="px-4 py-2.5">Paid · due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pager.items.map(({ po, t }) => (
                  <tr
                    key={po.id}
                    onClick={() => router.push(`/purchases/${po.id}`)}
                    className="cursor-pointer align-top transition hover:bg-surface/70"
                  >
                    <td className="px-4 py-3">
                      <Link href={`/purchases/${po.id}`} className="font-mono text-sm font-semibold text-brand-primary hover:underline" onClick={(e) => e.stopPropagation()}>
                        {poLabel(po)}
                      </Link>
                      <p className="text-xs text-apptext-secondary">
                        {po.lines.length} {po.lines.length === 1 ? "item" : "items"}
                        {po.source === "DIRECT" && " · direct"}
                        {po.source === "REORDER" && " · from reorder"}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium text-apptext-primary">{supplierById[po.supplierId]?.name ?? po.supplierId}</p>
                      {warehouseById[po.warehouseId] && (
                        <p className="text-xs text-apptext-secondary">{warehouseById[po.warehouseId].name}</p>
                      )}
                      {po.receipts.length > 0 && (
                        <p className="font-mono text-xs text-slate-400">{po.receipts.map((r) => r.invoiceNo).join(", ")}</p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-apptext-secondary">
                      <p>{formatDay(po.orderDate)}</p>
                      <p className="flex flex-wrap items-center gap-1.5">
                        → {formatDay(po.expectedDate)} <LateTag days={t.lateDays} />
                      </p>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-apptext-primary">{formatCurrency(t.ordered)}</td>
                    <td className="px-3 py-3">
                      {po.status === "DRAFT" || po.status === "CANCELLED" ? <span className="text-xs text-slate-400">—</span> : <ReceivedBar pct={t.receivedPct} />}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1.5">
                        <PoStatusBadge po={po} />
                        {canReceive && isOpen(po) && (
                          <button
                            className={cn(btn.small, "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100")}
                            onClick={(e) => {
                              e.stopPropagation();
                              setReceiving(po);
                            }}
                          >
                            <PackageCheck className="size-3.5" aria-hidden />
                            Receive
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        {(po.status !== "DRAFT" && po.status !== "CANCELLED") || t.paid > 0 ? <PaymentBadge state={t.payment} /> : <span className="text-xs text-slate-400">—</span>}
                        <OverdueTag days={t.overdueDays} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <MoneyCell t={t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination {...pager.props} />
      </Card>

      {receiving && <EasyReceiveModal po={receiving} onClose={() => setReceiving(null)} />}

      {directOpen && (
        <ReceiveStockModal onClose={() => setDirectOpen(false)} onReceived={({ poId }) => router.push(`/purchases/${poId}`)} />
      )}
    </div>
  );
}
