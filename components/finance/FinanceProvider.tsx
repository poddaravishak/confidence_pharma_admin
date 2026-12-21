"use client";

import { apiErrorMessage } from "@/lib/api/types";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAppStore } from "@/lib/store/AppStore";
import { useAppSelector } from "@/lib/redux/hooks";
import {
  useAddExpenseVouchersMutation,
  useApproveExpenseMutation,
  useCreateEmployeeMutation,
  useCreateExpenseMutation,
  useCreatePayItemMutation,
  useDeletePayItemMutation,
  useDisburseSalaryMutation,
  useEmployeesQuery,
  useExpensesQuery,
  usePayItemsQuery,
  usePayrollQuery,
  useRemoveExpenseVoucherMutation,
  useUndoSalaryPaymentMutation,
  useUpdateEmployeeMutation,
  useWalletsQuery,
} from "@/lib/api/financeApi";
import { formatCurrency } from "@/lib/utils";
import { uploadFiles } from "@/lib/api/upload";

/* ------------------------------------------------------------------ */
/* Payroll (all staff, riders included) and expenses with vouchers.    */
/* Client-side state like the rest of the admin; swap for the API      */
/* later. Riders from delivery show up in payroll automatically.       */
/* ------------------------------------------------------------------ */

export type StaffKind = "OFFICE" | "RIDER";

export interface Staff {
  id: string;
  name: string;
  role: string;
  kind: StaffKind;
  phone: string;
  /** Monthly basic salary in taka. 0 means not set yet. */
  salary: number;
  joinedOn: string;
  active: boolean;
  /** Link to the delivery rider record, when this person is a rider. */
  riderId?: string;
}

export type PayItemKind = "BONUS" | "ALLOWANCE" | "OVERTIME" | "DEDUCTION" | "ADVANCE";

export const PAY_ITEM_KINDS: { id: PayItemKind; label: string; adds: boolean; hint: string }[] = [
  { id: "BONUS", label: "Bonus", adds: true, hint: "Festival or performance bonus" },
  { id: "ALLOWANCE", label: "Allowance", adds: true, hint: "Fuel, mobile, food, travel" },
  { id: "OVERTIME", label: "Overtime", adds: true, hint: "Extra hours or extra days" },
  { id: "DEDUCTION", label: "Deduction", adds: false, hint: "Cash shortage, absence, fine" },
  { id: "ADVANCE", label: "Advance taken", adds: false, hint: "Money given earlier this month" },
];
export const payItemKind = (k: PayItemKind) => PAY_ITEM_KINDS.find((x) => x.id === k)!;

export interface PayItem {
  id: string;
  staffId: string;
  /** "YYYY-MM" */
  month: string;
  kind: PayItemKind;
  note: string;
  amount: number;
}

export type PaidFrom = "Cash till" | "DBBL bank" | "bKash";
export const PAID_FROM: PaidFrom[] = ["Cash till", "DBBL bank", "bKash"];

export interface SalaryPayment {
  id: string;
  staffId: string;
  month: string;
  amount: number;
  paidFrom: PaidFrom;
  paidOn: string;
  by: string;
}

export const EXPENSE_CATEGORIES = [
  "Rent & utilities",
  "Fuel & vehicle",
  "Cold-chain supplies",
  "Packaging",
  "Office & internet",
  "Marketing",
  "Repairs",
  "Misc",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Voucher {
  id: string;
  name: string;
  /** Image data URL (or a hosted URL later). */
  url: string;
}

export interface Expense {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  paidFrom: PaidFrom;
  vouchers: Voucher[];
  status: "APPROVED" | "PENDING";
  by: string;
}

/* ------------------------------ seed ------------------------------ */

export const PAYROLL_START_MONTH = "2026-11";

const SEED_STAFF: Staff[] = [
  { id: "st-01", name: "Ayesha Siddiqua", role: "Head of Operations", kind: "OFFICE", phone: "+8801711000001", salary: 85000, joinedOn: "2024-01-10", active: true },
  { id: "st-02", name: "Rashed Karim", role: "Inventory Manager", kind: "OFFICE", phone: "+8801711000002", salary: 55000, joinedOn: "2024-03-01", active: true },
  { id: "st-03", name: "Nayeem Islam", role: "Accounts Officer", kind: "OFFICE", phone: "+8801711000003", salary: 42000, joinedOn: "2024-05-15", active: true },
  { id: "st-04", name: "Tanvir Hasan", role: "Senior Sales Executive", kind: "OFFICE", phone: "+8801711000004", salary: 38000, joinedOn: "2024-06-01", active: true },
  { id: "st-05", name: "Jahid Hasan", role: "Dispatch Coordinator", kind: "OFFICE", phone: "+8801711000005", salary: 32000, joinedOn: "2025-01-05", active: true },
  { id: "st-06", name: "Mitu Akter", role: "Store Keeper", kind: "OFFICE", phone: "+8801711000006", salary: 24000, joinedOn: "2025-02-01", active: true },
  { id: "st-07", name: "Sohel Rana", role: "Mirpur Hub Lead", kind: "OFFICE", phone: "+8801711000007", salary: 28000, joinedOn: "2025-04-20", active: true },
  { id: "st-r1", name: "Shakil Ahmed", role: "Rider", kind: "RIDER", phone: "", salary: 18000, joinedOn: "2025-02-01", active: true, riderId: "rider-01" },
  { id: "st-r2", name: "Kamal Hossain", role: "Rider", kind: "RIDER", phone: "", salary: 18000, joinedOn: "2025-03-01", active: true, riderId: "rider-02" },
  { id: "st-r3", name: "Mohammad Biplob", role: "Van driver", kind: "RIDER", phone: "", salary: 22000, joinedOn: "2025-03-15", active: true, riderId: "rider-03" },
  { id: "st-r4", name: "Rubel Mia", role: "Rider", kind: "RIDER", phone: "", salary: 17000, joinedOn: "2025-08-01", active: true, riderId: "rider-04" },
];

const SEED_ITEMS: PayItem[] = [
  { id: "pi-1", staffId: "st-r1", month: "2026-11", kind: "ALLOWANCE", note: "Fuel + mobile", amount: 4500 },
  { id: "pi-2", staffId: "st-r2", month: "2026-11", kind: "ALLOWANCE", note: "Fuel + mobile", amount: 4200 },
  { id: "pi-3", staffId: "st-r3", month: "2026-11", kind: "ALLOWANCE", note: "Fuel + mobile", amount: 3800 },
  { id: "pi-4", staffId: "st-r3", month: "2026-11", kind: "DEDUCTION", note: "Settlement shortage, 4 Nov", amount: 200 },
  { id: "pi-5", staffId: "st-r4", month: "2026-11", kind: "ALLOWANCE", note: "Fuel + mobile", amount: 3900 },
];

const SEED_EXPENSES: Expense[] = [
  { id: "ex-1", date: "2026-11-05", category: "Fuel & vehicle", description: "Octane for 3 bikes + van diesel", amount: 4850, paidFrom: "Cash till", vouchers: [], status: "APPROVED", by: "Nayeem Islam" },
  { id: "ex-2", date: "2026-11-05", category: "Cold-chain supplies", description: "Gel ice packs (40 pcs) and 2 insulated boxes", amount: 6200, paidFrom: "bKash", vouchers: [], status: "PENDING", by: "Rashed Karim" },
  { id: "ex-3", date: "2026-11-04", category: "Packaging", description: "Cartons, tape, bubble wrap", amount: 3150, paidFrom: "Cash till", vouchers: [], status: "APPROVED", by: "Mitu Akter" },
  { id: "ex-4", date: "2026-11-01", category: "Rent & utilities", description: "Tejgaon warehouse rent, November", amount: 85000, paidFrom: "DBBL bank", vouchers: [], status: "APPROVED", by: "Nayeem Islam" },
  { id: "ex-5", date: "2026-11-01", category: "Rent & utilities", description: "DESCO electricity (cold room)", amount: 18400, paidFrom: "DBBL bank", vouchers: [], status: "APPROVED", by: "Nayeem Islam" },
  { id: "ex-6", date: "2026-11-02", category: "Office & internet", description: "Link3 internet + SMS gateway credit", amount: 7500, paidFrom: "bKash", vouchers: [], status: "APPROVED", by: "Nayeem Islam" },
  { id: "ex-7", date: "2026-11-03", category: "Repairs", description: "Van brake pads (Dhaka Metro-Tha 12-4433)", amount: 3600, paidFrom: "Cash till", vouchers: [], status: "APPROVED", by: "Jahid Hasan" },
];

/* ----------------------------- helpers ---------------------------- */

const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const today = () => new Date().toISOString().slice(0, 10);

export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}
export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export interface PaySummary {
  salary: number;
  additions: number;
  deductions: number;
  net: number;
  paidTotal: number;
  remaining: number;
  status: "PAID" | "PARTIAL" | "UNPAID";
  items: PayItem[];
  payments: SalaryPayment[];
  payment?: SalaryPayment;
}

/* ----------------------------- context ---------------------------- */

interface FinanceCtx {
  staff: Staff[];
  saveStaff: (s: Omit<Staff, "id"> & { id?: string }) => Staff;
  setStaffActive: (id: string, active: boolean) => void;
  payItems: PayItem[];
  addPayItem: (i: Omit<PayItem, "id">) => void;
  removePayItem: (id: string) => void;
  payments: SalaryPayment[];
  paySalary: (staffId: string, month: string, paidFrom: PaidFrom, amount?: number) => SalaryPayment | null;
  undoPayment: (id: string) => void;
  summaryFor: (staffId: string, month: string) => PaySummary;

  expenses: Expense[];
  addExpense: (e: Omit<Expense, "id" | "status" | "by">) => Expense;
  approveExpense: (id: string) => void;
  addVouchers: (expenseId: string, vouchers: Voucher[]) => void;
  removeVoucher: (expenseId: string, voucherId: string) => void;
}

const Ctx = createContext<FinanceCtx | null>(null);

const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const { riders, currentUser, can, logAudit, notify } = useAppStore();
  const hasToken = useAppSelector((s) => Boolean(s.auth.accessToken));

  const empQuery = useEmployeesQuery(undefined, { skip: !hasToken });
  const payItemsQuery = usePayItemsQuery(undefined, { skip: !hasToken });
  const payrollQuery = usePayrollQuery(undefined, { skip: !hasToken });
  const expensesQuery = useExpensesQuery(undefined, { skip: !hasToken });
  const walletsQuery = useWalletsQuery(undefined, { skip: !hasToken });

  const [createEmployee] = useCreateEmployeeMutation();
  const [updateEmployee] = useUpdateEmployeeMutation();
  const [createPayItemMut] = useCreatePayItemMutation();
  const [deletePayItemMut] = useDeletePayItemMutation();
  const [disburseSalary] = useDisburseSalaryMutation();
  const [undoSalary] = useUndoSalaryPaymentMutation();
  const [createExpenseMut] = useCreateExpenseMutation();
  const [approveExpenseMut] = useApproveExpenseMutation();
  const [addVouchersMut] = useAddExpenseVouchersMutation();
  const [removeVoucherMut] = useRemoveExpenseVoucherMutation();

  const [storedStaff, setStoredStaff] = useState<Staff[]>([]);
  const [payItems, setPayItems] = useState<PayItem[]>([]);
  const [payments, setPayments] = useState<SalaryPayment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const by = currentUser?.name ?? "Staff";

  /**
   * When the server refuses a change, the screen must not keep showing it as if it was saved:
   * put every list back to the last server copy and ask the server again.
   */
  const serverQueries = [empQuery, payItemsQuery, payrollQuery, expensesQuery];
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

  const [resyncTick, setResyncTick] = useState(0);
  useEffect(() => {
    if (!empQuery.data?.items) return;
    setStoredStaff(
      empQuery.data.items.map((e) => ({
        id: e.id,
        name: e.name,
        role: e.designation,
        kind: (e.staffKind ?? (e.riderId ? "RIDER" : "OFFICE")) as StaffKind,
        phone: e.phone ?? "",
        salary: e.basicSalary,
        joinedOn: e.joiningDate,
        active: e.status === "ACTIVE",
        riderId: e.riderId ?? undefined,
      }))
    );
  }, [empQuery.data, resyncTick]);

  useEffect(() => {
    if (!payItemsQuery.data) return;
    setPayItems(
      payItemsQuery.data.map((i) => ({
        id: i.id,
        staffId: i.staffId ?? i.employeeId,
        month: i.month,
        kind: i.kind,
        note: i.note,
        amount: i.amount,
      }))
    );
  }, [payItemsQuery.data, resyncTick]);

  useEffect(() => {
    if (!payrollQuery.data?.items) return;
    setPayments(
      payrollQuery.data.items.map((p) => ({
        id: p.id,
        staffId: p.employeeId,
        month: `${p.salaryYear}-${String(p.salaryMonth).padStart(2, "0")}`,
        amount: p.netPaidAmount,
        paidFrom: (p.paidFrom as PaidFrom) || "Cash till",
        paidOn: String(p.disbursedAt).slice(0, 10),
        by: p.paidByName ?? "Accounts",
      }))
    );
  }, [payrollQuery.data, resyncTick]);

  useEffect(() => {
    if (!expensesQuery.data?.items) return;
    setExpenses(
      expensesQuery.data.items.map((e) => ({
        id: e.id,
        date: e.expenseDate,
        category: (e.categoryName as ExpenseCategory) || "Misc",
        description: e.description,
        amount: e.amount,
        paidFrom: (e.paidFrom as PaidFrom) || (e.accountName?.toLowerCase().includes("bkash") ? "bKash" : e.accountName?.toLowerCase().includes("bank") ? "DBBL bank" : "Cash till"),
        vouchers: e.attachmentUrls ?? [],
        status: e.status === "PENDING" ? "PENDING" : "APPROVED",
        by: e.recordedByName ?? "Staff",
      }))
    );
  }, [expensesQuery.data, resyncTick]);

  const walletIdFor = (paidFrom: PaidFrom) => {
    const ws = walletsQuery.data ?? [];
    if (paidFrom === "bKash") return ws.find((w) => w.accountType === "MFS_BKASH")?.id;
    if (paidFrom === "DBBL bank") return ws.find((w) => w.accountType === "BANK")?.id;
    return ws.find((w) => w.accountType === "CASH")?.id;
  };

  // Every delivery rider is on payroll, even before a salary is set.
  const staff = useMemo(() => {
    const linked = new Set(storedStaff.map((s) => s.riderId).filter(Boolean));
    const auto: Staff[] = riders
      .filter((r) => !linked.has(r.id))
      .map((r) => ({
        id: `st-${r.id}`,
        name: r.name,
        role: r.vehicleType === "VAN" ? "Van driver" : "Rider",
        kind: "RIDER" as const,
        phone: r.phone,
        salary: 0,
        joinedOn: "",
        active: true,
        riderId: r.id,
      }));
    const riderPhone = Object.fromEntries(riders.map((r) => [r.id, r.phone]));
    return [...storedStaff.map((s) => (s.riderId && !s.phone ? { ...s, phone: riderPhone[s.riderId] ?? "" } : s)), ...auto];
  }, [storedStaff, riders]);

  const saveStaff: FinanceCtx["saveStaff"] = (input) => {
    const record: Staff = { ...input, id: input.id ?? uid("st") };
    setStoredStaff((prev) => (prev.some((s) => s.id === record.id) ? prev.map((s) => (s.id === record.id ? record : s)) : [...prev, record]));
    logAudit(input.id ? "STAFF_UPDATED" : "STAFF_ADDED", "PAYROLL", `${record.name} (${record.role}), salary ${formatCurrency(record.salary)}.`);
    if (hasToken) {
      const body = {
        name: record.name,
        designation: record.role,
        staffKind: record.kind,
        riderId: record.riderId && isUuid(record.riderId) ? record.riderId : null,
        phone: record.phone,
        basicSalary: record.salary,
        joiningDate: record.joinedOn || today(),
        status: record.active ? "ACTIVE" : "TERMINATED",
      };
      const req = input.id && isUuid(input.id) ? updateEmployee({ id: input.id, body }) : createEmployee(body);
      void req.unwrap().catch(failed(`Staff "${record.name}"`));
    }
    return record;
  };

  const setStaffActive = (id: string, active: boolean) => {
    const s = staff.find((x) => x.id === id);
    if (!s) return;
    saveStaff({ ...s, active });
  };

  const addPayItem: FinanceCtx["addPayItem"] = (i) => {
    setPayItems((prev) => [...prev, { ...i, id: uid("pi") }]);
    const s = staff.find((x) => x.id === i.staffId);
    logAudit("PAY_ITEM_ADDED", "PAYROLL", `${payItemKind(i.kind).label} ${formatCurrency(i.amount)} for ${s?.name ?? i.staffId}, ${monthLabel(i.month)}.`);
    if (hasToken && isUuid(i.staffId)) {
      void createPayItemMut({ employeeId: i.staffId, month: i.month, kind: i.kind, note: i.note, amount: i.amount })
        .unwrap()
        .catch(failed("Pay item"));
    }
  };
  const removePayItem = (id: string) => {
    setPayItems((prev) => prev.filter((i) => i.id !== id));
    if (hasToken && isUuid(id)) {
      void deletePayItemMut(id).unwrap().catch(failed("Removing the pay item"));
    }
  };

  const summaryFor = useCallback(
    (staffId: string, month: string): PaySummary => {
      const s = staff.find((x) => x.id === staffId);
      const items = payItems.filter((i) => i.staffId === staffId && i.month === month);
      const additions = items.filter((i) => payItemKind(i.kind).adds).reduce((t, i) => t + i.amount, 0);
      const deductions = items.filter((i) => !payItemKind(i.kind).adds).reduce((t, i) => t + i.amount, 0);
      const salary = s?.salary ?? 0;
      const net = Math.max(0, salary + additions - deductions);
      const monthPayments = payments
        .filter((p) => p.staffId === staffId && p.month === month)
        .sort((a, b) => b.paidOn.localeCompare(a.paidOn));
      const paidTotal = Math.round(monthPayments.reduce((t, p) => t + p.amount, 0) * 100) / 100;
      const remaining = Math.max(0, Math.round((net - paidTotal) * 100) / 100);
      const status: PaySummary["status"] =
        net > 0 && remaining <= 0.01 ? "PAID" : paidTotal > 0 ? "PARTIAL" : "UNPAID";
      return {
        salary,
        additions,
        deductions,
        net,
        paidTotal,
        remaining,
        status,
        items,
        payments: monthPayments,
        payment: monthPayments[0],
      };
    },
    [staff, payItems, payments]
  );

  const paySalary: FinanceCtx["paySalary"] = (staffId, month, paidFrom, amount) => {
    const s = staff.find((x) => x.id === staffId);
    const sum = summaryFor(staffId, month);
    const payAmount = amount !== undefined ? Math.round(amount * 100) / 100 : sum.remaining;
    if (!s || sum.remaining <= 0 || payAmount <= 0 || payAmount > sum.remaining + 0.01) return null;
    const isPartial = payAmount < sum.remaining - 0.01;
    const p: SalaryPayment = { id: uid("sp"), staffId, month, amount: payAmount, paidFrom, paidOn: today(), by };
    setPayments((prev) => [p, ...prev]);
    logAudit(
      isPartial ? "SALARY_PARTIAL_PAID" : "SALARY_PAID",
      "PAYROLL",
      `${s.name}: ${formatCurrency(p.amount)} (${isPartial ? "partial" : "full"}) for ${monthLabel(month)} from ${paidFrom}.`
    );
    notify(isPartial ? `Partial salary (${formatCurrency(payAmount)}) paid to ${s.name}.` : `Salary paid to ${s.name}.`);
    const accId = walletIdFor(paidFrom);
    if (hasToken && isUuid(staffId)) {
      const [y, m] = month.split("-").map(Number);
      void disburseSalary({
        employeeId: staffId,
        financialAccountId: accId ?? null,
        salaryYear: y,
        salaryMonth: m,
        bonusAmount: sum.additions,
        deductionAmount: sum.deductions,
        amount: payAmount,
        paidFrom,
      })
        .unwrap()
        .catch(failed("Salary payment"));
    }
    return p;
  };
  const undoPayment = (id: string) => {
    setPayments((prev) => prev.filter((p) => p.id !== id));
    notify("Payment undone.", "warning");
    if (hasToken && isUuid(id)) {
      void undoSalary(id).unwrap().catch(failed("Undo salary payment"));
    }
  };

  const addExpense: FinanceCtx["addExpense"] = (e) => {
    const needsApproval = e.amount > 5000 && !can("accounts", "approve");
    const record: Expense = { ...e, id: uid("ex"), status: needsApproval ? "PENDING" : "APPROVED", by };
    setExpenses((prev) => [record, ...prev]);
    logAudit("EXPENSE_ADDED", "ACCOUNTS", `${e.category}: ${e.description} ${formatCurrency(e.amount)}, ${e.vouchers.length} voucher(s).`);
    notify(needsApproval ? "Expense saved and sent for approval." : "Expense saved.");
    if (hasToken) {
      void createExpenseMut({
        categoryName: e.category,
        financialAccountId: walletIdFor(e.paidFrom) ?? null,
        paidFrom: e.paidFrom,
        amount: e.amount,
        expenseDate: e.date,
        description: e.description,
        attachmentUrls: e.vouchers,
      })
        .unwrap()
        .catch(failed("Expense"));
    }
    return record;
  };
  const approveExpense = (id: string) => {
    setExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, status: "APPROVED" } : e)));
    logAudit("EXPENSE_APPROVED", "ACCOUNTS", `Expense ${id} approved.`);
    notify("Expense approved.");
    if (hasToken && isUuid(id)) {
      void approveExpenseMut(id).unwrap().catch(failed("Expense approval"));
    }
  };
  const addVouchers = (expenseId: string, vouchers: Voucher[]) => {
    setExpenses((prev) => prev.map((e) => (e.id === expenseId ? { ...e, vouchers: [...e.vouchers, ...vouchers] } : e)));
    if (hasToken && isUuid(expenseId)) {
      void addVouchersMut({ id: expenseId, vouchers }).unwrap().catch(failed("Vouchers"));
    }
  };
  const removeVoucher = (expenseId: string, voucherId: string) => {
    setExpenses((prev) => prev.map((e) => (e.id === expenseId ? { ...e, vouchers: e.vouchers.filter((v) => v.id !== voucherId) } : e)));
    if (hasToken && isUuid(expenseId)) {
      void removeVoucherMut({ id: expenseId, voucherId }).unwrap().catch(failed("Removing the voucher"));
    }
  };

  return (
    <Ctx.Provider
      value={{
        staff,
        saveStaff,
        setStaffActive,
        payItems,
        addPayItem,
        removePayItem,
        payments,
        paySalary,
        undoPayment,
        summaryFor,
        expenses,
        addExpense,
        approveExpense,
        addVouchers,
        removeVoucher,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useFinance() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useFinance must be used inside FinanceProvider");
  return ctx;
}

/** Upload picked image files (stored on Cloudinary) and return them as vouchers. */
export async function readImages(files: FileList | File[]): Promise<Voucher[]> {
  const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
  const uploaded = await uploadFiles("vouchers", list);
  return uploaded.map((u) => ({ id: uid("vc"), name: u.originalName, url: u.fileUrl }));
}
