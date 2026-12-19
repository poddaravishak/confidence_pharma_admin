"use client";

import { FormSelect } from "@/components/ui/select";
import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ChevronRight, Download, ExternalLink, FileText, History, Home, PackagePlus, Truck, Wallet } from "lucide-react";
import type { InventoryItem, PurchaseOrder, PurchaseOrderStatus, StockBatch } from "@/lib/types";
import {
  PAYMENT_METHOD_META,
  PO_STATUS_META,
  PoTotals,
  lineAmount,
  lineOrderedBase,
  linePendingBase,
  lineReceivedValue,
  poPayments,
  poStatusLabel,
  poTotals,
} from "@/lib/purchases";
import { formatBase, formatDateTime, formatDay } from "@/lib/inventory";
import { qtyText } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Card, EmptyState, FilterPills, PageHeader, SearchInput, StatCard, btn, inputClass } from "@/components/ui";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { PaymentBadge, PoStatusBadge, ReceivedBar } from "@/components/purchases/shared";
import { downloadCsv } from "@/components/analytics/DataTable";

/**
 * Purchase history: every way stock came in, in one list.
 *  - Purchase orders (manual, reorder, direct "receive without PO") from suppliers
 *  - In-house opening stock entered when a product was created (no supplier)
 */

type Kind = "ALL" | "SUPPLIER" | "INHOUSE";
type StatusFilter = "ALL" | PurchaseOrderStatus;

type Entry =
  | { kind: "PO"; key: string; date: string; po: PurchaseOrder; t: PoTotals; value: number }
  | { kind: "OPENING"; key: string; date: string; batch: StockBatch; item?: InventoryItem; by?: string; recordedAt?: string; value: number };

const IN_HOUSE = "__inhouse__";
const round2 = (n: number) => Math.round(n * 100) / 100;

export default function PurchaseHistoryPage() {
  return (
    <Suspense>
      <PurchaseHistoryView />
    </Suspense>
  );
}

function PurchaseHistoryView() {
  const params = useSearchParams();
  const { supplierById, itemById, suppliers, batches, movements, warehouseById } = useInventory();
  const { purchaseOrders, payments } = usePurchases();

  const [kind, setKind] = useState<Kind>((params.get("kind") as Kind) ?? "ALL");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [supplier, setSupplier] = useState(params.get("supplier") ?? "ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  /* ---------- build the unified list ---------- */
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = purchaseOrders.map((po) => {
      const t = poTotals(po, payments);
      // Received goods are the real purchase; before delivery show the ordered value.
      const value = t.billed > 0 ? t.billed : t.ordered;
      return { kind: "PO", key: po.id, date: po.orderDate, po, t, value };
    });
    const openingMoves = movements.filter((m) => m.type === "OPENING_STOCK");
    for (const b of batches) {
      const mv = openingMoves.find((m) => m.batchId === b.id);
      if (b.purchaseRef !== "OPENING" && !mv) continue;
      list.push({
        kind: "OPENING",
        key: `open-${b.id}`,
        date: b.receivedDate,
        batch: b,
        item: itemById[b.itemId],
        by: mv?.performedBy,
        recordedAt: mv?.date,
        value: round2(b.initialQuantity * b.unitCost),
      });
    }
    return list;
  }, [purchaseOrders, payments, batches, movements, itemById]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => {
        if (kind === "SUPPLIER" && e.kind !== "PO") return false;
        if (kind === "INHOUSE" && e.kind !== "OPENING") return false;
        if (status !== "ALL" && (e.kind !== "PO" || e.po.status !== status)) return false;
        if (supplier === IN_HOUSE && e.kind !== "OPENING") return false;
        if (supplier !== "ALL" && supplier !== IN_HOUSE && (e.kind !== "PO" || e.po.supplierId !== supplier)) return false;
        if (from && e.date.slice(0, 10) < from) return false;
        if (to && e.date.slice(0, 10) > to) return false;
        if (!q) return true;
        const fields =
          e.kind === "PO"
            ? [
                e.po.id,
                e.po.supplierRef ?? "",
                e.po.note ?? "",
                supplierById[e.po.supplierId]?.name ?? "",
                ...e.po.receipts.flatMap((r) => [r.id, r.invoiceNo, ...r.lines.map((l) => l.batchNumber)]),
                ...e.po.lines.map((l) => itemById[l.itemId]?.name ?? ""),
                ...e.po.lines.map((l) => itemById[l.itemId]?.sku ?? ""),
              ]
            : ["opening stock", "in-house", e.batch.batchNumber, e.item?.name ?? "", e.item?.sku ?? ""];
        return fields.some((f) => f.toLowerCase().includes(q));
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
  }, [entries, kind, status, supplier, from, to, query, supplierById, itemById]);

  /* ---------- totals for what is shown ---------- */
  const kpi = useMemo(() => {
    let supplierValue = 0;
    let openingValue = 0;
    let paid = 0;
    let due = 0;
    let poCount = 0;
    let openingCount = 0;
    for (const e of visible) {
      if (e.kind === "PO") {
        poCount++;
        if (e.po.status !== "CANCELLED" && e.po.status !== "DRAFT") supplierValue += e.t.billed;
        paid += e.t.paid;
        due += e.t.due;
      } else {
        openingCount++;
        openingValue += e.value;
      }
    }
    return { supplierValue, openingValue, paid, due, poCount, openingCount };
  }, [visible]);

  const counts = useMemo(
    () => ({
      ALL: entries.length,
      SUPPLIER: entries.filter((e) => e.kind === "PO").length,
      INHOUSE: entries.filter((e) => e.kind === "OPENING").length,
    }),
    [entries]
  );

  const pager = usePagination(visible, { itemLabel: "entries", resetKey: [kind, status, supplier, from, to, query] });
  const allOpen = pager.items.length > 0 && pager.items.every((e) => open[e.key]);
  const toggleAll = () => setOpen((o) => ({ ...o, ...Object.fromEntries(pager.items.map((e) => [e.key, !allOpen])) }));

  const exportCsv = () => {
    const rows: (string | number)[][] = [];
    for (const e of visible) {
      if (e.kind === "PO") {
        const sup = supplierById[e.po.supplierId]?.name ?? e.po.supplierId;
        for (const l of e.po.lines) {
          const item = itemById[l.itemId];
          rows.push([
            e.po.orderDate,
            e.po.id,
            "Supplier purchase",
            sup,
            warehouseById[e.po.warehouseId]?.name ?? e.po.warehouseId,
            poStatusLabel(e.po),
            item?.name ?? l.itemId,
            item?.sku ?? "",
            `${l.quantity} ${l.unitName}`,
            item ? formatBase(l.receivedBase, item) : String(l.receivedBase),
            l.rate,
            lineAmount(l),
            lineReceivedValue(l),
            e.po.receipts.map((r) => r.invoiceNo).join(" | "),
            e.po.receipts.flatMap((r) => r.lines.filter((x) => x.lineId === l.id).map((x) => x.batchNumber)).join(" | "),
          ]);
        }
      } else {
        const item = e.item;
        rows.push([
          e.date,
          `OPEN-${item?.sku ?? e.batch.itemId}`,
          "In-house opening stock",
          "In-house",
          warehouseById[e.batch.warehouseId]?.name ?? e.batch.warehouseId,
          "Received",
          item?.name ?? e.batch.itemId,
          item?.sku ?? "",
          item ? formatBase(e.batch.initialQuantity, item) : String(e.batch.initialQuantity),
          item ? formatBase(e.batch.initialQuantity, item) : String(e.batch.initialQuantity),
          e.batch.unitCost,
          e.value,
          e.value,
          "",
          e.batch.batchNumber,
        ]);
      }
    }
    downloadCsv(
      `purchase-history-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Date", "Reference", "Type", "Supplier", "Warehouse", "Status", "Product", "SKU", "Ordered", "Received", "Rate / unit cost", "Order amount", "Received value", "Invoices", "Batches"],
      rows
    );
  };

  const clearFilters = () => {
    setKind("ALL");
    setStatus("ALL");
    setSupplier("ALL");
    setFrom("");
    setTo("");
    setQuery("");
  };
  const filtered = kind !== "ALL" || status !== "ALL" || supplier !== "ALL" || !!from || !!to || !!query.trim();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase history"
        description="Every purchase from suppliers and every in-house opening stock entry, with items, quantities, costs, receipts and payments."
        actions={
          <>
            <button className={btn.secondary} onClick={exportCsv} disabled={visible.length === 0}>
              <Download className="size-4" aria-hidden />
              Export CSV
            </button>
            <Link href="/purchases" className={btn.secondary}>
              <FileText className="size-4" aria-hidden />
              Purchase orders
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label="Bought from suppliers"
          value={formatCurrency(kpi.supplierValue)}
          hint={`${kpi.poCount} ${kpi.poCount === 1 ? "order" : "orders"} · value received`}
          icon={Truck}
          tone="blue"
          active={kind === "SUPPLIER"}
          onClick={() => setKind(kind === "SUPPLIER" ? "ALL" : "SUPPLIER")}
        />
        <StatCard
          label="In-house opening stock"
          value={formatCurrency(kpi.openingValue)}
          hint={`${kpi.openingCount} ${kpi.openingCount === 1 ? "entry" : "entries"} · no supplier`}
          icon={Home}
          tone="slate"
          active={kind === "INHOUSE"}
          onClick={() => setKind(kind === "INHOUSE" ? "ALL" : "INHOUSE")}
        />
        <StatCard label="Paid to suppliers" value={formatCurrency(kpi.paid)} hint="Against the orders shown" icon={Wallet} tone="slate" />
        <StatCard label="Still due" value={formatCurrency(kpi.due)} hint="Received but not paid" icon={Wallet} tone={kpi.due > 0 ? "amber" : "slate"} />
      </div>

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
          <FilterPills
            label="Purchase type"
            value={kind}
            onChange={setKind}
            options={[
              { id: "ALL", label: "All", count: counts.ALL },
              { id: "SUPPLIER", label: "From suppliers", count: counts.SUPPLIER },
              { id: "INHOUSE", label: "In-house stock", count: counts.INHOUSE },
            ]}
          />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_13rem_11rem_9.5rem_9.5rem]">
            <SearchInput value={query} onChange={setQuery} placeholder="Search PO, invoice, batch, product or supplier" />
            <FormSelect aria-label="Supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} className={inputClass}>
              <option value="ALL">All suppliers</option>
              <option value={IN_HOUSE}>In-house (no supplier)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </FormSelect>
            <FormSelect aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={inputClass}>
              <option value="ALL">Any status</option>
              {(Object.keys(PO_STATUS_META) as PurchaseOrderStatus[]).map((s) => (
                <option key={s} value={s}>
                  {PO_STATUS_META[s].label}
                </option>
              ))}
            </FormSelect>
            <input type="date" aria-label="From date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={cn(inputClass, "tabular-nums")} />
            <input type="date" aria-label="To date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={cn(inputClass, "tabular-nums")} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-apptext-secondary">
            <span>
              {visible.length} {visible.length === 1 ? "entry" : "entries"}
              {filtered && (
                <button className="ml-2 font-medium text-brand-primary hover:underline" onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </span>
            {pager.items.length > 0 && (
              <button className="font-medium text-brand-primary hover:underline" onClick={toggleAll}>
                {allOpen ? "Collapse all" : "Expand all"}
              </button>
            )}
          </div>
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={History}
            title={entries.length === 0 ? "No purchases yet" : "Nothing matches"}
            description={
              entries.length === 0
                ? "Purchase orders and in-house opening stock will be listed here."
                : "Try another filter or search."
            }
            action={
              filtered ? (
                <button className={btn.ghost} onClick={clearFilters}>
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {pager.items.map((e) => (
              <li key={e.key}>
                {e.kind === "PO" ? (
                  <PoEntry e={e} open={!!open[e.key]} onToggle={() => setOpen((o) => ({ ...o, [e.key]: !o[e.key] }))} />
                ) : (
                  <OpeningEntry e={e} open={!!open[e.key]} onToggle={() => setOpen((o) => ({ ...o, [e.key]: !o[e.key] }))} />
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination {...pager.props} />
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rows                                                                */
/* ------------------------------------------------------------------ */

function RowHeader({
  open,
  onToggle,
  date,
  reference,
  who,
  whoSub,
  items,
  value,
  valueSub,
  badges,
}: {
  open: boolean;
  onToggle: () => void;
  date: string;
  reference: React.ReactNode;
  who: React.ReactNode;
  whoSub?: React.ReactNode;
  items: string;
  value: number;
  valueSub?: string;
  badges: React.ReactNode;
}) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="grid w-full grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 text-left transition hover:bg-surface/70"
    >
      <Chevron className="mt-0.5 size-4 text-slate-400" aria-hidden />
      <span className="grid min-w-0 gap-1 lg:grid-cols-[6.5rem_9rem_minmax(0,1fr)] lg:gap-3">
        <span className="text-xs text-apptext-secondary lg:text-sm">{formatDay(date)}</span>
        <span className="min-w-0">{reference}</span>
        <span className="min-w-0">
          <span className="block truncate font-medium text-apptext-primary">{who}</span>
          {whoSub && <span className="block truncate text-xs text-apptext-secondary">{whoSub}</span>}
          <span className="block truncate text-xs text-slate-400">{items}</span>
        </span>
      </span>
      <span className="flex flex-col items-end gap-1 text-right">
        <span className="block font-semibold tabular-nums text-apptext-primary">{formatCurrency(value)}</span>
        {valueSub && <span className="block text-xs text-apptext-secondary">{valueSub}</span>}
        <span className="flex flex-wrap items-center justify-end gap-1.5">{badges}</span>
      </span>
    </button>
  );
}

function Meta({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-apptext-secondary">{k}</dt>
          <dd className="text-apptext-primary">{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

const th = "px-3 py-2 font-medium";
const td = "px-3 py-2";

function PoEntry({ e, open, onToggle }: { e: Extract<Entry, { kind: "PO" }>; open: boolean; onToggle: () => void }) {
  const { supplierById, itemById, warehouseById } = useInventory();
  const { payments } = usePurchases();
  const { po, t } = e;
  const sup = supplierById[po.supplierId];
  const pays = poPayments(po, payments).sort((a, b) => a.date.localeCompare(b.date));
  const names = po.lines.map((l) => itemById[l.itemId]?.name ?? l.itemId);
  const source = po.source === "DIRECT" ? "Direct receipt (no PO)" : po.source === "REORDER" ? "From reorder" : "Purchase order";
  const billedLabel = t.billed > 0 ? (t.billed < t.ordered && po.status !== "RECEIVED" ? `of ${formatCurrency(t.ordered)} ordered` : "received") : "ordered";

  return (
    <div className={cn(open && "bg-surface/40")}>
      <RowHeader
        open={open}
        onToggle={onToggle}
        date={po.orderDate}
        reference={
          <>
            <span className="block font-mono text-sm font-semibold text-brand-primary">{po.id}</span>
            <span className="block text-xs text-apptext-secondary">{source}</span>
          </>
        }
        who={sup?.name ?? (po.supplierId || "No supplier chosen")}
        whoSub={warehouseById[po.warehouseId]?.name}
        items={`${po.lines.length} ${po.lines.length === 1 ? "item" : "items"}: ${names.join(", ")}`}
        value={e.value}
        valueSub={billedLabel}
        badges={
          <>
            <PoStatusBadge po={po} />
            {(po.status !== "DRAFT" && po.status !== "CANCELLED") || t.paid > 0 ? <PaymentBadge state={t.payment} /> : null}
          </>
        }
      />
      {open && (
        <div className="space-y-4 px-4 pb-5 md:pl-12">
          <Meta
            rows={[
              ["Supplier", sup ? `${sup.name}${sup.companyName && sup.companyName !== sup.name ? ` · ${sup.companyName}` : ""}` : po.supplierId],
              ["Supplier contact", sup ? `${sup.contactPerson} · ${sup.phone}` : ""],
              ["Warehouse", warehouseById[po.warehouseId]?.name ?? po.warehouseId],
              ["Status", poStatusLabel(po)],
              ["Order date", formatDay(po.orderDate)],
              ["Expected", formatDay(po.expectedDate)],
              ["Placed", po.orderedAt ? formatDateTime(po.orderedAt) : ""],
              ["Last delivery", t.lastReceiptDate ? formatDay(t.lastReceiptDate) : ""],
              ["Payment terms", `${po.paymentTermsDays} days`],
              ["Pay by", t.dueDate ? formatDay(t.dueDate) : ""],
              ["Supplier ref.", po.supplierRef ?? ""],
              ["Created by", `${po.createdBy} · ${formatDateTime(po.createdAt)}`],
              ...(po.note ? ([["Note", po.note]] as [string, React.ReactNode][]) : []),
              ...(po.closedShort ? ([["Closed short", `${po.closeReason ?? ""}${po.closedAt ? ` · ${formatDateTime(po.closedAt)}` : ""}`]] as [string, React.ReactNode][]) : []),
              ...(po.status === "CANCELLED" ? ([["Cancelled", `${po.cancelReason ?? ""}${po.cancelledAt ? ` · ${formatDateTime(po.cancelledAt)}` : ""}`]] as [string, React.ReactNode][]) : []),
            ]}
          />

          {/* Items */}
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-surface text-xs text-apptext-secondary">
                <tr>
                  <th className={th}>Product</th>
                  <th className={cn(th, "text-right")}>Ordered</th>
                  <th className={cn(th, "text-right")}>Rate</th>
                  <th className={cn(th, "text-right")}>Amount</th>
                  <th className={th}>Received</th>
                  <th className={cn(th, "text-right")}>Pending</th>
                  <th className={cn(th, "text-right")}>Received value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {po.lines.map((l) => {
                  const item = itemById[l.itemId];
                  const pct = lineOrderedBase(l) > 0 ? Math.min(100, Math.round((l.receivedBase / lineOrderedBase(l)) * 100)) : 0;
                  return (
                    <tr key={l.id}>
                      <td className={td}>
                        <Link href={`/catalog/${l.itemId}`} className="font-medium text-apptext-primary hover:underline">
                          {item?.name ?? l.itemId}
                        </Link>
                        {item?.sku && <p className="font-mono text-xs text-slate-400">{item.sku}</p>}
                      </td>
                      <td className={cn(td, "text-right tabular-nums")}>{qtyText(l.quantity, l.unitName)}</td>
                      <td className={cn(td, "text-right tabular-nums")}>
                        {formatCurrency(l.rate)}
                        <span className="text-xs text-apptext-secondary"> / {l.unitName}</span>
                      </td>
                      <td className={cn(td, "text-right font-medium tabular-nums")}>{formatCurrency(lineAmount(l))}</td>
                      <td className={cn(td, "w-44")}>
                        <ReceivedBar pct={pct} />
                        <p className="mt-0.5 text-xs text-apptext-secondary">{item ? formatBase(l.receivedBase, item) : l.receivedBase}</p>
                      </td>
                      <td className={cn(td, "text-right tabular-nums text-apptext-secondary")}>
                        {po.status === "CANCELLED" || po.closedShort ? "—" : item ? formatBase(linePendingBase(l), item) : linePendingBase(l)}
                      </td>
                      <td className={cn(td, "text-right tabular-nums")}>{formatCurrency(lineReceivedValue(l))}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-surface/60 text-sm">
                <tr>
                  <td className={cn(td, "font-medium")} colSpan={3}>
                    Total
                  </td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{formatCurrency(t.ordered)}</td>
                  <td className={td} colSpan={2}>
                    <span className="text-xs text-apptext-secondary">{t.receivedPct}% received</span>
                  </td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{formatCurrency(t.billed)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Deliveries */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-apptext-secondary">Deliveries (GRN)</h4>
            {po.receipts.length === 0 ? (
              <p className="text-sm text-apptext-secondary">Nothing received yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="bg-surface text-xs text-apptext-secondary">
                    <tr>
                      <th className={th}>GRN · invoice</th>
                      <th className={th}>Date · received by</th>
                      <th className={th}>Product</th>
                      <th className={th}>Batch</th>
                      <th className={th}>Expiry</th>
                      <th className={cn(th, "text-right")}>Quantity</th>
                      <th className={cn(th, "text-right")}>Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {po.receipts.flatMap((r) =>
                      r.lines.map((rl, i) => {
                        const item = itemById[rl.itemId];
                        return (
                          <tr key={`${r.id}-${i}`}>
                            <td className={td}>
                              {i === 0 && (
                                <>
                                  <p className="font-mono text-xs font-semibold text-apptext-primary">{r.id}</p>
                                  <p className="font-mono text-xs text-slate-400">{r.invoiceNo}</p>
                                </>
                              )}
                            </td>
                            <td className={cn(td, "text-xs text-apptext-secondary")}>
                              {i === 0 && (
                                <>
                                  <p>{formatDay(r.date)}</p>
                                  <p>{r.receivedBy}</p>
                                  {warehouseById[r.warehouseId] && <p>{warehouseById[r.warehouseId].name}</p>}
                                </>
                              )}
                            </td>
                            <td className={td}>{item?.name ?? rl.itemId}</td>
                            <td className={cn(td, "font-mono text-xs")}>{rl.batchNumber}</td>
                            <td className={cn(td, "text-xs")}>{formatDay(rl.expiryDate)}</td>
                            <td className={cn(td, "text-right tabular-nums")}>{item ? formatBase(rl.quantity, item) : rl.quantity}</td>
                            <td className={cn(td, "text-right tabular-nums")}>{formatCurrency(rl.value)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Payments */}
          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-apptext-secondary">Payments</h4>
            {pays.length === 0 ? (
              <p className="text-sm text-apptext-secondary">No payments recorded.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-surface text-xs text-apptext-secondary">
                    <tr>
                      <th className={th}>Date</th>
                      <th className={th}>Payment</th>
                      <th className={th}>Method · ref.</th>
                      <th className={th}>Recorded by</th>
                      <th className={cn(th, "text-right")}>Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pays.map((p) => (
                      <tr key={p.id}>
                        <td className={td}>{formatDay(p.date)}</td>
                        <td className={cn(td, "font-mono text-xs")}>{p.id}</td>
                        <td className={td}>
                          {PAYMENT_METHOD_META[p.method].label}
                          {p.reference && <span className="font-mono text-xs text-slate-400"> · {p.reference}</span>}
                        </td>
                        <td className={cn(td, "text-xs text-apptext-secondary")}>{p.recordedBy}</td>
                        <td className={cn(td, "text-right tabular-nums")}>{formatCurrency(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
            <div className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
              <span>
                Ordered <b>{formatCurrency(t.ordered)}</b>
              </span>
              <span>
                Billed <b>{formatCurrency(t.billed)}</b>
              </span>
              <span>
                Paid <b>{formatCurrency(t.paid)}</b>
              </span>
              <span className={cn(t.due > 0 && "text-rose-700")}>
                Due <b>{formatCurrency(t.due)}</b>
              </span>
              {t.advance > 0 && (
                <span className="text-violet-700">
                  Advance <b>{formatCurrency(t.advance)}</b>
                </span>
              )}
            </div>
            <Link href={`/purchases/${po.id}`} className={btn.secondary}>
              <ExternalLink className="size-4" aria-hidden />
              Open order
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function OpeningEntry({ e, open, onToggle }: { e: Extract<Entry, { kind: "OPENING" }>; open: boolean; onToggle: () => void }) {
  const { warehouseById, supplierById } = useInventory();
  const { batch: b, item } = e;
  const preferred = item?.supplierId ? supplierById[item.supplierId]?.name : undefined;
  return (
    <div className={cn(open && "bg-surface/40")}>
      <RowHeader
        open={open}
        onToggle={onToggle}
        date={e.date}
        reference={
          <>
            <span className="block font-mono text-sm font-semibold text-apptext-primary">OPEN-{item?.sku ?? b.itemId}</span>
            <span className="block text-xs text-apptext-secondary">Opening stock</span>
          </>
        }
        who={
          <span className="inline-flex items-center gap-1.5">
            <Home className="size-3.5 text-slate-400" aria-hidden />
            In-house stock
          </span>
        }
        whoSub={warehouseById[b.warehouseId]?.name}
        items={`1 item: ${item?.name ?? b.itemId}`}
        value={e.value}
        valueSub="stock value"
        badges={
          <>
            <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">Received</Badge>
            <Badge className="border-slate-200 bg-slate-50 text-slate-500">No supplier bill</Badge>
          </>
        }
      />
      {open && (
        <div className="space-y-4 px-4 pb-5 md:pl-12">
          <Meta
            rows={[
              ["Source", "In-house / opening stock (not bought from a supplier now)"],
              ["Warehouse", warehouseById[b.warehouseId]?.name ?? b.warehouseId],
              ["Rack location", b.location],
              ["Recorded by", e.by ? `${e.by}${e.recordedAt ? ` · ${formatDateTime(e.recordedAt)}` : ""}` : ""],
              ["Received date", formatDay(b.receivedDate)],
              ["Preferred supplier", preferred ?? "None"],
            ]}
          />
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-surface text-xs text-apptext-secondary">
                <tr>
                  <th className={th}>Product</th>
                  <th className={th}>Batch</th>
                  <th className={th}>Mfg · expiry</th>
                  <th className={cn(th, "text-right")}>Quantity</th>
                  <th className={cn(th, "text-right")}>Unit cost</th>
                  <th className={cn(th, "text-right")}>Value</th>
                  <th className={cn(th, "text-right")}>In stock now</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={td}>
                    {item ? (
                      <Link href={`/catalog/${item.id}`} className="font-medium text-apptext-primary hover:underline">
                        {item.name}
                      </Link>
                    ) : (
                      b.itemId
                    )}
                    {item?.sku && <p className="font-mono text-xs text-slate-400">{item.sku}</p>}
                  </td>
                  <td className={cn(td, "font-mono text-xs")}>{b.batchNumber}</td>
                  <td className={cn(td, "text-xs")}>
                    {b.manufacturingDate ? formatDay(b.manufacturingDate) : "—"} → {formatDay(b.expiryDate)}
                  </td>
                  <td className={cn(td, "text-right tabular-nums")}>{item ? formatBase(b.initialQuantity, item) : b.initialQuantity}</td>
                  <td className={cn(td, "text-right tabular-nums")}>{formatCurrency(b.unitCost)}</td>
                  <td className={cn(td, "text-right font-medium tabular-nums")}>{formatCurrency(e.value)}</td>
                  <td className={cn(td, "text-right tabular-nums text-apptext-secondary")}>{item ? formatBase(b.availableQuantity, item) : b.availableQuantity}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {item && (
            <div className="flex justify-end">
              <Link href={`/catalog/${item.id}`} className={btn.secondary}>
                <PackagePlus className="size-4" aria-hidden />
                Open product
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
