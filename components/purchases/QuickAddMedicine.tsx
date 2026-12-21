"use client";

import React, { useState } from "react";
import { Check, PackagePlus, X } from "lucide-react";
import type { InventoryItem } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { Field, btn, inputClass } from "@/components/ui";
import { FormSelect } from "@/components/ui/select";
import { useInventory } from "@/components/inventory/InventoryProvider";

/** Medicine type → the smallest unit it is counted in. */
const TYPES: { type: string; baseUnit: string; packUnit: string; perPack: number }[] = [
  { type: "Tablet", baseUnit: "Tablet", packUnit: "Box", perPack: 100 },
  { type: "Capsule", baseUnit: "Capsule", packUnit: "Box", perPack: 50 },
  { type: "Syrup", baseUnit: "Bottle", packUnit: "Carton", perPack: 12 },
  { type: "Suspension", baseUnit: "Bottle", packUnit: "Carton", perPack: 12 },
  { type: "Injection", baseUnit: "Vial", packUnit: "Box", perPack: 10 },
  { type: "Cream", baseUnit: "Tube", packUnit: "Box", perPack: 10 },
  { type: "Drops", baseUnit: "Bottle", packUnit: "Box", perPack: 10 },
  { type: "Inhaler", baseUnit: "Piece", packUnit: "Box", perPack: 1 },
  { type: "Other", baseUnit: "Piece", packUnit: "Box", perPack: 10 },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Small, friendly form to add a brand-new medicine without leaving the
 * purchase order. Only the fields needed to buy and stock it are asked;
 * the rest can be filled in later from the catalog.
 */
export function QuickAddMedicine({
  supplierId,
  warehouseId: initialWarehouseId,
  initialName,
  onAdded,
  onCancel,
}: {
  supplierId: string;
  warehouseId?: string;
  initialName?: string;
  onAdded: (item: InventoryItem) => void;
  onCancel: () => void;
}) {
  const { items, warehouses, addItem, notify } = useInventory();
  const [name, setName] = useState(initialName ?? "");
  const [generic, setGeneric] = useState("");
  const [strength, setStrength] = useState("");
  const [type, setType] = useState("Tablet");
  const [warehouseId, setWarehouseId] = useState(initialWarehouseId ?? "");
  const preset = TYPES.find((t) => t.type === type) ?? TYPES[0];
  const [perPack, setPerPack] = useState(String(preset.perPack));
  const [packCost, setPackCost] = useState("");
  const [mrp, setMrp] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const per = Math.max(1, Math.floor(Number(perPack) || 0));
  const cost = Number(packCost) || 0;
  const unitMrp = Number(mrp) || 0;
  const fullName = [name.trim(), strength.trim()].filter(Boolean).join(" ");
  const duplicate = items.some((i) => i.name.trim().toLowerCase() === fullName.toLowerCase());

  const errors = {
    name: !name.trim() ? "Enter the medicine name" : duplicate ? "This medicine already exists. Search for it above." : "",
    perPack: !(Number(perPack) >= 1) ? "At least 1" : "",
    cost: !(cost > 0) ? "Enter the buying price" : "",
  };
  const valid = Object.values(errors).every((e) => !e);

  const save = async () => {
    setTouched(true);
    if (!valid || saving) return;
    const id = `itm-${Date.now().toString(36)}`;
    const taken = new Set(items.map((i) => i.sku.toUpperCase()));
    const stem = name.trim().replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "MED";
    let n = 1;
    while (taken.has(`${stem}-${String(n).padStart(3, "0")}`)) n++;
    const baseCost = round2(cost / per);
    const item: InventoryItem = {
      id,
      sku: `${stem}-${String(n).padStart(3, "0")}`,
      name: fullName,
      genericName: generic.trim(),
      brand: "",
      category: "Medicine",
      medicineType: type,
      baseUnit: preset.baseUnit,
      packUnit: per > 1 ? preset.packUnit : preset.baseUnit,
      unitsPerPack: per,
      costPrice: baseCost,
      sellingPrice: unitMrp || round2(baseCost * 1.15),
      mrp: unitMrp || round2(baseCost * 1.15),
      reorderLevel: per * 2,
      avgDailySales: 0,
      leadTimeDays: 3,
      supplierId,
      defaultWarehouseId: warehouseId || undefined,
      isColdChain: false,
      storageCondition: "Store below 30°C",
      isActive: true,
      strength: strength.trim() || undefined,
      dosageForm: type,
      status: "ACTIVE",
      createdAt: new Date().toISOString(),
    };
    setSaving(true);
    // Wait for the server so the order uses the saved medicine (real id), not a temporary copy.
    const saved = await addItem(item);
    setSaving(false);
    if (!saved) return;
    notify(`${saved.name} added to the catalog.`);
    onAdded(saved);
  };

  const err = (k: keyof typeof errors) => (touched ? errors[k] || undefined : undefined);

  return (
    <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <PackagePlus className="size-5" aria-hidden />
          </span>
          <div>
            <h3 className="font-semibold text-apptext-primary">New medicine</h3>
            <p className="text-sm text-apptext-secondary">Only the basics. You can fill in the rest later from the catalog.</p>
          </div>
        </div>
        <button type="button" onClick={onCancel} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <X className="size-5" />
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Medicine name *" error={err("name")}>
          {(id) => <input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} className={cn(inputClass, "h-11 text-base")} placeholder="e.g. Napa" />}
        </Field>
        <Field label="Strength" hint="Optional">
          {(id) => <input id={id} value={strength} onChange={(e) => setStrength(e.target.value)} className={cn(inputClass, "h-11 text-base")} placeholder="e.g. 500mg" />}
        </Field>
        <Field label="Generic name" hint="Optional">
          {(id) => <input id={id} value={generic} onChange={(e) => setGeneric(e.target.value)} className={cn(inputClass, "h-11 text-base")} placeholder="e.g. Paracetamol" />}
        </Field>
        <Field label="Type">
          {(id) => (
            <FormSelect
              id={id}
              value={type}
              onValueChange={(v) => {
                setType(v);
                const p = TYPES.find((t) => t.type === v);
                if (p) setPerPack(String(p.perPack));
              }}
              className={cn(inputClass, "h-11 text-base")}
              options={TYPES.map((t) => t.type)}
            />
          )}
        </Field>
        <Field label={`How many ${preset.baseUnit}s in 1 ${preset.packUnit}?`} error={err("perPack")}>
          {(id) => <input id={id} type="number" min={1} value={perPack} onChange={(e) => setPerPack(e.target.value)} className={cn(inputClass, "h-11 text-base tabular-nums")} />}
        </Field>
        <Field
          label={`Buying price for 1 ${per > 1 ? preset.packUnit : preset.baseUnit} *`}
          error={err("cost")}
          hint={cost > 0 && per > 1 ? `${formatCurrency(round2(cost / per))} per ${preset.baseUnit}` : undefined}
        >
          {(id) => <input id={id} type="number" min={0} step="0.01" value={packCost} onChange={(e) => setPackCost(e.target.value)} className={cn(inputClass, "h-11 text-base tabular-nums")} placeholder="৳ 0" />}
        </Field>
        <Field label={`MRP for 1 ${preset.baseUnit}`} hint="Optional. If empty, buying price + 15% is used.">
          {(id) => <input id={id} type="number" min={0} step="0.01" value={mrp} onChange={(e) => setMrp(e.target.value)} className={cn(inputClass, "h-11 text-base tabular-nums")} placeholder="৳ 0" />}
        </Field>
        {warehouses.length > 0 && (
          <Field label="Warehouse" hint="Optional. Leave blank if not tied to one warehouse.">
            {(id) => (
              <FormSelect id={id} value={warehouseId} onValueChange={setWarehouseId} className={cn(inputClass, "h-11 text-base bg-white")}>
                <option value="">No specific warehouse (optional)</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
        )}
      </div>

      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className={btn.secondary} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className={cn(btn.success, "h-11 px-5 text-base")} onClick={() => void save()} disabled={saving}>
          <Check className="size-5" aria-hidden />
          {saving ? "Saving…" : "Save and add to order"}
        </button>
      </div>
    </div>
  );
}
