/**
 * Purchasing maths: order totals, what was billed (received), paid and due,
 * delivery / payment status and the supplier statement.
 *
 * Accounting rule: a supplier bill is created by RECEIVING goods, not by
 * ordering them. So "due" on an order = value of goods received − payments
 * made against that order. Paying before delivery shows as an advance.
 */
import type {
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderStatus,
  Supplier,
  SupplierPayment,
  SupplierPaymentMethod,
} from "@/lib/types";

const round2 = (n: number) => Math.round(n * 100) / 100;
const DAY_MS = 86_400_000;

/** Today's date (YYYY-MM-DD, this computer's time zone) for order, payment and due dates. */
export const PURCHASE_TODAY = new Date().toLocaleDateString("en-CA");

export function addDays(date: string, days: number): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (new Date(`${b.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${a.slice(0, 10)}T00:00:00Z`).getTime()) / DAY_MS
  );
}

/* ------------------------------------------------------------------ */
/* Lines                                                               */
/* ------------------------------------------------------------------ */

export const lineOrderedBase = (l: PurchaseOrderLine) => l.quantity * l.factor;
export const linePendingBase = (l: PurchaseOrderLine) => Math.max(0, lineOrderedBase(l) - l.receivedBase);
export const lineAmount = (l: PurchaseOrderLine) => round2(l.quantity * l.rate);
/** Cost of one base unit on this line */
export const lineBaseCost = (l: PurchaseOrderLine) => (l.factor > 0 ? l.rate / l.factor : 0);
export const lineReceivedValue = (l: PurchaseOrderLine) => round2(l.receivedBase * lineBaseCost(l));

/* ------------------------------------------------------------------ */
/* Status meta                                                         */
/* ------------------------------------------------------------------ */

export const PO_STATUS_META: Record<PurchaseOrderStatus, { label: string; badge: string; hint: string }> = {
  DRAFT: { label: "Draft", badge: "bg-slate-100 text-slate-600 border-slate-200", hint: "Not sent to the supplier yet" },
  ORDERED: { label: "Ordered", badge: "bg-blue-50 text-brand-primary border-blue-200", hint: "Waiting for delivery" },
  PARTIALLY_RECEIVED: { label: "Partly received", badge: "bg-amber-50 text-amber-800 border-amber-200", hint: "Some goods still to come" },
  RECEIVED: { label: "Received", badge: "bg-emerald-50 text-emerald-700 border-emerald-200", hint: "All goods received" },
  CANCELLED: { label: "Cancelled", badge: "bg-slate-100 text-slate-500 border-slate-200", hint: "Order cancelled" },
};

export const poStatusLabel = (po: PurchaseOrder) =>
  po.status === "RECEIVED" && po.closedShort ? "Closed short" : PO_STATUS_META[po.status].label;

export type PaymentState = "NOT_BILLED" | "UNPAID" | "PARTIAL" | "PAID" | "ADVANCE";

export const PAYMENT_STATE_META: Record<PaymentState, { label: string; badge: string }> = {
  NOT_BILLED: { label: "Not billed", badge: "bg-slate-50 text-slate-500 border-slate-200" },
  UNPAID: { label: "Unpaid", badge: "bg-rose-50 text-rose-700 border-rose-200" },
  PARTIAL: { label: "Partly paid", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  PAID: { label: "Paid", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  ADVANCE: { label: "Advance paid", badge: "bg-violet-50 text-violet-700 border-violet-200" },
};

export const PAYMENT_METHOD_META: Record<SupplierPaymentMethod, { label: string; refLabel: string; needsRef: boolean }> = {
  CASH: { label: "Cash", refLabel: "Receipt / voucher no.", needsRef: false },
  BANK_TRANSFER: { label: "Bank transfer", refLabel: "Transaction / NPSB ref.", needsRef: true },
  CHEQUE: { label: "Cheque", refLabel: "Cheque no.", needsRef: true },
  BKASH: { label: "bKash", refLabel: "bKash TrxID", needsRef: true },
  NAGAD: { label: "Nagad", refLabel: "Nagad TrxID", needsRef: true },
};

/**
 * What this supplier last charged for this medicine, per smallest unit (e.g.
 * per Tablet), from the newest non-cancelled order. Any supplier can supply any
 * medicine; each keeps its own price. null when never bought from them.
 */
export function lastSupplierBaseRate(orders: PurchaseOrder[], supplierId: string, itemId: string): number | null {
  if (!supplierId) return null;
  let best: { at: string; rate: number } | null = null;
  for (const po of orders) {
    if (po.supplierId !== supplierId || po.status === "CANCELLED") continue;
    const at = po.orderDate + (po.createdAt ?? "");
    for (const l of po.lines) {
      if (l.itemId !== itemId || !(l.rate > 0)) continue;
      if (!best || at > best.at) best = { at, rate: lineBaseCost(l) };
    }
  }
  return best ? best.rate : null;
}

/** Medicines ever ordered from this supplier (newest first). */
export function supplierItemIds(orders: PurchaseOrder[], supplierId: string): string[] {
  if (!supplierId) return [];
  const seen = new Map<string, string>();
  for (const po of orders) {
    if (po.supplierId !== supplierId || po.status === "CANCELLED") continue;
    for (const l of po.lines) if ((seen.get(l.itemId) ?? "") < po.orderDate) seen.set(l.itemId, po.orderDate);
  }
  return [...seen.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
}

/** The order number to show people (the server's PO number, not its internal id). */
export const poLabel = (po: Pick<PurchaseOrder, "id" | "poNumber">) => po.poNumber || po.id;

export const isOpen = (po: PurchaseOrder) => po.status === "ORDERED" || po.status === "PARTIALLY_RECEIVED";

/* ------------------------------------------------------------------ */
/* Order totals                                                        */
/* ------------------------------------------------------------------ */

export interface PoTotals {
  /** Value of everything ordered */
  ordered: number;
  /** Value of goods received = the supplier bill */
  billed: number;
  /** Ordered value still to arrive (0 once closed or cancelled) */
  pendingValue: number;
  paid: number;
  /** billed − paid, never negative */
  due: number;
  /** paid − billed, never negative */
  advance: number;
  /** 0–100, by base units */
  receivedPct: number;
  payment: PaymentState;
  /** Date the bill must be paid by (last delivery + terms) */
  dueDate: string | null;
  /** Days past the due date with money still owed */
  overdueDays: number;
  /** Days past the expected delivery date with goods still to come */
  lateDays: number;
  lastReceiptDate: string | null;
}

export function poPayments(po: PurchaseOrder, payments: SupplierPayment[]) {
  return payments.filter((p) => p.purchaseOrderId === po.id);
}

export function poTotals(po: PurchaseOrder, payments: SupplierPayment[], today = PURCHASE_TODAY): PoTotals {
  const ordered = round2(po.lines.reduce((s, l) => s + lineAmount(l), 0));
  const billed = round2(po.lines.reduce((s, l) => s + lineReceivedValue(l), 0));
  const paid = round2(poPayments(po, payments).reduce((s, p) => s + p.amount, 0));
  const orderedBase = po.lines.reduce((s, l) => s + lineOrderedBase(l), 0);
  const receivedBase = po.lines.reduce((s, l) => s + Math.min(l.receivedBase, lineOrderedBase(l)), 0);
  const stillComing = isOpen(po);
  const pendingValue = stillComing ? Math.max(0, round2(ordered - billed)) : 0;
  const due = Math.max(0, round2(billed - paid));
  const advance = Math.max(0, round2(paid - billed));

  const payment: PaymentState =
    billed <= 0 ? (paid > 0 ? "ADVANCE" : "NOT_BILLED") : advance > 0 ? "ADVANCE" : due <= 0 ? "PAID" : paid > 0 ? "PARTIAL" : "UNPAID";

  const lastReceiptDate = po.receipts.length ? po.receipts.map((r) => r.date).sort().at(-1)! : null;
  const dueDate = lastReceiptDate ? addDays(lastReceiptDate, po.paymentTermsDays) : null;
  const overdueDays = dueDate && due > 0 ? Math.max(0, daysBetween(dueDate, today)) : 0;
  const lateDays = stillComing ? Math.max(0, daysBetween(po.expectedDate, today)) : 0;

  return {
    ordered,
    billed,
    pendingValue,
    paid,
    due,
    advance,
    receivedPct: orderedBase > 0 ? Math.min(100, Math.round((receivedBase / orderedBase) * 100)) : 0,
    payment,
    dueDate,
    overdueDays,
    lateDays,
    lastReceiptDate,
  };
}

/* ------------------------------------------------------------------ */
/* Supplier balance & statement                                        */
/* ------------------------------------------------------------------ */

export interface SupplierSummary {
  /** Balance from before purchase orders were tracked */
  opening: number;
  billed: number;
  paid: number;
  /** opening + billed − paid (negative = supplier owes us / advance) */
  balance: number;
  /** Money owed on orders that are past their due date */
  overdue: number;
  /** Ordered value not yet delivered */
  onOrder: number;
  openOrders: number;
  orders: number;
  lastOrderDate: string | null;
}

/**
 * The supplier's balance from before the orders loaded here. The server keeps
 * `currentPayable` as the running balance (bills added on delivery, payments
 * taken off), so the earlier part is that balance minus these orders' bills
 * plus these payments.
 */
export function supplierOpening(supplier: Supplier, orders: PurchaseOrder[], payments: SupplierPayment[]): number {
  let billed = 0;
  for (const po of orders) if (po.supplierId === supplier.id) billed += po.lines.reduce((s, l) => s + lineReceivedValue(l), 0);
  const paid = payments.filter((p) => p.supplierId === supplier.id).reduce((s, p) => s + p.amount, 0);
  return round2(supplier.currentPayable - billed + paid);
}

export function supplierSummary(
  supplier: Supplier,
  orders: PurchaseOrder[],
  payments: SupplierPayment[],
  today = PURCHASE_TODAY
): SupplierSummary {
  const own = orders.filter((o) => o.supplierId === supplier.id);
  const ownPayments = payments.filter((p) => p.supplierId === supplier.id);
  let billed = 0;
  let overdue = 0;
  let onOrder = 0;
  for (const po of own) {
    const t = poTotals(po, ownPayments, today);
    billed += t.billed;
    onOrder += t.pendingValue;
    if (t.overdueDays > 0) overdue += t.due;
  }
  const paid = ownPayments.reduce((s, p) => s + p.amount, 0);
  const opening = supplierOpening(supplier, own, ownPayments);
  return {
    opening,
    billed: round2(billed),
    paid: round2(paid),
    balance: round2(opening + billed - paid),
    overdue: round2(overdue),
    onOrder: round2(onOrder),
    openOrders: own.filter((o) => o.status === "DRAFT" || isOpen(o)).length,
    orders: own.filter((o) => o.status !== "CANCELLED").length,
    lastOrderDate: own.filter((o) => o.status !== "CANCELLED").map((o) => o.orderDate).sort().at(-1) ?? null,
  };
}

export interface LedgerRow {
  key: string;
  date: string;
  kind: "OPENING" | "BILL" | "PAYMENT";
  description: string;
  reference: string;
  purchaseOrderId?: string;
  /** Increases what we owe */
  debit: number;
  /** Decreases what we owe */
  credit: number;
  balance: number;
}

/** Supplier statement: opening balance, one bill per delivery, every payment, running balance. */
export function supplierLedger(supplier: Supplier, orders: PurchaseOrder[], payments: SupplierPayment[]): LedgerRow[] {
  const rows: Omit<LedgerRow, "balance">[] = [];
  for (const po of orders.filter((o) => o.supplierId === supplier.id)) {
    for (const r of po.receipts) {
      const value = round2(r.lines.reduce((s, l) => s + l.value, 0));
      rows.push({
        key: r.id,
        date: r.date,
        kind: "BILL",
        description: `Goods received · ${r.lines.length} ${r.lines.length === 1 ? "item" : "items"}`,
        reference: `${po.id} · ${r.invoiceNo}`,
        purchaseOrderId: po.id,
        debit: value,
        credit: 0,
      });
    }
  }
  for (const p of payments.filter((x) => x.supplierId === supplier.id)) {
    rows.push({
      key: p.id,
      date: p.date,
      kind: "PAYMENT",
      description: `Payment · ${PAYMENT_METHOD_META[p.method].label}${p.reference ? ` (${p.reference})` : ""}`,
      reference: p.purchaseOrderId ? `${p.id} · ${p.purchaseOrderId}` : `${p.id} · on account`,
      purchaseOrderId: p.purchaseOrderId,
      debit: 0,
      credit: p.amount,
    });
  }
  // Same day: bills before payments so the running balance reads naturally.
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === "BILL" ? -1 : 1) - (b.kind === "BILL" ? -1 : 1));

  const opening = supplierOpening(supplier, orders, payments);
  let balance = opening;
  const out: LedgerRow[] = [
    {
      key: "opening",
      date: rows[0]?.date ?? PURCHASE_TODAY,
      kind: "OPENING",
      description: "Previous balance (before purchase orders)",
      reference: "—",
      debit: opening,
      credit: 0,
      balance,
    },
  ];
  for (const r of rows) {
    balance = round2(balance + r.debit - r.credit);
    out.push({ ...r, balance });
  }
  return out;
}
