import type { PurchaseOrder, Supplier, SupplierPayment, SupplierPaymentMethod } from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export const procurementApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    suppliers: b.query<Paged<Supplier>, ListArgs | void>({
      query: (args) => listQuery("/suppliers", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Supplier[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Supplier", res),
    }),
    supplier: b.query<Supplier & { payments: SupplierPayment[]; recentOrdersCount: number }, string>({
      query: (id) => `/suppliers/${id}`,
      transformResponse: (r: ApiEnvelope<Supplier & { payments: SupplierPayment[]; recentOrdersCount: number }>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "Supplier", id }],
    }),
    createSupplier: b.mutation<Supplier, Partial<Supplier>>({
      query: (body) => ({ url: "/suppliers", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Supplier>) => unwrap(r),
      invalidatesTags: [{ type: "Supplier", id: "LIST" }],
    }),
    updateSupplier: b.mutation<Supplier, { id: string; body: Partial<Supplier> }>({
      query: ({ id, body }) => ({ url: `/suppliers/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Supplier>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Supplier", id }, { type: "Supplier", id: "LIST" }],
    }),

    supplierPayments: b.query<Paged<SupplierPayment>, ListArgs | void>({
      query: (args) => listQuery("/suppliers/payments", args ?? undefined),
      transformResponse: (r: ApiEnvelope<SupplierPayment[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("SupplierPayment", res),
    }),
    recordSupplierPayment: b.mutation<
      SupplierPayment,
      {
        supplierId: string;
        purchaseOrderId?: string;
        purchaseId?: string;
        financialAccountId?: string;
        amount: number;
        paymentDate?: string;
        paymentMethod: SupplierPaymentMethod;
        referenceNo?: string;
        note?: string;
      }
    >({
      query: ({ supplierId, ...body }) => ({ url: `/suppliers/${supplierId}/payments`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<SupplierPayment>) => unwrap(r),
      invalidatesTags: (_r, _e, { supplierId }) => [
        { type: "SupplierPayment", id: "LIST" },
        { type: "Supplier", id: supplierId },
        { type: "Supplier", id: "LIST" },
        { type: "Wallet", id: "LIST" },
        { type: "Transaction", id: "LIST" },
        { type: "Analytics", id: "DASHBOARD" },
      ],
    }),

    purchaseOrders: b.query<Paged<PurchaseOrder & { poNumber?: string; supplierName?: string }>, ListArgs | void>({
      query: (args) => listQuery("/purchase-orders", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<PurchaseOrder & { poNumber?: string; supplierName?: string }>>) => unwrapPage(r),
      providesTags: (res) => pageTags("PurchaseOrder", res),
    }),
    purchaseOrder: b.query<PurchaseOrder, string>({
      query: (id) => `/purchase-orders/${id}`,
      transformResponse: (r: ApiEnvelope<PurchaseOrder>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "PurchaseOrder", id }],
    }),
    createPurchaseOrder: b.mutation<PurchaseOrder, Record<string, unknown>>({
      query: (body) => ({ url: "/purchase-orders", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<PurchaseOrder>) => unwrap(r),
      invalidatesTags: [{ type: "PurchaseOrder", id: "LIST" }],
    }),
    updatePurchaseOrder: b.mutation<PurchaseOrder, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/purchase-orders/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<PurchaseOrder>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "PurchaseOrder", id }, { type: "PurchaseOrder", id: "LIST" }],
    }),
    placePurchaseOrder: b.mutation<PurchaseOrder, string>({
      query: (id) => ({ url: `/purchase-orders/${id}/place`, method: "POST" }),
      transformResponse: (r: ApiEnvelope<PurchaseOrder>) => unwrap(r),
      invalidatesTags: (_r, _e, id) => [{ type: "PurchaseOrder", id }, { type: "PurchaseOrder", id: "LIST" }],
    }),
    receivePurchaseOrder: b.mutation<{ grnId: string; purchaseOrder: PurchaseOrder }, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/purchase-orders/${id}/receive`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<{ grnId: string; purchaseOrder: PurchaseOrder }>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [
        { type: "PurchaseOrder", id },
        { type: "PurchaseOrder", id: "LIST" },
        { type: "Supplier", id: "LIST" },
        { type: "Batch", id: "LIST" },
        { type: "Movement", id: "LIST" },
        { type: "Product", id: "LIST" },
        { type: "Analytics", id: "DASHBOARD" },
      ],
    }),
    closeShortPurchaseOrder: b.mutation<PurchaseOrder, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/purchase-orders/${id}/close-short`, method: "POST", body: { reason } }),
      transformResponse: (r: ApiEnvelope<PurchaseOrder>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "PurchaseOrder", id }, { type: "PurchaseOrder", id: "LIST" }],
    }),
    cancelPurchaseOrder: b.mutation<PurchaseOrder, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/purchase-orders/${id}/cancel`, method: "POST", body: { reason } }),
      transformResponse: (r: ApiEnvelope<PurchaseOrder>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "PurchaseOrder", id }, { type: "PurchaseOrder", id: "LIST" }],
    }),
    createDirectPurchase: b.mutation<{ poId: string; grnId: string; purchaseOrder: PurchaseOrder }, Record<string, unknown>>({
      query: (body) => ({ url: "/purchase-orders/direct", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<{ poId: string; grnId: string; purchaseOrder: PurchaseOrder }>) => unwrap(r),
      invalidatesTags: [
        { type: "PurchaseOrder", id: "LIST" },
        { type: "Supplier", id: "LIST" },
        { type: "Batch", id: "LIST" },
        { type: "Movement", id: "LIST" },
        { type: "Product", id: "LIST" },
        { type: "Analytics", id: "DASHBOARD" },
      ],
    }),
    createDraftsFromReorder: b.mutation<{ createdIds: string[] }, { lines: Array<{ itemId: string; packs: number }> }>({
      query: (body) => ({ url: "/purchase-orders/from-reorder", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<{ createdIds: string[] }>) => unwrap(r),
      invalidatesTags: [{ type: "PurchaseOrder", id: "LIST" }],
    }),

    purchases: b.query<Paged<Record<string, unknown> & { id: string }>, ListArgs | void>({
      query: (args) => listQuery("/purchases", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown> & { id: string }>>) => unwrapPage(r),
      providesTags: (res) => pageTags("Purchase", res),
    }),
  }),
});

export const {
  useSuppliersQuery,
  useSupplierQuery,
  useCreateSupplierMutation,
  useUpdateSupplierMutation,
  useSupplierPaymentsQuery,
  useRecordSupplierPaymentMutation,
  usePurchaseOrdersQuery,
  usePurchaseOrderQuery,
  useCreatePurchaseOrderMutation,
  useUpdatePurchaseOrderMutation,
  usePlacePurchaseOrderMutation,
  useReceivePurchaseOrderMutation,
  useCloseShortPurchaseOrderMutation,
  useCancelPurchaseOrderMutation,
  useCreateDirectPurchaseMutation,
  useCreateDraftsFromReorderMutation,
  usePurchasesQuery,
} = procurementApi;
