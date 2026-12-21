"use client";

import React, { useState } from "react";
import { Save, UserPlus } from "lucide-react";
import { Customer, CustomerType, VerificationStatus } from "@/lib/types";
import { formatCurrency } from "@/lib/utils";
import { useAppStore } from "@/lib/store/AppStore";
import { btn, Field, inputClass, Modal } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { CUSTOMER_TYPE_LABEL } from "./account";

const DIVISIONS = ["Dhaka", "Chattogram", "Rajshahi", "Khulna", "Barishal", "Sylhet", "Rangpur", "Mymensingh"];
const STATUS_LABEL: Partial<Record<VerificationStatus, string>> = {
  APPROVED: "Active (approved)",
  PENDING: "Waiting for approval",
  UNDER_REVIEW: "Under review",
  SUSPENDED: "Suspended (no new credit)",
  REJECTED: "Rejected",
};

/** Accepts 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX and returns +8801XXXXXXXXX. */
function normalisePhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const local = d.startsWith("880") ? d.slice(2) : d;
  return /^01[3-9]\d{8}$/.test(local) ? `+88${local}` : null;
}

export function CustomerFormModal({
  customer,
  defaults,
  onClose,
  onSaved,
}: {
  customer?: Customer;
  /** Prefill for a new customer, e.g. from what was typed in a search box. */
  defaults?: { businessName?: string; phone?: string };
  onClose: () => void;
  /** Called with the saved customer (the server copy, with its real id, when online). */
  onSaved?: (c: Customer) => void;
}) {
  const { customers, saveCustomer, currentUser } = useAppStore();
  const editing = Boolean(customer);
  const [f, setF] = useState({
    businessName: customer?.businessName ?? defaults?.businessName ?? "",
    ownerName: customer?.ownerName ?? "",
    customerType: (customer?.customerType ?? "PHARMACY") as CustomerType,
    phone: customer?.phone ?? defaults?.phone ?? "",
    whatsappNumber: customer?.whatsappNumber ?? "",
    email: customer?.email ?? "",
    fullAddress: customer?.address.fullAddress ?? "",
    upazilaArea: customer?.address.upazilaArea ?? "",
    district: customer?.address.district ?? "Dhaka",
    division: customer?.address.division ?? "Dhaka",
    landmark: customer?.address.landmark ?? "",
    creditLimit: customer?.creditLimit ?? 50000,
    openingDue: 0,
    status: (customer?.verificationStatus ?? "APPROVED") as VerificationStatus,
  });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));

  const phone = normalisePhone(f.phone);
  const wa = f.whatsappNumber.trim() ? normalisePhone(f.whatsappNumber) : "";
  const duplicate = phone && customers.some((c) => c.id !== customer?.id && c.phone.replace(/\D/g, "").endsWith(phone.slice(-11)));
  const errors = {
    businessName: !f.businessName.trim() ? "Enter the shop or business name." : undefined,
    ownerName: !f.ownerName.trim() ? "Enter the owner's name." : undefined,
    phone: !phone ? "Enter a valid mobile number, e.g. 01711002233." : duplicate ? "Another customer already uses this number." : undefined,
    whatsappNumber: wa === null ? "Enter a valid mobile number or leave it empty." : undefined,
    email: f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim()) ? "Enter a valid email or leave it empty." : undefined,
    fullAddress: !f.fullAddress.trim() ? "Enter the delivery address." : undefined,
    creditLimit: f.creditLimit < 0 ? "Cannot be negative." : undefined,
    openingDue: f.openingDue < 0 ? "Cannot be negative." : undefined,
  };
  const valid = Object.values(errors).every((e) => !e);
  const err = (k: keyof typeof errors) => (tried ? errors[k] : undefined);

  const submit = async () => {
    setTried(true);
    if (!valid || !phone || saving) return;
    const now = new Date().toISOString();
    const base: Customer = customer ?? {
      id: `cust-${Date.now()}`,
      businessName: "",
      ownerName: "",
      customerType: "PHARMACY",
      phone: "",
      verificationStatus: "APPROVED",
      creditLimit: 0,
      currentDue: 0,
      documents: [],
      address: { fullAddress: "", division: "", district: "", upazilaArea: "" },
      totalOrdersCount: 0,
      totalOrderValue: 0,
      createdAt: now,
    };
    const next: Customer = {
      ...base,
      businessName: f.businessName.trim(),
      ownerName: f.ownerName.trim(),
      customerType: f.customerType,
      phone,
      whatsappNumber: wa || phone,
      email: f.email.trim() || undefined,
      creditLimit: Math.round(f.creditLimit),
      currentDue: editing ? base.currentDue : Math.round(f.openingDue * 100) / 100,
      verificationStatus: f.status,
      approvedBy: f.status === "APPROVED" ? base.approvedBy ?? currentUser?.name : base.approvedBy,
      approvedAt: f.status === "APPROVED" ? base.approvedAt ?? now : base.approvedAt,
      address: {
        ...base.address,
        fullAddress: f.fullAddress.trim(),
        upazilaArea: f.upazilaArea.trim(),
        district: f.district.trim(),
        division: f.division,
        landmark: f.landmark.trim() || undefined,
      },
    };
    setSaving(true);
    const saved = await saveCustomer(next);
    setSaving(false);
    // Not saved: keep the form open so nothing typed is lost (the reason is already shown).
    if (!saved) return;
    onSaved?.(saved);
    onClose();
  };

  return (
    <Modal
      size="lg"
      title={editing ? "Edit customer" : "Add new customer"}
      subtitle={editing ? customer!.businessName : "Shop, clinic or hospital that buys from you"}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button onClick={submit} disabled={(tried && !valid) || saving} className={btn.primary}>
            {editing ? <Save className="size-4" aria-hidden /> : <UserPlus className="size-4" aria-hidden />}
            {saving ? "Saving…" : editing ? "Save changes" : "Add customer"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <section className="space-y-3 rounded-xl border border-sky-100 bg-sky-50/50 p-4">
          <h3 className="text-sm font-semibold text-sky-800">Business</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Shop / business name" error={err("businessName")} className="sm:col-span-2">
              {(id) => <input id={id} value={f.businessName} onChange={(e) => set("businessName", e.target.value)} className={inputClass} placeholder="e.g. Rahman Pharmacy" autoFocus />}
            </Field>
            <Field label="Owner name" error={err("ownerName")}>
              {(id) => <input id={id} value={f.ownerName} onChange={(e) => set("ownerName", e.target.value)} className={inputClass} placeholder="e.g. Abdur Rahman" />}
            </Field>
            <Field label="Business type">
              {(id) => (
                <FormSelect
                  id={id}
                  value={f.customerType}
                  onValueChange={(v) => set("customerType", v as CustomerType)}
                  options={Object.entries(CUSTOMER_TYPE_LABEL).map(([value, label]) => ({ value, label }))}
                />
              )}
            </Field>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-violet-100 bg-violet-50/50 p-4">
          <h3 className="text-sm font-semibold text-violet-800">Contact</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mobile number" error={err("phone")}>
              {(id) => <input id={id} value={f.phone} onChange={(e) => set("phone", e.target.value)} className={inputClass} inputMode="tel" placeholder="01711002233" />}
            </Field>
            <Field label="WhatsApp (optional)" hint="Leave empty to use the mobile number." error={err("whatsappNumber")}>
              {(id) => <input id={id} value={f.whatsappNumber} onChange={(e) => set("whatsappNumber", e.target.value)} className={inputClass} inputMode="tel" placeholder="Same as mobile" />}
            </Field>
            <Field label="Email (optional)" error={err("email")} className="sm:col-span-2">
              {(id) => <input id={id} type="email" value={f.email} onChange={(e) => set("email", e.target.value)} className={inputClass} placeholder="shop@example.com" />}
            </Field>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-amber-100 bg-amber-50/50 p-4">
          <h3 className="text-sm font-semibold text-amber-800">Address</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Full address" error={err("fullAddress")} className="sm:col-span-2">
              {(id) => <textarea id={id} rows={2} value={f.fullAddress} onChange={(e) => set("fullAddress", e.target.value)} className={inputClass} placeholder="House, road, area, city" />}
            </Field>
            <Field label="Area / thana">
              {(id) => <input id={id} value={f.upazilaArea} onChange={(e) => set("upazilaArea", e.target.value)} className={inputClass} placeholder="e.g. Mohammadpur" />}
            </Field>
            <Field label="District">
              {(id) => <input id={id} value={f.district} onChange={(e) => set("district", e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Division">
              {(id) => <FormSelect id={id} value={f.division} onValueChange={(v) => set("division", v)} options={DIVISIONS} />}
            </Field>
            <Field label="Landmark (optional)">
              {(id) => <input id={id} value={f.landmark} onChange={(e) => set("landmark", e.target.value)} className={inputClass} placeholder="e.g. Next to the mosque" />}
            </Field>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
          <h3 className="text-sm font-semibold text-emerald-800">Credit (due) settings</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Credit limit (৳)" hint="Most they can owe at one time. 0 = cash only." error={err("creditLimit")}>
              {(id) => (
                <input id={id} type="number" min={0} step={1000} value={f.creditLimit} onChange={(e) => set("creditLimit", Number(e.target.value) || 0)} className={inputClass} />
              )}
            </Field>
            {editing ? (
              <div>
                <p className="mb-1.5 text-sm font-medium text-apptext-primary">Previous balance</p>
                <p className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums">{formatCurrency(customer!.currentDue)}</p>
                <p className="mt-1 text-xs text-apptext-secondary">Goes down when you collect a payment.</p>
              </div>
            ) : (
              <Field label="Previous due (optional)" hint="Money they already owed before using this system." error={err("openingDue")}>
                {(id) => (
                  <input id={id} type="number" min={0} value={f.openingDue || ""} onChange={(e) => set("openingDue", Number(e.target.value) || 0)} className={inputClass} placeholder="0" />
                )}
              </Field>
            )}
            <Field label="Account status" className="sm:col-span-2">
              {(id) => (
                <FormSelect
                  id={id}
                  value={f.status}
                  onValueChange={(v) => set("status", v as VerificationStatus)}
                  options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label: label! }))}
                />
              )}
            </Field>
          </div>
        </section>
      </div>
    </Modal>
  );
}
