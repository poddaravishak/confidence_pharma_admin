"use client";

import { apiErrorMessage } from "@/lib/api/types";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type {
  GoodsReceipt,
  PurchaseOrder,
  PurchaseOrderLine,
  SupplierPayment,
  SupplierPaymentMethod,
} from "@/lib/types";
import { seedPurchaseOrders, seedSupplierPayments } from "@/lib/db/purchase-data";
import { PURCHASE_TODAY, addDays, lineBaseCost, lineOrderedBase, linePendingBase } from "@/lib/purchases";
import { defaultPurchaseLevel } from "@/lib/units";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { useAppSelector } from "@/lib/redux/hooks";
import {
  useCancelPurchaseOrderMutation,
  useCloseShortPurchaseOrderMutation,
  useCreateDirectPurchaseMutation,
  useCreatePurchaseOrderMutation,
  useCreateSupplierMutation,
  usePlacePurchaseOrderMutation,
  usePurchaseOrdersQuery,
  useReceivePurchaseOrderMutation,
  useRecordSupplierPaymentMutation,
  useSupplierPaymentsQuery,
  useUpdatePurchaseOrderMutation,
} from "@/lib/api/procurementApi";
import { formatCurrency } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Inputs                                                              */
/* ------------------------------------------------------------------ */

export interface PoLineInput {
  /** Keep the id when editing an existing line */
  id?: string;
  itemId: string;
  unitName: string;
  factor: number;
  quantity: number;
  rate: number;
}

export interface PoInput {
  supplierId: string;
  warehouseId: string;
  orderDate: string;
  expectedDate: string;
  paymentTermsDays: number;
  supplierRef?: string;
  note?: string;
  lines: PoLineInput[];
}

export interface ReceiptLineInput {
  lineId: string;
  batchNumber: string;
  manufacturingDate?: string;
  expiryDate: string;
  location?: string;
  /** Base units */
  quantity: number;
}

export interface ReceiptInput {
  invoiceNo: string;
  warehouseId: string;
  date: string;
  note?: string;
  lines: ReceiptLineInput[];
}

/** Money handed to the supplier while placing the order. */
export interface PayNowInput {
  amount: number;
  method: SupplierPaymentMethod;
  reference?: string;
}

export interface PaymentInput {
  supplierId: string;
  purchaseOrderId?: string;
  date: string;
  amount: number;
  method: SupplierPaymentMethod;
  accountId?: string;
  reference?: string;
  note?: string;
}

interface PurchaseContextValue {
  purchaseOrders: PurchaseOrder[];
  poById: Record<string, PurchaseOrder>;
  payments: SupplierPayment[];

  /**
   * Saves the order on the server first and resolves to its id, or null when it
   * could not be saved (the reason is shown as a message).
   */
  createPurchaseOrder: (
    input: PoInput,
    opts?: { place?: boolean; source?: PurchaseOrder["source"]; payNow?: PayNowInput }
  ) => Promise<string | null>;
  /** Drafts only. Resolves once the server has the change. */
  updatePurchaseOrder: (id: string, input: PoInput) => Promise<boolean>;
  placeOrder: (id: string) => void;
  /** Receive goods against an ordered PO: posts stock and adds a bill. Returns the GRN id. */
  receivePurchaseOrder: (id: string, input: ReceiptInput) => string | null;
  /** Stop waiting for the rest; the order is billed for what arrived. */
  closeShort: (id: string, reason: string) => void;
  /** Only before anything is received */
  cancelPurchaseOrder: (id: string, reason: string) => void;
  /** Goods arrived without a PO: creates a received PO + GRN in one step. */
  recordDirectPurchase: (
    po: Omit<PoInput, "expectedDate" | "orderDate"> & { date: string },
    receipt: Omit<ReceiptInput, "lines" | "date"> & { lines: (Omit<ReceiptLineInput, "lineId"> & { lineIndex: number })[] },
    opts?: { payNow?: PayNowInput }
  ) => { poId: string; grnId: string } | null;
  /** Reorder screen: one draft PO per supplier in each item's purchase unit. */
  createDraftsFromReorder: (lines: { itemId: string; packs: number }[]) => Promise<string[]>;
  recordPayment: (input: PaymentInput) => string;
}

const PurchaseContext = createContext<PurchaseContextValue | null>(null);

export function usePurchases(): PurchaseContextValue {
  const ctx = useContext(PurchaseContext);
  if (!ctx) throw new Error("usePurchases must be used inside <PurchaseProvider>");
  return ctx;
}

const nowIso = () => new Date().toISOString();
/** "2611" from 2026-11-04 — matches the PO-YYMM-NNN numbering */
const yymm = (date: string) => date.slice(2, 4) + date.slice(5, 7);

const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export function PurchaseProvider({ children }: { children: React.ReactNode }) {
  const { receiveStock, itemById, supplierById, suppliers, warehouses, notify } = useInventory();
  const { currentUser, currentRole, logAudit } = useAppStore();
  const hasToken = useAppSelector((s) => Boolean(s.auth.accessToken));
  const actor = currentUser ? `${currentUser.name} (${currentRole?.name ?? "Staff"})` : "System";

  const poQuery = usePurchaseOrdersQuery(undefined, { skip: !hasToken });
  const payQuery = useSupplierPaymentsQuery(undefined, { skip: !hasToken });

  const [createPoMut] = useCreatePurchaseOrderMutation();
  const [updatePoMut] = useUpdatePurchaseOrderMutation();
  const [placePoMut] = usePlacePurchaseOrderMutation();
  const [receivePoMut] = useReceivePurchaseOrderMutation();
  const [closeShortMut] = useCloseShortPurchaseOrderMutation();
  const [cancelPoMut] = useCancelPurchaseOrderMutation();
  const [directPurchaseMut] = useCreateDirectPurchaseMutation();
  const [recordPayMut] = useRecordSupplierPaymentMutation();
  const [createSupplierMut] = useCreateSupplierMutation();

  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);

  const [resyncTick, setResyncTick] = useState(0);
  useEffect(() => {
    if (poQuery.data?.items) setPurchaseOrders(poQuery.data.items);
  }, [poQuery.data, resyncTick]);
  useEffect(() => {
    if (payQuery.data?.items) setPayments(payQuery.data.items);
  }, [payQuery.data, resyncTick]);

  /**
   * When the server refuses a change, the screen must not keep showing it as if it was saved:
   * put every list back to the last server copy and ask the server again.
   */
  const serverQueries = [poQuery, payQuery];
  const serverRef = useRef(serverQueries);
  serverRef.current = serverQueries;
  const resync = useCallback(() => {
    setResyncTick((t) => t + 1);
    for (const q of serverRef.current) {
      try {
        void q.refetch();
      } catch {
        /* query not started (signed out) */
      }
    }
  }, []);
  /** Error handler for a server call: says what was not saved and why, then shows the saved data again. */
  const failed = useCallback(
    (what: string) => (err: unknown) => {
      notify(`${what} was NOT saved: ${apiErrorMessage(err, "the server did not answer")}. The screen now shows the saved data again.`, "warning");
      resync();
    },
    [notify, resync]
  );

  const seq = useRef(100);
  const next = (prefix: string, date = PURCHASE_TODAY) => `${prefix}-${yymm(date)}-${String(++seq.current).padStart(3, "0")}`;

  const poById = useMemo(
    () => Object.fromEntries(purchaseOrders.map((p) => [p.id, p])) as Record<string, PurchaseOrder>,
    [purchaseOrders]
  );

  const patch = (id: string, fn: (po: PurchaseOrder) => PurchaseOrder) =>
    setPurchaseOrders((prev) => prev.map((p) => (p.id === id ? fn(p) : p)));

  const toLines = (lines: PoLineInput[], keep: PurchaseOrderLine[] = []): PurchaseOrderLine[] =>
    lines.map((l) => ({
      id: l.id ?? `pol-${++seq.current}`,
      itemId: l.itemId,
      unitName: l.unitName,
      factor: l.factor,
      quantity: l.quantity,
      rate: l.rate,
      receivedBase: keep.find((k) => k.id === l.id)?.receivedBase ?? 0,
    }));

  const supplierName = (id: string) => supplierById[id]?.name ?? id;

  /* ---------- orders ---------- */

  /** Why a server call failed, in words a person can act on. */
  const reason = (e: unknown) => {
    const d = (e as { data?: { message?: string; error?: { message?: string } } })?.data;
    return d?.message || d?.error?.message || ((e as { status?: string })?.status === "FETCH_ERROR" ? "the server can’t be reached" : "the server refused it");
  };

  /**
   * Orders without a supplier ("local purchase") are kept under one supplier
   * called "Local market", created the first time it is needed.
   */
  const LOCAL_SUPPLIER = "Local market";
  const resolveSupplierId = async (id: string): Promise<string> => {
    if (isUuid(id)) return id;
    const known = suppliers.find((s) => isUuid(s.id) && (s.name === LOCAL_SUPPLIER || s.companyName === LOCAL_SUPPLIER));
    if (known) return known.id;
    const created = await createSupplierMut({
      name: LOCAL_SUPPLIER,
      companyName: LOCAL_SUPPLIER,
      contactPerson: "Local purchase",
      phone: "0000000000",
      creditDays: 0,
    }).unwrap();
    return created.id;
  };

  /** The same order kept on this screen only (used when not signed in to the server). */
  const createLocalOnly = (input: PoInput, place: boolean, source: PurchaseOrder["source"], payNow?: PayNowInput) => {
    const id = next("PO", input.orderDate);
    const po: PurchaseOrder = {
      id,
      supplierId: input.supplierId,
      warehouseId: input.warehouseId,
      status: place ? "ORDERED" : "DRAFT",
      orderDate: input.orderDate,
      expectedDate: input.expectedDate,
      paymentTermsDays: input.paymentTermsDays,
      supplierRef: input.supplierRef?.trim() || undefined,
      note: input.note?.trim() || undefined,
      lines: toLines(input.lines),
      receipts: [],
      source,
      createdBy: actor,
      createdAt: nowIso(),
      ...(place ? { orderedAt: nowIso() } : {}),
    };
    setPurchaseOrders((prev) => [po, ...prev]);
    if (payNow && input.supplierId)
      recordPayment({ supplierId: input.supplierId, purchaseOrderId: id, date: input.orderDate, amount: payNow.amount, method: payNow.method, reference: payNow.reference, note: `Paid when placing ${id}` });
    return id;
  };

  const createPurchaseOrder: PurchaseContextValue["createPurchaseOrder"] = async (input, opts = {}) => {
    const place = !!opts.place;
    const source = opts.source ?? "MANUAL";
    const payNow = opts.payNow && opts.payNow.amount > 0 ? opts.payNow : undefined;
    if (!hasToken) return createLocalOnly(input, place, source, payNow);

    // Everything must exist on the server first, or the order can't be saved there.
    if (!isUuid(input.warehouseId)) {
      notify("Add a warehouse first (Settings → Warehouses), then try again.", "warning");
      return null;
    }
    const unsaved = input.lines.find((l) => !isUuid(l.itemId));
    if (unsaved) {
      notify(`${itemById[unsaved.itemId]?.name ?? "A medicine"} is not saved yet. Remove it and add it again.`, "warning");
      return null;
    }

    try {
      const supplierId = await resolveSupplierId(input.supplierId);
      const created = await createPoMut({
        supplierId,
        warehouseId: input.warehouseId,
        orderDate: input.orderDate,
        expectedDate: input.expectedDate,
        paymentTermsDays: input.paymentTermsDays,
        supplierRef: input.supplierRef,
        note: input.note,
        place,
        source,
        lines: input.lines.map((l) => ({ itemId: l.itemId, unitName: l.unitName, factor: l.factor, quantity: l.quantity, rate: l.rate })),
      }).unwrap();
      setPurchaseOrders((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      const label = (created as PurchaseOrder & { poNumber?: string }).poNumber ?? created.id;
      logAudit(place ? "Purchase order placed" : "Purchase order drafted", "Purchases", `${label} · ${supplierName(supplierId)}`);
      if (payNow) {
        recordPayment({
          supplierId,
          purchaseOrderId: created.id,
          date: input.orderDate,
          amount: payNow.amount,
          method: payNow.method,
          reference: payNow.reference,
          note: `Paid when placing ${label}`,
        });
      }
      return created.id;
    } catch (e) {
      notify(`Purchase order not saved: ${reason(e)}. Please try again.`, "warning");
      return null;
    }
  };

  const updatePurchaseOrder: PurchaseContextValue["updatePurchaseOrder"] = async (id, input) => {
    patch(id, (po) =>
      po.status !== "DRAFT"
        ? po
        : {
            ...po,
            supplierId: input.supplierId,
            warehouseId: input.warehouseId,
            orderDate: input.orderDate,
            expectedDate: input.expectedDate,
            paymentTermsDays: input.paymentTermsDays,
            supplierRef: input.supplierRef?.trim() || undefined,
            note: input.note?.trim() || undefined,
            lines: toLines(input.lines, po.lines),
          }
    );
    logAudit("Purchase order edited", "Purchases", id);
    if (!hasToken || !isUuid(id)) return true;
    try {
      await updatePoMut({
        id,
        body: {
          supplierId: await resolveSupplierId(input.supplierId),
          warehouseId: input.warehouseId,
          orderDate: input.orderDate,
          expectedDate: input.expectedDate,
          paymentTermsDays: input.paymentTermsDays,
          supplierRef: input.supplierRef,
          note: input.note,
          lines: input.lines.map((l) => ({ itemId: l.itemId, unitName: l.unitName, factor: l.factor, quantity: l.quantity, rate: l.rate })),
        },
      }).unwrap();
      return true;
    } catch (e) {
      notify(`Changes not saved: ${reason(e)}.`, "warning");
      return false;
    }
  };

  const placeOrder = (id: string) => {
    patch(id, (po) => (po.status === "DRAFT" ? { ...po, status: "ORDERED", orderedAt: nowIso() } : po));
    logAudit("Purchase order placed", "Purchases", id);
    if (hasToken && isUuid(id)) {
      void placePoMut(id).unwrap().catch(failed("Placing the order"));
    }
  };

  const receivePurchaseOrder: PurchaseContextValue["receivePurchaseOrder"] = (id, input) => {
    const po = purchaseOrders.find((p) => p.id === id);
    if (!po || (po.status !== "ORDERED" && po.status !== "PARTIALLY_RECEIVED")) return null;
    const lines = input.lines.filter((l) => l.quantity > 0);
    // Never receive more than is still pending on a line.
    const over = lines.some((l) => {
      const pl = po.lines.find((x) => x.id === l.lineId);
      const sameLine = lines.filter((x) => x.lineId === l.lineId).reduce((s, x) => s + x.quantity, 0);
      return !pl || sameLine > linePendingBase(pl);
    });
    if (lines.length === 0 || over) return null;

    const grnId = next("GRN", input.date);
    const result = receiveStock({
      // The server adds the stock when it saves the receipt below.
      localOnly: hasToken && isUuid(id),
      warehouseId: input.warehouseId,
      reference: `${grnId} / ${input.invoiceNo.trim()}`,
      supplierId: po.supplierId,
      note: input.note?.trim() || `Received against ${po.id}`,
      lines: lines.map((l) => {
        const pl = po.lines.find((x) => x.id === l.lineId)!;
        return {
          itemId: pl.itemId,
          batchNumber: l.batchNumber,
          manufacturingDate: l.manufacturingDate,
          expiryDate: l.expiryDate,
          location: l.location,
          quantity: l.quantity,
          unitCost: lineBaseCost(pl),
        };
      }),
    });
    if (!result) return null;

    const receipt: GoodsReceipt = {
      id: grnId,
      date: input.date,
      invoiceNo: input.invoiceNo.trim(),
      warehouseId: input.warehouseId,
      receivedBy: actor,
      note: input.note?.trim() || undefined,
      lines: lines.map((l, i) => {
        const pl = po.lines.find((x) => x.id === l.lineId)!;
        return {
          lineId: pl.id,
          itemId: pl.itemId,
          batchId: result.batchIds[i],
          batchNumber: l.batchNumber.trim(),
          expiryDate: l.expiryDate,
          quantity: l.quantity,
          value: Math.round(l.quantity * lineBaseCost(pl) * 100) / 100,
        };
      }),
    };

    patch(id, (cur) => {
      const newLines = cur.lines.map((pl) => ({
        ...pl,
        receivedBase: pl.receivedBase + lines.filter((l) => l.lineId === pl.id).reduce((s, l) => s + l.quantity, 0),
      }));
      const complete = newLines.every((pl) => pl.receivedBase >= lineOrderedBase(pl));
      return {
        ...cur,
        lines: newLines,
        receipts: [...cur.receipts, receipt],
        status: complete ? "RECEIVED" : "PARTIALLY_RECEIVED",
        ...(complete ? { closedAt: nowIso() } : {}),
      };
    });
    logAudit(
      "Goods received",
      "Purchases",
      `${grnId} for ${po.id} · invoice ${receipt.invoiceNo} · ${formatCurrency(result.value)}`
    );
    if (hasToken && isUuid(id)) {
      void receivePoMut({
        id,
        body: {
          invoiceNo: input.invoiceNo,
          warehouseId: input.warehouseId,
          date: input.date,
          note: input.note,
          lines: lines.map((l) => ({
            lineId: l.lineId,
            batchNumber: l.batchNumber,
            manufacturingDate: l.manufacturingDate,
            expiryDate: l.expiryDate,
            location: l.location,
            quantity: l.quantity,
          })),
        },
      })
        .unwrap()
        .catch(failed("Received delivery"));
    }
    return grnId;
  };

  const closeShort = (id: string, reason: string) => {
    patch(id, (po) =>
      po.status === "PARTIALLY_RECEIVED"
        ? { ...po, status: "RECEIVED", closedShort: true, closeReason: reason, closedAt: nowIso() }
        : po
    );
    logAudit("Purchase order closed short", "Purchases", `${id} · ${reason}`);
    if (hasToken && isUuid(id)) {
      void closeShortMut({ id, reason }).unwrap().catch(failed("Closing the order short"));
    }
  };

  const cancelPurchaseOrder = (id: string, reason: string) => {
    patch(id, (po) =>
      (po.status === "DRAFT" || po.status === "ORDERED") && po.receipts.length === 0
        ? { ...po, status: "CANCELLED", cancelReason: reason, cancelledAt: nowIso() }
        : po
    );
    logAudit("Purchase order cancelled", "Purchases", `${id} · ${reason}`);
    if (hasToken && isUuid(id)) {
      void cancelPoMut({ id, reason }).unwrap().catch(failed("Order cancellation"));
    }
  };

  const recordDirectPurchase: PurchaseContextValue["recordDirectPurchase"] = (poInput, receiptInput, opts = {}) => {
    const poId = next("PO", poInput.date);
    const grnId = next("GRN", poInput.date);
    const poLines = toLines(poInput.lines);
    const lines = receiptInput.lines.filter((l) => l.quantity > 0 && poLines[l.lineIndex]);
    if (lines.length === 0) return null;

    const toServer = hasToken && isUuid(poInput.supplierId) && isUuid(receiptInput.warehouseId);
    const result = receiveStock({
      // The server adds the stock when it saves the direct purchase below.
      localOnly: toServer,
      warehouseId: receiptInput.warehouseId,
      reference: `${grnId} / ${receiptInput.invoiceNo.trim()}`,
      supplierId: poInput.supplierId,
      note: receiptInput.note?.trim() || "Direct purchase (no PO)",
      lines: lines.map((l) => {
        const pl = poLines[l.lineIndex];
        return {
          itemId: pl.itemId,
          batchNumber: l.batchNumber,
          manufacturingDate: l.manufacturingDate,
          expiryDate: l.expiryDate,
          location: l.location,
          quantity: l.quantity,
          unitCost: lineBaseCost(pl),
        };
      }),
    });
    if (!result) return null;

    for (const l of lines) poLines[l.lineIndex].receivedBase += l.quantity;
    const receipt: GoodsReceipt = {
      id: grnId,
      date: poInput.date,
      invoiceNo: receiptInput.invoiceNo.trim(),
      warehouseId: receiptInput.warehouseId,
      receivedBy: actor,
      note: receiptInput.note?.trim() || undefined,
      lines: lines.map((l, i) => {
        const pl = poLines[l.lineIndex];
        return {
          lineId: pl.id,
          itemId: pl.itemId,
          batchId: result.batchIds[i],
          batchNumber: l.batchNumber.trim(),
          expiryDate: l.expiryDate,
          quantity: l.quantity,
          value: Math.round(l.quantity * lineBaseCost(pl) * 100) / 100,
        };
      }),
    };
    const at = nowIso();
    const po: PurchaseOrder = {
      id: poId,
      supplierId: poInput.supplierId,
      warehouseId: poInput.warehouseId,
      status: "RECEIVED",
      orderDate: poInput.date,
      expectedDate: poInput.date,
      paymentTermsDays: poInput.paymentTermsDays,
      supplierRef: poInput.supplierRef,
      note: poInput.note?.trim() || "Direct purchase — goods received without a purchase order.",
      lines: poLines,
      receipts: [receipt],
      source: "DIRECT",
      createdBy: actor,
      createdAt: at,
      orderedAt: at,
      closedAt: at,
    };
    setPurchaseOrders((prev) => [po, ...prev]);
    logAudit("Direct purchase received", "Purchases", `${poId} / ${grnId} · ${supplierName(poInput.supplierId)} · ${formatCurrency(result.value)}`);
    const payNow = opts.payNow && opts.payNow.amount > 0 ? opts.payNow : undefined;
    if (!toServer && payNow) {
      recordPayment({ supplierId: poInput.supplierId, purchaseOrderId: poId, date: poInput.date, amount: payNow.amount, method: payNow.method, reference: payNow.reference, note: `Paid when receiving ${grnId}` });
    }
    if (toServer) {
      void directPurchaseMut({
        supplierId: poInput.supplierId,
        warehouseId: receiptInput.warehouseId,
        date: poInput.date,
        paymentTermsDays: poInput.paymentTermsDays,
        supplierRef: poInput.supplierRef,
        invoiceNo: receiptInput.invoiceNo,
        note: receiptInput.note,
        lines: lines.map((l) => {
          const pl = poLines[l.lineIndex];
          return {
            itemId: pl.itemId,
            unitName: pl.unitName,
            factor: pl.factor,
            quantity: pl.quantity,
            rate: pl.rate,
            batchNumber: l.batchNumber,
            manufacturingDate: l.manufacturingDate,
            expiryDate: l.expiryDate,
            location: l.location,
            receivedBase: l.quantity,
          };
        }),
      })
        .unwrap()
        .then((res) => {
          // Link the payment to the order the server created.
          if (payNow)
            recordPayment({
              supplierId: poInput.supplierId,
              purchaseOrderId: res.poId,
              date: poInput.date,
              amount: payNow.amount,
              method: payNow.method,
              reference: payNow.reference,
              note: `Paid when receiving ${res.grnId}`,
            });
        })
        .catch(failed("Purchase"));
    }
    return { poId, grnId };
  };

  const createDraftsFromReorder: PurchaseContextValue["createDraftsFromReorder"] = async (lines) => {
    const bySupplier: Record<string, PoLineInput[]> = {};
    for (const l of lines) {
      const item = itemById[l.itemId];
      if (!item || l.packs <= 0) continue;
      const unit = defaultPurchaseLevel(item);
      (bySupplier[item.supplierId] ||= []).push({
        itemId: item.id,
        unitName: unit.name,
        factor: unit.factor,
        quantity: l.packs,
        rate: unit.cost,
      });
    }
    const primary = (warehouses.find((w) => w.isPrimary) ?? warehouses[0])?.id ?? "";
    const ids = await Promise.all(Object.entries(bySupplier).map(([supplierId, poLines]) => {
      const lead = Math.max(...poLines.map((pl) => itemById[pl.itemId].leadTimeDays));
      return createPurchaseOrder(
        {
          supplierId,
          warehouseId: primary,
          orderDate: PURCHASE_TODAY,
          expectedDate: addDays(PURCHASE_TODAY, lead),
          paymentTermsDays: supplierById[supplierId]?.creditDays ?? 30,
          lines: poLines,
          note: "Raised from the reorder screen.",
        },
        { source: "REORDER" }
      );
    }));
    return ids.filter((x): x is string => !!x);
  };

  /* ---------- payments ---------- */

  const recordPayment: PurchaseContextValue["recordPayment"] = (input) => {
    const id = next("SP", input.date);
    const payment: SupplierPayment = {
      id,
      supplierId: input.supplierId,
      purchaseOrderId: input.purchaseOrderId || undefined,
      date: input.date,
      amount: Math.round(input.amount * 100) / 100,
      method: input.method,
      accountId: input.accountId,
      reference: input.reference?.trim() || undefined,
      note: input.note?.trim() || undefined,
      recordedBy: actor,
      recordedAt: nowIso(),
    };
    setPayments((prev) => [payment, ...prev]);
    logAudit(
      "Supplier payment recorded",
      "Suppliers",
      `${id} · ${supplierName(input.supplierId)} · ${formatCurrency(payment.amount)}${input.purchaseOrderId ? ` for ${input.purchaseOrderId}` : " on account"}`
    );
    if (hasToken && isUuid(input.supplierId)) {
      void recordPayMut({
        supplierId: input.supplierId,
        purchaseOrderId: input.purchaseOrderId && isUuid(input.purchaseOrderId) ? input.purchaseOrderId : undefined,
        financialAccountId: input.accountId && isUuid(input.accountId) ? input.accountId : undefined,
        amount: payment.amount,
        paymentDate: input.date,
        paymentMethod: input.method,
        referenceNo: input.reference,
        note: input.note,
      })
        .unwrap()
        .catch(failed("Supplier payment"));
    }
    return id;
  };

  const value: PurchaseContextValue = {
    purchaseOrders,
    poById,
    payments,
    createPurchaseOrder,
    updatePurchaseOrder,
    placeOrder,
    receivePurchaseOrder,
    closeShort,
    cancelPurchaseOrder,
    recordDirectPurchase,
    createDraftsFromReorder,
    recordPayment,
  };

  return <PurchaseContext.Provider value={value}>{children}</PurchaseContext.Provider>;
}
