"use client";

import { apiErrorMessage } from "@/lib/api/types";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle, X } from "lucide-react";
import {
  AdjustmentReason,
  BatchHold,
  InventoryItem,
  StockAdjustment,
  StockBatch,
  StockCount,
  StockMovement,
  StockMovementType,
  StockTransfer,
  StockTransferLine,
  Supplier,
  Warehouse,
} from "@/lib/types";
import {
  APPROVAL_THRESHOLD,
  CURRENT_USER,
  inventoryItems,
  inventorySuppliers,
  stockAdjustments,
  stockBatches,
  stockCounts,
  stockMovements,
  stockTransfers,
  warehouses as seedWarehouses,
} from "@/lib/db/inventory-data";
import { ItemStock, computeItemStock, movementTypeForReason } from "@/lib/inventory";
import { withCatalogDefaults } from "@/lib/db/catalog-data";
import { useAppSelector } from "@/lib/redux/hooks";
import {
  apiProductToItem,
  useBrandsQuery,
  useCategoriesQuery,
  useCreateProductMutation,
  useProductsQuery,
  useUpdateProductMutation,
} from "@/lib/api/catalogApi";
import {
  useAdjustmentsQuery,
  useApproveAdjustmentMutation,
  useBatchesQuery,
  useCancelTransferMutation,
  useCompleteCountMutation,
  useCountsQuery,
  useCreateAdjustmentMutation,
  useCreateCountMutation,
  useCreateTransferMutation,
  useDispatchTransferMutation,
  useMovementsQuery,
  useReceiveStockMutation,
  useReceiveTransferMutation,
  useRejectAdjustmentMutation,
  useSaveCountLinesMutation,
  useSetBatchHoldMutation,
  useSupplierReturnFromBatchMutation,
  useTransfersQuery,
  useWarehousesQuery,
} from "@/lib/api/inventoryApi";
import { useCreateSupplierMutation, useSuppliersQuery } from "@/lib/api/procurementApi";

type Toast = { id: number; message: string; tone: "success" | "warning" };

export interface OpeningStockInput {
  warehouseId: string;
  batchNumber: string;
  location: string;
  manufacturingDate: string;
  expiryDate: string;
  /** Base units */
  quantity: number;
  unitCost: number;
}
export type WarehouseFilter = "ALL" | string;

/** One received line of a goods receipt (supplier delivery / purchase invoice). */
export interface ReceiveLineInput {
  itemId: string;
  batchNumber: string;
  manufacturingDate?: string;
  expiryDate: string;
  location?: string;
  /** Base units */
  quantity: number;
  /** Cost per base unit */
  unitCost: number;
}

export interface ReceiveStockInput {
  warehouseId: string;
  /** Supplier invoice / challan number — stored on the batch and every ledger entry. */
  reference: string;
  supplierId?: string;
  /** Defaults to PURCHASE_IN. Use OPENING_STOCK for in-house stock with no supplier. */
  movementType?: "PURCHASE_IN" | "OPENING_STOCK";
  note?: string;
  lines: ReceiveLineInput[];
  /**
   * Only update this screen. Set when the stock is saved on the server another
   * way (receiving a purchase order), so the server doesn't add it twice.
   */
  localOnly?: boolean;
}

export interface ReceiveStockResult {
  reference: string;
  lines: number;
  /** Batch each input line went into (same order as the input lines) */
  batchIds: string[];
  /** Batches created vs. existing batches topped up */
  created: number;
  toppedUp: number;
  value: number;
}

/**
 * An existing batch a receipt line adds to: same product, batch number,
 * warehouse and expiry, and not on hold (quarantined returns reuse the batch
 * number but must never be mixed with fresh stock).
 */
export function findReceivingBatch(
  batches: StockBatch[],
  line: Pick<ReceiveLineInput, "itemId" | "batchNumber" | "expiryDate">,
  warehouseId: string
): StockBatch | undefined {
  const no = line.batchNumber.trim().toLowerCase();
  return batches.find(
    (b) =>
      b.itemId === line.itemId &&
      b.warehouseId === warehouseId &&
      b.batchNumber.trim().toLowerCase() === no &&
      b.expiryDate === line.expiryDate &&
      b.hold === "NONE"
  );
}

interface InventoryContextValue {
  items: InventoryItem[];
  warehouses: Warehouse[];
  suppliers: Supplier[];
  batches: StockBatch[];
  movements: StockMovement[];
  adjustments: StockAdjustment[];
  counts: StockCount[];
  transfers: StockTransfer[];

  itemById: Record<string, InventoryItem>;
  batchById: Record<string, StockBatch>;
  warehouseById: Record<string, Warehouse>;
  supplierById: Record<string, Supplier>;

  warehouseFilter: WarehouseFilter;
  setWarehouseFilter: (w: WarehouseFilter) => void;
  /** Batches in the selected warehouse (or all). */
  scopedBatches: StockBatch[];
  /** Stock summary per item for the selected warehouse. */
  stockByItem: Record<string, ItemStock>;

  adjustStock: (input: { batchId: string; reason: AdjustmentReason; note: string; delta: number }) => StockAdjustment | null;
  approveAdjustment: (id: string) => void;
  rejectAdjustment: (id: string) => void;
  setBatchHold: (batchId: string, hold: BatchHold, reason?: string) => void;
  returnToSupplier: (batchId: string, quantity: number, note: string) => void;

  createCount: (title: string, warehouseId: string, category: string) => string;
  setCountedQuantity: (countId: string, batchId: string, value: number | null) => void;
  completeCount: (countId: string) => { posted: number; pending: number };

  createTransfer: (input: { fromWarehouseId: string; toWarehouseId: string; lines: StockTransferLine[]; note?: string }) => string;
  dispatchTransfer: (id: string) => void;
  receiveTransfer: (id: string) => void;
  cancelTransfer: (id: string) => void;

  addSupplier: (supplier: Supplier) => void;

  /**
   * Goods receipt: put new stock of existing products into a warehouse.
   * Each line becomes a new batch, or tops up the matching batch
   * (same batch no. + expiry), and is logged as PURCHASE_IN.
   */
  receiveStock: (input: ReceiveStockInput) => ReceiveStockResult | null;

  /** Catalog → inventory: register a new product, optionally with an opening-stock batch. */
  /** Adds the medicine and saves it on the server. Resolves to the saved copy (server id), or null if saving failed. */
  addItem: (item: InventoryItem, opening?: OpeningStockInput) => Promise<InventoryItem | null>;
  updateItem: (id: string, patch: Partial<InventoryItem>) => void;
  /** FEFO allocation from sellable batches (pure, does not change stock). */
  /**
   * FEFO pick in base units. `taken` = base units already picked per batch in
   * the same operation (several lines of one product in different units).
   */
  allocateFefo: (
    itemId: string,
    baseQty: number,
    warehouseId?: string,
    taken?: Record<string, number>
  ) => { batchId: string; quantity: number }[];
  /** Take stock out of batches (dispatch). Quantities are base units. */
  issueStock: (lines: { batchId: string; quantity: number }[], reference: string, note?: string) => void;
  /** Put returned goods back. Sellable → original batch, damaged/expired → quarantine batch. */
  receiveReturnedStock: (input: {
    itemId: string;
    batchId?: string;
    quantity: number;
    condition: "SELLABLE" | "DAMAGED" | "EXPIRED";
    reference: string;
    note?: string;
  }) => void;

  notify: (message: string, tone?: Toast["tone"]) => void;
  /** Name recorded on movements/adjustments (set by the app store from the signed-in user). */
  setActor: (name: string) => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function useInventory(): InventoryContextValue {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error("useInventory must be used inside <InventoryProvider>");
  return ctx;
}

const byId = <T extends { id: string }>(list: T[]) =>
  list.reduce<Record<string, T>>((acc, x) => {
    acc[x.id] = x;
    return acc;
  }, {});

const nowIso = () => new Date().toISOString();
const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export function InventoryProvider({ children }: { children: React.ReactNode }) {
  const hasToken = useAppSelector((s) => Boolean(s.auth.accessToken));
  const assignedWarehouseId = useAppSelector((s) => s.auth.user?.warehouseId);

  const prodQuery = useProductsQuery(undefined, { skip: !hasToken });
  // Names → ids, so a new medicine is saved under the brand and category picked in the form.
  const catQuery = useCategoriesQuery(undefined, { skip: !hasToken });
  const brandQuery = useBrandsQuery(undefined, { skip: !hasToken });
  const whQuery = useWarehousesQuery(undefined, { skip: !hasToken });
  const supQuery = useSuppliersQuery(undefined, { skip: !hasToken });
  const batchQuery = useBatchesQuery(undefined, { skip: !hasToken });
  const moveQuery = useMovementsQuery(undefined, { skip: !hasToken });
  const adjQuery = useAdjustmentsQuery(undefined, { skip: !hasToken });
  const countQuery = useCountsQuery(undefined, { skip: !hasToken });
  const trfQuery = useTransfersQuery(undefined, { skip: !hasToken });

  const [createAdjMut] = useCreateAdjustmentMutation();
  const [approveAdjMut] = useApproveAdjustmentMutation();
  const [rejectAdjMut] = useRejectAdjustmentMutation();
  const [setHoldMut] = useSetBatchHoldMutation();
  const [supReturnMut] = useSupplierReturnFromBatchMutation();
  const [createCountMut] = useCreateCountMutation();
  const [saveCountLinesMut] = useSaveCountLinesMutation();
  const [completeCountMut] = useCompleteCountMutation();
  const [createTransferMut] = useCreateTransferMutation();
  const [dispatchTransferMut] = useDispatchTransferMutation();
  const [receiveTransferMut] = useReceiveTransferMutation();
  const [cancelTransferMut] = useCancelTransferMutation();
  const [createSupplierMut] = useCreateSupplierMutation();
  const [receiveStockMut] = useReceiveStockMutation();
  const [createProductMut] = useCreateProductMutation();
  const [updateProductMut] = useUpdateProductMutation();

  // Start empty so empty DB tables never flash demo data.
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [adjustments, setAdjustments] = useState<StockAdjustment[]>([]);
  const [counts, setCounts] = useState<StockCount[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouseFilter, setWarehouseFilter] = useState<WarehouseFilter>(assignedWarehouseId || "ALL");
  useEffect(() => {
    setWarehouseFilter(assignedWarehouseId || "ALL");
  }, [assignedWarehouseId]);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const [resyncTick, setResyncTick] = useState(0);
  useEffect(() => {
    if (prodQuery.data?.items) setItems(prodQuery.data.items.map(apiProductToItem).map(withCatalogDefaults));
  }, [prodQuery.data, resyncTick]);
  useEffect(() => {
    if (whQuery.data) setWarehouses(whQuery.data);
  }, [whQuery.data, resyncTick]);
  useEffect(() => {
    if (supQuery.data?.items) setSuppliers(supQuery.data.items);
  }, [supQuery.data, resyncTick]);
  useEffect(() => {
    if (batchQuery.data?.items) setBatches(batchQuery.data.items);
  }, [batchQuery.data, resyncTick]);
  useEffect(() => {
    if (moveQuery.data?.items) setMovements(moveQuery.data.items);
  }, [moveQuery.data, resyncTick]);
  useEffect(() => {
    if (adjQuery.data?.items) setAdjustments(adjQuery.data.items);
  }, [adjQuery.data, resyncTick]);
  useEffect(() => {
    if (countQuery.data?.items) setCounts(countQuery.data.items);
  }, [countQuery.data, resyncTick]);
  useEffect(() => {
    if (trfQuery.data?.items) setTransfers(trfQuery.data.items);
  }, [trfQuery.data, resyncTick]);

  const seq = useRef(100);
  const actorRef = useRef<string>(CURRENT_USER);
  const setActor = useCallback((name: string) => {
    actorRef.current = name;
  }, []);
  const next = (prefix: string) => `${prefix}${String(++seq.current).padStart(3, "0")}`;

  const itemById = useMemo(() => byId(items), [items]);
  const warehouseById = useMemo(() => byId(warehouses), [warehouses]);
  const supplierById = useMemo(() => byId(suppliers), [suppliers]);
  const batchById = useMemo(() => byId(batches), [batches]);

  const scopedBatches = useMemo(
    () => (warehouseFilter === "ALL" ? batches : batches.filter((b) => b.warehouseId === warehouseFilter)),
    [batches, warehouseFilter]
  );

  const stockByItem = useMemo(() => {
    const map: Record<string, ItemStock> = {};
    for (const item of items) map[item.id] = computeItemStock(item, scopedBatches);
    return map;
  }, [items, scopedBatches]);

  /* ---------- toasts ---------- */

  const notify = useCallback((message: string, tone: Toast["tone"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  /**
   * When the server refuses a change, the screen must not keep showing it as if it was saved:
   * put every list back to the last server copy and ask the server again.
   */
  const serverQueries = [prodQuery, whQuery, supQuery, batchQuery, moveQuery, adjQuery, countQuery, trfQuery];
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

  /* ---------- low-level helpers ---------- */

  const changeBatchQty = (batchId: string, delta: number) =>
    setBatches((prev) =>
      prev.map((b) => (b.id === batchId ? { ...b, availableQuantity: Math.max(0, b.availableQuantity + delta) } : b))
    );

  const logMovement = (m: Omit<StockMovement, "id" | "date" | "performedBy"> & { performedBy?: string }) => {
    const entry: StockMovement = { id: next("mv-"), date: nowIso(), performedBy: actorRef.current, ...m };
    setMovements((prev) => [entry, ...prev]);
  };

  const applyAdjustment = (adj: Pick<StockAdjustment, "id" | "batchId" | "itemId" | "warehouseId" | "reason" | "note" | "quantityDelta">, unitCost: number) => {
    changeBatchQty(adj.batchId, adj.quantityDelta);
    logMovement({
      itemId: adj.itemId,
      batchId: adj.batchId,
      warehouseId: adj.warehouseId,
      type: movementTypeForReason(adj.reason, adj.quantityDelta),
      quantity: adj.quantityDelta,
      unitCost,
      reference: adj.id,
      note: adj.note,
    });
  };

  /* ---------- adjustments ---------- */

  const adjustStock: InventoryContextValue["adjustStock"] = ({ batchId, reason, note, delta }) => {
    const batch = batches.find((b) => b.id === batchId);
    if (!batch || delta === 0) return null;
    const newQuantity = Math.max(0, batch.availableQuantity + delta);
    const quantityDelta = newQuantity - batch.availableQuantity;
    if (quantityDelta === 0) return null;
    const costImpact = Math.round(quantityDelta * batch.unitCost * 100) / 100;
    const needsApproval = costImpact < 0 && Math.abs(costImpact) >= APPROVAL_THRESHOLD;

    const adj: StockAdjustment = {
      id: next("ADJ-2611-"),
      date: nowIso(),
      itemId: batch.itemId,
      batchId,
      warehouseId: batch.warehouseId,
      reason,
      note,
      quantityDelta,
      previousQuantity: batch.availableQuantity,
      newQuantity,
      costImpact,
      requestedBy: actorRef.current,
      status: needsApproval ? "PENDING" : "APPROVED",
      ...(needsApproval ? {} : { reviewedBy: actorRef.current, reviewedAt: nowIso() }),
    };
    setAdjustments((prev) => [adj, ...prev]);
    if (!needsApproval) applyAdjustment(adj, batch.unitCost);
    if (hasToken && isUuid(batchId)) {
      void createAdjMut({ batchId, reason, note, delta }).unwrap().catch(failed("Stock adjustment"));
    }
    return adj;
  };

  const approveAdjustment = (id: string) => {
    const adj = adjustments.find((a) => a.id === id);
    if (!adj || adj.status !== "PENDING") return;
    const batch = batches.find((b) => b.id === adj.batchId);
    setAdjustments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: "APPROVED", reviewedBy: actorRef.current, reviewedAt: nowIso() } : a))
    );
    applyAdjustment(adj, batch?.unitCost ?? 0);
    notify(`${adj.id} approved and stock updated.`);
    if (hasToken && isUuid(id)) {
      void approveAdjMut(id).unwrap().catch(failed("Adjustment approval"));
    }
  };

  const rejectAdjustment = (id: string) => {
    setAdjustments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: "REJECTED", reviewedBy: actorRef.current, reviewedAt: nowIso() } : a))
    );
    notify(`${id} rejected. Stock was not changed.`, "warning");
    if (hasToken && isUuid(id)) {
      void rejectAdjMut(id).unwrap().catch(failed("Adjustment rejection"));
    }
  };

  /* ---------- batch actions ---------- */

  const setBatchHold: InventoryContextValue["setBatchHold"] = (batchId, hold, reason) => {
    setBatches((prev) =>
      prev.map((b) => (b.id === batchId ? { ...b, hold, holdReason: hold === "NONE" ? undefined : reason } : b))
    );
    if (hasToken && isUuid(batchId)) {
      void setHoldMut({ id: batchId, hold, reason }).unwrap().catch(failed("Batch hold"));
    }
  };

  const returnToSupplier: InventoryContextValue["returnToSupplier"] = (batchId, quantity, note) => {
    const batch = batches.find((b) => b.id === batchId);
    if (!batch) return;
    const qty = Math.min(quantity, batch.availableQuantity);
    changeBatchQty(batchId, -qty);
    logMovement({
      itemId: batch.itemId,
      batchId,
      warehouseId: batch.warehouseId,
      type: "SUPPLIER_RETURN",
      quantity: -qty,
      unitCost: batch.unitCost,
      reference: next("SRN-2611-"),
      note,
    });
    if (hasToken && isUuid(batchId)) {
      void supReturnMut({ id: batchId, quantity: qty, note }).unwrap().catch(failed("Return to supplier"));
    }
  };

  /* ---------- stock counts ---------- */

  const createCount: InventoryContextValue["createCount"] = (title, warehouseId, category) => {
    const id = next("CNT-2611-");
    const lines = batches
      .filter(
        (b) =>
          b.warehouseId === warehouseId &&
          b.availableQuantity > 0 &&
          (category === "ALL" || itemById[b.itemId]?.category === category)
      )
      .map((b) => ({ batchId: b.id, systemQuantity: b.availableQuantity, countedQuantity: null }));
    setCounts((prev) => [
      { id, title, warehouseId, createdAt: nowIso(), createdBy: actorRef.current, status: "IN_PROGRESS", lines },
      ...prev,
    ]);
    if (hasToken && isUuid(warehouseId)) {
      void createCountMut({ title, warehouseId }).unwrap().catch(failed("New stock count"));
    }
    return id;
  };

  const setCountedQuantity: InventoryContextValue["setCountedQuantity"] = (countId, batchId, value) => {
    setCounts((prev) =>
      prev.map((c) =>
        c.id === countId
          ? { ...c, lines: c.lines.map((l) => (l.batchId === batchId ? { ...l, countedQuantity: value } : l)) }
          : c
      )
    );
    if (hasToken && isUuid(countId) && isUuid(batchId)) {
      void saveCountLinesMut({ id: countId, lines: [{ batchId, countedQuantity: value }] }).unwrap().catch(failed("Counted quantity"));
    }
  };

  const completeCount: InventoryContextValue["completeCount"] = (countId) => {
    const count = counts.find((c) => c.id === countId);
    if (!count) return { posted: 0, pending: 0 };
    let posted = 0;
    let pending = 0;
    for (const line of count.lines) {
      if (line.countedQuantity === null || line.countedQuantity === line.systemQuantity) continue;
      const adj = adjustStock({
        batchId: line.batchId,
        reason: "COUNT_DISCREPANCY",
        note: `Stock count ${count.id}: counted ${line.countedQuantity}, system ${line.systemQuantity}`,
        delta: line.countedQuantity - line.systemQuantity,
      });
      if (adj?.status === "PENDING") pending++;
      else if (adj) posted++;
    }
    setCounts((prev) => prev.map((c) => (c.id === countId ? { ...c, status: "COMPLETED", completedAt: nowIso() } : c)));
    if (hasToken && isUuid(countId)) {
      void completeCountMut(countId).unwrap().catch(failed("Stock count result"));
    }
    return { posted, pending };
  };

  /* ---------- transfers ---------- */

  const createTransfer: InventoryContextValue["createTransfer"] = ({ fromWarehouseId, toWarehouseId, lines, note }) => {
    const id = next("TRF-2611-");
    setTransfers((prev) => [
      { id, fromWarehouseId, toWarehouseId, status: "REQUESTED", requestedAt: nowIso(), requestedBy: actorRef.current, note, lines },
      ...prev,
    ]);
    if (hasToken && isUuid(fromWarehouseId) && isUuid(toWarehouseId)) {
      void createTransferMut({ fromWarehouseId, toWarehouseId, lines, note }).unwrap().catch(failed("Stock transfer"));
    }
    return id;
  };

  const dispatchTransfer = (id: string) => {
    const t = transfers.find((x) => x.id === id);
    if (!t || t.status !== "REQUESTED") return;
    const short = t.lines.find((l) => (batchById[l.batchId]?.availableQuantity ?? 0) < l.quantity);
    if (short) {
      notify(`Not enough stock in batch ${batchById[short.batchId]?.batchNumber} to dispatch ${t.id}.`, "warning");
      return;
    }
    for (const l of t.lines) {
      const b = batchById[l.batchId];
      changeBatchQty(l.batchId, -l.quantity);
      logMovement({
        itemId: b.itemId,
        batchId: b.id,
        warehouseId: t.fromWarehouseId,
        type: "TRANSFER_OUT",
        quantity: -l.quantity,
        unitCost: b.unitCost,
        reference: t.id,
      });
    }
    setTransfers((prev) => prev.map((x) => (x.id === id ? { ...x, status: "IN_TRANSIT", dispatchedAt: nowIso() } : x)));
    notify(`${t.id} dispatched. Stock removed from ${warehouseById[t.fromWarehouseId]?.name ?? "source"}.`);
    if (hasToken && isUuid(id)) {
      void dispatchTransferMut(id).unwrap().catch(failed("Transfer dispatch"));
    }
  };

  const receiveTransfer = (id: string) => {
    const t = transfers.find((x) => x.id === id);
    if (!t || t.status !== "IN_TRANSIT") return;

    const created: StockBatch[] = [];
    const increments: Record<string, number> = {};
    const moves: Omit<StockMovement, "id" | "date" | "performedBy">[] = [];

    for (const l of t.lines) {
      const src = batchById[l.batchId];
      if (!src) continue;
      const existing =
        batches.find((b) => b.itemId === src.itemId && b.batchNumber === src.batchNumber && b.warehouseId === t.toWarehouseId) ??
        created.find((b) => b.itemId === src.itemId && b.batchNumber === src.batchNumber);
      let destId: string;
      if (existing && !created.includes(existing)) {
        increments[existing.id] = (increments[existing.id] ?? 0) + l.quantity;
        destId = existing.id;
      } else if (existing) {
        existing.availableQuantity += l.quantity;
        existing.initialQuantity += l.quantity;
        destId = existing.id;
      } else {
        destId = next("bt-");
        created.push({
          ...src,
          id: destId,
          warehouseId: t.toWarehouseId,
          location: "Receiving bay",
          receivedDate: nowIso().slice(0, 10),
          initialQuantity: l.quantity,
          availableQuantity: l.quantity,
          purchaseRef: t.id,
        });
      }
      moves.push({
        itemId: src.itemId,
        batchId: destId,
        warehouseId: t.toWarehouseId,
        type: "TRANSFER_IN" as StockMovementType,
        quantity: l.quantity,
        unitCost: src.unitCost,
        reference: t.id,
      });
    }

    setBatches((prev) => [
      ...prev.map((b) => (increments[b.id] ? { ...b, availableQuantity: b.availableQuantity + increments[b.id] } : b)),
      ...created,
    ]);
    moves.forEach((mv) => logMovement(mv));
    setTransfers((prev) => prev.map((x) => (x.id === id ? { ...x, status: "RECEIVED", receivedAt: nowIso() } : x)));
    notify(`${t.id} received at ${warehouseById[t.toWarehouseId]?.name ?? "destination"}.`);
    if (hasToken && isUuid(id)) {
      void receiveTransferMut(id).unwrap().catch(failed("Transfer receipt"));
    }
  };

  const cancelTransfer = (id: string) => {
    setTransfers((prev) => prev.map((x) => (x.id === id && x.status === "REQUESTED" ? { ...x, status: "CANCELLED" } : x)));
    notify(`${id} cancelled.`, "warning");
    if (hasToken && isUuid(id)) {
      void cancelTransferMut(id).unwrap().catch(failed("Transfer cancel"));
    }
  };

  const addSupplier = (supplier: Supplier) => {
    setSuppliers((prev) => [supplier, ...prev]);
    if (hasToken) {
      void createSupplierMut({
        name: supplier.name,
        companyName: supplier.companyName,
        contactPerson: supplier.contactPerson,
        phone: supplier.phone,
        email: supplier.email,
        address: supplier.address,
        creditDays: supplier.creditDays ?? 30,
      })
        .unwrap()
        .catch(failed("Supplier"));
    }
  };

  /* ---------- goods receipt ---------- */

  const receiveStock: InventoryContextValue["receiveStock"] = ({ warehouseId, reference, movementType, note, lines, localOnly }) => {
    // Callers validate; a bad line here is a programming error, so refuse the whole receipt.
    const valid = lines;
    if (valid.length === 0 || valid.some((l) => !itemById[l.itemId] || l.quantity <= 0 || !l.batchNumber.trim() || !l.expiryDate))
      return null;
    const isInHouse = movementType === "OPENING_STOCK";
    const ref = reference.trim() || next(isInHouse ? "INH-" : "GRN-2611-");
    const today = nowIso().slice(0, 10);

    const created: StockBatch[] = [];
    /** Existing batch id → { qty added, value added } */
    const topUps: Record<string, { qty: number; value: number }> = {};
    const moves: Omit<StockMovement, "id" | "date" | "performedBy">[] = [];
    let value = 0;
    const batchIds: string[] = [];

    for (const l of valid) {
      const batchNumber = l.batchNumber.trim();
      const existing = findReceivingBatch(batches, l, warehouseId);
      // Two lines of the same new batch on one invoice go into one batch.
      const sameReceipt = existing ? undefined : findReceivingBatch(created, l, warehouseId);
      let batchId: string;
      if (existing) {
        const t = (topUps[existing.id] ||= { qty: 0, value: 0 });
        t.qty += l.quantity;
        t.value += l.quantity * l.unitCost;
        batchId = existing.id;
      } else if (sameReceipt) {
        const total = sameReceipt.availableQuantity + l.quantity;
        sameReceipt.unitCost = (sameReceipt.availableQuantity * sameReceipt.unitCost + l.quantity * l.unitCost) / total;
        sameReceipt.availableQuantity = total;
        sameReceipt.initialQuantity = total;
        batchId = sameReceipt.id;
      } else {
        batchId = next("bt-");
        created.push({
          id: batchId,
          itemId: l.itemId,
          warehouseId,
          batchNumber,
          location: l.location?.trim() || "Receiving bay",
          manufacturingDate: l.manufacturingDate || "",
          expiryDate: l.expiryDate,
          receivedDate: today,
          initialQuantity: l.quantity,
          availableQuantity: l.quantity,
          unitCost: l.unitCost,
          hold: "NONE",
          purchaseRef: ref,
        });
      }
      value += l.quantity * l.unitCost;
      batchIds.push(batchId);
      moves.push({
        itemId: l.itemId,
        batchId,
        warehouseId,
        type: movementType ?? "PURCHASE_IN",
        quantity: l.quantity,
        unitCost: l.unitCost,
        reference: ref,
        note,
      });
    }

    setBatches((prev) => [
      ...prev.map((b) => {
        const t = topUps[b.id];
        if (!t) return b;
        const total = b.availableQuantity + t.qty;
        // Weighted-average cost so stock value stays correct when the price changed.
        const unitCost = total > 0 ? (b.availableQuantity * b.unitCost + t.value) / total : b.unitCost;
        return {
          ...b,
          availableQuantity: total,
          initialQuantity: b.initialQuantity + t.qty,
          unitCost: Math.round(unitCost * 10000) / 10000,
        };
      }),
      ...created.map((b) => ({ ...b, unitCost: Math.round(b.unitCost * 10000) / 10000 })),
    ]);
    moves.forEach((mv) => logMovement(mv));

    if (!localOnly && hasToken && isUuid(warehouseId) && valid.every((l) => isUuid(l.itemId))) {
      void receiveStockMut({
        warehouseId,
        reference: ref,
        movementType,
        note,
        lines: valid.map((l) => ({
          itemId: l.itemId,
          batchNumber: l.batchNumber,
          manufacturingDate: l.manufacturingDate,
          expiryDate: l.expiryDate,
          location: l.location,
          quantity: l.quantity,
          unitCost: l.unitCost,
        })),
      })
        .unwrap()
        .catch(failed("Received stock"));
    }

    return {
      reference: ref,
      lines: valid.length,
      batchIds,
      created: created.length,
      toppedUp: Object.keys(topUps).length,
      value: Math.round(value * 100) / 100,
    };
  };

  /* ---------- catalog & order integration ---------- */

  const addItem: InventoryContextValue["addItem"] = async (item, opening) => {
    setItems((prev) => [item, ...prev]);
    let tempBatchId: string | null = null;
    if (opening && opening.quantity > 0) {
      const id = next("bt-");
      tempBatchId = id;
      setBatches((prev) => [
        ...prev,
        {
          id,
          itemId: item.id,
          warehouseId: opening.warehouseId,
          batchNumber: opening.batchNumber,
          location: opening.location || "Receiving bay",
          manufacturingDate: opening.manufacturingDate,
          expiryDate: opening.expiryDate,
          receivedDate: nowIso().slice(0, 10),
          initialQuantity: opening.quantity,
          availableQuantity: opening.quantity,
          unitCost: opening.unitCost,
          hold: "NONE",
          purchaseRef: "OPENING",
        },
      ]);
      logMovement({
        itemId: item.id,
        batchId: id,
        warehouseId: opening.warehouseId,
        type: "OPENING_STOCK",
        quantity: opening.quantity,
        unitCost: opening.unitCost,
        reference: `OPEN-${item.sku}`,
        note: "Opening stock entered with the new product",
      });
    }
    if (hasToken) {
      const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
      const category = catQuery.data?.items.find((c) => same(c.nameEn, item.category) || same(c.slug, item.category));
      const subcategory = category?.subcategories?.find((sc) => same(sc.nameEn, item.subcategory));
      const brand = brandQuery.data?.items.find((b) => same(b.name, item.brand));

      // Build unique, normalized packSizes array (base unit + pack levels) so backend persists the full ladder.
      const seenMult = new Set<number>([1]);
      const extraPacks = (item.packSizes ?? [])
        .filter((p) => p.multiplierToBase > 1 && !seenMult.has(Math.round(p.multiplierToBase)))
        .sort((a, b) => a.multiplierToBase - b.multiplierToBase)
        .map((p, idx) => {
          const mult = Math.round(p.multiplierToBase);
          seenMult.add(mult);
          return {
            packNameEn: p.packNameEn.slice(0, 50),
            packNameBn: (p.packNameBn || p.packNameEn).slice(0, 50),
            multiplierToBase: mult,
            packMrp: p.packMrp,
            packSellingPrice: p.packSellingPrice,
            isBase: false,
            isDefault: Boolean(p.isDefault),
            isSellable: p.isSellable !== false,
            isPurchaseUnit: Boolean(p.isPurchaseUnit),
            barcode: p.barcode?.trim() ? p.barcode.trim().slice(0, 14) : null,
            displayOrder: idx + 1,
          };
        });
      const packSizesPayload = extraPacks.length > 0
        ? (() => {
            const hasDefault = extraPacks.some((p) => p.isDefault);
            const hasPurchase = extraPacks.some((p) => p.isPurchaseUnit);
            let defaultAssigned = false;
            let purchaseAssigned = false;
            const normalizedExtras = extraPacks.map((p, idx) => {
              const isDefault = p.isDefault && !defaultAssigned ? ((defaultAssigned = true), true) : false;
              const isPurchaseUnit =
                (p.isPurchaseUnit || (!hasPurchase && idx === extraPacks.length - 1)) && !purchaseAssigned
                  ? ((purchaseAssigned = true), true)
                  : false;
              return { ...p, isDefault, isPurchaseUnit };
            });
            return [
              {
                packNameEn: item.baseUnit.slice(0, 50),
                packNameBn: (item.baseUnit || "Unit").slice(0, 50),
                multiplierToBase: 1,
                packMrp: item.mrp,
                packSellingPrice: item.sellingPrice,
                isBase: true,
                isDefault: !hasDefault,
                isSellable: true,
                isPurchaseUnit: false,
                barcode: null,
                displayOrder: 0,
              },
              ...normalizedExtras,
            ];
          })()
        : undefined;

      const defaultMult = Math.max(1, Math.round(item.unitsPerPack || 1));
      const tiersPayload: Array<{
        multiplierToBase: number | null;
        minQuantity: number;
        maxQuantity: number | null;
        unitPrice: number;
        discountPct: number;
      }> = [];
      for (const t of item.pricingTiers ?? []) {
        if (t.minQuantity >= 1) {
          tiersPayload.push({
            multiplierToBase: packSizesPayload ? defaultMult : null,
            minQuantity: Math.floor(t.minQuantity),
            maxQuantity: t.maxQuantity === null ? null : Math.floor(t.maxQuantity),
            unitPrice: t.unitPrice,
            discountPct: t.discountPct,
          });
        }
      }
      for (const ps of item.packSizes ?? []) {
        if (ps.isDefault && (item.pricingTiers?.length ?? 0) > 0) continue;
        const mult = Math.max(1, Math.round(ps.multiplierToBase || 1));
        for (const t of ps.pricingTiers ?? []) {
          if (t.minQuantity >= 1) {
            tiersPayload.push({
              multiplierToBase: mult,
              minQuantity: Math.floor(t.minQuantity),
              maxQuantity: t.maxQuantity === null ? null : Math.floor(t.maxQuantity),
              unitPrice: t.unitPrice,
              discountPct: t.discountPct,
            });
          }
        }
      }

      return createProductMut({
        categoryId: category?.id,
        subcategoryId: subcategory?.id,
        brandId: brand?.id,
        sku: item.sku,
        nameEn: item.name,
        nameBn: item.nameBn,
        genericName: item.genericName,
        medicineType: item.medicineType,
        strength: item.strength,
        dosageForm: item.dosageForm,
        dgdaRegNo: item.dgdaRegNo,
        barcode: item.barcode,
        baseUnit: item.baseUnit,
        packUnit: item.packUnit,
        unitsPerPack: item.unitsPerPack,
        mrp: item.mrp,
        basePurchasePrice: item.costPrice,
        baseSellingPrice: item.sellingPrice,
        vatPct: item.vatPct ?? 0,
        maxPromotionalDiscountPct: item.maxDiscountPct ?? 0,
        minOrderQty: item.minOrderQty ?? 1,
        reorderLevel: item.reorderLevel,
        minStockLevel: item.minStockLevel ?? 50,
        maxStockLevel: item.maxStockLevel ?? 5000,
        leadTimeDays: item.leadTimeDays,
        isPrescriptionRequired: item.isPrescriptionRequired ?? true,
        isControlled: item.isControlled ?? false,
        isColdChain: item.isColdChain,
        storageCondition: item.storageCondition,
        description: item.description,
        status: item.status ?? "ACTIVE",
        isActive: item.isActive,
        defaultSupplierId: item.supplierId && isUuid(item.supplierId) ? item.supplierId : null,
        defaultWarehouseId: item.defaultWarehouseId && isUuid(item.defaultWarehouseId) ? item.defaultWarehouseId : null,
        defaultLocation: item.defaultLocation || null,
        ...(packSizesPayload ? { packSizes: packSizesPayload } : {}),
        ...(tiersPayload.length > 0 ? { quantityPricingTiers: tiersPayload } : {}),
        openingStock: opening && isUuid(opening.warehouseId) ? opening : undefined,
      })
        .unwrap()
        .then((created) => {
          // Swap the temporary copy for the saved one so orders use the real id.
          const saved = withCatalogDefaults(apiProductToItem(created));
          setItems((prev) => prev.map((i) => (i.id === item.id ? saved : i)));
          if (tempBatchId) setBatches((prev) => prev.filter((b) => b.id !== tempBatchId));
          return saved;
        })
        .catch((err) => {
          notify(`${item.name} could not be saved: ${apiErrorMessage(err, "check the details and try again")}`, "warning");
          setItems((prev) => prev.filter((i) => i.id !== item.id));
          if (tempBatchId) setBatches((prev) => prev.filter((b) => b.id !== tempBatchId));
          return null;
        });
    }
    return item;
  };

  const updateItem: InventoryContextValue["updateItem"] = (id, patch) => {
    const current = itemById[id];
    const merged = current ? { ...current, ...patch } : undefined;
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    if (hasToken && isUuid(id)) {
      const shouldSendTiers = merged && (patch.pricingTiers !== undefined || patch.packSizes !== undefined);
      const shouldSendPacks = merged && patch.packSizes !== undefined;

      const packsPayload = shouldSendPacks
        ? (() => {
            const seenMult = new Set<number>([1]);
            const extraPacks = (merged.packSizes ?? [])
              .filter((p) => p.multiplierToBase > 1 && !seenMult.has(Math.round(p.multiplierToBase)))
              .sort((a, b) => a.multiplierToBase - b.multiplierToBase)
              .map((p, idx) => {
                const mult = Math.round(p.multiplierToBase);
                seenMult.add(mult);
                return {
                  packNameEn: p.packNameEn.slice(0, 50),
                  packNameBn: (p.packNameBn || p.packNameEn).slice(0, 50),
                  multiplierToBase: mult,
                  packMrp: p.packMrp,
                  packSellingPrice: p.packSellingPrice,
                  isBase: false,
                  isDefault: Boolean(p.isDefault),
                  isSellable: p.isSellable !== false,
                  isPurchaseUnit: Boolean(p.isPurchaseUnit),
                  barcode: p.barcode?.trim() ? p.barcode.trim().slice(0, 14) : null,
                  displayOrder: idx + 1,
                };
              });
            const hasDefault = extraPacks.some((p) => p.isDefault);
            const hasPurchase = extraPacks.some((p) => p.isPurchaseUnit);
            let defaultAssigned = false;
            let purchaseAssigned = false;
            const normalizedExtras = extraPacks.map((p, idx) => {
              const isDefault = p.isDefault && !defaultAssigned ? ((defaultAssigned = true), true) : false;
              const isPurchaseUnit =
                (p.isPurchaseUnit || (!hasPurchase && idx === extraPacks.length - 1)) && !purchaseAssigned
                  ? ((purchaseAssigned = true), true)
                  : false;
              return { ...p, isDefault, isPurchaseUnit };
            });
            return [
              {
                packNameEn: merged.baseUnit.slice(0, 50),
                packNameBn: (merged.baseUnit || "Unit").slice(0, 50),
                multiplierToBase: 1,
                packMrp: merged.mrp,
                packSellingPrice: merged.sellingPrice,
                isBase: true,
                isDefault: !hasDefault,
                isSellable: true,
                isPurchaseUnit: false,
                barcode: null,
                displayOrder: 0,
              },
              ...normalizedExtras,
            ];
          })()
        : undefined;

      const tiersPayload = shouldSendTiers
        ? (() => {
            const out: Array<{
              multiplierToBase: number | null;
              minQuantity: number;
              maxQuantity: number | null;
              unitPrice: number;
              discountPct: number;
            }> = [];
            const defaultMult = Math.max(1, Math.round(merged.unitsPerPack || 1));
            for (const t of merged.pricingTiers ?? []) {
              if (t.minQuantity >= 1) {
                out.push({
                  multiplierToBase: defaultMult,
                  minQuantity: Math.floor(t.minQuantity),
                  maxQuantity: t.maxQuantity === null ? null : Math.floor(t.maxQuantity),
                  unitPrice: t.unitPrice,
                  discountPct: t.discountPct,
                });
              }
            }
            for (const ps of merged.packSizes ?? []) {
              if (ps.isDefault && (merged.pricingTiers?.length ?? 0) > 0) continue;
              const mult = Math.max(1, Math.round(ps.multiplierToBase || 1));
              for (const t of ps.pricingTiers ?? []) {
                if (t.minQuantity >= 1) {
                  out.push({
                    multiplierToBase: mult,
                    minQuantity: Math.floor(t.minQuantity),
                    maxQuantity: t.maxQuantity === null ? null : Math.floor(t.maxQuantity),
                    unitPrice: t.unitPrice,
                    discountPct: t.discountPct,
                  });
                }
              }
            }
            return out;
          })()
        : undefined;

      void updateProductMut({
        id,
        body: {
          ...(patch.name !== undefined ? { nameEn: patch.name } : {}),
          ...(patch.nameBn !== undefined ? { nameBn: patch.nameBn } : {}),
          ...(patch.genericName !== undefined ? { genericName: patch.genericName } : {}),
          ...(patch.mrp !== undefined ? { mrp: patch.mrp } : {}),
          ...(patch.costPrice !== undefined ? { basePurchasePrice: patch.costPrice } : {}),
          ...(patch.sellingPrice !== undefined ? { baseSellingPrice: patch.sellingPrice } : {}),
          ...(patch.reorderLevel !== undefined ? { reorderLevel: patch.reorderLevel } : {}),
          ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.isColdChain !== undefined ? { isColdChain: patch.isColdChain } : {}),
          ...(patch.isPrescriptionRequired !== undefined ? { isPrescriptionRequired: patch.isPrescriptionRequired } : {}),
          ...(patch.defaultWarehouseId !== undefined
            ? { defaultWarehouseId: patch.defaultWarehouseId && isUuid(patch.defaultWarehouseId) ? patch.defaultWarehouseId : null }
            : {}),
          ...(patch.defaultLocation !== undefined ? { defaultLocation: patch.defaultLocation || null } : {}),
          ...(patch.supplierId !== undefined
            ? { defaultSupplierId: patch.supplierId && isUuid(patch.supplierId) ? patch.supplierId : null }
            : {}),
          ...(patch.leadTimeDays !== undefined ? { leadTimeDays: patch.leadTimeDays } : {}),
          ...(patch.minStockLevel !== undefined ? { minStockLevel: patch.minStockLevel } : {}),
          ...(patch.maxStockLevel !== undefined ? { maxStockLevel: patch.maxStockLevel } : {}),
          ...(patch.storageCondition !== undefined ? { storageCondition: patch.storageCondition } : {}),
          ...(patch.barcode !== undefined ? { barcode: patch.barcode || null } : {}),
          ...(patch.vatPct !== undefined ? { vatPct: patch.vatPct } : {}),
          ...(patch.maxDiscountPct !== undefined ? { maxPromotionalDiscountPct: patch.maxDiscountPct } : {}),
          ...(patch.minOrderQty !== undefined ? { minOrderQty: patch.minOrderQty } : {}),
          ...(patch.strength !== undefined ? { strength: patch.strength || null } : {}),
          ...(patch.dosageForm !== undefined ? { dosageForm: patch.dosageForm || null } : {}),
          ...(patch.dgdaRegNo !== undefined ? { dgdaRegNo: patch.dgdaRegNo || null } : {}),
          ...(patch.baseUnit !== undefined ? { baseUnit: patch.baseUnit } : {}),
          ...(patch.packUnit !== undefined ? { packUnit: patch.packUnit } : {}),
          ...(patch.unitsPerPack !== undefined ? { unitsPerPack: patch.unitsPerPack } : {}),
          ...(packsPayload ? { packSizes: packsPayload } : {}),
          ...(tiersPayload !== undefined ? { quantityPricingTiers: tiersPayload } : {}),
        },
      })
        .unwrap()
        .catch(failed("Medicine change"));
    }
  };

  const allocateFefo: InventoryContextValue["allocateFefo"] = (itemId, baseQty, warehouseId = "wh-01", taken = {}) => {
    const out: { batchId: string; quantity: number }[] = [];
    let left = baseQty;
    const free = (b: StockBatch) => b.availableQuantity - (taken[b.id] ?? 0);
    const pool = batches
      .filter((b) => b.itemId === itemId && b.warehouseId === warehouseId && b.hold === "NONE" && free(b) > 0)
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
    for (const b of pool) {
      if (left <= 0) break;
      const take = Math.min(left, free(b));
      out.push({ batchId: b.id, quantity: take });
      taken[b.id] = (taken[b.id] ?? 0) + take;
      left -= take;
    }
    return out;
  };

  const issueStock: InventoryContextValue["issueStock"] = (lines, reference, note) => {
    for (const l of lines) {
      const b = batchById[l.batchId];
      if (!b || l.quantity <= 0) continue;
      changeBatchQty(l.batchId, -l.quantity);
      logMovement({
        itemId: b.itemId,
        batchId: b.id,
        warehouseId: b.warehouseId,
        type: "SALE_OUT",
        quantity: -l.quantity,
        unitCost: b.unitCost,
        reference,
        note,
      });
    }
  };

  const receiveReturnedStock: InventoryContextValue["receiveReturnedStock"] = ({ itemId, batchId, quantity, condition, reference, note }) => {
    if (quantity <= 0) return;
    const item = itemById[itemId];
    const source =
      (batchId && batchById[batchId]) ||
      batches.filter((b) => b.itemId === itemId).sort((a, b) => b.expiryDate.localeCompare(a.expiryDate))[0];
    if (!source) return;

    if (condition === "SELLABLE") {
      changeBatchQty(source.id, quantity);
      logMovement({
        itemId,
        batchId: source.id,
        warehouseId: source.warehouseId,
        type: "DELIVERY_RETURN_IN",
        quantity,
        unitCost: source.unitCost,
        reference,
        note: note ?? "Returned goods inspected and restocked",
      });
      return;
    }

    // Damaged or expired goods go to a quarantine batch so they never get picked.
    const id = next("bt-");
    setBatches((prev) => [
      ...prev,
      {
        ...source,
        id,
        location: "Returns quarantine (RQ-01)",
        receivedDate: nowIso().slice(0, 10),
        initialQuantity: quantity,
        availableQuantity: quantity,
        hold: "QUARANTINE",
        holdReason: `${condition === "DAMAGED" ? "Damaged" : "Expired"} return ${reference}${item ? ` (${item.name})` : ""}`,
        purchaseRef: reference,
      },
    ]);
    logMovement({
      itemId,
      batchId: id,
      warehouseId: source.warehouseId,
      type: "DELIVERY_RETURN_IN",
      quantity,
      unitCost: source.unitCost,
      reference,
      note: note ?? `Returned ${condition.toLowerCase()} goods moved to quarantine`,
    });
  };

  const value: InventoryContextValue = {
    items,
    warehouses,
    suppliers,
    batches,
    movements,
    adjustments,
    counts,
    transfers,
    itemById,
    batchById,
    warehouseById,
    supplierById,
    warehouseFilter,
    setWarehouseFilter,
    scopedBatches,
    stockByItem,
    adjustStock,
    approveAdjustment,
    rejectAdjustment,
    setBatchHold,
    returnToSupplier,
    createCount,
    setCountedQuantity,
    completeCount,
    createTransfer,
    dispatchTransfer,
    receiveTransfer,
    cancelTransfer,
    addSupplier,
    receiveStock,
    setActor,
    addItem,
    updateItem,
    allocateFefo,
    issueStock,
    receiveReturnedStock,
    notify,
  };

  return (
    <InventoryContext.Provider value={value}>
      {children}
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </InventoryContext.Provider>
  );
}

function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:items-end">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          aria-live="polite"
          className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
        >
          {t.tone === "success" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" aria-hidden />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" aria-hidden />
          )}
          <p className="flex-1">{t.message}</p>
          <button onClick={() => onDismiss(t.id)} aria-label="Dismiss" className="text-slate-400 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
