"use client";

import { FormSelect } from "@/components/ui/select";
import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Download,
  PackageCheck,
  Plus,
  ShoppingCart,
  Truck,
} from "lucide-react";
import { Order } from "@/lib/types";
import { useAppStore } from "@/lib/store/AppStore";
import { formatDateTime } from "@/lib/inventory";
import { cn, formatCurrency } from "@/lib/utils";
import { Card, EmptyState, FilterPills, PageHeader, SearchInput, StatCard, btn, inputClass } from "@/components/ui";
import { Pagination, usePagination, useServerPagination } from "@/components/ui/pagination";
import { useAppSelector } from "@/lib/redux/hooks";
import { useOrdersQuery } from "@/lib/api/ordersApi";
import { useDebounced } from "@/lib/hooks/useDebounced";
import {
  ORDERS_TODAY,
  STATUS_GROUPS,
  StatusGroup,
  DeliveryTypeTag,
  OrderStatusBadge,
  PaymentStatusBadge,
  customerTypeLabel,
  dhakaDay,
  exportOrdersCsv,
  inGroup,
  isCreditMethod,
  paymentMethodLabel,
} from "@/components/orders/shared";

type PaymentFilter = "ALL" | "PENDING" | "PAID_COD" | "PARTIALLY_PAID" | "DUE" | "M_COD" | "M_CREDIT" | "M_MFS";
type DateFilter = "ALL" | "TODAY" | "7D" | "MONTH";
type SortKey = "created" | "number" | "customer" | "total";

const DAY_MS = 86_400_000;

export default function OrdersPage() {
  return (
    <Suspense>
      <OrdersList />
    </Suspense>
  );
}

function OrdersList() {
  const router = useRouter();
  const params = useSearchParams();
  const { orders, can, advanceOrder, notify } = useAppStore();
  const hasToken = useAppSelector((s) => Boolean(s.auth.accessToken));

  const initialGroup = (params.get("status") ?? "ALL").toUpperCase() as StatusGroup;
  const [group, setGroup] = useState<StatusGroup>(STATUS_GROUPS.some((g) => g.id === initialGroup) ? initialGroup : "ALL");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const debouncedQ = useDebounced(query, 250);
  const [payment, setPayment] = useState<PaymentFilter>("ALL");
  const [date, setDate] = useState<DateFilter>("ALL");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "created", dir: "desc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const serverStatuses = useMemo(() => {
    const g = STATUS_GROUPS.find((x) => x.id === group);
    return g && g.id !== "ALL" && g.statuses.length ? g.statuses.join(",") : undefined;
  }, [group]);

  const serverPager = useServerPagination({ itemLabel: "orders", resetKey: [group, debouncedQ, payment, date, sort] });
  const sortMap: Record<SortKey, string> = { created: "createdAt", number: "number", customer: "createdAt", total: "total" };
  const serverRes = useOrdersQuery(
    {
      ...serverPager.args,
      q: debouncedQ || undefined,
      status: serverStatuses,
      paymentStatus: payment !== "ALL" && !payment.startsWith("M_") ? payment : undefined,
      sort: sortMap[sort.key],
      order: sort.dir,
    },
    { skip: !hasToken }
  );

  /* ---------- filtering (everything except the status group) ---------- */
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, "");
    const today = new Date(`${ORDERS_TODAY}T00:00:00+06:00`).getTime();
    return orders.filter((o) => {
      if (q) {
        const hay = `${o.orderNumber} ${o.customerName}`.toLowerCase();
        const phoneHit = qDigits.length >= 3 && o.phone.replace(/\D/g, "").includes(qDigits);
        if (!hay.includes(q) && !phoneHit) return false;
      }
      if (payment !== "ALL") {
        if (payment === "M_COD" && o.paymentMethod !== "CASH_ON_DELIVERY") return false;
        if (payment === "M_CREDIT" && !isCreditMethod(o.paymentMethod)) return false;
        if (payment === "M_MFS" && !["BKASH", "NAGAD"].includes(o.paymentMethod)) return false;
        if (!payment.startsWith("M_") && o.paymentStatus !== payment) return false;
      }
      if (date !== "ALL") {
        const day = dhakaDay(o.createdAt);
        if (date === "TODAY" && day !== ORDERS_TODAY) return false;
        if (date === "7D" && new Date(`${day}T00:00:00+06:00`).getTime() < today - 6 * DAY_MS) return false;
        if (date === "MONTH" && day.slice(0, 7) !== ORDERS_TODAY.slice(0, 7)) return false;
      }
      return true;
    });
  }, [orders, query, payment, date]);

  const groupCounts = useMemo(() => {
    const c = {} as Record<StatusGroup, number>;
    for (const g of STATUS_GROUPS) c[g.id] = base.filter((o) => inGroup(o, g.id)).length;
    return c;
  }, [base]);

  const rows = useMemo(() => {
    const list = base.filter((o) => inGroup(o, group));
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sort.key) {
        case "number":
          return a.orderNumber.localeCompare(b.orderNumber) * dir;
        case "customer":
          return a.customerName.localeCompare(b.customerName) * dir;
        case "total":
          return (a.grandTotal - b.grandTotal) * dir;
        default:
          return a.createdAt.localeCompare(b.createdAt) * dir;
      }
    });
  }, [base, group, sort]);

  const pager = usePagination(rows, { itemLabel: "orders", resetKey: [group, query, payment, date, sort] });
  const useServer = hasToken && Boolean(serverRes.data) && date === "ALL" && !payment.startsWith("M_") && sort.key !== "customer";
  const visibleOrders = useServer ? serverRes.data!.items : pager.items;
  const paginationProps = useServer ? serverPager.props(serverRes.data!.meta.total) : pager.props;

  /* ---------- KPIs ---------- */
  const kpi = useMemo(() => {
    const k = { placed: 0, fulfilment: 0, transit: 0, deliveredToday: 0, partialFailed: 0 };
    for (const o of orders) {
      const s = o.orderStatus;
      if (s === "PLACED") k.placed++;
      else if (s === "CONFIRMED" || s === "PROCESSING" || s === "PACKED") k.fulfilment++;
      else if (s === "DISPATCHED" || s === "OUT_FOR_DELIVERY") k.transit++;
      else if (s === "PARTIALLY_DELIVERED" || s === "FAILED_DELIVERY") k.partialFailed++;
      if ((s === "DELIVERED" || s === "PARTIALLY_DELIVERED") && o.deliveredAt && dhakaDay(o.deliveredAt) === ORDERS_TODAY) k.deliveredToday++;
    }
    return k;
  }, [orders]);

  const revenue = rows
    .filter((o) => o.orderStatus !== "CANCELLED" && o.orderStatus !== "FAILED_DELIVERY")
    .reduce((s, o) => s + o.grandTotal, 0);

  /* ---------- selection ---------- */
  const selectedRows = rows.filter((o) => selected.has(o.id));
  const confirmable = selectedRows.filter((o) => o.orderStatus === "PLACED");
  const allSelected = rows.length > 0 && rows.every((o) => selected.has(o.id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((o) => o.id)));

  const confirmSelected = () => {
    for (const o of confirmable) advanceOrder(o.id, "CONFIRMED", "Bulk confirmed from the order list");
    notify(`${confirmable.length} ${confirmable.length === 1 ? "order" : "orders"} confirmed.`);
    setSelected(new Set());
  };

  const exportCsv = () => {
    const list = selectedRows.length ? selectedRows : rows;
    exportOrdersCsv(list);
    notify(`Exported ${list.length} ${list.length === 1 ? "order" : "orders"} to CSV.`);
  };

  const setSortKey = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "customer" || key === "number" ? "asc" : "desc" }));

  const canEdit = can("orders", "edit");
  const filtersActive = query || payment !== "ALL" || date !== "ALL" || group !== "ALL";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders"
        description="Pick a status below to see what needs doing next. Click any order to open it."
        actions={
          <>
            {can("orders", "create") && (
              <Link href="/orders/new" className={btn.primary}>
                <Plus className="size-4" aria-hidden />
                New order
              </Link>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="To confirm" value={kpi.placed} hint="New, waiting for you" icon={ShoppingCart} tone="slate" active={group === "TO_CONFIRM"} onClick={() => setGroup(group === "TO_CONFIRM" ? "ALL" : "TO_CONFIRM")} />
        <StatCard label="Packing" value={kpi.fulfilment} hint="Confirmed, picking or packed" icon={ClipboardList} tone="violet" active={group === "PROCESSING"} onClick={() => setGroup(group === "PROCESSING" ? "ALL" : "PROCESSING")} />
        <StatCard label="Out for delivery" value={kpi.transit} hint="With riders now" icon={Truck} tone="amber" active={group === "IN_TRANSIT"} onClick={() => setGroup(group === "IN_TRANSIT" ? "ALL" : "IN_TRANSIT")} />
        <StatCard label="Delivered today" value={kpi.deliveredToday} hint={kpi.partialFailed ? `${kpi.partialFailed} partial / failed in total` : "Full and partial"} icon={PackageCheck} tone="green" active={group === "DELIVERED"} onClick={() => setGroup(group === "DELIVERED" ? "ALL" : "DELIVERED")} />
      </div>

      <Card>
        <div className="space-y-3 border-b border-slate-100 p-4 sm:px-5">
          <FilterPills
            label="Order status"
            value={group}
            onChange={(g) => {
              setGroup(g);
              setSelected(new Set());
            }}
            options={STATUS_GROUPS.map((g) => ({ id: g.id, label: g.label, count: groupCounts[g.id] }))}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={query} onChange={setQuery} placeholder="Search order no., customer or phone" className="sm:flex-1" />
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <label className="sr-only" htmlFor="order-payment">
                Payment
              </label>
              <FormSelect id="order-payment" className={cn(inputClass, "sm:w-44")} value={payment} onChange={(e) => setPayment(e.target.value as PaymentFilter)}>
                <option value="ALL">All payments</option>
                <optgroup label="Payment status">
                  <option value="PENDING">Pending</option>
                  <option value="PAID_COD">Paid</option>
                  <option value="PARTIALLY_PAID">Partly paid</option>
                  <option value="DUE">Due</option>
                </optgroup>
                <optgroup label="Payment method">
                  <option value="M_COD">Cash on delivery</option>
                  <option value="M_MFS">bKash / Nagad</option>
                  <option value="M_CREDIT">Credit</option>
                </optgroup>
              </FormSelect>
              <label className="sr-only" htmlFor="order-date">
                Date
              </label>
              <FormSelect id="order-date" className={cn(inputClass, "sm:w-36")} value={date} onChange={(e) => setDate(e.target.value as DateFilter)}>
                <option value="ALL">Any date</option>
                <option value="TODAY">Today</option>
                <option value="7D">Last 7 days</option>
                <option value="MONTH">This month</option>
              </FormSelect>
            </div>
          </div>
        </div>

        {/* Bulk bar */}
        <div
          className={cn(
            "flex flex-col gap-2 border-b px-4 py-2.5 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-5",
            selectedRows.length ? "border-brand-light bg-brand-light/40" : "border-slate-100",
          )}
        >
          <div className={cn("flex items-center gap-3 text-sm", selectedRows.length ? "font-medium text-brand-primary" : "text-apptext-secondary")}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 rounded border-slate-300 text-brand-primary focus:ring-brand-blue md:hidden"
                checked={allSelected}
                onChange={toggleAll}
                disabled={!rows.length}
                aria-label="Select all orders in view"
              />
              <span className="tabular-nums">{selectedRows.length ? `${selectedRows.length} selected` : `${rows.length} ${rows.length === 1 ? "order" : "orders"}`}</span>
              <span className="hidden tabular-nums sm:inline" title="Total of orders in view, excluding cancelled and failed">
                · {formatCurrency(Math.round(revenue))}
              </span>
            </label>
            {filtersActive && (
              <button
                className="text-sm font-medium text-brand-primary hover:underline"
                onClick={() => {
                  setQuery("");
                  setPayment("ALL");
                  setDate("ALL");
                  setGroup("ALL");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <button className={btn.small} disabled={!confirmable.length} onClick={confirmSelected}>
                <CheckCheck className="size-3.5" aria-hidden />
                Confirm selected{confirmable.length ? ` (${confirmable.length})` : ""}
              </button>
            )}
            {can("orders", "export") && (
              <button className={btn.small} onClick={exportCsv} disabled={!rows.length}>
                <Download className="size-3.5" aria-hidden />
                Export CSV{selectedRows.length ? ` (${selectedRows.length})` : ""}
              </button>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title="No orders match"
            description={filtersActive ? "Try another status, date or search." : "Orders placed by customers or staff appear here."}
            action={
              can("orders", "create") ? (
                <Link href="/orders/new" className={btn.primary}>
                  <Plus className="size-4" aria-hidden />
                  New order
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="w-10 py-3 pl-5 pr-2">
                      <input
                        type="checkbox"
                        className="size-4 rounded border-slate-300 text-brand-primary focus:ring-brand-blue"
                        checked={allSelected}
                        onChange={toggleAll}
                        aria-label={`Select all ${rows.length} orders in view`}
                      />
                    </th>
                    <SortTh label="Order" k="number" sort={sort} onSort={setSortKey} />
                    <SortTh label="Customer" k="customer" sort={sort} onSort={setSortKey} />
                    <th className="hidden px-3 py-3 text-center lg:table-cell">Items</th>
                    <SortTh label="Amount" k="total" sort={sort} onSort={setSortKey} align="right" />
                    <th className="px-3 py-3">Payment</th>
                    <th className="px-3 py-3">Order status</th>
                    <th className="hidden px-3 py-3 xl:table-cell">Rider</th>
                    <SortTh label="Placed" k="created" sort={sort} onSort={setSortKey} />
                    <th className="w-8 pr-4">
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleOrders.map((o) => {
                    const isSel = selected.has(o.id);
                    const { day, time } = splitDateTime(o.createdAt);
                    return (
                      <tr
                        key={o.id}
                        className={cn(
                          "group cursor-pointer transition-colors",
                          isSel ? "bg-brand-light/40 hover:bg-brand-light/50" : "hover:bg-slate-50/80",
                        )}
                        onClick={() => router.push(`/orders/${o.id}`)}
                      >
                        <td className="relative py-3.5 pl-5 pr-2" onClick={(e) => e.stopPropagation()}>
                          {isSel && <span className="absolute inset-y-0 left-0 w-0.5 bg-brand-primary" aria-hidden />}
                          <input
                            type="checkbox"
                            className="size-4 rounded border-slate-300 text-brand-primary focus:ring-brand-blue"
                            checked={isSel}
                            onChange={() => toggle(o.id)}
                            aria-label={`Select ${o.orderNumber}`}
                          />
                        </td>
                        <td className="px-3 py-3.5">
                          <Link
                            href={`/orders/${o.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="whitespace-nowrap font-mono text-[13px] font-semibold text-apptext-primary hover:text-brand-primary hover:underline"
                          >
                            {o.orderNumber}
                          </Link>
                          {o.deliveryType && o.deliveryType !== "STANDARD" && (
                            <div className="mt-1">
                              <DeliveryTypeTag type={o.deliveryType} />
                            </div>
                          )}
                        </td>
                        <td className="max-w-[16rem] px-3 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <Initials name={o.customerName} />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-apptext-primary" title={o.customerName}>
                                {o.customerName}
                              </p>
                              <p className="truncate text-xs text-apptext-secondary">{customerTypeLabel(o.customerType)}</p>
                            </div>
                          </div>
                        </td>
                        <td className="hidden px-3 py-3.5 text-center lg:table-cell">
                          <span className="inline-flex min-w-7 items-center justify-center rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700">
                            {o.items.length}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          <Total o={o} />
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex flex-col items-start gap-1">
                            <PaymentStatusBadge status={o.paymentStatus} />
                            <span className="whitespace-nowrap text-xs text-apptext-secondary">{paymentMethodLabel(o.paymentMethod)}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <OrderStatusBadge status={o.orderStatus} />
                        </td>
                        <td className="hidden px-3 py-3.5 xl:table-cell">
                          {o.assignedRider ? (
                            <div className="flex items-center gap-2">
                              <Initials name={o.assignedRider.name} small />
                              <span className="whitespace-nowrap text-sm text-apptext-primary">{o.assignedRider.name}</span>
                            </div>
                          ) : (
                            <span className="text-xs italic text-slate-400">Not assigned</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 tabular-nums">
                          <p className="text-sm text-apptext-primary">{day}</p>
                          <p className="text-xs text-apptext-secondary">{time}</p>
                        </td>
                        <td className="pr-4 text-slate-300 transition group-hover:text-brand-primary">
                          <ChevronRight className="size-4" aria-hidden />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {visibleOrders.map((o) => (
                <li key={o.id} className={cn("flex gap-3 px-4 py-3", selected.has(o.id) && "bg-brand-light/30")}>
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 rounded border-slate-300 text-brand-primary focus:ring-brand-blue"
                    checked={selected.has(o.id)}
                    onChange={() => toggle(o.id)}
                    aria-label={`Select ${o.orderNumber}`}
                  />
                  <Link href={`/orders/${o.id}`} className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-brand-primary">{o.orderNumber}</p>
                        <p className="truncate font-medium text-apptext-primary">{o.customerName}</p>
                      </div>
                      <Total o={o} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <OrderStatusBadge status={o.orderStatus} />
                      <PaymentStatusBadge status={o.paymentStatus} />
                      <DeliveryTypeTag type={o.deliveryType} />
                    </div>
                    <p className="mt-1.5 text-xs text-apptext-secondary">
                      <span className="tabular-nums">{o.items.length}</span> {o.items.length === 1 ? "item" : "items"} ·{" "}
                      {o.assignedRider?.name ?? "No rider"} · <span className="tabular-nums">{formatDateTime(o.createdAt)}</span>
                    </p>
                  </Link>
                </li>
              ))}
            </ul>

            <Pagination {...paginationProps} />
          </>
        )}
      </Card>
    </div>
  );
}

/** "5 Nov, 11:20" → { day: "5 Nov", time: "11:20" } */
function splitDateTime(iso: string) {
  const s = formatDateTime(iso);
  const i = s.lastIndexOf(",");
  return i === -1 ? { day: s, time: "" } : { day: s.slice(0, i), time: s.slice(i + 1).trim() };
}

const AVATAR_TONES = [
  "bg-sky-100 text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-800",
  "bg-rose-100 text-rose-700",
  "bg-teal-100 text-teal-700",
  "bg-indigo-100 text-indigo-700",
];

/** Two-letter avatar with a stable colour per name, so repeat customers are easy to spot. */
function Initials({ name, small }: { name: string; small?: boolean }) {
  const words = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  const letters = ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold",
        small ? "size-6 text-[10px]" : "size-8 text-xs",
        AVATAR_TONES[h % AVATAR_TONES.length],
      )}
      aria-hidden
    >
      {letters}
    </span>
  );
}

function Total({ o }: { o: Order }) {
  return (
    <div className="text-right">
      <p className="whitespace-nowrap font-semibold tabular-nums text-apptext-primary">{formatCurrency(o.grandTotal)}</p>
      {o.originalGrandTotal !== undefined && (
        <p className="text-xs tabular-nums text-apptext-secondary line-through" title="Total before the delivery revision">
          {formatCurrency(o.originalGrandTotal)}
        </p>
      )}
    </div>
  );
}

function SortTh({
  label,
  k,
  sort,
  onSort,
  align,
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onSort: (k: SortKey) => void;
  align?: "right";
}) {
  const active = sort.key === k;
  const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      className={cn("px-3 py-3", align === "right" && "text-right")}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        onClick={() => onSort(k)}
        className={cn(
          "group/sort inline-flex items-center gap-1 uppercase tracking-wider transition hover:text-apptext-primary",
          active && "text-brand-primary",
          align === "right" && "flex-row-reverse",
        )}
      >
        {label}
        <Icon className={cn("size-3.5", !active && "opacity-40 group-hover/sort:opacity-100")} aria-hidden />
      </button>
    </th>
  );
}
