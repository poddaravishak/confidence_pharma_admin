"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  Ban,
  Check,
  CircleSlash,
  FileText,
  HandCoins,
  PackageCheck,
  PackagePlus,
  Pencil,
  Printer,
  ReceiptText,
  Send,
  Wallet,
} from "lucide-react";
import type { PurchaseOrder } from "@/lib/types";
import {
  PAYMENT_METHOD_META,
  PO_STATUS_META,
  PoTotals,
  lineAmount,
  lineOrderedBase,
  linePendingBase,
  lineReceivedValue,
  poLabel,
  poPayments,
  poTotals,
} from "@/lib/purchases";
import { formatBase, formatDateTime, formatDay } from "@/lib/inventory";
import { pluralUnit, qtyText } from "@/lib/units";
import { cn, formatCurrency } from "@/lib/utils";
import { Card, CardHeader, EmptyState, PageHeader, btn } from "@/components/ui";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { ReceiveStockModal } from "@/components/inventory/ReceiveStockModal";
import {
  AccountName,
  LateTag,
  OverdueTag,
  PaymentBadge,
  PoStatusBadge,
  ReasonModal,
  ReceivedBar,
  RecordPaymentModal,
} from "@/components/purchases/shared";
import { PurchaseOrderPrintModal } from "@/components/purchases/PurchaseOrderPrint";

export default function PurchaseOrderDetailPage() {
  const id = decodeURIComponent(String(useParams<{ id: string }>()?.id ?? ""));
  const { poById, payments, placeOrder, cancelPurchaseOrder, closeShort } = usePurchases();
  const { supplierById, warehouseById, itemById, notify } = useInventory();
  const { can } = useAppStore();

  const [receiving, setReceiving] = useState(false);
  const [paying, setPaying] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [closing, setClosing] = useState(false);

  const po = poById[id];
  const t = useMemo(() => (po ? poTotals(po, payments) : null), [po, payments]);
  const poPays = useMemo(() => (po ? poPayments(po, payments).sort((a, b) => b.date.localeCompare(a.date)) : []), [po, payments]);

  if (!po || !t)
    return (
      <EmptyState
        title="Purchase order not found"
        description={`There is no purchase order ${id}.`}
        action={
          <Link href="/purchases" className={btn.secondary}>
            Back to purchase orders
          </Link>
        }
      />
    );

  const supplier = supplierById[po.supplierId];
  const warehouse = warehouseById[po.warehouseId];
  const canEdit = can("purchases", "edit") || can("purchases", "create");
  const canPay = can("suppliers", "create") || can("suppliers", "edit");
  const open = po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={
          <Link href="/purchases" className="hover:text-brand-primary">
            Purchase orders
          </Link>
        }
        title={poLabel(po)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <PoStatusBadge po={po} />
            <Link href={`/suppliers/${po.supplierId}`} className="font-medium text-brand-blue hover:underline">
              {supplier?.name ?? po.supplierId}
            </Link>
            <span>· {formatCurrency(t.ordered)}</span>
            <LateTag days={t.lateDays} />
          </span>
        }
        actions={
          <>
            <button className={btn.secondary} onClick={() => setPrinting(true)}>
              <Printer className="size-4" aria-hidden />
              Print PO
            </button>
            {po.status === "DRAFT" && canEdit && (
              <>
                <button className={btn.secondary} onClick={() => setCancelling(true)}>
                  <Ban className="size-4" aria-hidden />
                  Cancel
                </button>
                <Link href={`/purchases/${po.id}/edit`} className={btn.secondary}>
                  <Pencil className="size-4" aria-hidden />
                  Edit
                </Link>
                <button
                  className={btn.primary}
                  onClick={() => {
                    placeOrder(po.id);
                    notify(`${poLabel(po)} placed with ${supplier?.name}. Waiting for delivery by ${formatDay(po.expectedDate)}.`);
                  }}
                >
                  <Send className="size-4" aria-hidden />
                  Place order
                </button>
              </>
            )}
            {po.status === "ORDERED" && canEdit && (
              <button className={btn.secondary} onClick={() => setCancelling(true)}>
                <Ban className="size-4" aria-hidden />
                Cancel order
              </button>
            )}
            {po.status === "PARTIALLY_RECEIVED" && canEdit && (
              <button className={btn.secondary} onClick={() => setClosing(true)}>
                <CircleSlash className="size-4" aria-hidden />
                Close short
              </button>
            )}
            {canPay && po.status !== "DRAFT" && po.status !== "CANCELLED" && (
              <button className={open ? btn.secondary : btn.primary} onClick={() => setPaying(true)}>
                <Wallet className="size-4" aria-hidden />
                Record payment
              </button>
            )}
            {open && canEdit && (
              <button className={btn.primary} onClick={() => setReceiving(true)}>
                <PackagePlus className="size-4" aria-hidden />
                {po.status === "PARTIALLY_RECEIVED" ? "Receive remaining" : "Receive goods"}
              </button>
            )}
          </>
        }
      />

      <Stepper po={po} t={t} />

      <MoneySummary po={po} t={t} />

      {/* Alerts */}
      {po.status === "CANCELLED" && (
        <Alert tone="slate" icon={Ban}>
          Cancelled {po.cancelledAt && formatDateTime(po.cancelledAt)} — {po.cancelReason}
        </Alert>
      )}
      {po.closedShort && (
        <Alert tone="amber" icon={CircleSlash}>
          Closed short {po.closedAt && formatDateTime(po.closedAt)} — {po.closeReason}. The supplier is billed only for what arrived.
        </Alert>
      )}
      {t.lateDays > 0 && (
        <Alert tone="rose" icon={AlertTriangle}>
          Delivery is {t.lateDays} {t.lateDays === 1 ? "day" : "days"} late (expected {formatDay(po.expectedDate)}). Call {supplier?.contactPerson} on{" "}
          <a href={`tel:${supplier?.phone}`} className="font-semibold underline">
            {supplier?.phone}
          </a>
          .
        </Alert>
      )}
      {t.overdueDays > 0 && (
        <Alert tone="rose" icon={Wallet}>
          {formatCurrency(t.due)} is {t.overdueDays} {t.overdueDays === 1 ? "day" : "days"} overdue (due {t.dueDate && formatDay(t.dueDate)}).
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {/* Items */}
          <Card className="overflow-hidden">
            <CardHeader title="Items" description={`${po.lines.length} ${po.lines.length === 1 ? "product" : "products"} · rates as agreed with the supplier`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                  <tr>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-3 py-2.5 text-right">Ordered</th>
                    <th className="px-3 py-2.5 text-right">Rate</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                    <th className="w-44 px-3 py-2.5">Received</th>
                    <th className="px-4 py-2.5 text-right">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {po.lines.map((l) => {
                    const item = itemById[l.itemId];
                    const orderedBase = lineOrderedBase(l);
                    const pct = orderedBase > 0 ? Math.min(100, Math.round((l.receivedBase / orderedBase) * 100)) : 0;
                    const pending = linePendingBase(l);
                    return (
                      <tr key={l.id} className="align-top">
                        <td className="px-4 py-3">
                          <p className="font-medium text-apptext-primary">{item?.name ?? l.itemId}</p>
                          <p className="text-xs text-apptext-secondary">
                            {item?.sku} · 1 {l.unitName} = {item ? formatBase(l.factor, item) : l.factor}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <p className="font-medium text-apptext-primary">{qtyText(l.quantity, l.unitName)}</p>
                          {item && l.factor > 1 && <p className="text-xs text-apptext-secondary">{formatBase(orderedBase, item)}</p>}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <p className="text-apptext-primary">
                            {formatCurrency(l.rate)} <span className="text-xs text-apptext-secondary">/ {pluralUnit(l.unitName, 1)}</span>
                          </p>
                          {item && l.factor > 1 && (
                            <p className="text-xs text-apptext-secondary">
                              {formatCurrency(Math.round((l.rate / l.factor) * 100) / 100)} / {pluralUnit(item.baseUnit, 1)}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <p className="font-medium text-apptext-primary">{formatCurrency(lineAmount(l))}</p>
                          <p className="text-xs text-apptext-secondary">
                            {l.quantity} × {formatCurrency(l.rate)}
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <ReceivedBar pct={pct} />
                          <p className="mt-0.5 text-xs text-apptext-secondary tabular-nums">
                            {item ? formatBase(l.receivedBase, item) : l.receivedBase} · {formatCurrency(lineReceivedValue(l))}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {pending > 0 ? (
                            <span className={cn("font-medium", po.closedShort || po.status === "CANCELLED" ? "text-slate-400 line-through" : "text-amber-700")}>
                              {item ? formatBase(pending, item) : pending}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              <Check className="size-3.5" aria-hidden />
                              Done
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-surface/60 text-sm">
                  <tr>
                    <td className="px-4 py-2.5 font-semibold" colSpan={3}>
                      Total
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-brand-primary">{formatCurrency(t.ordered)}</td>
                    <td className="px-3 py-2.5 text-xs text-apptext-secondary" colSpan={2}>
                      Received value {formatCurrency(t.billed)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>

          {/* Deliveries */}
          <Card className="overflow-hidden">
            <CardHeader
              title="Deliveries (goods receipts)"
              description="Each delivery adds batches to stock and adds to the supplier bill."
              actions={
                open && canEdit ? (
                  <button className={btn.small} onClick={() => setReceiving(true)}>
                    <PackagePlus className="size-3.5" aria-hidden />
                    Receive
                  </button>
                ) : undefined
              }
            />
            {po.receipts.length === 0 ? (
              <EmptyState icon={PackageCheck} title="Nothing received yet" description={po.status === "DRAFT" ? "Place the order first." : "Press Receive goods when the delivery arrives."} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {[...po.receipts].reverse().map((r) => {
                  const value = r.lines.reduce((s, l) => s + l.value, 0);
                  return (
                    <li key={r.id} className="px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-apptext-primary">
                            <span className="font-mono">{r.id}</span> · invoice <span className="font-mono">{r.invoiceNo}</span>
                          </p>
                          <p className="text-xs text-apptext-secondary">
                            {formatDay(r.date)} · {warehouseById[r.warehouseId]?.code} · received by {r.receivedBy.split(" (")[0]}
                          </p>
                        </div>
                        <p className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(value)}</p>
                      </div>
                      <table className="mt-2 w-full text-left text-xs">
                        <tbody className="divide-y divide-slate-100">
                          {r.lines.map((l, i) => {
                            const item = itemById[l.itemId];
                            return (
                              <tr key={`${l.lineId}-${i}`}>
                                <td className="py-1.5 pr-2 text-apptext-primary">{item?.name}</td>
                                <td className="py-1.5 pr-2 font-mono text-apptext-secondary">{l.batchNumber}</td>
                                <td className="py-1.5 pr-2 text-apptext-secondary">exp {formatDay(l.expiryDate)}</td>
                                <td className="py-1.5 pr-2 text-right tabular-nums">{item ? formatBase(l.quantity, item) : l.quantity}</td>
                                <td className="py-1.5 text-right tabular-nums">{formatCurrency(l.value)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {r.note && <p className="mt-1 text-xs text-apptext-secondary">Note: {r.note}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Payments */}
          <Card className="overflow-hidden">
            <CardHeader
              title="Payments"
              description={t.billed > 0 ? `Bill ${formatCurrency(t.billed)} · paid ${formatCurrency(t.paid)}` : "Payments before delivery are kept as an advance."}
              actions={
                canPay && po.status !== "DRAFT" && po.status !== "CANCELLED" ? (
                  <button className={btn.small} onClick={() => setPaying(true)}>
                    <Wallet className="size-3.5" aria-hidden />
                    Record payment
                  </button>
                ) : undefined
              }
            />
            {poPays.length === 0 ? (
              <EmptyState icon={Wallet} title="No payments yet" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                    <tr>
                      <th className="px-4 py-2">Payment</th>
                      <th className="px-3 py-2">Method</th>
                      <th className="px-3 py-2">From</th>
                      <th className="px-4 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {poPays.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-mono text-xs font-semibold text-apptext-primary">{p.id}</p>
                          <p className="text-xs text-apptext-secondary">
                            {formatDay(p.date)} · {p.recordedBy.split(" (")[0]}
                          </p>
                          {p.note && <p className="text-xs text-apptext-secondary">{p.note}</p>}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          <p className="font-medium text-apptext-primary">{PAYMENT_METHOD_META[p.method].label}</p>
                          {p.reference && <p className="font-mono text-apptext-secondary">{p.reference}</p>}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-apptext-secondary"><AccountName id={p.accountId} /></td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">{formatCurrency(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Side */}
        <div className="space-y-5">
          <Card>
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-apptext-primary">Payment</h2>
                <div className="flex items-center gap-1.5">
                  <OverdueTag days={t.overdueDays} />
                  <PaymentBadge state={t.payment} />
                </div>
              </div>
              <dl className="space-y-1.5 text-sm">
                <Row label="Order total" value={formatCurrency(t.ordered)} />
                <Row label="Received (bill)" value={formatCurrency(t.billed)} />
                <Row label="Paid" value={formatCurrency(t.paid)} valueClass="text-emerald-700" />
              </dl>
              <div
                className={cn(
                  "rounded-lg p-3",
                  t.due > 0 ? (t.overdueDays > 0 ? "bg-rose-50" : "bg-amber-50") : t.advance > 0 ? "bg-violet-50" : "bg-emerald-50"
                )}
              >
                <p className="text-xs text-apptext-secondary">{t.due > 0 ? "Due to supplier" : t.advance > 0 ? "Advance with supplier" : "Balance"}</p>
                <p
                  className={cn(
                    "text-2xl font-bold tabular-nums",
                    t.due > 0 ? "text-rose-700" : t.advance > 0 ? "text-violet-700" : "text-emerald-700"
                  )}
                >
                  {formatCurrency(t.due > 0 ? t.due : t.advance)}
                </p>
                {t.dueDate && t.due > 0 && <p className="text-xs text-apptext-secondary">Pay by {formatDay(t.dueDate)}</p>}
                {t.pendingValue > 0 && (
                  <p className="mt-1 text-xs text-apptext-secondary">+ {formatCurrency(t.pendingValue)} will be billed when the rest arrives</p>
                )}
              </div>
              <p className="text-xs text-apptext-secondary">
                Terms: {po.paymentTermsDays === 0 ? "pay on delivery" : `${po.paymentTermsDays} days after delivery`}. The bill is the value of goods
                received, not ordered.
              </p>
            </div>
          </Card>

          <Card>
            <div className="p-4">
              <h2 className="mb-2 text-sm font-semibold text-apptext-primary">Details</h2>
              <dl className="space-y-1.5 text-sm">
                <Row label="Supplier" value={<Link href={`/suppliers/${po.supplierId}`} className="text-brand-blue hover:underline">{supplier?.name}</Link>} />
                <Row label="Contact" value={supplier ? `${supplier.contactPerson.split(" (")[0]} · ${supplier.phone}` : "—"} />
                <Row label="Deliver to" value={warehouse ? `${warehouse.name} (${warehouse.code})` : "—"} />
                <Row label="Order date" value={formatDay(po.orderDate)} />
                <Row label="Expected" value={formatDay(po.expectedDate)} />
                {po.supplierRef && <Row label="Supplier ref." value={<span className="font-mono">{po.supplierRef}</span>} />}
                <Row label="Created by" value={po.createdBy.split(" (")[0]} />
                <Row label="Source" value={po.source === "DIRECT" ? "Direct purchase" : po.source === "REORDER" ? "Reorder screen" : "Manual"} />
              </dl>
              {po.note && <p className="mt-3 rounded-lg bg-surface p-2.5 text-xs text-apptext-secondary">{po.note}</p>}
            </div>
          </Card>

          <Card>
            <div className="p-4">
              <h2 className="mb-3 text-sm font-semibold text-apptext-primary">Activity</h2>
              <Timeline po={po} />
            </div>
          </Card>
        </div>
      </div>

      {receiving && <ReceiveStockModal purchaseOrder={po} onClose={() => setReceiving(false)} />}
      {paying && <RecordPaymentModal purchaseOrderId={po.id} onClose={() => setPaying(false)} />}
      {printing && <PurchaseOrderPrintModal po={po} onClose={() => setPrinting(false)} />}
      {cancelling && (
        <ReasonModal
          title={`Cancel ${poLabel(po)}?`}
          subtitle="Nothing has been received, so no stock or bill is affected."
          confirmLabel="Cancel order"
          placeholder="e.g. Supplier out of stock"
          onConfirm={(reason) => {
            cancelPurchaseOrder(po.id, reason);
            notify(`${poLabel(po)} cancelled.`, "warning");
          }}
          onClose={() => setCancelling(false)}
        />
      )}
      {closing && (
        <ReasonModal
          title={`Close ${poLabel(po)} short?`}
          subtitle={`Stop waiting for the remaining ${formatCurrency(t.pendingValue)} of goods. The bill stays at ${formatCurrency(t.billed)}.`}
          confirmLabel="Close short"
          tone="primary"
          placeholder="e.g. Supplier can’t supply the remaining gloves this month"
          onConfirm={(reason) => {
            closeShort(po.id, reason);
            notify(`${poLabel(po)} closed. Billed ${formatCurrency(t.billed)} for what arrived.`);
          }}
          onClose={() => setClosing(false)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Total · Paid · Due at a glance. Until the goods arrive the due is worked out
 * from the order total; after that from what was actually received (the bill).
 */
function MoneySummary({ po, t }: { po: PurchaseOrder; t: PoTotals }) {
  if (po.status === "CANCELLED") return null;
  const stillComing = po.status === "DRAFT" || po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";
  const basis = stillComing ? t.ordered : t.billed;
  const toPay = Math.max(0, Math.round((basis - t.paid) * 100) / 100);
  const extra = Math.max(0, Math.round((t.paid - basis) * 100) / 100);
  const tiles = [
    { label: "Order total", value: formatCurrency(t.ordered), sub: `${po.lines.length} ${po.lines.length === 1 ? "medicine" : "medicines"}`, icon: ReceiptText, cls: "bg-slate-50 text-slate-700" },
    { label: "Paid to supplier", value: formatCurrency(t.paid), sub: t.paid > 0 ? "Recorded payments" : "Nothing paid yet", icon: HandCoins, cls: "bg-emerald-50 text-emerald-800" },
    extra > 0
      ? { label: "Paid extra (advance)", value: formatCurrency(extra), sub: "Kept with the supplier", icon: Wallet, cls: "bg-violet-50 text-violet-800" }
      : {
          label: "Due to supplier",
          value: formatCurrency(toPay),
          sub: toPay <= 0 ? "Fully paid" : t.dueDate ? `Pay by ${formatDay(t.dueDate)}` : "Pay after delivery",
          icon: Wallet,
          cls: toPay > 0 ? (t.overdueDays > 0 ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-800") : "bg-emerald-50 text-emerald-800",
        },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {tiles.map((x) => (
        <div key={x.label} className={cn("rounded-xl p-4", x.cls)}>
          <p className="flex items-center gap-1.5 text-xs font-medium">
            <x.icon className="size-4" aria-hidden />
            {x.label}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{x.value}</p>
          <p className="text-xs opacity-80">{x.sub}</p>
        </div>
      ))}
    </div>
  );
}

function Row({ label, value, valueClass }: { label: string; value: React.ReactNode; valueClass?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-apptext-secondary">{label}</dt>
      <dd className={cn("min-w-0 text-right font-medium tabular-nums text-apptext-primary", valueClass)}>{value}</dd>
    </div>
  );
}

function Alert({ tone, icon: Icon, children }: { tone: "rose" | "amber" | "slate"; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-xl border px-4 py-3 text-sm",
        tone === "rose" && "border-rose-200 bg-rose-50 text-rose-800",
        tone === "amber" && "border-amber-200 bg-amber-50 text-amber-900",
        tone === "slate" && "border-slate-200 bg-slate-50 text-slate-700"
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

function Stepper({ po, t }: { po: PurchaseOrder; t: PoTotals }) {
  if (po.status === "CANCELLED") return null;
  const steps = [
    { label: "Draft", done: true, sub: formatDay(po.createdAt.slice(0, 10)) },
    { label: "Ordered", done: po.status !== "DRAFT", sub: po.status !== "DRAFT" ? formatDay(po.orderDate) : `Expected ${formatDay(po.expectedDate)}` },
    {
      label: po.closedShort ? "Closed short" : "Received",
      done: po.status === "RECEIVED",
      partial: po.status === "PARTIALLY_RECEIVED",
      sub: po.status === "PARTIALLY_RECEIVED" ? `${t.receivedPct}% received` : t.lastReceiptDate ? formatDay(t.lastReceiptDate) : PO_STATUS_META[po.status].hint,
    },
    {
      label: "Paid",
      done: t.billed > 0 && t.due <= 0 && po.status === "RECEIVED",
      partial: t.paid > 0 && !(t.billed > 0 && t.due <= 0 && po.status === "RECEIVED"),
      sub: t.paid > 0 ? `${formatCurrency(t.paid)} paid` : t.dueDate ? `Due ${formatDay(t.dueDate)}` : "After delivery",
    },
  ];
  return (
    <ol className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-start gap-2.5">
          <span
            className={cn(
              "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
              s.done ? "bg-emerald-600 text-white" : s.partial ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-400"
            )}
          >
            {s.done ? <Check className="size-4" aria-hidden /> : i + 1}
          </span>
          <span className="min-w-0">
            <span className={cn("block text-sm font-semibold", s.done || s.partial ? "text-apptext-primary" : "text-slate-400")}>{s.label}</span>
            <span className="block truncate text-xs text-apptext-secondary">{s.sub}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Timeline({ po }: { po: PurchaseOrder }) {
  const { payments } = usePurchases();
  const events: { at: string; text: string; icon: React.ElementType }[] = [
    { at: po.createdAt, text: `Created by ${po.createdBy.split(" (")[0]}`, icon: FileText },
  ];
  if (po.orderedAt && po.source !== "DIRECT") events.push({ at: po.orderedAt, text: "Order placed with supplier", icon: Send });
  for (const r of po.receipts) events.push({ at: `${r.date}T12:00:00+06:00`, text: `${r.id} received · invoice ${r.invoiceNo}`, icon: PackageCheck });
  for (const p of poPayments(po, payments)) events.push({ at: p.recordedAt, text: `${formatCurrency(p.amount)} paid by ${PAYMENT_METHOD_META[p.method].label}`, icon: Wallet });
  if (po.closedShort && po.closedAt) events.push({ at: po.closedAt, text: "Closed short", icon: CircleSlash });
  if (po.cancelledAt) events.push({ at: po.cancelledAt, text: "Cancelled", icon: Ban });
  events.sort((a, b) => a.at.localeCompare(b.at));

  return (
    <ol className="space-y-3">
      {events.map((e, i) => (
        <li key={i} className="flex gap-2.5 text-sm">
          <span className="mt-0.5 rounded-full bg-surface p-1.5 text-slate-500">
            <e.icon className="size-3.5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-apptext-primary">{e.text}</span>
            <span className="block text-xs text-apptext-secondary">{formatDateTime(e.at)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
