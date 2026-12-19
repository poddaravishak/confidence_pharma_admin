/**
 * Builds one customer's account from the app store: what they bought, what they paid,
 * and a running statement. Pure functions, no React.
 */
import { CreditNote, Customer, CustomerType, Order, PaymentChannel } from "@/lib/types";
import type { CustomerPayment } from "@/lib/store/AppStore";
import { OPS_TODAY } from "@/lib/db/operations-data";

export const CUSTOMER_TYPE_LABEL: Record<CustomerType, string> = {
  PHARMACY: "Pharmacy",
  CLINIC: "Clinic",
  DIAGNOSTIC_CENTER: "Diagnostic center",
  HOSPITAL: "Hospital",
  HEALTHCARE_BIZ: "Healthcare business",
  SURGICAL_STORE: "Surgical store",
};

export const METHOD_TONE: Record<PaymentChannel, string> = {
  CASH: "border-emerald-200 bg-emerald-50 text-emerald-700",
  BKASH: "border-pink-200 bg-pink-50 text-pink-700",
  NAGAD: "border-orange-200 bg-orange-50 text-orange-700",
  BANK: "border-sky-200 bg-sky-50 text-sky-700",
  CREDIT: "border-slate-200 bg-slate-50 text-slate-600",
};

const CHANNELS: PaymentChannel[] = ["CASH", "BKASH", "NAGAD", "BANK", "CREDIT"];
const round2 = (n: number) => Math.round(n * 100) / 100;

export const todayMs = new Date(`${OPS_TODAY}T12:00:00+06:00`).getTime();
export const daysSince = (iso: string) => Math.max(0, Math.floor((todayMs - new Date(iso).getTime()) / 86400000));

export const isBilled = (o: Order) => o.orderStatus === "DELIVERED" || o.orderStatus === "PARTIALLY_DELIVERED";

export interface PaymentRow {
  id: string;
  at: string;
  amount: number;
  method: PaymentChannel;
  reference?: string;
  receiptNo?: string;
  note?: string;
  by?: string;
  /** Where the money was taken: at the accounts desk, by the rider at the door, or on the order page. */
  source: "DESK" | "DELIVERY" | "ORDER";
  allocations: { orderId?: string; label: string; amount: number }[];
}

export interface PurchaseRow {
  order: Order;
  at: string;
  total: number;
  paid: number;
  due: number;
  state: "PAID" | "PART" | "DUE";
}

export interface StatementRow {
  id: string;
  at: string;
  kind: "OPENING" | "PURCHASE" | "PAYMENT" | "CREDIT";
  title: string;
  detail?: string;
  /** Adds to what the customer owes. */
  debit: number;
  /** Reduces what the customer owes. */
  credit: number;
  balance: number;
  orderId?: string;
  method?: PaymentChannel;
}

export type AccountStatus = "CLEAR" | "DUE" | "OVERDUE" | "OVER_LIMIT";

export interface CustomerAccount {
  customer: Customer;
  purchases: PurchaseRow[];
  payments: PaymentRow[];
  credits: CreditNote[];
  statement: StatementRow[];
  /** Previous balance as it was before any recorded settlement. */
  openingStart: number;
  /** Previous balance still unpaid (customer.currentDue). */
  openingLeft: number;
  invoiceDue: number;
  creditTotal: number;
  /** What can be collected now: previous balance + open invoices. */
  collectable: number;
  /** Current due after open credit notes. */
  totalDue: number;
  totalBought: number;
  totalPaid: number;
  lastPurchase?: PurchaseRow;
  lastPayment?: PaymentRow;
  /** Days since the oldest unpaid invoice was delivered (previous balance counts as 31+). */
  oldestDueDays: number;
  limitUsedPct: number;
  status: AccountStatus;
}

function paymentsFromOrder(o: Order, deskAllocated: number): PaymentRow[] {
  const rows: PaymentRow[] = [];
  let fromEvents = 0;
  (o.timeline ?? []).forEach((e, i) => {
    if (e.status !== "PAYMENT" || e.note?.startsWith("Receipt ")) return;
    const amount = Number(e.label.replace(/[^\d.]/g, "")) || 0;
    if (amount <= 0) return;
    const parts = (e.note ?? "").split(" · ");
    const method = (CHANNELS.includes(parts[0] as PaymentChannel) ? parts[0] : o.deliveryProof?.paymentMethod ?? "CASH") as PaymentChannel;
    fromEvents += amount;
    rows.push({
      id: `${o.id}-ev-${i}`,
      at: e.at,
      amount,
      method,
      reference: parts.slice(1).join(" · ") || undefined,
      by: e.by,
      source: e.label.includes("collected") ? "DELIVERY" : "ORDER",
      allocations: [{ orderId: o.id, label: o.orderNumber, amount }],
    });
  });
  // Money taken at the door on seeded orders has no payment event: show it from the delivery proof.
  const rest = round2(o.paidAmount - deskAllocated - fromEvents);
  if (rest > 0.5) {
    const m = o.deliveryProof?.paymentMethod;
    rows.push({
      id: `${o.id}-door`,
      at: o.deliveryProof?.capturedAt ?? o.deliveredAt ?? o.createdAt,
      amount: rest,
      method: m && m !== "CREDIT" ? m : "CASH",
      by: o.assignedRider?.name,
      source: "DELIVERY",
      allocations: [{ orderId: o.id, label: o.orderNumber, amount: rest }],
    });
  }
  return rows;
}

export function buildAccount(customer: Customer, orders: Order[], creditNotes: CreditNote[], desk: CustomerPayment[]): CustomerAccount {
  const mine = orders.filter((o) => o.customerId === customer.id && isBilled(o));
  const deskMine = desk.filter((p) => p.customerId === customer.id);

  const deskByOrder: Record<string, number> = {};
  for (const p of deskMine) for (const a of p.allocations) if (a.orderId) deskByOrder[a.orderId] = (deskByOrder[a.orderId] ?? 0) + a.amount;

  const purchases: PurchaseRow[] = mine
    .map((o) => ({
      order: o,
      at: o.deliveredAt ?? o.createdAt,
      total: o.grandTotal,
      paid: o.paidAmount,
      due: o.dueAmount,
      state: (o.dueAmount <= 0 ? "PAID" : o.paidAmount > 0 ? "PART" : "DUE") as PurchaseRow["state"],
    }))
    .sort((a, b) => b.at.localeCompare(a.at));

  const payments: PaymentRow[] = [
    ...deskMine.map((p) => ({
      id: p.id,
      at: p.at,
      amount: p.amount,
      method: p.method,
      reference: p.reference,
      receiptNo: p.receiptNo,
      note: p.note,
      by: p.by,
      source: "DESK" as const,
      allocations: p.allocations,
    })),
    ...mine.flatMap((o) => paymentsFromOrder(o, deskByOrder[o.id] ?? 0)),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const credits = creditNotes.filter((n) => n.customerId === customer.id && n.status === "ISSUED");
  const creditTotal = round2(credits.reduce((s, n) => s + n.amount, 0));
  const openingLeft = customer.currentDue;
  const openingPaid = deskMine.reduce((s, p) => s + p.allocations.filter((a) => !a.orderId).reduce((x, a) => x + a.amount, 0), 0);
  const openingStart = round2(openingLeft + openingPaid);
  const invoiceDue = round2(mine.reduce((s, o) => s + o.dueAmount, 0));
  const collectable = round2(openingLeft + invoiceDue);
  const totalDue = round2(Math.max(0, collectable - creditTotal));
  const totalBought = round2(purchases.reduce((s, p) => s + p.total, 0));
  const totalPaid = round2(payments.reduce((s, p) => s + p.amount, 0));

  // Statement, oldest first with a running balance.
  const events: Omit<StatementRow, "balance">[] = [
    ...purchases.map((p) => ({
      id: `buy-${p.order.id}`,
      at: p.at,
      kind: "PURCHASE" as const,
      title: `Bought · ${p.order.orderNumber}`,
      detail: `${p.order.items.length} item${p.order.items.length === 1 ? "" : "s"}${p.order.orderStatus === "PARTIALLY_DELIVERED" ? " · part delivered" : ""}`,
      debit: p.total,
      credit: 0,
      orderId: p.order.id,
    })),
    ...payments.map((p) => ({
      id: `pay-${p.id}`,
      at: p.at,
      kind: "PAYMENT" as const,
      title: p.source === "DELIVERY" ? "Paid at delivery" : "Payment received",
      detail: p.allocations.map((a) => a.label).join(", "),
      debit: 0,
      credit: p.amount,
      method: p.method,
    })),
    ...credits.map((n) => ({
      id: `cn-${n.id}`,
      at: n.createdAt,
      kind: "CREDIT" as const,
      title: `Credit note · ${n.creditNoteNumber}`,
      detail: n.reason,
      debit: 0,
      credit: n.amount,
      orderId: n.orderId,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  let balance = openingStart;
  const statement: StatementRow[] = [];
  if (openingStart > 0) {
    statement.push({ id: "opening", at: customer.createdAt, kind: "OPENING", title: "Previous balance", detail: "Due brought forward", debit: openingStart, credit: 0, balance });
  }
  for (const e of events) {
    balance = round2(balance + e.debit - e.credit);
    statement.push({ ...e, balance });
  }

  const unpaid = purchases.filter((p) => p.due > 0);
  const oldestInvoice = unpaid.length ? Math.max(...unpaid.map((p) => daysSince(p.at))) : 0;
  const oldestDueDays = openingLeft > 0 ? Math.max(31, oldestInvoice) : oldestInvoice;
  const limitUsedPct = customer.creditLimit > 0 ? Math.round((totalDue / customer.creditLimit) * 100) : 0;
  const status: AccountStatus =
    totalDue <= 0 ? "CLEAR" : customer.creditLimit > 0 && totalDue > customer.creditLimit ? "OVER_LIMIT" : oldestDueDays > 30 ? "OVERDUE" : "DUE";

  return {
    customer,
    purchases,
    payments,
    credits,
    statement,
    openingStart,
    openingLeft,
    invoiceDue,
    creditTotal,
    collectable,
    totalDue,
    totalBought,
    totalPaid,
    lastPurchase: purchases[0],
    lastPayment: payments[0],
    oldestDueDays,
    limitUsedPct,
    status,
  };
}

/** Same order the store uses: previous balance first, then the oldest invoices. */
export function previewAllocation(acc: CustomerAccount, amount: number) {
  let left = round2(amount);
  const out: { label: string; amount: number; clears: boolean }[] = [];
  if (acc.openingLeft > 0 && left > 0) {
    const p = Math.min(left, acc.openingLeft);
    out.push({ label: "Previous balance", amount: p, clears: p >= acc.openingLeft });
    left = round2(left - p);
  }
  const open = acc.purchases.filter((p) => p.due > 0).sort((a, b) => a.at.localeCompare(b.at));
  for (const p of open) {
    if (left <= 0) break;
    const x = Math.min(left, p.due);
    out.push({ label: p.order.orderNumber, amount: x, clears: x >= p.due });
    left = round2(left - x);
  }
  return out;
}

export const STATUS_STYLE: Record<AccountStatus, { label: string; card: string; badge: string; accent: string }> = {
  CLEAR: {
    label: "All paid",
    card: "border-emerald-100 bg-emerald-50/70",
    badge: "border-emerald-200 bg-white text-emerald-700",
    accent: "text-emerald-700",
  },
  DUE: {
    label: "Has due",
    card: "border-sky-100 bg-sky-50/70",
    badge: "border-sky-200 bg-white text-sky-700",
    accent: "text-sky-800",
  },
  OVERDUE: {
    label: "Due over 30 days",
    card: "border-amber-100 bg-amber-50/70",
    badge: "border-amber-200 bg-white text-amber-700",
    accent: "text-amber-800",
  },
  OVER_LIMIT: {
    label: "Over credit limit",
    card: "border-rose-100 bg-rose-50/70",
    badge: "border-rose-200 bg-white text-rose-700",
    accent: "text-rose-700",
  },
};

export const initials = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "C";
