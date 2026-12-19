"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Building2, Plus, Truck, Wallet } from "lucide-react";
import type { Supplier } from "@/lib/types";
import { PURCHASE_TODAY, supplierSummary } from "@/lib/purchases";
import { formatDay } from "@/lib/inventory";
import { cn, formatCurrency } from "@/lib/utils";
import { Card, EmptyState, Field, FilterPills, Modal, PageHeader, SearchInput, StatCard, btn, inputClass } from "@/components/ui";
import { Pagination, usePagination } from "@/components/ui/pagination";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { usePurchases } from "@/components/purchases/PurchaseProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { RecordPaymentModal } from "@/components/purchases/shared";

type Filter = "ALL" | "DUE" | "OVERDUE" | "OPEN";

export default function SuppliersPage() {
  const router = useRouter();
  const { suppliers, notify } = useInventory();
  const { purchaseOrders, payments } = usePurchases();
  const { can } = useAppStore();

  const [filter, setFilter] = useState<Filter>("ALL");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [payFor, setPayFor] = useState<string | null>(null);

  const rows = useMemo(
    () => suppliers.map((s) => ({ s, sum: supplierSummary(s, purchaseOrders, payments) })),
    [suppliers, purchaseOrders, payments]
  );

  const kpi = useMemo(() => {
    const month = PURCHASE_TODAY.slice(0, 7);
    return {
      payable: rows.reduce((t, r) => t + Math.max(0, r.sum.balance), 0),
      overdue: rows.reduce((t, r) => t + r.sum.overdue, 0),
      overdueSuppliers: rows.filter((r) => r.sum.overdue > 0).length,
      onOrder: rows.reduce((t, r) => t + r.sum.onOrder, 0),
      paidThisMonth: payments.filter((p) => p.date.startsWith(month)).reduce((t, p) => t + p.amount, 0),
    };
  }, [rows, payments]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter(({ s, sum }) => {
        if (filter === "DUE" && sum.balance <= 0) return false;
        if (filter === "OVERDUE" && sum.overdue <= 0) return false;
        if (filter === "OPEN" && sum.openOrders === 0) return false;
        if (!q) return true;
        return [s.name, s.companyName, s.contactPerson, s.phone].some((f) => f.toLowerCase().includes(q));
      })
      .sort((a, b) => b.sum.overdue - a.sum.overdue || b.sum.balance - a.sum.balance);
  }, [rows, filter, query]);

  const pager = usePagination(visible, { itemLabel: "suppliers", resetKey: [filter, query] });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Suppliers & payables"
        description="What you owe each supplier, which orders it is for, and what is overdue."
        actions={
          <>
            {(can("suppliers", "create") || can("suppliers", "edit")) && (
              <button className={btn.secondary} onClick={() => setPayFor("")}>
                <Wallet className="size-4" aria-hidden />
                Record payment
              </button>
            )}
            {can("suppliers", "create") && (
              <button className={btn.primary} onClick={() => setAdding(true)}>
                <Plus className="size-4" aria-hidden />
                Add supplier
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label="Total payable"
          value={formatCurrency(kpi.payable)}
          hint="Owed to all suppliers"
          icon={Wallet}
          tone={kpi.payable ? "amber" : "slate"}
          active={filter === "DUE"}
          onClick={() => setFilter(filter === "DUE" ? "ALL" : "DUE")}
        />
        <StatCard
          label="Overdue"
          value={formatCurrency(kpi.overdue)}
          hint={`${kpi.overdueSuppliers} ${kpi.overdueSuppliers === 1 ? "supplier" : "suppliers"} past payment terms`}
          icon={AlertTriangle}
          tone={kpi.overdue ? "rose" : "slate"}
          active={filter === "OVERDUE"}
          onClick={() => setFilter(filter === "OVERDUE" ? "ALL" : "OVERDUE")}
        />
        <StatCard
          label="On order"
          value={formatCurrency(kpi.onOrder)}
          hint="Ordered, not delivered yet"
          icon={Truck}
          tone="blue"
          active={filter === "OPEN"}
          onClick={() => setFilter(filter === "OPEN" ? "ALL" : "OPEN")}
        />
        <StatCard label="Paid this month" value={formatCurrency(kpi.paidThisMonth)} icon={Building2} tone="slate" />
      </div>

      <Card className="overflow-hidden">
        <div className="space-y-3 border-b border-slate-200 p-3 sm:p-4">
          <FilterPills
            label="Filter suppliers"
            value={filter}
            onChange={setFilter}
            options={[
              { id: "ALL", label: "All", count: rows.length },
              { id: "DUE", label: "Has balance", count: rows.filter((r) => r.sum.balance > 0).length },
              { id: "OVERDUE", label: "Overdue", count: rows.filter((r) => r.sum.overdue > 0).length },
              { id: "OPEN", label: "Open orders", count: rows.filter((r) => r.sum.openOrders > 0).length },
            ]}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Search supplier, company, contact or phone" />
        </div>

        {visible.length === 0 ? (
          <EmptyState icon={Building2} title="No suppliers match" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                <tr>
                  <th className="px-4 py-2.5">Supplier</th>
                  <th className="px-3 py-2.5">Orders</th>
                  <th className="px-3 py-2.5 text-right">On order</th>
                  <th className="px-3 py-2.5 text-right">Billed</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Balance due</th>
                  <th className="px-4 py-2.5 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pager.items.map(({ s, sum }) => (
                  <tr key={s.id} onClick={() => router.push(`/suppliers/${s.id}`)} className="cursor-pointer align-top transition hover:bg-surface/70">
                    <td className="px-4 py-3">
                      <Link href={`/suppliers/${s.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-brand-primary hover:underline">
                        {s.name}
                      </Link>
                      <p className="text-xs text-apptext-secondary">
                        {s.contactPerson.split(" (")[0]} · <span className="font-mono">{s.phone}</span>
                      </p>
                    </td>
                    <td className="px-3 py-3 text-xs text-apptext-secondary">
                      <p>
                        <span className="font-medium text-apptext-primary">{sum.openOrders}</span> open · {sum.orders} total
                      </p>
                      {sum.lastOrderDate && <p>Last {formatDay(sum.lastOrderDate)}</p>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-apptext-secondary">{sum.onOrder > 0 ? formatCurrency(sum.onOrder) : "—"}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {formatCurrency(sum.billed)}
                      {sum.opening > 0 && <p className="text-xs text-apptext-secondary">+ {formatCurrency(sum.opening)} previous</p>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-emerald-700">{formatCurrency(sum.paid)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <p className={cn("font-bold", sum.balance > 0 ? "text-rose-700" : sum.balance < 0 ? "text-violet-700" : "text-emerald-700")}>
                        {sum.balance < 0 ? `Advance ${formatCurrency(-sum.balance)}` : formatCurrency(sum.balance)}
                      </p>
                      {sum.overdue > 0 && <p className="text-xs font-medium text-rose-700">{formatCurrency(sum.overdue)} overdue</p>}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1.5">
                        {can("purchases", "create") && (
                          <Link href={`/purchases/new?supplier=${s.id}`} className={btn.small}>
                            <Plus className="size-3.5" aria-hidden />
                            PO
                          </Link>
                        )}
                        {(can("suppliers", "create") || can("suppliers", "edit")) && sum.balance > 0 && (
                          <button className={btn.small} onClick={() => setPayFor(s.id)}>
                            <Wallet className="size-3.5" aria-hidden />
                            Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination {...pager.props} />
      </Card>

      {payFor !== null && <RecordPaymentModal supplierId={payFor || undefined} onClose={() => setPayFor(null)} />}
      {adding && (
        <AddSupplierModal
          onClose={() => setAdding(false)}
          onSaved={(s) => {
            notify(`${s.name} added.`);
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

function AddSupplierModal({ onClose, onSaved }: { onClose: () => void; onSaved: (s: Supplier) => void }) {
  const { suppliers, addSupplier } = useInventory();
  const { logAudit } = useAppStore();
  const [f, setF] = useState({ companyName: "", name: "", contactPerson: "", phone: "", email: "", address: "", creditDays: 30, opening: 0 });
  const [touched, setTouched] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));

  const errors = {
    companyName: !f.companyName.trim() ? "Enter the company name" : suppliers.some((s) => s.companyName.toLowerCase() === f.companyName.trim().toLowerCase()) ? "This supplier already exists" : "",
    phone: !/^\+?[0-9 -]{10,15}$/.test(f.phone.trim()) ? "Enter a valid phone number" : "",
  };
  const valid = Object.values(errors).every((e) => !e);

  const save = () => {
    setTouched(true);
    if (!valid) return;
    const n = suppliers.length + 1;
    const s: Supplier = {
      id: `sup-${String(n).padStart(2, "0")}-${f.phone.trim().slice(-4)}`,
      companyName: f.companyName.trim(),
      name: f.name.trim() || `${f.companyName.trim()} Depot`,
      contactPerson: f.contactPerson.trim(),
      phone: f.phone.trim(),
      email: f.email.trim() || undefined,
      address: f.address.trim(),
      currentPayable: f.opening,
      totalPurchased: 0,
      creditDays: f.creditDays,
    };
    addSupplier(s);
    logAudit("Supplier added", "Suppliers", s.name);
    onSaved(s);
  };

  return (
    <Modal
      title="Add supplier"
      subtitle="A pharmaceutical company depot or distributor you buy from."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} onClick={save} disabled={touched && !valid}>
            Save supplier
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" error={touched ? errors.companyName : undefined}>
          {(id) => <input id={id} value={f.companyName} onChange={(e) => set({ companyName: e.target.value })} className={inputClass} placeholder="e.g. ACI Pharmaceuticals Ltd." />}
        </Field>
        <Field label="Depot / display name" hint="Optional">
          {(id) => <input id={id} value={f.name} onChange={(e) => set({ name: e.target.value })} className={inputClass} placeholder="e.g. ACI Tejgaon Depot" />}
        </Field>
        <Field label="Contact person">
          {(id) => <input id={id} value={f.contactPerson} onChange={(e) => set({ contactPerson: e.target.value })} className={inputClass} placeholder="e.g. Mizanur Rahman (ASM)" />}
        </Field>
        <Field label="Phone" error={touched ? errors.phone : undefined}>
          {(id) => <input id={id} value={f.phone} onChange={(e) => set({ phone: e.target.value })} className={cn(inputClass, "font-mono")} placeholder="+8801711223344" />}
        </Field>
        <Field label="Email" hint="Optional">
          {(id) => <input id={id} type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Address">
          {(id) => <input id={id} value={f.address} onChange={(e) => set({ address: e.target.value })} className={inputClass} placeholder="Tejgaon Industrial Area, Dhaka" />}
        </Field>
        <Field label="Payment terms (days)" hint="Default for new purchase orders">
          {(id) => <input id={id} type="number" min={0} value={f.creditDays} onChange={(e) => set({ creditDays: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={cn(inputClass, "tabular-nums")} />}
        </Field>
        <Field label="Previous balance (৳)" hint="What you already owe them, if anything">
          {(id) => <input id={id} type="number" min={0} value={f.opening || ""} placeholder="0" onChange={(e) => set({ opening: Math.max(0, Number(e.target.value) || 0) })} className={cn(inputClass, "tabular-nums")} />}
        </Field>
      </div>
    </Modal>
  );
}
