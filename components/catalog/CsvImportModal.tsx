"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, CircleAlert, Download, FileUp, Loader2, Upload } from "lucide-react";
import { InventoryItem, PackSize } from "@/lib/types";
import { ALL_CUSTOMER_TYPES, STORAGE_CONDITIONS } from "@/lib/db/catalog-data";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Modal, btn, inputClass } from "@/components/ui";
import { OpeningStockInput, useInventory } from "@/components/inventory/InventoryProvider";
import { useAppStore } from "@/lib/store/AppStore";
import { useCatalog } from "./CatalogProvider";
import { downloadCsv, generateSku, parseCsv, round2, toCsv, yes } from "./catalog-utils";
import { unitNameBn, validateLadder } from "@/lib/units";

const COLUMNS: { key: string; required?: boolean; example: string; note: string }[] = [
  { key: "sku", example: "", note: "Optional — auto-generated if empty" },
  { key: "name", required: true, example: "Napa 500mg Tablet", note: "Product name with strength" },
  { key: "name_bn", example: "নাপা ৫০০ মিগ্রা", note: "Optional Bangla name" },
  { key: "generic_name", required: true, example: "Paracetamol", note: "Generic name" },
  { key: "brand", required: true, example: "Beximco Pharmaceuticals PLC.", note: "Exact brand name from master list" },
  { key: "category", required: true, example: "Pain & Fever (Analgesic)", note: "Exact category name from master list" },
  { key: "subcategory", example: "Paracetamol", note: "Optional" },
  { key: "strength", example: "500mg", note: "Optional" },
  { key: "dosage_form", example: "Tablet", note: "Optional (e.g. Tablet, Syrup, Capsule)" },
  { key: "base_unit", required: true, example: "Tablet", note: "Smallest unit stock is counted in" },
  { key: "pack_levels", example: "Strip=10;Box=10", note: "Optional ladder: each number = count of level below" },
  { key: "pack_unit", example: "Box", note: "Default sale unit" },
  { key: "units_per_pack", example: "100", note: "Base units per pack (when pack_levels is empty)" },
  { key: "cost_price", required: true, example: "1.00", note: "Buying cost per base unit" },
  { key: "selling_price", required: true, example: "1.20", note: "Selling price per base unit" },
  { key: "mrp", required: true, example: "1.50", note: "MRP per base unit" },
  { key: "vat_pct", example: "0", note: "Optional VAT % (0–100)" },
  { key: "max_discount_pct", example: "5", note: "Optional max discount % (0–100)" },
  { key: "min_order_qty", example: "1", note: "Optional min order quantity (default 1)" },
  { key: "reorder_level", example: "200", note: "Optional reorder level (base units)" },
  { key: "min_stock", example: "50", note: "Optional minimum stock (base units)" },
  { key: "max_stock", example: "5000", note: "Optional maximum stock (base units)" },
  { key: "lead_time_days", example: "3", note: "Optional lead time in days (default 3)" },
  { key: "supplier", example: "", note: "Optional — leave blank (or write in-house) for no supplier / in-house stock" },
  { key: "warehouse", example: "", note: "Optional warehouse name or code (needed only if opening_qty > 0)" },
  { key: "rack_location", example: "A-01-01", note: "Optional rack / bin location" },
  { key: "barcode", example: "", note: "Optional barcode" },
  { key: "dgda_reg_no", example: "", note: "Optional DGDA registration no." },
  { key: "rx_required", example: "no", note: "yes / no (default no)" },
  { key: "controlled", example: "no", note: "yes / no (default no)" },
  { key: "cold_chain", example: "no", note: "yes / no (default no)" },
  { key: "storage_condition", example: "Below 30°C, dry place", note: "Optional storage note" },
  { key: "description", example: "", note: "Optional description" },
  { key: "status", example: "active", note: "active / draft (default draft)" },
  { key: "opening_qty", example: "500", note: "Optional in-house opening stock in base units" },
  { key: "opening_batch", example: "OPEN-001", note: "Optional — auto-generated if empty" },
  { key: "opening_mfg", example: "", note: "Optional YYYY-MM-DD" },
  { key: "opening_expiry", example: "2028-12-31", note: "Required when opening_qty > 0 (future YYYY-MM-DD)" },
  { key: "opening_unit_cost", example: "", note: "Optional — defaults to cost_price" },
];

interface PreviewRow {
  line: number;
  values: Record<string, string>;
  errors: string[];
  warnings: string[];
}

const norm = (h: string) => h.trim().toLowerCase().replace(/[\s-]+/g, "_");
const isNoSupplier = (val: string) => !val || /^(in[- ]?house|none|n\/a|na|-|self|own)$/i.test(val.trim());
const isIsoDate = (val: string) => /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
const todayStr = () => new Date().toISOString().slice(0, 10);

function futureDateExample() {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 2);
  return d.toISOString().slice(0, 10);
}

/**
 * "Strip=10;Box=2;Carton=50" → [{Strip, 10}, {Box, 20}, {Carton, 1000}].
 * Each number is how many of the level below make one of this level.
 */
function parseLevels(src: string): { name: string; factor: number }[] | null {
  const parts = src.split(/[;|]/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const out: { name: string; factor: number }[] = [];
  let factor = 1;
  for (const part of parts) {
    const m = /^([A-Za-z][A-Za-z ]*?)\s*[=:x×]\s*(\d+)$/.exec(part);
    if (!m || Number(m[2]) < 2) return null;
    factor *= Number(m[2]);
    out.push({ name: m[1].trim().replace(/^\w/, (c) => c.toUpperCase()), factor });
  }
  return out;
}

export function CsvImportModal({ onClose }: { onClose: () => void }) {
  const { addItem, notify, suppliers, warehouses } = useInventory();
  const { logAudit } = useAppStore();
  const { products, brands, categories, units, dosageForms } = useCatalog();
  const [text, setText] = useState("");
  const [step, setStep] = useState<"paste" | "preview">("paste");
  const [importing, setImporting] = useState(false);

  const primaryWarehouse = useMemo(
    () => warehouses.find((w) => w.isPrimary) ?? warehouses[0],
    [warehouses]
  );

  // Build template rows using real master names from the DB so the downloaded file imports cleanly right away.
  const sampleRows = useMemo(() => {
    const b1 = brands[0]?.name ?? "Beximco Pharmaceuticals PLC.";
    const b2 = brands[1]?.name ?? b1;
    const c1 = categories[0]?.nameEn ?? "Pain & Fever (Analgesic)";
    const s1 = categories[0]?.subcategories?.[0]?.nameEn ?? "";
    const c2 = categories[1]?.nameEn ?? c1;
    const s2 = categories[1]?.subcategories?.[0]?.nameEn ?? "";
    const wh = primaryWarehouse?.name ?? "";
    const exp = futureDateExample();
    const header = COLUMNS.map((c) => c.key);

    const row1: Record<string, string> = {
      sku: "",
      name: "Napa 500mg Tablet",
      name_bn: "নাপা ৫০০ মিগ্রা",
      generic_name: "Paracetamol",
      brand: b1,
      category: c1,
      subcategory: s1,
      strength: "500mg",
      dosage_form: "Tablet",
      base_unit: "Tablet",
      pack_levels: "Strip=10;Box=10",
      pack_unit: "Box",
      units_per_pack: "",
      cost_price: "1.00",
      selling_price: "1.20",
      mrp: "1.50",
      vat_pct: "0",
      max_discount_pct: "5",
      min_order_qty: "1",
      reorder_level: "200",
      min_stock: "50",
      max_stock: "5000",
      lead_time_days: "3",
      supplier: "", // Blank = in-house stock (no supplier)
      warehouse: wh,
      rack_location: "A-01-01",
      barcode: "",
      dgda_reg_no: "",
      rx_required: "no",
      controlled: "no",
      cold_chain: "no",
      storage_condition: STORAGE_CONDITIONS[0],
      description: "In-house stock item",
      status: "active",
      opening_qty: wh ? "500" : "",
      opening_batch: wh ? "OPEN-001" : "",
      opening_mfg: "",
      opening_expiry: wh ? exp : "",
      opening_unit_cost: "",
    };

    const row2: Record<string, string> = {
      sku: "",
      name: "Seclo 20mg Capsule",
      name_bn: "",
      generic_name: "Omeprazole",
      brand: b2,
      category: c2,
      subcategory: s2,
      strength: "20mg",
      dosage_form: "Capsule",
      base_unit: "Capsule",
      pack_levels: "",
      pack_unit: "Box",
      units_per_pack: "100",
      cost_price: "4.50",
      selling_price: "5.20",
      mrp: "6.00",
      vat_pct: "0",
      max_discount_pct: "5",
      min_order_qty: "1",
      reorder_level: "100",
      min_stock: "50",
      max_stock: "2000",
      lead_time_days: "3",
      supplier: "", // Blank = in-house / no supplier
      warehouse: "",
      rack_location: "",
      barcode: "",
      dgda_reg_no: "",
      rx_required: "yes",
      controlled: "no",
      cold_chain: "no",
      storage_condition: STORAGE_CONDITIONS[0],
      description: "",
      status: "draft",
      opening_qty: "",
      opening_batch: "",
      opening_mfg: "",
      opening_expiry: "",
      opening_unit_cost: "",
    };

    return [header, COLUMNS.map((c) => row1[c.key] ?? ""), COLUMNS.map((c) => row2[c.key] ?? "")];
  }, [brands, categories, primaryWarehouse]);

  const findWarehouse = (raw: string) => {
    const q = raw.trim().toLowerCase();
    if (!q) return undefined;
    return warehouses.find((w) => w.name.toLowerCase() === q || w.code.toLowerCase() === q);
  };

  const findSupplier = (raw: string) => {
    const q = raw.trim().toLowerCase();
    if (isNoSupplier(q)) return undefined;
    return suppliers.find((s) => s.name.toLowerCase() === q || s.companyName?.toLowerCase() === q);
  };

  const rows = useMemo<PreviewRow[]>(() => {
    if (step !== "preview") return [];
    const grid = parseCsv(text);
    if (grid.length < 2) return [];
    const header = grid[0].map(norm);
    const existing = new Set(products.map((p) => `${p.name.toLowerCase()}|${(p.strength ?? "").toLowerCase()}`));
    const existingSkus = new Set(products.map((p) => p.sku.toUpperCase()));
    const seenSkus = new Set<string>();
    const today = todayStr();

    return grid.slice(1).map((cells, i) => {
      const values: Record<string, string> = {};
      header.forEach((h, j) => (values[h] = (cells[j] ?? "").trim()));
      const errors: string[] = [];
      const warnings: string[] = [];

      for (const c of COLUMNS) if (c.required && !values[c.key]) errors.push(`${c.key} is required`);

      if (values.sku) {
        const up = values.sku.toUpperCase();
        if (existingSkus.has(up)) errors.push(`sku "${up}" already exists`);
        else if (seenSkus.has(up)) errors.push(`duplicate sku "${up}" in CSV`);
        seenSkus.add(up);
      }

      const cost = parseFloat(values.cost_price);
      const sell = parseFloat(values.selling_price);
      const mrp = parseFloat(values.mrp);
      if (values.cost_price && !(cost >= 0)) errors.push("cost_price must be a number");
      if (values.selling_price && !(sell > 0)) errors.push("selling_price must be > 0");
      if (values.mrp && !(mrp > 0)) errors.push("mrp must be > 0");
      if (sell > 0 && mrp > 0 && sell > mrp) errors.push("selling_price is above mrp");
      if (cost > 0 && sell > 0 && sell < cost) warnings.push("selling below cost");

      for (const k of ["vat_pct", "max_discount_pct"]) {
        if (values[k]) {
          const n = parseFloat(values[k]);
          if (!(n >= 0 && n <= 100)) errors.push(`${k} must be 0–100`);
        }
      }
      for (const k of ["min_order_qty", "units_per_pack", "reorder_level", "min_stock", "max_stock", "lead_time_days"]) {
        if (values[k] && !/^\d+$/.test(values[k])) errors.push(`${k} must be a whole number`);
      }

      if (values.pack_levels) {
        const ladder = parseLevels(values.pack_levels);
        if (!ladder) errors.push('pack_levels must look like "Strip=10;Box=2" (whole numbers ≥ 2)');
        else {
          const problems = validateLadder([{ name: values.base_unit || "Base", factor: 1 }, ...ladder.map((l) => ({ name: l.name, factor: l.factor }))]);
          errors.push(...problems.map((m) => `pack_levels: ${m}`));
          if (
            values.pack_unit &&
            !ladder.some((l) => l.name.toLowerCase() === values.pack_unit.toLowerCase()) &&
            values.pack_unit.toLowerCase() !== (values.base_unit ?? "").toLowerCase()
          ) {
            errors.push(`pack_unit "${values.pack_unit}" is not in pack_levels`);
          }
        }
      }

      if (values.brand && !brands.some((b) => b.name.toLowerCase() === values.brand.toLowerCase())) {
        errors.push(`unknown brand "${values.brand}"`);
      }
      const cat = categories.find((c) => c.nameEn.toLowerCase() === (values.category ?? "").toLowerCase());
      if (values.category && !cat) errors.push(`unknown category "${values.category}"`);
      if (cat && values.subcategory && !cat.subcategories.some((s) => s.nameEn.toLowerCase() === values.subcategory.toLowerCase())) {
        warnings.push(`subcategory "${values.subcategory}" not found, left empty`);
      }

      // Optional supplier (blank / in-house = no supplier).
      if (values.supplier && !isNoSupplier(values.supplier) && !findSupplier(values.supplier)) {
        warnings.push(`supplier "${values.supplier}" not found — saved as In-house stock`);
      }

      // Optional warehouse.
      if (values.warehouse && !findWarehouse(values.warehouse)) {
        errors.push(`unknown warehouse "${values.warehouse}"`);
      }

      // Optional opening stock (in-house, no supplier needed).
      if (values.opening_qty) {
        if (!/^\d+$/.test(values.opening_qty)) {
          errors.push("opening_qty must be a whole number");
        } else if (Number(values.opening_qty) > 0) {
          const targetWh = findWarehouse(values.warehouse ?? "") ?? primaryWarehouse;
          if (!targetWh) errors.push("add a warehouse first to import opening_qty");
          if (!values.opening_expiry || !isIsoDate(values.opening_expiry)) {
            errors.push("opening_expiry (YYYY-MM-DD) is required when opening_qty > 0");
          } else if (values.opening_expiry <= today) {
            errors.push("opening_expiry must be a future date");
          }
          if (values.opening_mfg && (!isIsoDate(values.opening_mfg) || values.opening_mfg > today)) {
            errors.push("opening_mfg must be a past/today YYYY-MM-DD date");
          }
          if (values.opening_unit_cost && !(parseFloat(values.opening_unit_cost) >= 0)) {
            errors.push("opening_unit_cost must be a number");
          }
        }
      }

      if (existing.has(`${(values.name ?? "").toLowerCase()}|${(values.strength ?? "").toLowerCase()}`)) {
        warnings.push("a product with this name and strength already exists");
      }

      return { line: i + 2, values, errors, warnings };
    });
  }, [step, text, products, brands, categories, suppliers, warehouses, primaryWarehouse]);

  const valid = rows.filter((r) => r.errors.length === 0);

  const downloadMasterList = () => {
    const out: unknown[][] = [["type", "name", "extra"]];
    brands.forEach((b) => out.push(["brand", b.name, b.countryOfOrigin || ""]));
    categories.forEach((c) => {
      out.push(["category", c.nameEn, c.nameBn || ""]);
      c.subcategories.forEach((s) => out.push(["subcategory", s.nameEn, `in ${c.nameEn}`]));
    });
    units.forEach((u) => out.push(["unit", u.name, u.kind]));
    dosageForms.forEach((d) => out.push(["dosage_form", d.name, d.defaultBaseUnit || ""]));
    warehouses.forEach((w) => out.push(["warehouse", w.name, w.code]));
    suppliers.forEach((s) => out.push(["supplier (optional)", s.name, "Leave blank for in-house"]));
    downloadCsv("catalog-master-list.csv", out);
  };

  const runImport = async () => {
    if (importing || valid.length === 0) return;
    setImporting(true);
    const taken = new Set(products.map((p) => p.sku.toUpperCase()));
    const stamp = Date.now().toString(36);
    let savedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < valid.length; i++) {
      const v = valid[i].values;
      const brand = brands.find((b) => b.name.toLowerCase() === v.brand.toLowerCase())!;
      const cat = categories.find((c) => c.nameEn.toLowerCase() === v.category.toLowerCase())!;
      const sub = cat.subcategories.find((s) => s.nameEn.toLowerCase() === (v.subcategory ?? "").toLowerCase());

      const sku = v.sku ? v.sku.toUpperCase() : generateSku(brand.skuPrefix ?? "", v.name, v.strength ?? "", taken);
      taken.add(sku);

      const cost = parseFloat(v.cost_price) || 0;
      const sell = parseFloat(v.selling_price) || 0;
      const mrp = parseFloat(v.mrp) || 0;
      const cold = yes(v.cold_chain);
      const active = /^active$/i.test(v.status ?? "");

      const single = Math.max(1, parseInt(v.units_per_pack || "1", 10) || 1);
      const ladder =
        (v.pack_levels && parseLevels(v.pack_levels)) ||
        (v.pack_unit && single > 1 && v.pack_unit.toLowerCase() !== v.base_unit.toLowerCase()
          ? [{ name: v.pack_unit, factor: single }]
          : []);
      const defaultLevel =
        ladder.find((l) => l.name.toLowerCase() === (v.pack_unit ?? "").toLowerCase()) ??
        ladder[ladder.length - 1];
      const packUnit = defaultLevel?.name ?? v.base_unit;
      const unitsPerPack = defaultLevel?.factor ?? 1;
      const packSizes: PackSize[] = ladder.map((l, idx) => ({
        id: `pk-${l.name.toLowerCase()}-${l.factor}`,
        packNameEn: l.name,
        packNameBn: unitNameBn(l.name),
        multiplierToBase: l.factor,
        packMrp: round2(mrp * l.factor),
        packSellingPrice: round2(sell * l.factor),
        isDefault: l === defaultLevel,
        isSellable: true,
        isPurchaseUnit: idx === ladder.length - 1,
      }));

      // Optional supplier: blank or "in-house" => no supplier (in-house stock).
      const matchedSupplier = findSupplier(v.supplier ?? "");
      const matchedWarehouse = findWarehouse(v.warehouse ?? "");
      const openingQty = parseInt(v.opening_qty || "0", 10) || 0;
      const openingWh = matchedWarehouse ?? primaryWarehouse;

      const opening: OpeningStockInput | undefined =
        openingQty > 0 && openingWh && v.opening_expiry
          ? {
              warehouseId: openingWh.id,
              batchNumber: (v.opening_batch || `OPEN-${sku}`).toUpperCase(),
              location: v.rack_location || "Receiving bay",
              manufacturingDate: v.opening_mfg || todayStr(),
              expiryDate: v.opening_expiry,
              quantity: openingQty,
              unitCost: v.opening_unit_cost ? parseFloat(v.opening_unit_cost) : cost,
            }
          : undefined;

      const item: InventoryItem = {
        id: `prod-${stamp}-${i}`,
        sku,
        name: v.name,
        nameBn: v.name_bn || undefined,
        genericName: v.generic_name,
        brand: brand.name,
        category: cat.nameEn,
        subcategory: sub?.nameEn ?? "",
        medicineType: v.dosage_form || v.base_unit,
        dosageForm: v.dosage_form || undefined,
        strength: v.strength || undefined,
        baseUnit: v.base_unit,
        packUnit,
        unitsPerPack,
        packSizes,
        costPrice: cost,
        sellingPrice: sell,
        mrp,
        reorderLevel: v.reorder_level ? parseInt(v.reorder_level, 10) : 0,
        minStockLevel: v.min_stock ? parseInt(v.min_stock, 10) : undefined,
        maxStockLevel: v.max_stock ? parseInt(v.max_stock, 10) : undefined,
        avgDailySales: 0,
        leadTimeDays: v.lead_time_days ? parseInt(v.lead_time_days, 10) : 3,
        supplierId: matchedSupplier?.id ?? "", // "" = In-house / no supplier
        defaultWarehouseId: matchedWarehouse?.id ?? undefined,
        defaultLocation: v.rack_location || undefined,
        isColdChain: cold,
        isControlled: yes(v.controlled),
        isPrescriptionRequired: yes(v.rx_required),
        storageCondition: v.storage_condition || (cold ? STORAGE_CONDITIONS[2] : STORAGE_CONDITIONS[0]),
        description: v.description || undefined,
        isActive: active,
        status: active ? "ACTIVE" : "DRAFT",
        barcode: v.barcode || undefined,
        dgdaRegNo: v.dgda_reg_no || undefined,
        vatPct: v.vat_pct ? parseFloat(v.vat_pct) : 0,
        maxDiscountPct: v.max_discount_pct ? parseFloat(v.max_discount_pct) : 0,
        minOrderQty: v.min_order_qty ? Math.max(1, parseInt(v.min_order_qty, 10)) : 1,
        visibleTo: [...ALL_CUSTOMER_TYPES],
        createdAt: new Date().toISOString(),
      };

      const saved = await addItem(item, opening);
      if (saved) savedCount++;
      else failedCount++;
    }

    setImporting(false);
    logAudit(
      "PRODUCTS_IMPORTED",
      "CATALOG",
      `${savedCount} products imported from CSV (${failedCount} failed, ${rows.length - valid.length} skipped).`
    );
    notify(
      failedCount > 0
        ? `${savedCount} imported, ${failedCount} failed.`
        : `${savedCount} ${savedCount === 1 ? "product" : "products"} imported to database.`,
      failedCount > 0 ? "warning" : "success"
    );
    if (savedCount > 0) onClose();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setText(await file.text());
    setStep("preview");
  };

  return (
    <Modal
      title="Import products from CSV"
      subtitle={
        step === "paste"
          ? "Download the template, fill products (leave supplier blank for in-house stock), then upload or paste."
          : `${rows.length} rows read`
      }
      onClose={importing ? () => {} : onClose}
      size="xl"
      footer={
        step === "paste" ? (
          <>
            <button onClick={onClose} className={btn.secondary}>
              Cancel
            </button>
            <button onClick={() => setStep("preview")} disabled={!text.trim()} className={btn.primary}>
              Preview rows
            </button>
          </>
        ) : (
          <>
            <button onClick={() => setStep("paste")} disabled={importing} className={btn.secondary}>
              Back
            </button>
            <button onClick={() => void runImport()} disabled={valid.length === 0 || importing} className={btn.primary}>
              {importing ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
              {importing ? "Importing…" : `Import ${valid.length} ${valid.length === 1 ? "product" : "products"}`}
            </button>
          </>
        )
      }
    >
      {step === "paste" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-apptext-primary">Template columns ({COLUMNS.length})</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => downloadCsv("catalog-import-template.csv", sampleRows)} className={btn.small}>
                <Download className="size-3.5" aria-hidden />
                Download template
              </button>
              <button onClick={downloadMasterList} className={btn.small}>
                <Download className="size-3.5" aria-hidden />
                Master list (brands/categories)
              </button>
              <button onClick={() => setText(toCsv(sampleRows))} className={btn.small}>
                Load sample rows
              </button>
            </div>
          </div>

          <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
            <strong>In-house stock (no supplier):</strong> leave the <code className="font-mono font-semibold">supplier</code> column blank (or type{" "}
            <code className="font-mono">in-house</code>). To add starting stock right away, fill <code className="font-mono">opening_qty</code> and{" "}
            <code className="font-mono">opening_expiry</code> (optional <code className="font-mono">warehouse</code> — uses primary warehouse if blank).
          </p>

          <div className="max-h-56 overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-surface text-apptext-secondary">
                <tr>
                  <th className="px-3 py-2 font-medium">Column</th>
                  <th className="px-3 py-2 font-medium">Example</th>
                  <th className="px-3 py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {COLUMNS.map((c) => (
                  <tr key={c.key}>
                    <td className="whitespace-nowrap px-3 py-1.5 font-mono text-apptext-primary">
                      {c.key}
                      {c.required && <span className="text-rose-600"> *</span>}
                    </td>
                    <td className="px-3 py-1.5 text-apptext-secondary">{c.example || "—"}</td>
                    <td className="px-3 py-1.5 text-apptext-secondary">{c.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <label htmlFor="csv-paste" className="mb-1.5 block text-sm font-medium text-apptext-primary">
              Paste CSV (first row is the header)
            </label>
            <textarea
              id="csv-paste"
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={COLUMNS.map((c) => c.key).join(",")}
              className={cn(inputClass, "font-mono text-xs")}
            />
          </div>
          <label className={cn(btn.secondary, "cursor-pointer")}>
            <FileUp className="size-4" aria-hidden />
            Choose .csv file
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
        </div>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-apptext-secondary">No data rows found. Include a header row and at least one product.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="size-3" aria-hidden />
              {valid.length} ready
            </Badge>
            {rows.length - valid.length > 0 && (
              <Badge className="border-rose-200 bg-rose-50 text-rose-700">
                <CircleAlert className="size-3" aria-hidden />
                {rows.length - valid.length} with errors (skipped)
              </Badge>
            )}
          </div>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-surface text-xs font-medium text-apptext-secondary">
                <tr>
                  <th className="px-3 py-2">Row</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Brand · category</th>
                  <th className="px-3 py-2">Stock source</th>
                  <th className="px-3 py-2 text-right">Pack price</th>
                  <th className="px-3 py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const ladder = parseLevels(r.values.pack_levels ?? "") ?? [];
                  const pick = ladder.find((l) => l.name.toLowerCase() === (r.values.pack_unit ?? "").toLowerCase()) ?? ladder[ladder.length - 1];
                  const unitsPer = pick?.factor ?? Math.max(1, parseInt(r.values.units_per_pack || "1", 10) || 1);
                  const sell = parseFloat(r.values.selling_price);
                  const matchedSup = findSupplier(r.values.supplier ?? "");
                  const openQty = parseInt(r.values.opening_qty || "0", 10) || 0;
                  return (
                    <tr key={r.line} className={cn(r.errors.length > 0 && "bg-rose-50/40")}>
                      <td className="px-3 py-2 tabular-nums text-slate-500">{r.line}</td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-apptext-primary">{r.values.name || "—"}</p>
                        <p className="text-xs text-apptext-secondary">{r.values.generic_name}</p>
                      </td>
                      <td className="px-3 py-2 text-xs text-apptext-secondary">
                        <p>{r.values.brand}</p>
                        <p>{r.values.category}</p>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {matchedSup ? (
                          <span className="text-apptext-primary">{matchedSup.name}</span>
                        ) : (
                          <Badge className="border-sky-200 bg-sky-50 text-sky-800">In-house</Badge>
                        )}
                        {openQty > 0 && (
                          <p className="mt-1 tabular-nums text-emerald-700">
                            +{openQty.toLocaleString("en-US")} {r.values.base_unit}
                            {r.values.opening_expiry ? ` · exp ${r.values.opening_expiry}` : ""}
                          </p>
                        )}
                        {r.values.warehouse && <p className="text-slate-500">{r.values.warehouse}</p>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {sell > 0 ? formatCurrency(round2(sell * unitsPer)) : "—"}
                        {r.values.pack_unit && <span className="block text-xs text-slate-500">per {r.values.pack_unit}</span>}
                        {ladder.length > 0 && (
                          <span className="block text-[11px] text-slate-400">
                            1 {ladder[ladder.length - 1].name} = {ladder[ladder.length - 1].factor.toLocaleString("en-US")} {r.values.base_unit}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {r.errors.length ? (
                          <ul className="space-y-0.5 text-rose-700">
                            {r.errors.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="font-medium text-emerald-700">Ready{/^active$/i.test(r.values.status ?? "") ? " (active)" : " (draft)"}</span>
                        )}
                        {r.warnings.map((w) => (
                          <p key={w} className="text-amber-700">
                            {w}
                          </p>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
