import type { FinancialAccount, PaymentChannel } from "@/lib/types";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export interface AccountTransactionRow {
  id: string;
  fromAccountId?: string | null;
  toAccountId?: string | null;
  transactionType: string;
  amount: number;
  transactionDate: string;
  referenceId?: string | null;
  referenceCode?: string | null;
  description?: string | null;
  createdAt: string;
}

export interface ExpenseCategoryRow {
  id: string;
  nameEn: string;
  nameBn: string;
}

export interface ExpenseRow {
  id: string;
  expenseCategoryId: string;
  categoryName?: string;
  financialAccountId?: string | null;
  accountName?: string | null;
  paidFrom?: string | null;
  amount: number;
  expenseDate: string;
  description: string;
  receiptAttachmentUrl?: string | null;
  attachmentUrls?: { id: string; name: string; url: string }[];
  status: "PENDING" | "APPROVED" | "REJECTED";
  recordedByName?: string | null;
  createdAt: string;
}

export interface EmployeeRow {
  id: string;
  userId?: string | null;
  riderId?: string | null;
  employeeCode: string;
  name: string;
  designation: string;
  department: string;
  staffKind?: "OFFICE" | "RIDER";
  phone: string;
  email?: string | null;
  joiningDate: string;
  basicSalary: number;
  allowance: number;
  status: "ACTIVE" | "ON_LEAVE" | "TERMINATED" | "RESIGNED";
}

export interface PayItemRow {
  id: string;
  staffId: string;
  employeeId: string;
  month: string;
  kind: "BONUS" | "ALLOWANCE" | "OVERTIME" | "DEDUCTION" | "ADVANCE";
  note: string;
  amount: number;
}

export interface PayrollRow {
  id: string;
  employeeId: string;
  employeeName: string;
  designation: string;
  department: string;
  financialAccountId?: string | null;
  salaryMonth: number;
  salaryYear: number;
  basicAmount: number;
  bonusAmount: number;
  commissionAmount: number;
  deductionAmount: number;
  advanceAdjusted: number;
  netPaidAmount: number;
  paidFrom?: string | null;
  paidByName?: string | null;
  disbursementStatus: string;
  disbursedAt: string;
  payslipNumber: string;
}

export interface ReceivableRow {
  id: string;
  businessName: string;
  phone: string;
  creditLimit: number;
  openingDue: number;
  openCreditNotes: number;
  openOrders: Array<{
    id: string;
    orderNumber: string;
    grandTotal: number;
    paidAmount: number;
    dueAmount: number;
    deliveredAt?: string | null;
  }>;
  buckets: { "0-30": number; "31-60": number; "61-90": number; "90+": number };
  total: number;
}

export interface ProfitLossReport {
  range: { from: string; to: string };
  grossSales: number;
  returnsAndCredits: number;
  netRevenue: number;
  totalCogs: number;
  grossProfit: number;
  grossMarginPct: number;
  operatingExpenses: number;
  expenseByCategory: Record<string, number>;
  salaryExpenses: number;
  damageWriteOffs: number;
  netProfit: number;
  netMarginPct: number;
}

export const financeApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    wallets: b.query<FinancialAccount[], void>({
      query: () => "/accounts/wallets",
      transformResponse: (r: ApiEnvelope<FinancialAccount[]>) => unwrap(r),
      providesTags: [{ type: "Wallet", id: "LIST" }],
    }),
    createWallet: b.mutation<FinancialAccount, Partial<FinancialAccount>>({
      query: (body) => ({ url: "/accounts/wallets", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<FinancialAccount>) => unwrap(r),
      invalidatesTags: [{ type: "Wallet", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    transferFunds: b.mutation<AccountTransactionRow, { fromAccountId: string; toAccountId: string; amount: number; transactionDate?: string; description?: string }>({
      query: (body) => ({ url: "/accounts/transfer", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<AccountTransactionRow>) => unwrap(r),
      invalidatesTags: [{ type: "Wallet", id: "LIST" }, { type: "Transaction", id: "LIST" }],
    }),
    transactions: b.query<Paged<AccountTransactionRow>, ListArgs | void>({
      query: (args) => listQuery("/accounts/transactions", args ?? undefined),
      transformResponse: (r: ApiEnvelope<AccountTransactionRow[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Transaction", res),
    }),

    expenseCategories: b.query<ExpenseCategoryRow[], void>({
      query: () => "/accounts/expense-categories",
      transformResponse: (r: ApiEnvelope<ExpenseCategoryRow[]>) => unwrap(r),
      providesTags: [{ type: "ExpenseCategory", id: "LIST" }],
    }),
    expenses: b.query<Paged<ExpenseRow>, ListArgs | void>({
      query: (args) => listQuery("/accounts/expenses", args ?? undefined),
      transformResponse: (r: ApiEnvelope<ExpenseRow[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Expense", res),
    }),
    createExpense: b.mutation<ExpenseRow, Record<string, unknown>>({
      query: (body) => ({ url: "/accounts/expenses", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<ExpenseRow>) => unwrap(r),
      invalidatesTags: [{ type: "Expense", id: "LIST" }, { type: "Wallet", id: "LIST" }, { type: "Transaction", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    updateExpense: b.mutation<ExpenseRow, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/accounts/expenses/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<ExpenseRow>) => unwrap(r),
      invalidatesTags: [{ type: "Expense", id: "LIST" }],
    }),
    deleteExpense: b.mutation<void, string>({
      query: (id) => ({ url: `/accounts/expenses/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Expense", id: "LIST" }, { type: "Wallet", id: "LIST" }],
    }),
    approveExpense: b.mutation<ExpenseRow, string>({
      query: (id) => ({ url: `/accounts/expenses/${id}/approve`, method: "POST" }),
      transformResponse: (r: ApiEnvelope<ExpenseRow>) => unwrap(r),
      invalidatesTags: [{ type: "Expense", id: "LIST" }, { type: "Wallet", id: "LIST" }, { type: "Transaction", id: "LIST" }, { type: "Analytics", id: "DASHBOARD" }],
    }),
    addExpenseVouchers: b.mutation<ExpenseRow, { id: string; vouchers: { id: string; name: string; url: string }[] }>({
      query: ({ id, vouchers }) => ({ url: `/accounts/expenses/${id}/vouchers`, method: "POST", body: { vouchers } }),
      transformResponse: (r: ApiEnvelope<ExpenseRow>) => unwrap(r),
      invalidatesTags: [{ type: "Expense", id: "LIST" }],
    }),
    removeExpenseVoucher: b.mutation<ExpenseRow, { id: string; voucherId: string }>({
      query: ({ id, voucherId }) => ({ url: `/accounts/expenses/${id}/vouchers/${voucherId}`, method: "DELETE" }),
      transformResponse: (r: ApiEnvelope<ExpenseRow>) => unwrap(r),
      invalidatesTags: [{ type: "Expense", id: "LIST" }],
    }),

    employees: b.query<Paged<EmployeeRow>, ListArgs | void>({
      query: (args) => listQuery("/accounts/employees", args ?? undefined),
      transformResponse: (r: ApiEnvelope<EmployeeRow[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Employee", res),
    }),
    createEmployee: b.mutation<EmployeeRow, Record<string, unknown>>({
      query: (body) => ({ url: "/accounts/employees", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<EmployeeRow>) => unwrap(r),
      invalidatesTags: [{ type: "Employee", id: "LIST" }],
    }),
    updateEmployee: b.mutation<EmployeeRow, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/accounts/employees/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<EmployeeRow>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Employee", id }, { type: "Employee", id: "LIST" }],
    }),
    deleteEmployee: b.mutation<void, string>({
      query: (id) => ({ url: `/accounts/employees/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Employee", id: "LIST" }],
    }),

    payItems: b.query<PayItemRow[], { employeeId?: string; month?: string } | void>({
      query: (args) => listQuery("/accounts/pay-items", args ?? undefined),
      transformResponse: (r: ApiEnvelope<PayItemRow[]>) => unwrap(r),
      providesTags: [{ type: "PayItem", id: "LIST" }],
    }),
    createPayItem: b.mutation<PayItemRow, { employeeId: string; month: string; kind: PayItemRow["kind"]; note: string; amount: number }>({
      query: (body) => ({ url: "/accounts/pay-items", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<PayItemRow>) => unwrap(r),
      invalidatesTags: [{ type: "PayItem", id: "LIST" }],
    }),
    deletePayItem: b.mutation<void, string>({
      query: (id) => ({ url: `/accounts/pay-items/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "PayItem", id: "LIST" }],
    }),

    payroll: b.query<Paged<PayrollRow>, ListArgs | void>({
      query: (args) => listQuery("/accounts/payroll", args ?? undefined),
      transformResponse: (r: ApiEnvelope<PayrollRow[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Payroll", res),
    }),
    disburseSalary: b.mutation<PayrollRow, Record<string, unknown>>({
      query: (body) => ({ url: "/accounts/payroll/disburse", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<PayrollRow>) => unwrap(r),
      invalidatesTags: [{ type: "Payroll", id: "LIST" }, { type: "Wallet", id: "LIST" }, { type: "Transaction", id: "LIST" }],
    }),
    undoSalaryPayment: b.mutation<void, string>({
      query: (id) => ({ url: `/accounts/payroll/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Payroll", id: "LIST" }, { type: "Wallet", id: "LIST" }],
    }),

    receivables: b.query<Paged<ReceivableRow>, ListArgs | void>({
      query: (args) => listQuery("/accounts/receivables", args ?? undefined),
      transformResponse: (r: ApiEnvelope<ReceivableRow[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Receivable", res),
    }),
    collectReceivable: b.mutation<
      Record<string, unknown>,
      {
        customerId: string;
        orderId?: string;
        financialAccountId?: string;
        amount: number;
        paymentDate?: string;
        paymentMethod: Exclude<PaymentChannel, "CREDIT">;
        receiptVoucherNo?: string;
        note?: string;
      }
    >({
      query: (body) => ({ url: "/accounts/receivables/collect", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => unwrap(r),
      invalidatesTags: [
        { type: "Receivable", id: "LIST" },
        { type: "Customer", id: "LIST" },
        { type: "CustomerPayment", id: "LIST" },
        { type: "Order", id: "LIST" },
        { type: "Wallet", id: "LIST" },
        { type: "Transaction", id: "LIST" },
        { type: "Analytics", id: "DASHBOARD" },
      ],
    }),

    profitLoss: b.query<ProfitLossReport, { from?: string; to?: string } | void>({
      query: (args) => listQuery("/accounts/profit-loss", args ?? undefined),
      transformResponse: (r: ApiEnvelope<ProfitLossReport>) => unwrap(r),
      providesTags: [{ type: "Analytics", id: "PNL" }],
    }),
  }),
});

export const {
  useWalletsQuery,
  useCreateWalletMutation,
  useTransferFundsMutation,
  useTransactionsQuery,
  useExpenseCategoriesQuery,
  useExpensesQuery,
  useCreateExpenseMutation,
  useUpdateExpenseMutation,
  useDeleteExpenseMutation,
  useApproveExpenseMutation,
  useAddExpenseVouchersMutation,
  useRemoveExpenseVoucherMutation,
  useEmployeesQuery,
  useCreateEmployeeMutation,
  useUpdateEmployeeMutation,
  useDeleteEmployeeMutation,
  usePayItemsQuery,
  useCreatePayItemMutation,
  useDeletePayItemMutation,
  usePayrollQuery,
  useDisburseSalaryMutation,
  useUndoSalaryPaymentMutation,
  useReceivablesQuery,
  useCollectReceivableMutation,
  useProfitLossQuery,
} = financeApi;
