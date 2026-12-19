"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Banknote,
  ChevronDown,
  History,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Receipt,
  RotateCcw,
  ShoppingBag,
  UserRound,
  Wallet,
} from "lucide-react";
import { Order } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDateTime, formatDay } from "@/lib/inventory";
import { PAYMENT_CHANNEL_LABEL } from "@/lib/orders";
import { Badge, btn, EmptyState, Modal, Tabs } from "@/components/ui";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { CUSTOMER_TYPE_LABEL, CustomerAccount, daysSince, initials, METHOD_TONE, PaymentRow, PurchaseRow, StatementRow, STATUS_STYLE } from "./account";

type Tab = "history" | "purchases" | "payments" | "profile";

export function CustomerDetailsModal({
  account,
  onClose,
  onEdit,
  onCollect,
  canCollect,
  canEdit,
}: {
  account: CustomerAccount;
  onClose: () => void;
  onEdit: () => void;
  onCollect: (order?: Order) => void;
  canCollect: boolean;
  canEdit: boolean;
}) {
  const [tab, setTab] = useState<Tab>("history");
  const c = account.customer;
  const st = STATUS_STYLE[account.status];
  const creditLeft = c.creditLimit > 0 ? Math.max(0, c.creditLimit - account.totalDue) : 0;

  return (
    <Modal
      size="xl"
      title="Customer details"
      subtitle={c.businessName}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Close
          </button>
          {canEdit && (
            <button onClick={onEdit} className={btn.secondary}>
              <Pencil className="size-4" aria-hidden /> Edit customer
            </button>
          )}
          {canCollect && account.collectable > 0 && (
            <button onClick={() => onCollect()} className={btn.success}>
              <Banknote className="size-4" aria-hidden /> Collect payment
            </button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {/* Who */}
        <div className={cn("rounded-2xl border p-4 sm:p-5", st.card)}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <span className={cn("flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white text-lg font-bold shadow-sm", st.accent)}>{initials(c.businessName)}</span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold text-apptext-primary">{c.businessName}</h3>
                <Badge className={st.badge}>{st.label}</Badge>
              </div>
              <p className="text-sm text-apptext-secondary">
                {c.ownerName} · {CUSTOMER_TYPE_LABEL[c.customerType]} · customer since {formatDay(c.createdAt)}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1.5 text-apptext-primary hover:underline">
                  <Phone className="size-3.5 text-slate-400" aria-hidden /> {c.phone}
                </a>
                <a
                  href={`https://wa.me/${(c.whatsappNumber ?? c.phone).replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-apptext-primary hover:underline"
                >
                  <MessageCircle className="size-3.5 text-emerald-600" aria-hidden /> WhatsApp
                </a>
                {c.email && (
                  <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1.5 text-apptext-primary hover:underline">
                    <Mail className="size-3.5 text-slate-400" aria-hidden /> {c.email}
                  </a>
                )}
              </div>
              <p className="flex items-start gap-1.5 text-sm text-apptext-secondary">
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden /> {c.address.fullAddress}
              </p>
            </div>
          </div>
        </div>

        {/* Money at a glance */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Current due" value={formatCurrency(account.totalDue)} tone="bg-rose-50 border-rose-100 text-rose-700" hint={account.oldestDueDays ? `Oldest ${account.oldestDueDays} days` : "Nothing owed"} />
          <Tile label="Total bought" value={formatCurrency(account.totalBought)} tone="bg-sky-50 border-sky-100 text-sky-800" hint={`${account.purchases.length} invoice${account.purchases.length === 1 ? "" : "s"}`} />
          <Tile label="Total paid" value={formatCurrency(account.totalPaid)} tone="bg-emerald-50 border-emerald-100 text-emerald-700" hint={`${account.payments.length} payment${account.payments.length === 1 ? "" : "s"}`} />
          <Tile
            label="Credit left"
            value={c.creditLimit > 0 ? formatCurrency(creditLeft) : "Cash only"}
            tone="bg-violet-50 border-violet-100 text-violet-700"
            hint={c.creditLimit > 0 ? `Limit ${formatCurrency(c.creditLimit)}` : "No credit limit set"}
          />
        </div>

        <Tabs
          label="Customer sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "history", label: "Account history", icon: History, count: account.statement.length },
            { id: "purchases", label: "Purchases", icon: ShoppingBag, count: account.purchases.length },
            { id: "payments", label: "Payments", icon: Wallet, count: account.payments.length },
            { id: "profile", label: "Profile", icon: UserRound },
          ]}
        />

        {tab === "history" && <Statement rows={account.statement} />}
        {tab === "purchases" && <Purchases account={account} canCollect={canCollect} onCollect={onCollect} />}
        {tab === "payments" && <Payments rows={account.payments} />}
        {tab === "profile" && <Profile account={account} />}
      </div>
    </Modal>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: string }) {
  return (
    <div className={cn("rounded-xl border p-3", tone)}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums">{value}</p>
      {hint && <p className="text-xs opacity-70">{hint}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Account history: every purchase, payment and credit with balance   */
/* ------------------------------------------------------------------ */

const ROW_STYLE: Record<StatementRow["kind"], { icon: React.ElementType; tone: string }> = {
  OPENING: { icon: History, tone: "bg-slate-100 text-slate-600" },
  PURCHASE: { icon: ShoppingBag, tone: "bg-sky-100 text-sky-700" },
  PAYMENT: { icon: Wallet, tone: "bg-emerald-100 text-emerald-700" },
  CREDIT: { icon: RotateCcw, tone: "bg-violet-100 text-violet-700" },
};

function Statement({ rows }: { rows: StatementRow[] }) {
  const newestFirst = [...rows].reverse();
  const pager = usePagination(newestFirst, { itemLabel: "entries" });
  if (!rows.length) return <EmptyState icon={History} title="No history yet" description="Purchases and payments will show here." />;
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
      <p className="border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-xs text-apptext-secondary">Newest first. Balance is what the customer owed after each entry.</p>
      <ul className="divide-y divide-slate-100">
        {pager.items.map((r) => {
          const s = ROW_STYLE[r.kind];
          const Icon = s.icon;
          return (
            <li key={r.id} className="flex items-center gap-3 px-4 py-3">
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", s.tone)}>
                <Icon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-apptext-primary">
                  {r.orderId && r.kind === "PURCHASE" ? (
                    <Link href={`/orders/${r.orderId}`} className="hover:underline">
                      {r.title}
                    </Link>
                  ) : (
                    r.title
                  )}
                  {r.method && <Badge className={cn("ml-2 align-middle", METHOD_TONE[r.method])}>{PAYMENT_CHANNEL_LABEL[r.method]}</Badge>}
                </p>
                <p className="truncate text-xs text-apptext-secondary">
                  {r.kind === "OPENING" ? "Before first recorded sale" : formatDateTime(r.at)}
                  {r.detail && ` · ${r.detail}`}
                </p>
              </div>
              <div className="text-right">
                <p className={cn("text-sm font-semibold tabular-nums", r.debit ? "text-rose-600" : "text-emerald-600")}>
                  {r.debit ? `+ ${formatCurrency(r.debit)}` : `− ${formatCurrency(r.credit)}`}
                </p>
                <p className="text-xs tabular-nums text-apptext-secondary">Balance {formatCurrency(r.balance)}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <Pagination {...pager.props} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Purchases: what they bought, when, and what is still due            */
/* ------------------------------------------------------------------ */

const PURCHASE_STATE: Record<PurchaseRow["state"], { label: string; badge: string }> = {
  PAID: { label: "Paid", badge: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  PART: { label: "Part paid", badge: "border-amber-200 bg-amber-50 text-amber-700" },
  DUE: { label: "On credit", badge: "border-rose-200 bg-rose-50 text-rose-700" },
};

function Purchases({ account, canCollect, onCollect }: { account: CustomerAccount; canCollect: boolean; onCollect: (o: Order) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [onlyDue, setOnlyDue] = useState(false);
  const list = onlyDue ? account.purchases.filter((p) => p.due > 0) : account.purchases;
  const pager = usePagination(list, { itemLabel: "invoices", resetKey: [onlyDue] });
  const paymentsFor = (orderId: string) =>
    account.payments.flatMap((p) => p.allocations.filter((a) => a.orderId === orderId).map((a) => ({ at: p.at, amount: a.amount, method: p.method, id: p.id })));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-apptext-secondary">
          {account.purchases.filter((p) => p.due > 0).length} of {account.purchases.length} invoices still have due
          {account.openingLeft > 0 && ` · previous balance ${formatCurrency(account.openingLeft)}`}
        </p>
        <label className="inline-flex items-center gap-2 text-sm text-apptext-primary">
          <input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} className="size-4 rounded border-slate-300" />
          Show only unpaid
        </label>
      </div>
      {list.length === 0 ? (
        <EmptyState icon={ShoppingBag} title={onlyDue ? "No unpaid invoices" : "No purchases yet"} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
          <ul className="divide-y divide-slate-100">
            {pager.items.map((p) => {
              const s = PURCHASE_STATE[p.state];
              const expanded = open === p.order.id;
              const paid = expanded ? paymentsFor(p.order.id) : [];
              return (
                <li key={p.order.id}>
                  <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                    <button
                      onClick={() => setOpen(expanded ? null : p.order.id)}
                      aria-expanded={expanded}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <ChevronDown className={cn("size-4 shrink-0 text-slate-400 transition", expanded && "rotate-180")} aria-hidden />
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-apptext-primary">
                          <span className="font-mono">{p.order.orderNumber}</span>
                          <Badge className={s.badge}>{s.label}</Badge>
                          {p.due > 0 && <span className="text-xs text-apptext-secondary">{daysSince(p.at)} days</span>}
                        </p>
                        <p className="text-xs text-apptext-secondary">
                          Bought {formatDay(p.at)} · {p.order.items.length} item{p.order.items.length === 1 ? "" : "s"}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-4 pl-7 sm:pl-0">
                      <dl className="grid grid-cols-3 gap-4 text-right text-xs">
                        <div>
                          <dt className="text-apptext-secondary">Total</dt>
                          <dd className="font-semibold tabular-nums text-apptext-primary">{formatCurrency(p.total)}</dd>
                        </div>
                        <div>
                          <dt className="text-apptext-secondary">Paid</dt>
                          <dd className="font-semibold tabular-nums text-emerald-600">{formatCurrency(p.paid)}</dd>
                        </div>
                        <div>
                          <dt className="text-apptext-secondary">Due</dt>
                          <dd className={cn("font-semibold tabular-nums", p.due > 0 ? "text-rose-600" : "text-slate-400")}>{formatCurrency(p.due)}</dd>
                        </div>
                      </dl>
                      {canCollect && p.due > 0 && (
                        <button onClick={() => onCollect(p.order)} className={btn.small}>
                          <Banknote className="size-3.5" aria-hidden /> Collect
                        </button>
                      )}
                    </div>
                  </div>
                  {expanded && (
                    <div className="space-y-3 bg-slate-50/70 px-4 py-3 sm:pl-11">
                      <table className="w-full text-left text-sm">
                        <thead className="text-xs text-apptext-secondary">
                          <tr>
                            <th className="py-1 font-medium">Medicine</th>
                            <th className="py-1 text-right font-medium">Qty</th>
                            <th className="py-1 text-right font-medium">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                          {p.order.items.map((l) => (
                            <tr key={l.id}>
                              <td className="py-1.5">
                                {l.productName}
                                <span className="block text-xs text-apptext-secondary">{l.packSizeName}</span>
                              </td>
                              <td className="py-1.5 text-right tabular-nums">
                                {l.deliveredQuantity ?? l.quantity}
                                {(l.returnedQuantity ?? 0) > 0 && <span className="block text-xs text-amber-600">{l.returnedQuantity} returned</span>}
                              </td>
                              <td className="py-1.5 text-right tabular-nums">{formatCurrency(l.lineTotal)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div>
                        <p className="mb-1 text-xs font-semibold text-apptext-secondary">Payments on this invoice</p>
                        {paid.length === 0 ? (
                          <p className="text-xs text-apptext-secondary">No payment yet.</p>
                        ) : (
                          <ul className="space-y-1 text-sm">
                            {paid.map((x) => (
                              <li key={x.id} className="flex items-center justify-between gap-2">
                                <span className="text-apptext-secondary">
                                  {formatDateTime(x.at)} · {PAYMENT_CHANNEL_LABEL[x.method]}
                                </span>
                                <span className="font-medium tabular-nums text-emerald-600">{formatCurrency(x.amount)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <Link href={`/orders/${p.order.id}`} className="inline-block text-xs font-medium text-brand-primary hover:underline">
                        Open full order →
                      </Link>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination {...pager.props} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Payments: every due settlement with date, amount and method         */
/* ------------------------------------------------------------------ */

const SOURCE_LABEL: Record<PaymentRow["source"], string> = {
  DESK: "Collected at office",
  DELIVERY: "Paid to rider at delivery",
  ORDER: "Recorded on order",
};

function Payments({ rows }: { rows: PaymentRow[] }) {
  const pager = usePagination(rows, { itemLabel: "payments" });
  if (!rows.length) return <EmptyState icon={Wallet} title="No payments yet" />;
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
      <ul className="divide-y divide-slate-100">
        {pager.items.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
            <span className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 sm:flex">
              <Receipt className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-apptext-primary">{formatDateTime(p.at)}</p>
                <Badge className={METHOD_TONE[p.method]}>{PAYMENT_CHANNEL_LABEL[p.method]}</Badge>
                {p.receiptNo && <span className="font-mono text-xs text-apptext-secondary">{p.receiptNo}</span>}
              </div>
              <p className="text-xs text-apptext-secondary">
                {SOURCE_LABEL[p.source]}
                {p.by && ` · by ${p.by}`}
                {p.reference && ` · Ref ${p.reference}`}
              </p>
              <p className="text-xs text-apptext-secondary">
                Paid for:{" "}
                {p.allocations.map((a, i) => (
                  <span key={i} className="mr-2 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700">
                    {a.label} <span className="tabular-nums">{formatCurrency(a.amount)}</span>
                  </span>
                ))}
              </p>
              {p.note && <p className="text-xs italic text-apptext-secondary">“{p.note}”</p>}
            </div>
            <p className="text-base font-bold tabular-nums text-emerald-600 sm:text-right">{formatCurrency(p.amount)}</p>
          </li>
        ))}
      </ul>
      <Pagination {...pager.props} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

function Profile({ account }: { account: CustomerAccount }) {
  const c = account.customer;
  const rows: [string, React.ReactNode][] = [
    ["Business name", c.businessName],
    ["Owner", c.ownerName],
    ["Type", CUSTOMER_TYPE_LABEL[c.customerType]],
    ["Mobile", c.phone],
    ["WhatsApp", c.whatsappNumber ?? c.phone],
    ["Email", c.email ?? "—"],
    ["Address", c.address.fullAddress],
    ["Area", [c.address.upazilaArea, c.address.district, c.address.division].filter(Boolean).join(", ") || "—"],
    ["Landmark", c.address.landmark ?? "—"],
    ["Credit limit", c.creditLimit > 0 ? formatCurrency(c.creditLimit) : "Cash only"],
    ["Previous balance left", formatCurrency(account.openingLeft)],
    ["Open credit notes", account.creditTotal > 0 ? formatCurrency(account.creditTotal) : "—"],
    ["Account status", c.verificationStatus.replace("_", " ").toLowerCase().replace(/^\w/, (x) => x.toUpperCase())],
    ["Customer since", formatDay(c.createdAt)],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 rounded-xl border border-slate-200/80 bg-white p-4 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-apptext-secondary">{k}</dt>
          <dd className="break-words text-sm font-medium text-apptext-primary">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
