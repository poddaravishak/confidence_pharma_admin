import type { CreditNote, ReturnRecord } from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export const returnsApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    returns: b.query<Paged<ReturnRecord>, ListArgs | void>({
      query: (args) => listQuery("/returns", args ?? undefined),
      transformResponse: (r: ApiEnvelope<ReturnRecord[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Return", res),
    }),
    returnDetail: b.query<ReturnRecord, string>({
      query: (id) => `/returns/${id}`,
      transformResponse: (r: ApiEnvelope<ReturnRecord>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "Return", id }],
    }),
    createRma: b.mutation<ReturnRecord, Record<string, unknown>>({
      query: (body) => ({ url: "/returns/rma", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<ReturnRecord>) => unwrap(r),
      invalidatesTags: [{ type: "Return", id: "LIST" }],
    }),
    approveRma: b.mutation<void, string>({
      query: (id) => ({ url: `/returns/${id}/approve`, method: "POST" }),
      invalidatesTags: (_r, _e, id) => [{ type: "Return", id }, { type: "Return", id: "LIST" }],
    }),
    rejectRma: b.mutation<void, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/returns/${id}/reject`, method: "POST", body: { reason } }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Return", id }, { type: "Return", id: "LIST" }],
    }),
    pickupRma: b.mutation<void, { id: string; riderId: string }>({
      query: ({ id, riderId }) => ({ url: `/returns/${id}/pickup`, method: "POST", body: { riderId } }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Return", id }, { type: "Return", id: "LIST" }],
    }),
    receiveReturn: b.mutation<void, { id: string; received: Record<string, number> }>({
      query: ({ id, received }) => ({ url: `/returns/${id}/receive`, method: "POST", body: { received } }),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Return", id }, { type: "Return", id: "LIST" }],
    }),
    inspectReturn: b.mutation<{ creditNote: CreditNote | null }, { id: string; decisions: Record<string, unknown> }>({
      query: ({ id, decisions }) => ({ url: `/returns/${id}/inspect`, method: "POST", body: { decisions } }),
      transformResponse: (r: ApiEnvelope<{ creditNote: CreditNote | null }>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [
        { type: "Return", id },
        { type: "Return", id: "LIST" },
        { type: "CreditNote", id: "LIST" },
        { type: "Batch", id: "LIST" },
        { type: "Movement", id: "LIST" },
        { type: "Receivable", id: "LIST" },
      ],
    }),

    creditNotes: b.query<Paged<CreditNote>, ListArgs | void>({
      query: (args) => listQuery("/credit-notes", args ?? undefined),
      transformResponse: (r: ApiEnvelope<CreditNote[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("CreditNote", res),
    }),
    updateCreditNoteStatus: b.mutation<CreditNote, { id: string; status: CreditNote["status"] }>({
      query: ({ id, status }) => ({ url: `/credit-notes/${id}/status`, method: "PATCH", body: { status } }),
      transformResponse: (r: ApiEnvelope<CreditNote>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "CreditNote", id }, { type: "CreditNote", id: "LIST" }, { type: "Receivable", id: "LIST" }],
    }),
  }),
});

export const {
  useReturnsQuery,
  useReturnDetailQuery,
  useCreateRmaMutation,
  useApproveRmaMutation,
  useRejectRmaMutation,
  usePickupRmaMutation,
  useReceiveReturnMutation,
  useInspectReturnMutation,
  useCreditNotesQuery,
  useUpdateCreditNoteStatusMutation,
} = returnsApi;
