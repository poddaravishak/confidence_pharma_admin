"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, ClipboardList, FileText, Mail, MapPin, Phone, Plus, Receipt, Truck, Wallet } from "lucide-react";
import { PAYMENT_METHOD_META, poTotals, supplierLedger, supplierSummary } from "@/lib/purchases";
import { formatDay } from "@/lib/inventory";
import { mockFinancialAccounts } from "@/lib/db/mock-data";
import { cn, formatCurrency } from "@/lib/utils";
import { Card, EmptyState, PageHeader, StatCard, Tabs, btn } from "@/components/ui";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { LateTag, OverdueTag, PaymentBadge, PoStatusBadge, RecordPaymentModal } from "@/components/purchases/shared";
import { Pagination, usePagination } from "@/components/ui/pagination";

type Tab = "ORDERS" | "PAYMENTS" | "STATEMENT";

export default function SupplierDetailPage() {
  const id = decodeURIComponent(String(useParams<{ id: string }>()?.id ?? ""));
  const router = useRouter();
  const { supplierById, items } = useInventory();
  const { purchaseOrders, payments } = usePurchases();
  const { can } = useAppStore();
  const [tab, setTab] = useState<Tab>("ORDERS");
  const [paying, setPaying] = useState<{ po?: string } | null>(null);

  const supplier = supplierById[id];
  const orders = useMemo(
    () =>
      purchaseOrders
        .filter((p) => p.supplierId === id)
        .map((po) => ({ po, t: poTotals(po, payments) }))
        .sort((a, b) => b.po.orderDate.localeCompare(a.po.orderDate) || b.po.id.localeCompare(a.po.id)),
    [purchaseOrders, payments, id]
  );
  const ownPayments = useMemo(() => payments.filter((p) => p.supplierId === id).sort((a, b) => b.date.localeCompare(a.date)), [payments, id]);
  const sum = useMemo(() => (supplier ? supplierSummary(supplier, purchaseOrders, payments) : null), [supplier, purchaseOrders, payments]);
  const ledger = useMemo(() => (supplier ? supplierLedger(supplier, purchaseOrders, payments) : []), [supplier, purchaseOrders, payments]);
  const orderPager = usePagination(orders, { itemLabel: "purchase orders" });
  const paymentPager = usePagination(ownPayments, { itemLabel: "payments" });
  const ledgerPager = usePagination(ledger, { itemLabel: "entries" });

  if (!supplier || !sum)
    return (
      <EmptyState
        title="Supplier not found"
        action={
          <Link href="/suppliers" className={btn.secondary}>
            Back to suppliers
          </Link>
        }
      />
    );

  const canPay = can("suppliers", "create") || can("suppliers", "edit");
  const productCount = items.filter((i) => i.supplierId === id).length;
  const ordersWithDue = orders.filter((o) => o.t.due > 0);
  const onAccountPaid = ownPayments.filter((p) => !p.purchaseOrderId).reduce((s, p) => s + p.amount, 0);
  const previousLeft = Math.max(0, sum.opening - onAccountPaid);

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={
          <Link href="/suppliers" className="hover:text-brand-primary">
            Suppliers & payables
          </Link>
        }
        title={supplier.name}
        description={`${supplier.companyName} · ${productCount} products · terms ${supplier.creditDays ?? 30} days`}
        actions={
          <>
            {can("purchases", "create") && (
              <Link href={`/purchases/new?supplier=${id}`} className={btn.secondary}>
                <Plus className="size-4" aria-hidden />
                New purchase order
              </Link>
            )}
            {canPay && (
              <button className={btn.primary} onClick={() => setPaying({})}>
                <Wallet className="size-4" aria-hidden />
                Record payment
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label={sum.balance < 0 ? "Advance with supplier" : "Balance due"}
          value={formatCurrency(Math.abs(sum.balance))}
          hint={sum.opening > 0 ? `Includes ${formatCurrency(previousLeft)} previous balance` : "Across all orders"}
          icon={Wallet}
          tone={sum.balance > 0 ? "amber" : "slate"}
        />
        <StatCard
          label="Overdue"
          value={formatCurrency(sum.overdue)}
          hint={sum.overdue > 0 ? "Past payment terms" : "Nothing overdue"}
          icon={AlertTriangle}
          tone={sum.overdue > 0 ? "rose" : "slate"}
        />
        <StatCard label="On order" value={formatCurrency(sum.onOrder)} hint={`${sum.openOrders} open ${sum.openOrders === 1 ? "order" : "orders"}`} icon={Truck} tone="blue" />
        <StatCard label="Paid to date" value={formatCurrency(sum.paid)} hint={`Billed ${formatCurrency(sum.billed)}`} icon={Receipt} tone="slate" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0 overflow-hidden">
          <div className="px-3 pt-1 sm:px-4">
            <Tabs
              label="Supplier records"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "ORDERS", label: "Purchase orders", count: orders.length, icon: ClipboardList },
                { id: "PAYMENTS", label: "Payments", count: ownPayments.length, icon: Wallet },
                { id: "STATEMENT", label: "Statement", icon: FileText },
              ]}
            />
          </div>

          {tab === "ORDERS" &&
            (orders.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No purchase orders yet" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                    <tr>
                      <th className="px-4 py-2.5">PO</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Order total</th>
                      <th className="px-3 py-2.5 text-right">Billed</th>
                      <th className="px-3 py-2.5 text-right">Paid</th>
                      <th className="px-3 py-2.5 text-right">Due</th>
                      <th className="px-4 py-2.5">Payment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {orderPager.items.map(({ po, t }) => (
                      <tr key={po.id} onClick={() => router.push(`/purchases/${po.id}`)} className="cursor-pointer align-top transition hover:bg-surface/70">
                        <td className="px-4 py-3">
                          <Link href={`/purchases/${po.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-brand-primary hover:underline">
                            {po.id}
                          </Link>
                          <p className="flex flex-wrap items-center gap-1.5 text-xs text-apptext-secondary">
                            {formatDay(po.orderDate)} <LateTag days={t.lateDays} />
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <PoStatusBadge po={po} />
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">{formatCurrency(t.ordered)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{t.billed > 0 ? formatCurrency(t.billed) : "—"}</td>
                        <td className="px-3 py-3 text-right tabular-nums text-emerald-700">{t.paid > 0 ? formatCurrency(t.paid) : "—"}</td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {t.due > 0 ? (
                            <span className="font-semibold text-rose-700">{formatCurrency(t.due)}</span>
                          ) : t.advance > 0 ? (
                            <span className="text-xs font-medium text-violet-700">Adv. {formatCurrency(t.advance)}</span>
                          ) : (
                            "—"
                          )}
                          {t.dueDate && t.due > 0 && <p className="text-xs text-apptext-secondary">by {formatDay(t.dueDate)}</p>}
                        </td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex flex-col items-start gap-1">
                            {po.status !== "DRAFT" && po.status !== "CANCELLED" && <PaymentBadge state={t.payment} />}
                            <OverdueTag days={t.overdueDays} />
                            {canPay && t.due > 0 && (
                              <button className="text-xs font-medium text-brand-blue hover:underline" onClick={() => setPaying({ po: po.id })}>
                                Pay {formatCurrency(t.due)}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination {...orderPager.props} />
              </div>
            ))}

          {tab === "PAYMENTS" &&
            (ownPayments.length === 0 ? (
              <EmptyState icon={Wallet} title="No payments yet" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                    <tr>
                      <th className="px-4 py-2.5">Payment</th>
                      <th className="px-3 py-2.5">For</th>
                      <th className="px-3 py-2.5">Method</th>
                      <th className="px-3 py-2.5">Paid from</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paymentPager.items.map((p) => (
                      <tr key={p.id} className="align-top">
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-semibold text-apptext-primary">{p.id}</p>
                          <p className="text-xs text-apptext-secondary">
                            {formatDay(p.date)} · {p.recordedBy.split(" (")[0]}
                          </p>
                          {p.note && <p className="text-xs text-apptext-secondary">{p.note}</p>}
                        </td>
                        <td className="px-3 py-3 text-xs">
                          {p.purchaseOrderId ? (
                            <Link href={`/purchases/${p.purchaseOrderId}`} className="font-mono font-medium text-brand-blue hover:underline">
                              {p.purchaseOrderId}
                            </Link>
                          ) : (
                            <span className="text-apptext-secondary">On account</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs">
                          <p className="font-medium text-apptext-primary">{PAYMENT_METHOD_META[p.method].label}</p>
                          {p.reference && <p className="font-mono text-apptext-secondary">{p.reference}</p>}
                        </td>
                        <td className="px-3 py-3 text-xs text-apptext-secondary">{mockFinancialAccounts.find((a) => a.id === p.accountId)?.accountName ?? "—"}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-emerald-700">{formatCurrency(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination {...paymentPager.props} />
              </div>
            ))}

          {tab === "STATEMENT" && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                  <tr>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Description</th>
                    <th className="px-3 py-2.5">Reference</th>
                    <th className="px-3 py-2.5 text-right">Bill (+)</th>
                    <th className="px-3 py-2.5 text-right">Paid (−)</th>
                    <th className="px-4 py-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerPager.items.map((r) => (
                    <tr key={r.key} className={cn(r.kind === "OPENING" && "bg-surface/60")}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-apptext-secondary">{r.kind === "OPENING" ? "—" : formatDay(r.date)}</td>
                      <td className="px-3 py-2.5 text-apptext-primary">{r.description}</td>
                      <td className="px-3 py-2.5 font-mono text-xs text-apptext-secondary">
                        {r.purchaseOrderId ? (
                          <Link href={`/purchases/${r.purchaseOrderId}`} className="hover:text-brand-blue hover:underline">
                            {r.reference}
                          </Link>
                        ) : (
                          r.reference
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{r.debit > 0 ? formatCurrency(r.debit) : ""}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{r.credit > 0 ? formatCurrency(r.credit) : ""}</td>
                      <td className={cn("px-4 py-2.5 text-right font-semibold tabular-nums", r.balance > 0 ? "text-apptext-primary" : "text-emerald-700")}>
                        {formatCurrency(r.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-surface/60">
                  <tr>
                    <td colSpan={5} className="px-4 py-2.5 text-right font-semibold">
                      Closing balance
                    </td>
                    <td className={cn("px-4 py-2.5 text-right text-base font-bold tabular-nums", sum.balance > 0 ? "text-rose-700" : "text-emerald-700")}>
                      {formatCurrency(sum.balance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
              <Pagination {...ledgerPager.props} />
            </div>
          )}
        </Card>

        <div className="space-y-5">
          <Card>
            <div className="space-y-2 p-4 text-sm">
              <h2 className="font-semibold text-apptext-primary">Contact</h2>
              <p className="font-medium text-apptext-primary">{supplier.contactPerson}</p>
              <a href={`tel:${supplier.phone}`} className="flex items-center gap-2 text-brand-blue hover:underline">
                <Phone className="size-4" aria-hidden />
                <span className="font-mono">{supplier.phone}</span>
              </a>
              {supplier.email && (
                <a href={`mailto:${supplier.email}`} className="flex items-center gap-2 text-brand-blue hover:underline">
                  <Mail className="size-4" aria-hidden />
                  {supplier.email}
                </a>
              )}
              <p className="flex items-start gap-2 text-apptext-secondary">
                <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
                {supplier.address}
              </p>
            </div>
          </Card>

          <Card>
            <div className="p-4">
              <h2 className="mb-2 text-sm font-semibold text-apptext-primary">What you owe</h2>
              {sum.balance <= 0 && ordersWithDue.length === 0 ? (
                <p className="text-sm text-emerald-700">Nothing due. All settled.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {previousLeft > 0 && (
                    <li className="flex justify-between gap-2">
                      <span className="text-apptext-secondary">Previous balance</span>
                      <span className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(previousLeft)}</span>
                    </li>
                  )}
                  {ordersWithDue.map(({ po, t }) => (
                    <li key={po.id} className="flex items-start justify-between gap-2">
                      <span>
                        <Link href={`/purchases/${po.id}`} className="font-mono text-brand-blue hover:underline">
                          {po.id}
                        </Link>
                        <span className="block text-xs text-apptext-secondary">{t.dueDate ? `due ${formatDay(t.dueDate)}` : ""}</span>
                      </span>
                      <span className="text-right">
                        <span className={cn("block font-semibold tabular-nums", t.overdueDays > 0 ? "text-rose-700" : "text-apptext-primary")}>
                          {formatCurrency(t.due)}
                        </span>
                        <OverdueTag days={t.overdueDays} />
                      </span>
                    </li>
                  ))}
                  {orders.filter((o) => o.t.advance > 0).map(({ po, t }) => (
                    <li key={po.id} className="flex justify-between gap-2">
                      <Link href={`/purchases/${po.id}`} className="font-mono text-brand-blue hover:underline">
                        {po.id}
                      </Link>
                      <span className="text-xs font-medium tabular-nums text-violet-700">− {formatCurrency(t.advance)} advance</span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-2 border-t border-slate-100 pt-2 font-semibold">
                    <span>Total</span>
                    <span className="tabular-nums text-rose-700">{formatCurrency(sum.balance)}</span>
                  </li>
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>

      {paying && <RecordPaymentModal supplierId={id} purchaseOrderId={paying.po} onClose={() => setPaying(null)} />}
    </div>
  );
}
