"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Calculator,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  MinusCircle,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { CreditNote, Order, OrderItem, OrderStatus, ReturnRecord } from "@/lib/types";
import { useAppStore } from "@/lib/store/AppStore";
import { ORDER_STATUS_META } from "@/lib/orders";
import { DateRange, dhakaToday, resolveRange } from "@/lib/analytics/core";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { Badge, Card, EmptyState, Modal, PageHeader, btn, inputClass } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { DateRangePicker } from "@/components/dashboard/DateRangePicker";
import { KpiCard } from "@/components/analytics/primitives";
import { ExportButton, downloadCsv } from "@/components/analytics/DataTable";
import { pct, taka, takaCompact } from "@/components/analytics/format";

type Outcome = "PROFIT" | "LOSS" | "BREAKEVEN";
type ResultFilter = "ALL" | Outcome;
type ScopeFilter = "ACTIVE_AND_DELIVERED" | "DELIVERED" | "IN_PROGRESS" | "CANCELLED" | "ALL";
type PeriodPreset = "all" | "today" | "week" | "month" | "30d" | "year" | "custom";
type ReturnFilter = "ALL" | "WITH_RETURN" | "NO_RETURN";
type SortKey =
  | "newest"
  | "oldest"
  | "profit_desc"
  | "loss_asc"
  | "margin_desc"
  | "margin_asc"
  | "sales_desc"
  | "cogs_desc";

const PAYMENT_STATUS_LABELS: Record<Order["paymentStatus"], string> = {
  PAID_COD: "Paid",
  PARTIALLY_PAID: "Partially paid",
  DUE: "Due",
  PENDING: "Pending",
};

const DELIVERY_TYPE_LABELS: Record<NonNullable<Order["deliveryType"]>, string> = {
  STANDARD: "Standard",
  EXPRESS: "Express",
  COLD_CHAIN: "Cold chain",
};

const PERIOD_TABS: { id: Exclude<PeriodPreset, "custom">; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "today", label: "Today" },
  { id: "week", label: "Weekly (7d)" },
  { id: "month", label: "Monthly" },
  { id: "30d", label: "Last 30d" },
  { id: "year", label: "Yearly" },
];

function periodToRange(period: PeriodPreset, today: string): { from: string; to: string } | null {
  if (period === "all") return null;
  if (period === "today") return resolveRange("today", undefined, today);
  if (period === "week") return resolveRange("7d", undefined, today);
  if (period === "month") return resolveRange("mtd", undefined, today);
  if (period === "30d") return resolveRange("30d", undefined, today);
  if (period === "year") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return null;
}

function prettyLabel(value: string) {
  return value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const dhakaDay = (iso: string) => new Date(Date.parse(iso) + 6 * 3600000).toISOString().slice(0, 10);

const isCancelledLike = (s: Order["orderStatus"]) =>
  s === "CANCELLED" || s === "FAILED_DELIVERY" || s === "RETURNED";
const isRealized = (s: Order["orderStatus"]) => s === "DELIVERED" || s === "PARTIALLY_DELIVERED";

interface LineBreakdown {
  item: OrderItem;
  orderedQty: number;
  effectiveQty: number;
  returnedQty: number;
  grossAmount: number;
  discountAmount: number;
  netSales: number;
  unitCost: number;
  totalCost: number;
  profit: number;
  marginPct: number;
  outcome: Outcome;
}

interface OrderProfitRow {
  order: Order;
  orderDate: string;
  realized: boolean;
  cancelled: boolean;
  lines: LineBreakdown[];
  grossSales: number;
  discount: number;
  netProductSales: number;
  deliveryCharge: number;
  rmaCreditTotal: number;
  deliveryReturnCreditTotal: number;
  revenueUsed: number;
  totalCogs: number;
  profit: number;
  marginPct: number;
  outcome: Outcome;
  returns: ReturnRecord[];
  creditNotes: CreditNote[];
}

function outcomeOf(amount: number): Outcome {
  if (amount > 0.005) return "PROFIT";
  if (amount < -0.005) return "LOSS";
  return "BREAKEVEN";
}

function computeOrderProfit(
  order: Order,
  orderReturns: ReturnRecord[],
  orderCreditNotes: CreditNote[],
  includeDelivery: boolean
): OrderProfitRow {
  const cancelled = isCancelledLike(order.orderStatus);
  const realized = isRealized(order.orderStatus);

  const lines: LineBreakdown[] = (order.items ?? []).map((item) => {
    const orderedQty = Math.max(0, item.quantity || 0);
    const returnedQty = Math.max(0, item.returnedQuantity ?? 0);
    const effectiveQty = cancelled
      ? 0
      : item.deliveredQuantity !== undefined && item.deliveredQuantity !== null
        ? Math.max(0, item.deliveredQuantity)
        : Math.max(0, orderedQty - returnedQty);

    const grossAmount = round2(item.unitPrice * effectiveQty);
    const ratio = orderedQty > 0 ? effectiveQty / orderedQty : 0;
    const netSales = round2(item.lineTotal * ratio);
    const discountAmount = round2(Math.max(0, grossAmount - netSales));
    const unitCost = Number(item.cogsCost || 0);
    const totalCost = round2(unitCost * effectiveQty);
    const profit = round2(netSales - totalCost);
    const marginPct = netSales > 0 ? (profit / netSales) * 100 : 0;

    return {
      item,
      orderedQty,
      effectiveQty,
      returnedQty,
      grossAmount,
      discountAmount,
      netSales,
      unitCost,
      totalCost,
      profit,
      marginPct,
      outcome: outcomeOf(profit),
    };
  });

  const returnById = new Map(orderReturns.map((r) => [r.id, r]));
  let rmaCreditTotal = 0;
  let deliveryReturnCreditTotal = 0;
  for (const cn of orderCreditNotes) {
    const ret = returnById.get(cn.returnId);
    if (ret?.source === "CUSTOMER_RMA") rmaCreditTotal += cn.amount;
    else deliveryReturnCreditTotal += cn.amount;
  }
  rmaCreditTotal = round2(rmaCreditTotal);
  deliveryReturnCreditTotal = round2(deliveryReturnCreditTotal);

  const grossSales = round2(lines.reduce((s, l) => s + l.grossAmount, 0));
  const discount = round2(lines.reduce((s, l) => s + l.discountAmount, 0));
  const netProductSales = round2(lines.reduce((s, l) => s + l.netSales, 0));
  const deliveryCharge = cancelled ? 0 : round2(order.deliveryCharge || 0);
  const totalCogs = round2(lines.reduce((s, l) => s + l.totalCost, 0));

  const revenueUsed = cancelled
    ? 0
    : round2(netProductSales - rmaCreditTotal + (includeDelivery ? deliveryCharge : 0));
  const profit = cancelled ? 0 : round2(revenueUsed - totalCogs);
  const marginPct = revenueUsed > 0 ? (profit / revenueUsed) * 100 : 0;

  return {
    order,
    orderDate: dhakaDay(order.createdAt),
    realized,
    cancelled,
    lines,
    grossSales,
    discount,
    netProductSales,
    deliveryCharge,
    rmaCreditTotal,
    deliveryReturnCreditTotal,
    revenueUsed,
    totalCogs,
    profit,
    marginPct,
    outcome: outcomeOf(profit),
    returns: orderReturns,
    creditNotes: orderCreditNotes,
  };
}

function signedMoney(n: number) {
  if (n > 0.005) return `+${taka(n)}`;
  if (n < -0.005) return `−${taka(Math.abs(n))}`;
  return taka(0);
}

function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  if (outcome === "PROFIT") {
    return (
      <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200">
        <TrendingUp className="size-3" aria-hidden />
        Profit
      </Badge>
    );
  }
  if (outcome === "LOSS") {
    return (
      <Badge className="bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200">
        <TrendingDown className="size-3" aria-hidden />
        Loss
      </Badge>
    );
  }
  return (
    <Badge className="bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200">
      <MinusCircle className="size-3" aria-hidden />
      Break-even
    </Badge>
  );
}

export default function OrderProfitLossPage() {
  const { orders, returns, creditNotes, can } = useAppStore();
  const canExport = can("accounts", "export");
  const today = dhakaToday();

  const [period, setPeriod] = useState<PeriodPreset>("all");
  const [range, setRange] = useState<DateRange>(() => resolveRange("mtd", undefined, today));
  const [scope, setScope] = useState<ScopeFilter>("ACTIVE_AND_DELIVERED");
  const [resultFilter, setResultFilter] = useState<ResultFilter>("ALL");
  const [orderStatusFilter, setOrderStatusFilter] = useState<"ALL" | OrderStatus>("ALL");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<"ALL" | Order["paymentStatus"]>("ALL");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>("ALL");
  const [customerTypeFilter, setCustomerTypeFilter] = useState<string>("ALL");
  const [deliveryTypeFilter, setDeliveryTypeFilter] = useState<string>("ALL");
  const [returnFilter, setReturnFilter] = useState<ReturnFilter>("ALL");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [includeDelivery, setIncludeDelivery] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const activeRange = useMemo(
    () => (period === "custom" ? { from: range.from, to: range.to } : periodToRange(period, today)),
    [period, range.from, range.to, today]
  );

  const paymentMethodOptions = useMemo(
    () => Array.from(new Set(orders.map((o) => o.paymentMethod).filter(Boolean))).sort(),
    [orders]
  );
  const customerTypeOptions = useMemo(
    () => Array.from(new Set(orders.map((o) => o.customerType).filter(Boolean))).sort(),
    [orders]
  );

  const hasActiveFilters =
    period !== "all" ||
    scope !== "ACTIVE_AND_DELIVERED" ||
    resultFilter !== "ALL" ||
    orderStatusFilter !== "ALL" ||
    paymentStatusFilter !== "ALL" ||
    paymentMethodFilter !== "ALL" ||
    customerTypeFilter !== "ALL" ||
    deliveryTypeFilter !== "ALL" ||
    returnFilter !== "ALL" ||
    search.trim() !== "" ||
    sortBy !== "newest" ||
    includeDelivery;

  const resetFilters = () => {
    setPeriod("all");
    setScope("ACTIVE_AND_DELIVERED");
    setResultFilter("ALL");
    setOrderStatusFilter("ALL");
    setPaymentStatusFilter("ALL");
    setPaymentMethodFilter("ALL");
    setCustomerTypeFilter("ALL");
    setDeliveryTypeFilter("ALL");
    setReturnFilter("ALL");
    setSearch("");
    setSortBy("newest");
    setIncludeDelivery(false);
  };

  const returnsByOrder = useMemo(() => {
    const map = new Map<string, ReturnRecord[]>();
    for (const r of returns) {
      const list = map.get(r.orderId) ?? [];
      list.push(r);
      map.set(r.orderId, list);
    }
    return map;
  }, [returns]);

  const creditsByOrder = useMemo(() => {
    const map = new Map<string, CreditNote[]>();
    for (const c of creditNotes) {
      const list = map.get(c.orderId) ?? [];
      list.push(c);
      map.set(c.orderId, list);
    }
    return map;
  }, [creditNotes]);

  const allRows = useMemo(
    () =>
      orders.map((o) =>
        computeOrderProfit(
          o,
          returnsByOrder.get(o.id) ?? [],
          creditsByOrder.get(o.id) ?? [],
          includeDelivery
        )
      ),
    [orders, returnsByOrder, creditsByOrder, includeDelivery]
  );

  const scopedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (activeRange && (row.orderDate < activeRange.from || row.orderDate > activeRange.to)) return false;
      if (scope === "ACTIVE_AND_DELIVERED" && row.cancelled) return false;
      if (scope === "DELIVERED" && !row.realized) return false;
      if (scope === "IN_PROGRESS" && (row.realized || row.cancelled)) return false;
      if (scope === "CANCELLED" && !row.cancelled) return false;
      if (orderStatusFilter !== "ALL" && row.order.orderStatus !== orderStatusFilter) return false;
      if (paymentStatusFilter !== "ALL" && row.order.paymentStatus !== paymentStatusFilter) return false;
      if (paymentMethodFilter !== "ALL" && row.order.paymentMethod !== paymentMethodFilter) return false;
      if (customerTypeFilter !== "ALL" && row.order.customerType !== customerTypeFilter) return false;
      if (deliveryTypeFilter !== "ALL" && (row.order.deliveryType ?? "STANDARD") !== deliveryTypeFilter) return false;
      const hasReturn = row.returns.length > 0 || row.creditNotes.length > 0 || row.lines.some((l) => l.returnedQty > 0);
      if (returnFilter === "WITH_RETURN" && !hasReturn) return false;
      if (returnFilter === "NO_RETURN" && hasReturn) return false;
      if (q) {
        const hay = [
          row.order.orderNumber,
          row.order.customerName,
          row.order.phone,
          ...row.order.items.map((i) => i.productName),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allRows,
    activeRange,
    scope,
    orderStatusFilter,
    paymentStatusFilter,
    paymentMethodFilter,
    customerTypeFilter,
    deliveryTypeFilter,
    returnFilter,
    search,
  ]);

  const counts = useMemo(() => {
    let profit = 0;
    let loss = 0;
    let breakeven = 0;
    for (const r of scopedRows) {
      if (r.outcome === "PROFIT") profit++;
      else if (r.outcome === "LOSS") loss++;
      else breakeven++;
    }
    return { all: scopedRows.length, profit, loss, breakeven };
  }, [scopedRows]);

  const filteredRows = useMemo(() => {
    const base = resultFilter === "ALL" ? scopedRows : scopedRows.filter((r) => r.outcome === resultFilter);
    const copy = [...base];
    copy.sort((a, b) => {
      switch (sortBy) {
        case "oldest":
          return a.order.createdAt.localeCompare(b.order.createdAt);
        case "profit_desc":
          return b.profit - a.profit;
        case "loss_asc":
          return a.profit - b.profit;
        case "margin_desc":
          return b.marginPct - a.marginPct;
        case "margin_asc":
          return a.marginPct - b.marginPct;
        case "sales_desc":
          return b.revenueUsed - a.revenueUsed;
        case "cogs_desc":
          return b.totalCogs - a.totalCogs;
        case "newest":
        default:
          return b.order.createdAt.localeCompare(a.order.createdAt);
      }
    });
    return copy;
  }, [scopedRows, resultFilter, sortBy]);

  const totals = useMemo(() => {
    let sales = 0;
    let cogs = 0;
    let profit = 0;
    let realizedProfit = 0;
    let expectedProfit = 0;
    let discount = 0;
    let delivery = 0;
    let rma = 0;
    let due = 0;
    let paid = 0;

    for (const r of filteredRows) {
      sales += r.revenueUsed;
      cogs += r.totalCogs;
      profit += r.profit;
      discount += r.discount;
      delivery += r.deliveryCharge;
      rma += r.rmaCreditTotal;
      paid += r.order.paidAmount || 0;
      due += r.cancelled ? 0 : r.order.dueAmount || 0;
      if (r.realized) realizedProfit += r.profit;
      else if (!r.cancelled) expectedProfit += r.profit;
    }

    const marginPct = sales > 0 ? (profit / sales) * 100 : 0;
    return {
      sales: round2(sales),
      cogs: round2(cogs),
      profit: round2(profit),
      realizedProfit: round2(realizedProfit),
      expectedProfit: round2(expectedProfit),
      discount: round2(discount),
      delivery: round2(delivery),
      rma: round2(rma),
      paid: round2(paid),
      due: round2(due),
      marginPct,
    };
  }, [filteredRows]);

  const pager = usePagination(filteredRows, {
    pageSize: 20,
    itemLabel: "orders",
    resetKey: [
      period,
      range.from,
      range.to,
      scope,
      resultFilter,
      orderStatusFilter,
      paymentStatusFilter,
      paymentMethodFilter,
      customerTypeFilter,
      deliveryTypeFilter,
      returnFilter,
      search,
      sortBy,
      includeDelivery,
    ],
  });

  const selectedRow = useMemo(
    () => (selectedOrderId ? allRows.find((r) => r.order.id === selectedOrderId) ?? null : null),
    [selectedOrderId, allRows]
  );

  const exportCsv = () => {
    downloadCsv(
      activeRange ? `order_profit_loss_${activeRange.from}_to_${activeRange.to}` : "order_profit_loss_all",
      [
        "Order #",
        "Date",
        "Customer",
        "Phone",
        "Status",
        "Realized",
        "Gross Sales",
        "Discount",
        "RMA Credit Notes",
        "Delivery Charge",
        "Net Sales Used",
        "Cost (COGS)",
        "Profit / Loss",
        "Margin %",
        "Result",
        "Paid",
        "Due",
      ],
      filteredRows.map((r) => [
        r.order.orderNumber,
        r.orderDate,
        r.order.customerName,
        r.order.phone,
        ORDER_STATUS_META[r.order.orderStatus]?.label ?? r.order.orderStatus,
        r.cancelled ? "Cancelled" : r.realized ? "Realized" : "Expected",
        r.grossSales,
        r.discount,
        r.rmaCreditTotal,
        r.deliveryCharge,
        r.revenueUsed,
        r.totalCogs,
        r.profit,
        Number(r.marginPct.toFixed(2)),
        r.outcome,
        r.order.paidAmount,
        r.cancelled ? 0 : r.order.dueAmount,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={
          <span className="flex items-center gap-1">
            <Link href="/accounts" className="hover:text-brand-primary hover:underline">
              Accounts
            </Link>
            <span aria-hidden>/</span>
            <Link href="/accounts/profit-loss" className="hover:text-brand-primary hover:underline">
              Profit & loss
            </Link>
            <span aria-hidden>/</span>
            <span>Per order</span>
          </span>
        }
        title="Order profit & loss"
        description="See exact sales, discount, purchase cost (COGS), returns, and net profit or loss for every single order."
        actions={
          <>
            {hasActiveFilters && (
              <button type="button" onClick={resetFilters} className={btn.ghost}>
                <RotateCcw className="size-4" aria-hidden />
                Reset filters
              </button>
            )}
            <DateRangePicker
              value={range}
              onChange={(r) => {
                setRange(r);
                if (r.preset === "today") setPeriod("today");
                else if (r.preset === "7d") setPeriod("week");
                else if (r.preset === "mtd") setPeriod("month");
                else if (r.preset === "30d") setPeriod("30d");
                else setPeriod("custom");
              }}
            />
            {canExport && <ExportButton onClick={exportCsv} disabled={filteredRows.length === 0} label="Export CSV" />}
          </>
        }
      />

      {/* Quick time-period tabs: All / Today / Weekly / Monthly / 30d / Yearly */}
      <Card className="p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 pr-1 text-xs font-semibold text-apptext-secondary">
            <CalendarDays className="size-4 text-brand-primary" aria-hidden />
            Period:
          </span>
          {PERIOD_TABS.map((tab) => {
            const active = period === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPeriod(tab.id);
                  const next = periodToRange(tab.id, today);
                  if (next) {
                    const preset =
                      tab.id === "today"
                        ? "today"
                        : tab.id === "week"
                          ? "7d"
                          : tab.id === "month"
                            ? "mtd"
                            : tab.id === "30d"
                              ? "30d"
                              : "custom";
                    setRange({ preset, from: next.from, to: next.to });
                  }
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition",
                  active
                    ? "bg-brand-primary text-white shadow-sm"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                )}
              >
                {tab.label}
              </button>
            );
          })}
          {period === "custom" && (
            <span className="rounded-lg bg-brand-light px-3 py-1.5 text-xs font-medium text-brand-primary">
              Custom: {range.from} → {range.to}
            </span>
          )}
          <span className="ml-auto text-xs tabular-nums text-apptext-secondary">
            {activeRange
              ? activeRange.from === activeRange.to
                ? activeRange.from
                : `${activeRange.from} → ${activeRange.to}`
              : "Showing all dates"}
          </span>
        </div>
      </Card>

      {/* KPI summary */}
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label={includeDelivery ? "Net sales (incl. delivery)" : "Net product sales"}
          icon={ShoppingBag}
          value={takaCompact(totals.sales)}
          hint={`${filteredRows.length} order(s)${totals.discount > 0 ? ` · ${takaCompact(totals.discount)} disc.` : ""}`}
        />
        <KpiCard
          label="Total cost (COGS)"
          icon={Calculator}
          value={takaCompact(totals.cogs)}
          hint={
            totals.rma > 0
              ? `RMA credits: ${takaCompact(totals.rma)}`
              : totals.delivery > 0
                ? `Delivery fees: ${takaCompact(totals.delivery)}`
                : "Actual order / FEFO batch cost"
          }
        />
        <KpiCard
          label="Total profit / loss"
          icon={totals.profit < 0 ? TrendingDown : TrendingUp}
          value={
            <span className={totals.profit < 0 ? "text-rose-700" : totals.profit > 0 ? "text-emerald-700" : undefined}>
              {signedMoney(totals.profit)}
            </span>
          }
          hint={`${pct(totals.marginPct)} margin · Realized ${signedMoney(totals.realizedProfit)}`}
        />
        <KpiCard
          label="Profit vs Loss orders"
          icon={Wallet}
          value={
            <span className="flex items-baseline gap-2">
              <span className="text-emerald-700">{counts.profit}</span>
              <span className="text-sm font-normal text-slate-300">/</span>
              <span className="text-rose-700">{counts.loss}</span>
            </span>
          }
          hint={`${counts.profit} profit · ${counts.loss} loss · ${counts.breakeven} even`}
        />
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "ALL", label: "All orders", count: counts.all },
                { id: "PROFIT", label: "Profit", count: counts.profit },
                { id: "LOSS", label: "Loss", count: counts.loss },
                { id: "BREAKEVEN", label: "Break-even", count: counts.breakeven },
              ] as { id: ResultFilter; label: string; count: number }[]
            ).map((pill) => {
              const active = resultFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setResultFilter(pill.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition",
                    active
                      ? pill.id === "LOSS"
                        ? "bg-rose-600 text-white"
                        : pill.id === "PROFIT"
                          ? "bg-emerald-600 text-white"
                          : "bg-brand-primary text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  )}
                >
                  {pill.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                      active ? "bg-white/20 text-white" : "bg-white text-slate-600"
                    )}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}

            <label className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-apptext-secondary hover:bg-slate-100">
              <input
                type="checkbox"
                checked={includeDelivery}
                onChange={(e) => setIncludeDelivery(e.target.checked)}
                className="size-3.5 rounded border-slate-300 text-brand-primary focus:ring-brand-blue"
              />
              Include delivery charge
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_200px_200px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order #, customer, phone, or medicine…"
                className={cn(inputClass, "pl-9 pr-8")}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <FormSelect value={scope} onChange={(e) => setScope(e.target.value as ScopeFilter)} className={inputClass} aria-label="Order status scope">
              <option value="ACTIVE_AND_DELIVERED">Scope: Active & Delivered</option>
              <option value="DELIVERED">Scope: Delivered (realized)</option>
              <option value="IN_PROGRESS">Scope: In progress (expected)</option>
              <option value="CANCELLED">Scope: Cancelled / Failed / Returned</option>
              <option value="ALL">Scope: Every order</option>
            </FormSelect>

            <FormSelect value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} className={inputClass} aria-label="Sort orders">
              <option value="newest">Sort: Newest first</option>
              <option value="oldest">Sort: Oldest first</option>
              <option value="profit_desc">Sort: Highest profit</option>
              <option value="loss_asc">Sort: Biggest loss</option>
              <option value="margin_desc">Sort: Highest margin %</option>
              <option value="margin_asc">Sort: Lowest margin %</option>
              <option value="sales_desc">Sort: Highest sales</option>
              <option value="cogs_desc">Sort: Highest cost (COGS)</option>
            </FormSelect>
          </div>

          {/* All-type filters */}
          <div className="grid gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            <FormSelect
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value as "ALL" | OrderStatus)}
              className={inputClass}
              aria-label="Filter by order status"
            >
              <option value="ALL">All order statuses</option>
              {(Object.keys(ORDER_STATUS_META) as OrderStatus[]).map((st) => (
                <option key={st} value={st}>
                  {ORDER_STATUS_META[st].label}
                </option>
              ))}
            </FormSelect>

            <FormSelect
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value as "ALL" | Order["paymentStatus"])}
              className={inputClass}
              aria-label="Filter by payment status"
            >
              <option value="ALL">All payment statuses</option>
              {(Object.keys(PAYMENT_STATUS_LABELS) as Order["paymentStatus"][]).map((ps) => (
                <option key={ps} value={ps}>
                  {PAYMENT_STATUS_LABELS[ps]}
                </option>
              ))}
            </FormSelect>

            <FormSelect
              value={paymentMethodFilter}
              onChange={(e) => setPaymentMethodFilter(e.target.value)}
              className={inputClass}
              aria-label="Filter by payment method"
            >
              <option value="ALL">All payment methods</option>
              {paymentMethodOptions.map((m) => (
                <option key={m} value={m}>
                  {prettyLabel(m)}
                </option>
              ))}
            </FormSelect>

            <FormSelect
              value={customerTypeFilter}
              onChange={(e) => setCustomerTypeFilter(e.target.value)}
              className={inputClass}
              aria-label="Filter by customer type"
            >
              <option value="ALL">All customer types</option>
              {customerTypeOptions.map((t) => (
                <option key={t} value={t}>
                  {prettyLabel(t)}
                </option>
              ))}
            </FormSelect>

            <div className="grid grid-cols-2 gap-2.5 sm:col-span-2 md:col-span-1 lg:col-span-1">
              <FormSelect
                value={deliveryTypeFilter}
                onChange={(e) => setDeliveryTypeFilter(e.target.value)}
                className={inputClass}
                aria-label="Filter by delivery type"
              >
                <option value="ALL">All delivery</option>
                {(Object.keys(DELIVERY_TYPE_LABELS) as NonNullable<Order["deliveryType"]>[]).map((dt) => (
                  <option key={dt} value={dt}>
                    {DELIVERY_TYPE_LABELS[dt]}
                  </option>
                ))}
              </FormSelect>

              <FormSelect
                value={returnFilter}
                onChange={(e) => setReturnFilter(e.target.value as ReturnFilter)}
                className={inputClass}
                aria-label="Filter by returns"
              >
                <option value="ALL">All returns</option>
                <option value="WITH_RETURN">Has return</option>
                <option value="NO_RETURN">No return</option>
              </FormSelect>
            </div>
          </div>
        </div>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Calculator}
              title="No orders match these filters"
              description="Try enabling All dates, switching the order scope, or clearing the search."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b border-slate-100 bg-surface text-xs uppercase tracking-wide text-apptext-secondary">
                  <tr>
                    <th className="px-4 py-3 font-medium">Order</th>
                    <th className="px-3 py-3 font-medium">Customer</th>
                    <th className="px-3 py-3 font-medium">Status</th>
                    <th className="px-3 py-3 text-right font-medium">Net sales</th>
                    <th className="px-3 py-3 text-right font-medium">Cost (COGS)</th>
                    <th className="px-3 py-3 text-right font-medium">Profit / Loss</th>
                    <th className="px-3 py-3 text-right font-medium">Margin</th>
                    <th className="px-3 py-3 text-right font-medium">Paid / Due</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pager.items.map((r) => {
                    const meta = ORDER_STATUS_META[r.order.orderStatus];
                    return (
                      <tr
                        key={r.order.id}
                        onClick={() => setSelectedOrderId(r.order.id)}
                        className="cursor-pointer transition hover:bg-slate-50/80"
                      >
                        <td className="px-4 py-3 align-middle">
                          <Link
                            href={`/orders/${r.order.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-brand-primary hover:underline"
                          >
                            {r.order.orderNumber}
                            <ArrowUpRight className="size-3" aria-hidden />
                          </Link>
                          <p className="mt-0.5 text-xs text-apptext-secondary">{formatDate(r.order.createdAt)}</p>
                        </td>

                        <td className="px-3 py-3 align-middle">
                          <p className="font-medium text-apptext-primary">{r.order.customerName || "—"}</p>
                          <p className="text-xs text-apptext-secondary">
                            {r.order.items.length} item(s){r.order.phone ? ` · ${r.order.phone}` : ""}
                          </p>
                        </td>

                        <td className="px-3 py-3 align-middle">
                          <div className="flex flex-col items-start gap-1">
                            <Badge className={meta.badge}>{meta.label}</Badge>
                            {r.cancelled ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                <XCircle className="size-3" aria-hidden />
                                Excluded from P&L
                              </span>
                            ) : r.realized ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                                <CheckCircle2 className="size-3" aria-hidden />
                                Realized
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                                <Clock className="size-3" aria-hidden />
                                Expected
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-3 text-right align-middle tabular-nums">
                          <p className="font-medium text-apptext-primary">{taka(r.revenueUsed)}</p>
                          {(r.discount > 0 || r.rmaCreditTotal > 0 || (includeDelivery && r.deliveryCharge > 0)) && (
                            <p className="text-[11px] text-apptext-secondary">
                              {r.discount > 0 ? `Disc −${taka(r.discount)}` : ""}
                              {r.rmaCreditTotal > 0 ? `${r.discount > 0 ? " · " : ""}RMA −${taka(r.rmaCreditTotal)}` : ""}
                              {includeDelivery && r.deliveryCharge > 0
                                ? `${r.discount > 0 || r.rmaCreditTotal > 0 ? " · " : ""}Del +${taka(r.deliveryCharge)}`
                                : ""}
                            </p>
                          )}
                        </td>

                        <td className="px-3 py-3 text-right align-middle tabular-nums text-apptext-secondary">
                          {taka(r.totalCogs)}
                        </td>

                        <td className="px-3 py-3 text-right align-middle tabular-nums">
                          <p
                            className={cn(
                              "font-semibold",
                              r.outcome === "PROFIT"
                                ? "text-emerald-700"
                                : r.outcome === "LOSS"
                                  ? "text-rose-700"
                                  : "text-slate-600"
                            )}
                          >
                            {signedMoney(r.profit)}
                          </p>
                          <div className="mt-0.5 flex justify-end">
                            <OutcomeBadge outcome={r.outcome} />
                          </div>
                        </td>

                        <td className="px-3 py-3 text-right align-middle tabular-nums">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold",
                              r.outcome === "PROFIT"
                                ? "bg-emerald-50 text-emerald-700"
                                : r.outcome === "LOSS"
                                  ? "bg-rose-50 text-rose-700"
                                  : "bg-slate-100 text-slate-600"
                            )}
                          >
                            {pct(r.marginPct)}
                          </span>
                        </td>

                        <td className="px-3 py-3 text-right align-middle tabular-nums">
                          <p className="text-xs font-medium text-emerald-700">Paid {taka(r.order.paidAmount)}</p>
                          {!r.cancelled && r.order.dueAmount > 0 ? (
                            <p className="text-xs font-medium text-amber-700">Due {taka(r.order.dueAmount)}</p>
                          ) : (
                            <p className="text-[11px] text-apptext-secondary">
                              {r.cancelled ? "—" : "Settled"}
                            </p>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right align-middle">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedOrderId(r.order.id);
                            }}
                            className={btn.small}
                          >
                            <Eye className="size-3.5" aria-hidden />
                            Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t-2 border-slate-200 bg-surface text-xs font-semibold text-apptext-primary">
                  <tr>
                    <td colSpan={3} className="px-4 py-3">
                      Total ({filteredRows.length} orders)
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{taka(totals.sales)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-apptext-secondary">{taka(totals.cogs)}</td>
                    <td
                      className={cn(
                        "px-3 py-3 text-right tabular-nums",
                        totals.profit < 0 ? "text-rose-700" : totals.profit > 0 ? "text-emerald-700" : undefined
                      )}
                    >
                      {signedMoney(totals.profit)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{pct(totals.marginPct)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <span className="text-emerald-700">{taka(totals.paid)}</span>
                      {totals.due > 0 && <span className="block text-amber-700">Due {taka(totals.due)}</span>}
                    </td>
                    <td className="px-4 py-3" />
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="border-t border-slate-100 px-4 py-3">
              <Pagination {...pager.props} />
            </div>
          </>
        )}
      </Card>

      <p className="text-xs text-apptext-secondary">
        Profit/loss is calculated from each order line&apos;s net selling price (after discount) minus actual order / FEFO batch purchase cost (COGS).
        Delivered-return quantities are excluded automatically so credit notes are never double-counted; post-delivery customer RMA credit notes are deducted separately.
      </p>

      {selectedRow && (
        <OrderProfitDetailModal
          row={selectedRow}
          includeDelivery={includeDelivery}
          onClose={() => setSelectedOrderId(null)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Per-order Profit / Loss Details Modal                               */
/* ------------------------------------------------------------------ */

function OrderProfitDetailModal({
  row,
  includeDelivery,
  onClose,
}: {
  row: OrderProfitRow;
  includeDelivery: boolean;
  onClose: () => void;
}) {
  const { order } = row;
  const statusMeta = ORDER_STATUS_META[order.orderStatus];

  return (
    <Modal
      title={`Order P&L · ${order.orderNumber}`}
      subtitle={`${order.customerName} · ${formatDate(order.createdAt)}`}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={() => window.print()} className={btn.secondary}>
            <Printer className="size-4" aria-hidden />
            Print
          </button>
          <Link href={`/orders/${order.id}`} className={btn.secondary}>
            <ExternalLink className="size-4" aria-hidden />
            Open full order
          </Link>
          <button type="button" onClick={onClose} className={btn.primary}>
            Close
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Status strip */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={statusMeta.badge}>{statusMeta.label}</Badge>
          <OutcomeBadge outcome={row.outcome} />
          <Badge
            className={
              row.cancelled
                ? "bg-slate-100 text-slate-600"
                : row.realized
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
            }
          >
            {row.cancelled ? "Cancelled / Failed — ৳0 P&L" : row.realized ? "Realized (Delivered)" : "Expected (In progress)"}
          </Badge>
          {order.paymentMethod && (
            <Badge className="bg-slate-100 text-slate-700">{order.paymentMethod.replace(/_/g, " ")}</Badge>
          )}
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80">
            <p className="text-xs font-medium text-apptext-secondary">
              {includeDelivery ? "Net sales (incl. delivery)" : "Net product sales"}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-apptext-primary">{taka(row.revenueUsed)}</p>
            <p className="text-[11px] text-apptext-secondary">
              Gross {taka(row.grossSales)}
              {row.discount > 0 ? ` · Disc −${taka(row.discount)}` : ""}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80">
            <p className="text-xs font-medium text-apptext-secondary">Total cost (COGS)</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-apptext-primary">{taka(row.totalCogs)}</p>
            <p className="text-[11px] text-apptext-secondary">Weighted batch / buy cost</p>
          </div>
          <div
            className={cn(
              "rounded-xl p-3 ring-1",
              row.outcome === "PROFIT"
                ? "bg-emerald-50 ring-emerald-200"
                : row.outcome === "LOSS"
                  ? "bg-rose-50 ring-rose-200"
                  : "bg-slate-50 ring-slate-200"
            )}
          >
            <p
              className={cn(
                "text-xs font-medium",
                row.outcome === "PROFIT"
                  ? "text-emerald-700"
                  : row.outcome === "LOSS"
                    ? "text-rose-700"
                    : "text-apptext-secondary"
              )}
            >
              Net {row.outcome === "LOSS" ? "loss" : "profit"}
            </p>
            <p
              className={cn(
                "mt-1 text-lg font-bold tabular-nums",
                row.outcome === "PROFIT"
                  ? "text-emerald-800"
                  : row.outcome === "LOSS"
                    ? "text-rose-800"
                    : "text-apptext-primary"
              )}
            >
              {signedMoney(row.profit)}
            </p>
            <p className="text-[11px] text-apptext-secondary">Margin {pct(row.marginPct)}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80">
            <p className="text-xs font-medium text-apptext-secondary">Payment status</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-emerald-700">{taka(order.paidAmount)}</p>
            <p className="text-[11px] text-apptext-secondary">
              {row.cancelled
                ? "Order cancelled"
                : order.dueAmount > 0
                  ? `Due ${taka(order.dueAmount)}`
                  : "Fully paid"}
            </p>
          </div>
        </div>

        {/* Formula breakdown */}
        <div className="rounded-xl border border-slate-200 p-4 text-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Calculation breakdown</p>
          <div className="grid gap-1.5 sm:grid-cols-2 sm:gap-x-8">
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Gross item sales</span>
              <span className="font-medium tabular-nums">{taka(row.grossSales)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Discount given</span>
              <span className="tabular-nums text-rose-600">−{taka(row.discount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Delivery charge {includeDelivery ? "(included)" : "(excluded)"}</span>
              <span className="tabular-nums text-apptext-secondary">{formatCurrency(row.deliveryCharge)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-apptext-secondary">Post-delivery RMA credits</span>
              <span className="tabular-nums text-rose-600">−{taka(row.rmaCreditTotal)}</span>
            </div>
            {row.deliveryReturnCreditTotal > 0 && (
              <div className="flex justify-between sm:col-span-2">
                <span className="text-xs text-apptext-secondary">
                  Delivery return credits ({taka(row.deliveryReturnCreditTotal)})
                </span>
                <span className="text-xs text-slate-500">Already deducted via delivered qty</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-100 pt-1.5 font-medium">
              <span>Net sales used</span>
              <span className="tabular-nums">{taka(row.revenueUsed)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-1.5 font-medium">
              <span>Less: Cost of goods (COGS)</span>
              <span className="tabular-nums">−{taka(row.totalCogs)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold sm:col-span-2">
              <span>Net {row.outcome === "LOSS" ? "Loss" : "Profit"}</span>
              <span
                className={cn(
                  "tabular-nums",
                  row.outcome === "PROFIT"
                    ? "text-emerald-700"
                    : row.outcome === "LOSS"
                      ? "text-rose-700"
                      : "text-apptext-primary"
                )}
              >
                {signedMoney(row.profit)} ({pct(row.marginPct)})
              </span>
            </div>
          </div>
        </div>

        {/* Item-by-item breakdown */}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-apptext-primary">Item-by-item profit & loss</h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="border-b border-slate-100 bg-surface uppercase tracking-wide text-apptext-secondary">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Medicine</th>
                  <th className="px-2 py-2.5 text-center font-medium">Qty</th>
                  <th className="px-2 py-2.5 text-right font-medium">Buy / unit</th>
                  <th className="px-2 py-2.5 text-right font-medium">Total cost</th>
                  <th className="px-2 py-2.5 text-right font-medium">Sell / unit</th>
                  <th className="px-2 py-2.5 text-right font-medium">Disc</th>
                  <th className="px-2 py-2.5 text-right font-medium">Net sale</th>
                  <th className="px-2 py-2.5 text-right font-medium">Profit / Loss</th>
                  <th className="px-3 py-2.5 text-right font-medium">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {row.lines.map((l) => (
                  <tr key={l.item.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-apptext-primary">{l.item.productName}</p>
                      <p className="text-[11px] text-apptext-secondary">
                        {l.item.packSizeName}
                        {l.item.unitsPerPack && l.item.unitsPerPack > 1 && l.item.baseUnit
                          ? ` (${l.item.unitsPerPack} ${l.item.baseUnit})`
                          : ""}
                      </p>
                    </td>
                    <td className="px-2 py-2.5 text-center tabular-nums">
                      <span className="font-medium text-apptext-primary">{l.effectiveQty}</span>
                      {(l.returnedQty > 0 || l.effectiveQty !== l.orderedQty) && (
                        <span className="block text-[10px] text-rose-600">
                          ord {l.orderedQty}
                          {l.returnedQty > 0 ? ` · ret ${l.returnedQty}` : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-apptext-secondary">{taka(l.unitCost)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-apptext-secondary">{taka(l.totalCost)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{taka(l.item.unitPrice)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-apptext-secondary">
                      {l.item.discountPct > 0 ? `${l.item.discountPct}%` : "—"}
                    </td>
                    <td className="px-2 py-2.5 text-right font-medium tabular-nums text-apptext-primary">{taka(l.netSales)}</td>
                    <td
                      className={cn(
                        "px-2 py-2.5 text-right font-semibold tabular-nums",
                        l.outcome === "PROFIT"
                          ? "text-emerald-700"
                          : l.outcome === "LOSS"
                            ? "text-rose-700"
                            : "text-slate-600"
                      )}
                    >
                      {signedMoney(l.profit)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
                          l.outcome === "PROFIT"
                            ? "bg-emerald-50 text-emerald-700"
                            : l.outcome === "LOSS"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {pct(l.marginPct)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Returns & credit notes if any */}
        {(row.returns.length > 0 || row.creditNotes.length > 0) && (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <RotateCcw className="size-3.5" aria-hidden />
              Returns & credit notes on this order
            </p>
            <div className="space-y-1.5 text-xs">
              {row.returns.map((ret) => (
                <div key={ret.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-amber-200/70">
                  <div>
                    <Link href={`/returns/${ret.id}`} className="font-mono font-semibold text-brand-primary hover:underline">
                      {ret.returnNumber}
                    </Link>
                    <span className="ml-2 text-apptext-secondary">{ret.source.replace(/_/g, " ")}</span>
                    <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {ret.status}
                    </span>
                  </div>
                  <span className="font-semibold tabular-nums text-rose-700">{taka(ret.totalValue)}</span>
                </div>
              ))}
              {row.creditNotes.map((cn) => (
                <div key={cn.id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-amber-200/70">
                  <div>
                    <span className="font-mono font-semibold text-apptext-primary">{cn.creditNoteNumber}</span>
                    <span className="ml-2 text-apptext-secondary">{cn.reason}</span>
                    <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {cn.status}
                    </span>
                  </div>
                  <span className="font-semibold tabular-nums text-rose-700">−{taka(cn.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
