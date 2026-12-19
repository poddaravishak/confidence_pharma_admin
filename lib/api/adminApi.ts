import type { AppNotification, AppSettings, AuditLogItem, Role, StaffUser } from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export interface DashboardResponse {
  kpis: {
    todaySales: number;
    mtdNetProfit: number;
    inventoryValuation: number;
    totalCustomerDue: number;
    totalSupplierPayable: number;
    totalLiquidity: number;
  };
  needsAttention: {
    pendingKycCount: number;
    nearExpiryCount: number;
    lowStockCount: number;
    unreadInquiriesCount: number;
  };
  pipeline: Record<string, number>;
  lowStockProducts: Array<{ id: string; nameEn: string; currentStock: number; reorderLevel: number; baseUnit: string }>;
  nearExpiryBatches: Array<Record<string, unknown>>;
}

export interface SearchIntelRow {
  query: string;
  isZeroResult: boolean;
  categorySuggestion: string | null;
  demandUrgency: string | null;
  searchCount: number;
}

export interface MessageRow {
  id: string;
  customerId: string;
  customerName?: string;
  customerStatus?: string;
  senderType: "CUSTOMER" | "ADMIN";
  messageText?: string | null;
  attachmentImageUrl?: string | null;
  inquiryType: string;
  isRead: boolean;
  createdAt: string;
}

export const adminApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    /* Users & Roles */
    roles: b.query<Role[], void>({
      query: () => "/roles",
      transformResponse: (r: ApiEnvelope<Role[]>) => unwrap(r),
      providesTags: [{ type: "Role", id: "LIST" }],
    }),
    createRole: b.mutation<Role, Partial<Role>>({
      query: (body) => ({ url: "/roles", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Role>) => unwrap(r),
      invalidatesTags: [{ type: "Role", id: "LIST" }],
    }),
    updateRole: b.mutation<Role, { id: string; body: Partial<Role> }>({
      query: ({ id, body }) => ({ url: `/roles/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Role>) => unwrap(r),
      invalidatesTags: [{ type: "Role", id: "LIST" }, "Me"],
    }),
    deleteRole: b.mutation<void, string>({
      query: (id) => ({ url: `/roles/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Role", id: "LIST" }],
    }),

    users: b.query<Paged<StaffUser & { roleName?: string }>, ListArgs | void>({
      query: (args) => listQuery("/users", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<StaffUser & { roleName?: string }>>) => unwrapPage(r),
      providesTags: (res) => pageTags("User", res),
    }),
    createUser: b.mutation<StaffUser, Partial<StaffUser> & { password?: string }>({
      query: (body) => ({ url: "/users", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<StaffUser>) => unwrap(r),
      invalidatesTags: [{ type: "User", id: "LIST" }],
    }),
    updateUser: b.mutation<StaffUser, { id: string; body: Partial<StaffUser> & { password?: string } }>({
      query: ({ id, body }) => ({ url: `/users/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<StaffUser>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "User", id }, { type: "User", id: "LIST" }],
    }),
    deleteUser: b.mutation<void, string>({
      query: (id) => ({ url: `/users/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "User", id: "LIST" }],
    }),

    /* Settings */
    settings: b.query<Partial<AppSettings>, void>({
      query: () => "/settings",
      transformResponse: (r: ApiEnvelope<Partial<AppSettings>>) => unwrap(r),
      providesTags: [{ type: "Setting", id: "ALL" }],
    }),
    updateSettingSection: b.mutation<unknown, { section: keyof AppSettings; value: unknown }>({
      query: ({ section, value }) => ({ url: `/settings/${section}`, method: "PUT", body: { value } }),
      transformResponse: (r: ApiEnvelope<unknown>) => unwrap(r),
      invalidatesTags: [{ type: "Setting", id: "ALL" }],
    }),

    /* Notifications */
    notifications: b.query<Paged<AppNotification>, ListArgs | void>({
      query: (args) => listQuery("/notifications", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return {
          ...page,
          items: page.items.map((n) => ({
            id: String(n.id),
            module: String(n.module ?? "system") as AppNotification["module"],
            title: String(n.title ?? ""),
            body: String(n.body ?? ""),
            href: String(n.href ?? "/"),
            tone: String(n.tone ?? "info") as AppNotification["tone"],
            at: String(n.createdAt ?? n.at ?? ""),
            read: Boolean(n.isRead ?? n.read ?? false),
          })),
        };
      },
      providesTags: (res) => pageTags("Notification", res),
    }),
    markNotificationRead: b.mutation<void, string>({
      query: (id) => ({ url: `/notifications/${id}/read`, method: "PATCH" }),
      invalidatesTags: [{ type: "Notification", id: "LIST" }],
    }),
    markAllNotificationsRead: b.mutation<void, void>({
      query: () => ({ url: "/notifications/read-all", method: "POST" }),
      invalidatesTags: [{ type: "Notification", id: "LIST" }],
    }),

    /* Audit logs */
    auditLogs: b.query<Paged<AuditLogItem>, ListArgs | void>({
      query: (args) => listQuery("/audit-logs", args ?? undefined),
      transformResponse: (r: ApiEnvelope<AuditLogItem[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("AuditLog", res),
    }),

    /* Analytics */
    dashboard: b.query<DashboardResponse, void>({
      query: () => "/analytics/dashboard",
      transformResponse: (r: ApiEnvelope<DashboardResponse>) => unwrap(r),
      providesTags: [{ type: "Analytics", id: "DASHBOARD" }],
    }),
    analyticsOverview: b.query<Record<string, unknown>, { from?: string; to?: string } | void>({
      query: (args) => listQuery("/analytics/overview", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => unwrap(r),
      providesTags: [{ type: "Analytics", id: "OVERVIEW" }],
    }),
    searchIntelligence: b.query<{ topSearches: SearchIntelRow[]; zeroResultGaps: SearchIntelRow[]; all: SearchIntelRow[] }, void>({
      query: () => "/analytics/searches",
      transformResponse: (r: ApiEnvelope<{ topSearches: SearchIntelRow[]; zeroResultGaps: SearchIntelRow[]; all: SearchIntelRow[] }>) => unwrap(r),
      providesTags: [{ type: "Analytics", id: "SEARCHES" }],
    }),

    /* Messages */
    messages: b.query<MessageRow[], { customerId?: string } | void>({
      query: (args) => listQuery("/messages", args ?? undefined),
      transformResponse: (r: ApiEnvelope<MessageRow[]>) => unwrap(r),
      providesTags: [{ type: "Message", id: "LIST" }],
    }),
    sendMessage: b.mutation<MessageRow, { customerId: string; messageText?: string; attachmentImageUrl?: string | null; inquiryType?: string }>({
      query: (body) => ({ url: "/messages", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<MessageRow>) => unwrap(r),
      invalidatesTags: [{ type: "Message", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    markThreadRead: b.mutation<void, string>({
      query: (customerId) => ({ url: `/messages/customer/${customerId}/read`, method: "PATCH" }),
      invalidatesTags: [{ type: "Message", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
  }),
});

export const {
  useRolesQuery,
  useCreateRoleMutation,
  useUpdateRoleMutation,
  useDeleteRoleMutation,
  useUsersQuery,
  useCreateUserMutation,
  useUpdateUserMutation,
  useDeleteUserMutation,
  useSettingsQuery,
  useUpdateSettingSectionMutation,
  useNotificationsQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useAuditLogsQuery,
  useDashboardQuery,
  useAnalyticsOverviewQuery,
  useSearchIntelligenceQuery,
  useMessagesQuery,
  useSendMessageMutation,
  useMarkThreadReadMutation,
} = adminApi;
