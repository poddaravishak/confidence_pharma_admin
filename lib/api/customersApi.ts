import type { Customer, PaymentChannel } from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export interface CustomerTypeOption {
  id: string;
  code: string;
  nameEn: string;
  nameBn: string;
  isActive: boolean;
}

export interface CustomerPaymentRow {
  id: string;
  receiptNo: string;
  customerId: string;
  customerName?: string;
  orderId?: string | null;
  at: string;
  paymentDate?: string;
  amount: number;
  method: PaymentChannel;
  reference?: string;
  note?: string;
  by: string;
  allocations?: { orderId?: string; label: string; amount: number }[];
}

export const customersApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    customerTypes: b.query<CustomerTypeOption[], void>({
      query: () => "/customer-types",
      transformResponse: (r: ApiEnvelope<CustomerTypeOption[]>) => unwrap(r),
      providesTags: [{ type: "Customer", id: "TYPES" }],
    }),
    customers: b.query<Paged<Customer>, ListArgs | void>({
      query: (args) => listQuery("/customers", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Customer[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Customer", res),
    }),
    customer: b.query<Customer, string>({
      query: (id) => `/customers/${id}`,
      transformResponse: (r: ApiEnvelope<Customer>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "Customer", id }],
    }),
    createCustomer: b.mutation<Customer, Record<string, unknown>>({
      query: (body) => ({ url: "/customers", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Customer>) => unwrap(r),
      invalidatesTags: [{ type: "Customer", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    updateCustomer: b.mutation<Customer, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/customers/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Customer>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Customer", id }, { type: "Customer", id: "LIST" }],
    }),
    approveCustomerKyc: b.mutation<Customer, { id: string; isExceptionApproval?: boolean; exceptionReason?: string; creditLimit?: number }>({
      query: ({ id, ...body }) => ({ url: `/customers/${id}/kyc/approve`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Customer>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Customer", id }, { type: "Customer", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    rejectCustomerKyc: b.mutation<Customer, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/customers/${id}/kyc/reject`, method: "POST", body: { reason } }),
      transformResponse: (r: ApiEnvelope<Customer>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Customer", id }, { type: "Customer", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    suspendCustomer: b.mutation<Customer, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/customers/${id}/kyc/suspend`, method: "POST", body: { reason } }),
      transformResponse: (r: ApiEnvelope<Customer>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Customer", id }, { type: "Customer", id: "LIST" }],
    }),
    customerPayments: b.query<Paged<CustomerPaymentRow>, { customerId?: string } & ListArgs>({
      query: ({ customerId, ...args }) =>
        customerId ? listQuery(`/customers/${customerId}/payments`, args) : listQuery("/accounts/customer-payments", args),
      transformResponse: (r: ApiEnvelope<CustomerPaymentRow[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("CustomerPayment", res),
    }),
  }),
});

export const {
  useCustomerTypesQuery,
  useCustomersQuery,
  useCustomerQuery,
  useCreateCustomerMutation,
  useUpdateCustomerMutation,
  useApproveCustomerKycMutation,
  useRejectCustomerKycMutation,
  useSuspendCustomerMutation,
  useCustomerPaymentsQuery,
} = customersApi;
