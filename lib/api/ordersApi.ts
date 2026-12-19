import type { DeliveryPersonnel, DeliveryRun, DeliveryZoneRule, Order, OrderStatus, PaymentChannel, RiderSettlement } from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export const ordersApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    orders: b.query<Paged<Order>, ListArgs | void>({
      query: (args) => listQuery("/orders", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Order[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Order", res),
    }),
    order: b.query<Order, string>({
      query: (id) => `/orders/${id}`,
      transformResponse: (r: ApiEnvelope<Order>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "Order", id }],
    }),
    createOrder: b.mutation<Order, Record<string, unknown>>({
      query: (body) => ({ url: "/orders", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Order>) => unwrap(r),
      invalidatesTags: [{ type: "Order", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }, { type: "Notification", id: "LIST" }],
    }),
    advanceOrder: b.mutation<Order, { id: string; status: OrderStatus; note?: string }>({
      query: ({ id, ...body }) => ({ url: `/orders/${id}/advance`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Order>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Order", id }, { type: "Order", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    cancelOrder: b.mutation<void, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/orders/${id}/cancel`, method: "POST", body: { reason } }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Order", id }, { type: "Order", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    recordOrderPayment: b.mutation<Order, { id: string; amount: number; method: PaymentChannel; reference?: string; financialAccountId?: string }>({
      query: ({ id, ...body }) => ({ url: `/orders/${id}/payments`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Order>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [
        { type: "Order", id },
        { type: "Order", id: "LIST" },
        { type: "Customer", id: "LIST" },
        { type: "Receivable", id: "LIST" },
        { type: "Wallet", id: "LIST" },
        { type: "Transaction", id: "LIST" },
      ],
    }),
    deliverOrder: b.mutation<unknown, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/orders/${id}/deliver`, method: "POST", body }),
      invalidatesTags: (_r, _e, { id }) => [
        { type: "Order", id },
        { type: "Order", id: "LIST" },
        { type: "Rider", id: "LIST" },
        { type: "DeliveryRun", id: "LIST" },
        { type: "Return", id: "LIST" },
        { type: "Analytics", id: "DASHBOARD" },
      ],
    }),

    /* Riders */
    riders: b.query<Paged<DeliveryPersonnel>, ListArgs | void>({
      query: (args) => listQuery("/riders", args ?? undefined),
      transformResponse: (r: ApiEnvelope<DeliveryPersonnel[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Rider", res),
    }),
    createRider: b.mutation<DeliveryPersonnel, Partial<DeliveryPersonnel>>({
      query: (body) => ({ url: "/riders", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<DeliveryPersonnel>) => unwrap(r),
      invalidatesTags: [{ type: "Rider", id: "LIST" }, { type: "Employee", id: "LIST" }],
    }),
    updateRider: b.mutation<DeliveryPersonnel, { id: string; body: Partial<DeliveryPersonnel> }>({
      query: ({ id, body }) => ({ url: `/riders/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<DeliveryPersonnel>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Rider", id }, { type: "Rider", id: "LIST" }],
    }),
    deleteRider: b.mutation<void, string>({
      query: (id) => ({ url: `/riders/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Rider", id: "LIST" }],
    }),

    /* Delivery rules */
    deliveryRules: b.query<DeliveryZoneRule[], void>({
      query: () => "/delivery-rules",
      transformResponse: (r: ApiEnvelope<DeliveryZoneRule[]>) => unwrap(r),
      providesTags: [{ type: "Setting", id: "DELIVERY_RULES" }],
    }),
    createDeliveryRule: b.mutation<DeliveryZoneRule, Record<string, unknown>>({
      query: (body) => ({ url: "/delivery-rules", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<DeliveryZoneRule>) => unwrap(r),
      invalidatesTags: [{ type: "Setting", id: "DELIVERY_RULES" }],
    }),
    updateDeliveryRule: b.mutation<DeliveryZoneRule, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/delivery-rules/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<DeliveryZoneRule>) => unwrap(r),
      invalidatesTags: [{ type: "Setting", id: "DELIVERY_RULES" }],
    }),
    deleteDeliveryRule: b.mutation<void, string>({
      query: (id) => ({ url: `/delivery-rules/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Setting", id: "DELIVERY_RULES" }],
    }),

    /* Delivery runs & settlements */
    deliveryRuns: b.query<Paged<DeliveryRun>, ListArgs | void>({
      query: (args) => listQuery("/delivery-runs", args ?? undefined),
      transformResponse: (r: ApiEnvelope<DeliveryRun[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("DeliveryRun", res),
    }),
    createDeliveryRun: b.mutation<DeliveryRun, { riderId: string; orderIds: string[] }>({
      query: (body) => ({ url: "/delivery-runs", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<DeliveryRun>) => unwrap(r),
      invalidatesTags: [
        { type: "DeliveryRun", id: "LIST" },
        { type: "Order", id: "LIST" },
        { type: "Rider", id: "LIST" },
        { type: "Batch", id: "LIST" },
        { type: "Movement", id: "LIST" },
      ],
    }),
    verifyRunLoad: b.mutation<DeliveryRun, string>({
      query: (id) => ({ url: `/delivery-runs/${id}/verify-load`, method: "POST" }),
      transformResponse: (r: ApiEnvelope<DeliveryRun>) => unwrap(r),
      invalidatesTags: [{ type: "DeliveryRun", id: "LIST" }],
    }),
    startRun: b.mutation<void, string>({
      query: (id) => ({ url: `/delivery-runs/${id}/start`, method: "POST" }),
      invalidatesTags: [{ type: "DeliveryRun", id: "LIST" }, { type: "Order", id: "LIST" }],
    }),

    settlements: b.query<Paged<RiderSettlement>, ListArgs | void>({
      query: (args) => listQuery("/rider-settlements", args ?? undefined),
      transformResponse: (r: ApiEnvelope<RiderSettlement[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Settlement", res),
    }),
    settleRider: b.mutation<RiderSettlement, { riderId: string; body: Record<string, unknown> }>({
      query: ({ riderId, body }) => ({ url: `/rider-settlements/${riderId}`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<RiderSettlement>) => unwrap(r),
      invalidatesTags: [
        { type: "Settlement", id: "LIST" },
        { type: "Rider", id: "LIST" },
        { type: "DeliveryRun", id: "LIST" },
        { type: "Return", id: "LIST" },
        { type: "Wallet", id: "LIST" },
      ],
    }),
  }),
});

export const {
  useOrdersQuery,
  useOrderQuery,
  useCreateOrderMutation,
  useAdvanceOrderMutation,
  useCancelOrderMutation,
  useRecordOrderPaymentMutation,
  useDeliverOrderMutation,
  useRidersQuery,
  useCreateRiderMutation,
  useUpdateRiderMutation,
  useDeleteRiderMutation,
  useDeliveryRulesQuery,
  useCreateDeliveryRuleMutation,
  useUpdateDeliveryRuleMutation,
  useDeleteDeliveryRuleMutation,
  useDeliveryRunsQuery,
  useCreateDeliveryRunMutation,
  useVerifyRunLoadMutation,
  useStartRunMutation,
  useSettlementsQuery,
  useSettleRiderMutation,
} = ordersApi;
