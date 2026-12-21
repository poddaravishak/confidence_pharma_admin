"use client";

import React, { useMemo, useRef, useState } from "react";
import { AlertCircle, ImagePlus, Images, Plus, Receipt, Trash2, Wallet, X } from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { formatDay } from "@/lib/inventory";
import { useAppStore } from "@/lib/store/AppStore";
import { Badge, btn, Card, CardHeader, EmptyState, Field, FilterPills, inputClass, Modal, PageHeader, SearchInput, StatCard } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { EXPENSE_CATEGORIES, Expense, ExpenseCategory, PAID_FROM, PaidFrom, Voucher, readImages, useFinance } from "@/components/finance/FinanceProvider";

const MAX_VOUCHERS = 10;

export default function ExpensesPage() {
  const { can } = useAppStore();
  const { expenses, approveExpense } = useFinance();
  const [filter, setFilter] = useState<"ALL" | ExpenseCategory>("ALL");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const byCat = useMemo(
    () =>
      EXPENSE_CATEGORIES.map((c) => ({ c, v: expenses.filter((e) => e.category === c).reduce((s, e) => s + e.amount, 0) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v),
    [expenses]
  );
  const noVoucher = expenses.filter((e) => e.vouchers.length === 0).length;
  const list = expenses
    .filter((e) => filter === "ALL" || e.category === filter)
    .filter((e) => !query.trim() || `${e.description} ${e.category} ${e.by}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));
  const pager = usePagination(list, { itemLabel: "expenses", resetKey: [filter, query] });
  const viewed = expenses.find((e) => e.id === viewing) ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expenses"
        description="Day-to-day spending with voucher photos. Salaries are on the Payroll page."
        actions={
          can("accounts", "create") && (
            <button onClick={() => setAdding(true)} className={btn.primary}>
              <Plus className="size-4" aria-hidden /> Add expense
            </button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total expenses" value={formatCurrency(total)} hint={`${expenses.length} entries`} icon={Receipt} tone="rose" />
        <StatCard label="Awaiting approval" value={expenses.filter((e) => e.status === "PENDING").length} hint="Over ৳5,000 needs approval" icon={Wallet} tone="amber" />
        <StatCard label="Missing voucher" value={noVoucher} hint="Add a photo of the receipt" icon={AlertCircle} tone="violet" />
        <StatCard label="Largest category" value={byCat[0]?.c ?? "—"} hint={byCat[0] ? formatCurrency(byCat[0].v) : ""} icon={Receipt} tone="slate" />
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <Card>
          <div className="space-y-3 border-b border-slate-100 p-4">
            <SearchInput value={query} onChange={setQuery} placeholder="Search expenses" className="sm:max-w-xs" />
            <FilterPills value={filter} onChange={setFilter} label="Category" options={[{ id: "ALL", label: "All" }, ...EXPENSE_CATEGORIES.map((c) => ({ id: c, label: c }))]} />
          </div>
          {list.length === 0 ? (
            <EmptyState icon={Receipt} title="No expenses found" description="Try another category or search." />
          ) : (
            <ul className="space-y-2 bg-slate-50/60 p-3 sm:p-4">
              {pager.items.map((e) => (
                <li key={e.id} className={cn("rounded-xl border p-3 shadow-sm sm:p-4", e.status === "PENDING" ? "border-amber-100 bg-amber-50/70" : "border-rose-100/70 bg-rose-50/40")}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-apptext-primary">{e.description}</p>
                      <p className="mt-0.5 text-xs text-apptext-secondary">
                        {formatDay(e.date)} · {e.category} · {e.paidFrom} · {e.by}
                      </p>
                    </div>
                    <VoucherThumbs vouchers={e.vouchers} onOpen={() => setViewing(e.id)} />
                    <div className="flex items-center justify-between gap-3 sm:w-48 sm:justify-end">
                      <span className="text-base font-bold tabular-nums text-apptext-primary">{formatCurrency(e.amount)}</span>
                      {e.status === "APPROVED" ? (
                        <Badge className="border-emerald-200 bg-white text-emerald-700">Approved</Badge>
                      ) : can("accounts", "approve") ? (
                        <button onClick={() => approveExpense(e.id)} className={btn.small}>
                          Approve
                        </button>
                      ) : (
                        <Badge className="border-amber-200 bg-white text-amber-800">Pending</Badge>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Pagination {...pager.props} />
        </Card>
        <Card className="bg-rose-50/30">
          <CardHeader title="By category" />
          <ul className="space-y-3 p-4">
            {byCat.map(({ c, v }) => (
              <li key={c}>
                <div className="flex justify-between text-sm">
                  <span className="text-apptext-primary">{c}</span>
                  <span className="tabular-nums text-apptext-secondary">{formatCurrency(v)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white">
                  <div className="h-full rounded-full bg-brand-primary" style={{ width: `${(v / total) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {adding && <AddExpenseModal onClose={() => setAdding(false)} />}
      {viewed && <VoucherModal expense={viewed} onClose={() => setViewing(null)} />}
    </div>
  );
}

function VoucherThumbs({ vouchers, onOpen }: { vouchers: Voucher[]; onOpen: () => void }) {
  if (vouchers.length === 0) {
    return (
      <button onClick={onOpen} className={cn(btn.small, "border-dashed text-apptext-secondary")}>
        <ImagePlus className="size-3.5" aria-hidden /> Add voucher
      </button>
    );
  }
  return (
    <button onClick={onOpen} className="flex items-center gap-1.5 rounded-lg bg-white/80 p-1 pr-2 text-xs font-medium text-apptext-secondary hover:bg-white" aria-label={`View ${vouchers.length} voucher(s)`}>
      <span className="flex -space-x-2">
        {vouchers.slice(0, 3).map((v) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={v.id} src={v.url} alt="" className="size-8 rounded-md border-2 border-white object-cover" />
        ))}
      </span>
      <Images className="size-3.5" aria-hidden /> {vouchers.length}
    </button>
  );
}

/* --------------------------- Upload zone --------------------------- */

function VoucherPicker({ vouchers, onAdd, onRemove }: { vouchers: Voucher[]; onAdd: (v: Voucher[]) => void; onRemove: (id: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const room = MAX_VOUCHERS - vouchers.length;

  const take = async (files: FileList | null) => {
    if (!files || room <= 0 || uploading) return;
    setUploadError(null);
    setUploading(true);
    try {
      const read = await readImages(Array.from(files).slice(0, room));
      if (read.length) onAdd(read);
    } catch (e) {
      setUploadError(`Upload failed: ${e instanceof Error ? e.message : "please try again"}`);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={room <= 0 || uploading}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          take(e.dataTransfer.files);
        }}
        className={cn(
          "flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition disabled:cursor-not-allowed disabled:opacity-50",
          dragging ? "border-brand-primary bg-brand-light/40" : "border-slate-200 bg-slate-50 hover:border-brand-primary/50 hover:bg-brand-light/20"
        )}
      >
        <ImagePlus className="size-6 text-brand-primary" aria-hidden />
        <span className="text-sm font-medium text-apptext-primary">{uploading ? "Uploading..." : "Upload voucher photos"}</span>
        <span className="text-xs text-apptext-secondary">Pick several at once or drop them here · up to {MAX_VOUCHERS} images</span>
      </button>
      {uploadError && (
        <p role="alert" className="text-xs text-rose-600">
          {uploadError}
        </p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
      {vouchers.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {vouchers.map((v) => (
            <li key={v.id} className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={v.url} alt={v.name} className="aspect-square w-full object-cover" />
              <button
                type="button"
                onClick={() => onRemove(v.id)}
                className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-600 shadow hover:bg-rose-50 hover:text-rose-600"
                aria-label={`Remove ${v.name}`}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------------------- Add expense --------------------------- */

function AddExpenseModal({ onClose }: { onClose: () => void }) {
  const { addExpense } = useFinance();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>("Fuel & vehicle");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState(0);
  const [paidFrom, setPaidFrom] = useState<PaidFrom>("Cash till");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const valid = description.trim().length >= 3 && amount > 0;

  return (
    <Modal
      title="Add expense"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button
            disabled={!valid}
            onClick={() => {
              addExpense({ date, category, description: description.trim(), amount, paidFrom, vouchers });
              onClose();
            }}
            className={btn.primary}
          >
            Save expense
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="What was it for?" className="sm:col-span-2">
            {(id) => <input id={id} autoFocus value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} placeholder="e.g. Fuel for delivery bikes" />}
          </Field>
          <Field label="Amount (৳)">{(id) => <input id={id} type="number" min={0} value={amount || ""} onChange={(e) => setAmount(Number(e.target.value) || 0)} className={cn(inputClass, "tabular-nums")} />}</Field>
          <Field label="Date">{(id) => <input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />}</Field>
          <Field label="Category">
            {(id) => (
              <FormSelect id={id} value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className={inputClass}>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </FormSelect>
            )}
          </Field>
          <Field label="Paid from">
            {(id) => (
              <FormSelect id={id} value={paidFrom} onChange={(e) => setPaidFrom(e.target.value as PaidFrom)} className={inputClass}>
                {PAID_FROM.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </FormSelect>
            )}
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-apptext-primary">Vouchers</p>
          <VoucherPicker
            vouchers={vouchers}
            onAdd={(v) => setVouchers((prev) => [...prev, ...v].slice(0, MAX_VOUCHERS))}
            onRemove={(id) => setVouchers((prev) => prev.filter((v) => v.id !== id))}
          />
        </div>
      </div>
    </Modal>
  );
}

/* --------------------------- View vouchers -------------------------- */

function VoucherModal({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const { can } = useAppStore();
  const { addVouchers, removeVoucher } = useFinance();
  const [bigId, setBigId] = useState<string | null>(null);
  const canEdit = can("accounts", "create");
  const shown = expense.vouchers.find((v) => v.id === bigId) ?? expense.vouchers[0] ?? null;
  const room = MAX_VOUCHERS - expense.vouchers.length;

  return (
    <Modal title="Vouchers" subtitle={`${expense.description} · ${formatCurrency(expense.amount)}`} onClose={onClose} size="lg">
      <div className="space-y-4">
        {shown ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shown.url} alt={shown.name} className="mx-auto max-h-[50vh] w-auto object-contain" />
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 text-xs text-apptext-secondary">
              <span className="truncate">{shown.name}</span>
              <span className="flex gap-2">
                <a href={shown.url} download={shown.name} className={btn.small}>
                  Download
                </a>
                {canEdit && (
                  <button onClick={() => removeVoucher(expense.id, shown.id)} className={cn(btn.small, "text-rose-600")}>
                    <Trash2 className="size-3.5" aria-hidden /> Remove
                  </button>
                )}
              </span>
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-apptext-secondary">No voucher yet.</p>
        )}
        {expense.vouchers.length > 1 && (
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {expense.vouchers.map((v) => (
              <li key={v.id}>
                <button onClick={() => setBigId(v.id)} className={cn("overflow-hidden rounded-lg border-2", shown?.id === v.id ? "border-brand-primary" : "border-transparent")} aria-label={`Show ${v.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={v.url} alt="" className="size-16 object-cover" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {canEdit && room > 0 && <VoucherPicker vouchers={[]} onAdd={(v) => addVouchers(expense.id, v.slice(0, room))} onRemove={() => undefined} />}
      </div>
    </Modal>
  );
}
