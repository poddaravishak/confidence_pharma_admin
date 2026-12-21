import type {
  AdjustmentReason,
  BatchHold,
  StockAdjustment,
  StockBatch,
  StockCount,
  StockMovement,
  StockTransfer,
  StockTransferLine,
  Warehouse,
} from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export interface StockSummaryRow {
  productId: string;
  sellable: number;
  expired: number;
  quarantined: number;
  nearExpiry: number;
  stockValue: number;
  batchCount: number;
}

export interface ReorderSuggestion {
  productId: string;
  sku: string;
  name: string;
  genericName: string;
  supplierId: string | null;
  baseUnit: string;
  packUnit: string;
  unitsPerPack: number;
  sellable: number;
  reorderLevel: number;
  deficit: number;
  daysCover: number;
  suggestedPacks: number;
  estimatedCost: number;
  status: "OUT_OF_STOCK" | "LOW_STOCK";
}

export const inventoryApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    warehouses: b.query<Warehouse[], void>({
      query: () => "/inventory/warehouses",
      transformResponse: (r: ApiEnvelope<Warehouse[]>) => unwrap(r),
      providesTags: (res) => [
        ...(res ?? []).map((w) => ({ type: "Warehouse" as const, id: w.id })),
        { type: "Warehouse", id: "LIST" },
      ],
    }),
    createWarehouse: b.mutation<Warehouse, Partial<Warehouse>>({
      query: (body) => ({ url: "/inventory/warehouses", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Warehouse>) => unwrap(r),
      invalidatesTags: [{ type: "Warehouse", id: "LIST" }],
    }),
    updateWarehouse: b.mutation<Warehouse, { id: string; body: Partial<Warehouse> }>({
      query: ({ id, body }) => ({ url: `/inventory/warehouses/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Warehouse>) => unwrap(r),
      invalidatesTags: [{ type: "Warehouse", id: "LIST" }],
    }),
    deleteWarehouse: b.mutation<void, string>({
      query: (id) => ({ url: `/inventory/warehouses/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Warehouse", id: "LIST" }],
    }),

    stockSummary: b.query<Record<string, StockSummaryRow>, { warehouseId?: string } | void>({
      query: (args) => listQuery("/inventory/stock-summary", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Record<string, StockSummaryRow>>) => unwrap(r),
      providesTags: [{ type: "Batch", id: "LIST" }],
    }),
    reorderSuggestions: b.query<Paged<ReorderSuggestion>, ListArgs | void>({
      query: (args) => listQuery("/inventory/reorder-suggestions", args ?? undefined),
      transformResponse: (r: ApiEnvelope<ReorderSuggestion[]>) => unwrapPage(r),
      providesTags: [{ type: "Batch", id: "LIST" }, { type: "Product", id: "LIST" }],
    }),

    batches: b.query<Paged<StockBatch & { productName?: string; warehouseName?: string; genericName?: string; baseUnit?: string; daysUntilExpiry?: number }>, ListArgs | void>({
      query: (args) => listQuery("/inventory/batches", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return {
          ...page,
          items: page.items.map((x) => ({
            id: String(x.id),
            itemId: String(x.productId ?? x.itemId ?? ""),
            warehouseId: String(x.warehouseId ?? ""),
            batchNumber: String(x.batchNumber ?? ""),
            location: String(x.location ?? ""),
            manufacturingDate: String(x.manufacturingDate ?? ""),
            expiryDate: String(x.expiryDate ?? ""),
            receivedDate: String(x.receivedDate ?? ""),
            initialQuantity: Number(x.initialQuantity ?? 0),
            availableQuantity: Number(x.availableQuantity ?? 0),
            unitCost: Number(x.unitCost ?? x.unitPurchaseCost ?? 0),
            hold: (x.hold as BatchHold) ?? "NONE",
            holdReason: x.holdReason ? String(x.holdReason) : undefined,
            purchaseRef: x.purchaseRef ? String(x.purchaseRef) : undefined,
            productName: x.productName ? String(x.productName) : undefined,
            warehouseName: x.warehouseName ? String(x.warehouseName) : undefined,
            genericName: x.genericName ? String(x.genericName) : undefined,
            baseUnit: x.baseUnit ? String(x.baseUnit) : undefined,
            daysUntilExpiry: x.daysUntilExpiry !== undefined ? Number(x.daysUntilExpiry) : undefined,
          })),
        };
      },
      providesTags: (res) => pageTags("Batch", res),
    }),
    setBatchHold: b.mutation<void, { id: string; hold: BatchHold; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/inventory/batches/${id}/hold`, method: "PATCH", body }),
      invalidatesTags: [{ type: "Batch", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    supplierReturnFromBatch: b.mutation<{ reference: string; returnedQuantity: number }, { id: string; quantity: number; note: string }>({
      query: ({ id, ...body }) => ({ url: `/inventory/batches/${id}/supplier-return`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<{ reference: string; returnedQuantity: number }>) => unwrap(r),
      invalidatesTags: [{ type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }, { type: "Product", id: "LIST" }],
    }),

    receiveStock: b.mutation<
      { reference: string; lines: number; batchIds: string[]; created: number; toppedUp: number; value: number },
      {
        warehouseId: string;
        reference?: string;
        supplierId?: string;
        movementType?: "PURCHASE_IN" | "OPENING_STOCK";
        note?: string;
        lines: Array<{
          itemId: string;
          batchNumber: string;
          manufacturingDate?: string;
          expiryDate: string;
          location?: string;
          quantity: number;
          unitCost: number;
          sellingPrice?: number;
        }>;
      }
    >({
      query: (body) => ({ url: "/inventory/receive", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<{ reference: string; lines: number; batchIds: string[]; created: number; toppedUp: number; value: number }>) => unwrap(r),
      invalidatesTags: [
        { type: "Batch", id: "LIST" },
        { type: "Movement", id: "LIST" },
        { type: "Product", id: "LIST" },
        { type: "Analytics", id: "DASHBOARD" },
      ],
    }),

    movements: b.query<Paged<StockMovement & { productName?: string; batchNumber?: string; warehouseName?: string }>, ListArgs | void>({
      query: (args) => listQuery("/inventory/movements", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return {
          ...page,
          items: page.items.map((x) => ({
            id: String(x.id),
            date: String(x.createdAt ?? x.date ?? ""),
            itemId: String(x.productId ?? x.itemId ?? ""),
            batchId: String(x.batchId ?? ""),
            warehouseId: String(x.warehouseId ?? ""),
            type: x.movementType as StockMovement["type"],
            quantity: Number(x.quantity ?? 0),
            unitCost: Number(x.unitCost ?? 0),
            reference: String(x.reference ?? ""),
            performedBy: String(x.performedByName ?? x.performedBy ?? "System"),
            note: x.note ? String(x.note) : undefined,
            productName: x.productName ? String(x.productName) : undefined,
            batchNumber: x.batchNumber ? String(x.batchNumber) : undefined,
            warehouseName: x.warehouseName ? String(x.warehouseName) : undefined,
          })),
        };
      },
      providesTags: (res) => pageTags("Movement", res),
    }),

    adjustments: b.query<Paged<StockAdjustment & { productName?: string; batchNumber?: string }>, ListArgs | void>({
      query: (args) => listQuery("/inventory/adjustments", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return {
          ...page,
          items: page.items.map((x) => ({
            id: String(x.id),
            date: String(x.createdAt ?? x.date ?? ""),
            itemId: String(x.productId ?? x.itemId ?? ""),
            batchId: String(x.batchId ?? ""),
            warehouseId: String(x.warehouseId ?? ""),
            reason: x.adjustmentType as AdjustmentReason,
            note: String(x.reason ?? x.note ?? ""),
            quantityDelta: Number(x.quantityDelta ?? 0),
            previousQuantity: Number(x.previousStock ?? 0),
            newQuantity: Number(x.newStock ?? 0),
            costImpact: Number(x.costImpact ?? 0),
            requestedBy: String(x.adjustedBy ?? "Staff"),
            status: x.status as StockAdjustment["status"],
            reviewedAt: x.reviewedAt ? String(x.reviewedAt) : undefined,
            productName: x.productName ? String(x.productName) : undefined,
            batchNumber: x.batchNumber ? String(x.batchNumber) : undefined,
          })),
        };
      },
      providesTags: (res) => pageTags("Adjustment", res),
    }),
    createAdjustment: b.mutation<StockAdjustment, { batchId: string; reason: AdjustmentReason; note: string; delta: number }>({
      query: (body) => ({ url: "/inventory/adjustments", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<StockAdjustment>) => unwrap(r),
      invalidatesTags: [{ type: "Adjustment", id: "LIST" }, { type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }, { type: "Product", id: "LIST" }],
    }),
    approveAdjustment: b.mutation<void, string>({
      query: (id) => ({ url: `/inventory/adjustments/${id}/approve`, method: "POST" }),
      invalidatesTags: [{ type: "Adjustment", id: "LIST" }, { type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }, { type: "Product", id: "LIST" }],
    }),
    rejectAdjustment: b.mutation<void, string>({
      query: (id) => ({ url: `/inventory/adjustments/${id}/reject`, method: "POST" }),
      invalidatesTags: [{ type: "Adjustment", id: "LIST" }],
    }),

    counts: b.query<Paged<StockCount>, ListArgs | void>({
      query: (args) => listQuery("/inventory/counts", args ?? undefined),
      transformResponse: (r: ApiEnvelope<StockCount[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("StockCount", res),
    }),
    createCount: b.mutation<StockCount, { title: string; warehouseId: string; categoryId?: string }>({
      query: (body) => ({ url: "/inventory/counts", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<StockCount>) => unwrap(r),
      invalidatesTags: [{ type: "StockCount", id: "LIST" }],
    }),
    saveCountLines: b.mutation<StockCount, { id: string; lines: Array<{ batchId: string; countedQuantity: number | null }> }>({
      query: ({ id, lines }) => ({ url: `/inventory/counts/${id}/lines`, method: "PATCH", body: { lines } }),
      transformResponse: (r: ApiEnvelope<StockCount>) => unwrap(r),
      invalidatesTags: [{ type: "StockCount", id: "LIST" }],
    }),
    completeCount: b.mutation<{ posted: number; pending: number }, string>({
      query: (id) => ({ url: `/inventory/counts/${id}/complete`, method: "POST" }),
      transformResponse: (r: ApiEnvelope<{ posted: number; pending: number }>) => unwrap(r),
      invalidatesTags: [{ type: "StockCount", id: "LIST" }, { type: "Adjustment", id: "LIST" }, { type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }],
    }),

    transfers: b.query<Paged<StockTransfer>, ListArgs | void>({
      query: (args) => listQuery("/inventory/transfers", args ?? undefined),
      transformResponse: (r: ApiEnvelope<StockTransfer[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Transfer", res),
    }),
    createTransfer: b.mutation<StockTransfer, { fromWarehouseId: string; toWarehouseId: string; lines: StockTransferLine[]; note?: string }>({
      query: (body) => ({ url: "/inventory/transfers", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<StockTransfer>) => unwrap(r),
      invalidatesTags: [{ type: "Transfer", id: "LIST" }],
    }),
    dispatchTransfer: b.mutation<void, string>({
      query: (id) => ({ url: `/inventory/transfers/${id}/dispatch`, method: "POST" }),
      invalidatesTags: [{ type: "Transfer", id: "LIST" }, { type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }],
    }),
    receiveTransfer: b.mutation<void, string>({
      query: (id) => ({ url: `/inventory/transfers/${id}/receive`, method: "POST" }),
      invalidatesTags: [{ type: "Transfer", id: "LIST" }, { type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }],
    }),
    cancelTransfer: b.mutation<void, string>({
      query: (id) => ({ url: `/inventory/transfers/${id}/cancel`, method: "POST" }),
      invalidatesTags: [{ type: "Transfer", id: "LIST" }],
    }),
  }),
});

export const {
  useWarehousesQuery,
  useCreateWarehouseMutation,
  useUpdateWarehouseMutation,
  useDeleteWarehouseMutation,
  useStockSummaryQuery,
  useReorderSuggestionsQuery,
  useBatchesQuery,
  useSetBatchHoldMutation,
  useSupplierReturnFromBatchMutation,
  useReceiveStockMutation,
  useMovementsQuery,
  useAdjustmentsQuery,
  useCreateAdjustmentMutation,
  useApproveAdjustmentMutation,
  useRejectAdjustmentMutation,
  useCountsQuery,
  useCreateCountMutation,
  useSaveCountLinesMutation,
  useCompleteCountMutation,
  useTransfersQuery,
  useCreateTransferMutation,
  useDispatchTransferMutation,
  useReceiveTransferMutation,
  useCancelTransferMutation,
} = inventoryApi;
