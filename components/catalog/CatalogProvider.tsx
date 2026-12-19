"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Category, InventoryItem, Subcategory } from "@/lib/types";
import {
  CatalogBrand,
  CatalogUnit,
  DosageForm,
  catalogBrands,
  catalogCategories,
  catalogUnits,
  dosageForms as seedDosageForms,
  withCatalogDefaults,
} from "@/lib/db/catalog-data";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { useAppSelector } from "@/lib/redux/hooks";
import {
  useBrandsQuery,
  useCategoriesQuery,
  useCreateBrandMutation,
  useCreateCategoryMutation,
  useCreateDosageFormMutation,
  useCreateSubcategoryMutation,
  useCreateUnitMutation,
  useDeleteBrandMutation,
  useDeleteCategoryMutation,
  useDeleteDosageFormMutation,
  useDeleteSubcategoryMutation,
  useDeleteUnitMutation,
  useDosageFormsQuery,
  useRecordPriceChangeMutation,
  useUnitsQuery,
  useUpdateBrandMutation,
  useUpdateCategoryMutation,
  useUpdateDosageFormMutation,
  useUpdateSubcategoryMutation,
  useUpdateUnitMutation,
} from "@/lib/api/catalogApi";

export interface PriceChange {
  at: string;
  by: string;
  costPrice: number;
  sellingPrice: number;
  mrp: number;
  note: string;
}

interface CatalogContextValue {
  /** Inventory items with their seeded catalog attributes filled in. */
  products: InventoryItem[];
  productById: Record<string, InventoryItem>;

  categories: Category[];
  brands: CatalogBrand[];
  units: CatalogUnit[];
  dosageForms: DosageForm[];

  /** Product counts keyed by category name, `${category}/${subcategory}`, brand, unit and dosage form. */
  counts: {
    category: Record<string, number>;
    subcategory: Record<string, number>;
    brand: Record<string, number>;
    unit: Record<string, number>;
    dosageForm: Record<string, number>;
  };

  saveCategory: (c: Category) => void;
  toggleCategory: (id: string) => void;
  deleteCategory: (id: string) => void;
  saveSubcategory: (categoryId: string, s: Subcategory) => void;
  toggleSubcategory: (categoryId: string, subId: string) => void;
  deleteSubcategory: (categoryId: string, subId: string) => void;

  saveBrand: (b: CatalogBrand) => void;
  toggleBrand: (id: string) => void;
  deleteBrand: (id: string) => void;

  saveUnit: (u: CatalogUnit) => void;
  toggleUnit: (id: string) => void;
  deleteUnit: (id: string) => void;

  saveDosageForm: (d: DosageForm) => void;
  toggleDosageForm: (id: string) => void;
  deleteDosageForm: (id: string) => void;

  /** Barcode per pack level (not on InventoryItem), keyed by item id then pack name. */
  packBarcodes: Record<string, Record<string, string>>;
  setPackBarcodes: (itemId: string, map: Record<string, string>) => void;

  /** Price changes recorded from the product form. */
  priceHistory: Record<string, PriceChange[]>;
  recordPrice: (itemId: string, change: PriceChange) => void;
}

const CatalogContext = createContext<CatalogContextValue | null>(null);

export function useCatalog(): CatalogContextValue {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error("useCatalog must be used inside <CatalogProvider>");
  return ctx;
}

const upsert = <T extends { id: string }>(list: T[], x: T) =>
  list.some((i) => i.id === x.id) ? list.map((i) => (i.id === x.id ? x : i)) : [...list, x];

const toggle = <T extends { id: string; isActive: boolean }>(list: T[], id: string) =>
  list.map((i) => (i.id === id ? { ...i, isActive: !i.isActive } : i));

const inc = (map: Record<string, number>, key: string | undefined) => {
  if (key) map[key] = (map[key] ?? 0) + 1;
};

export function CatalogProvider({ children }: { children: React.ReactNode }) {
  const { items, notify } = useInventory();
  const hasToken = useAppSelector((s) => Boolean(s.auth.accessToken));

  const catQuery = useCategoriesQuery(undefined, { skip: !hasToken });
  const brandQuery = useBrandsQuery(undefined, { skip: !hasToken });
  const unitQuery = useUnitsQuery(undefined, { skip: !hasToken });
  const dosageQuery = useDosageFormsQuery(undefined, { skip: !hasToken });

  const [createCategory] = useCreateCategoryMutation();
  const [updateCategory] = useUpdateCategoryMutation();
  const [deleteCategoryMut] = useDeleteCategoryMutation();
  const [createSubcategory] = useCreateSubcategoryMutation();
  const [updateSubcategory] = useUpdateSubcategoryMutation();
  const [deleteSubcategoryMut] = useDeleteSubcategoryMutation();
  const [createBrand] = useCreateBrandMutation();
  const [updateBrand] = useUpdateBrandMutation();
  const [deleteBrandMut] = useDeleteBrandMutation();
  const [createUnit] = useCreateUnitMutation();
  const [updateUnit] = useUpdateUnitMutation();
  const [deleteUnitMut] = useDeleteUnitMutation();
  const [createDosageForm] = useCreateDosageFormMutation();
  const [updateDosageForm] = useUpdateDosageFormMutation();
  const [deleteDosageFormMut] = useDeleteDosageFormMutation();
  const [recordPriceMut] = useRecordPriceChangeMutation();

  const [categories, setCategories] = useState<Category[]>(catalogCategories);
  const [brands, setBrands] = useState<CatalogBrand[]>(catalogBrands);
  const [units, setUnits] = useState<CatalogUnit[]>(catalogUnits);
  const [dosageForms, setDosageForms] = useState<DosageForm[]>(seedDosageForms);
  const [packBarcodes, setPackBarcodeState] = useState<Record<string, Record<string, string>>>({});
  const [priceHistory, setPriceHistory] = useState<Record<string, PriceChange[]>>({});

  useEffect(() => {
    if (catQuery.data?.items?.length) setCategories(catQuery.data.items);
  }, [catQuery.data]);
  useEffect(() => {
    if (brandQuery.data?.items?.length) setBrands(brandQuery.data.items);
  }, [brandQuery.data]);
  useEffect(() => {
    if (unitQuery.data?.items?.length) setUnits(unitQuery.data.items);
  }, [unitQuery.data]);
  useEffect(() => {
    if (dosageQuery.data?.items?.length) setDosageForms(dosageQuery.data.items);
  }, [dosageQuery.data]);

  const products = useMemo(() => items.map(withCatalogDefaults), [items]);
  const productById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);

  const counts = useMemo(() => {
    const c: CatalogContextValue["counts"] = { category: {}, subcategory: {}, brand: {}, unit: {}, dosageForm: {} };
    for (const p of products) {
      inc(c.category, p.category);
      if (p.subcategory) inc(c.subcategory, `${p.category}/${p.subcategory}`);
      inc(c.brand, p.brand);
      const used = new Set([p.baseUnit, p.packUnit, ...(p.packSizes ?? []).map((s) => s.packNameEn)].filter(Boolean));
      used.forEach((u) => inc(c.unit, u));
      inc(c.dosageForm, p.dosageForm ?? p.medicineType);
    }
    return c;
  }, [products]);

  const mapCategory = (id: string, fn: (c: Category) => Category) =>
    setCategories((prev) => prev.map((c) => (c.id === id ? fn(c) : c)));

  const setPackBarcodes = useCallback(
    (itemId: string, map: Record<string, string>) => setPackBarcodeState((prev) => ({ ...prev, [itemId]: map })),
    []
  );
  const recordPrice = useCallback(
    (itemId: string, change: PriceChange) => {
      setPriceHistory((prev) => ({ ...prev, [itemId]: [change, ...(prev[itemId] ?? [])] }));
      if (hasToken && /^[0-9a-f-]{36}$/i.test(itemId)) {
        void recordPriceMut({
          productId: itemId,
          body: { costPrice: change.costPrice, sellingPrice: change.sellingPrice, mrp: change.mrp, note: change.note },
        }).catch(() => undefined);
      }
    },
    [hasToken, recordPriceMut]
  );

  const isUuid = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const warnApi = (msg: string) => notify(msg, "warning");

  const value: CatalogContextValue = {
    products,
    productById,
    categories,
    brands,
    units,
    dosageForms,
    counts,

    saveCategory: (c) => {
      const exists = categories.some((x) => x.id === c.id);
      setCategories((prev) => upsert(prev, c));
      if (!hasToken) return;
      const body = { nameEn: c.nameEn, nameBn: c.nameBn, slug: c.slug, displayOrder: c.displayOrder, isActive: c.isActive };
      const req = exists && isUuid(c.id) ? updateCategory({ id: c.id, body }) : createCategory(body);
      void req.unwrap().catch(() => warnApi(`Failed to save category "${c.nameEn}" on server.`));
    },
    toggleCategory: (id) => {
      const cur = categories.find((c) => c.id === id);
      setCategories((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateCategory({ id, body: { isActive: !cur.isActive } }).unwrap().catch(() => warnApi("Failed to update category status."));
      }
    },
    deleteCategory: (id) => {
      setCategories((prev) => prev.filter((c) => c.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteCategoryMut(id).unwrap().catch(() => warnApi("Failed to delete category on server."));
      }
    },
    saveSubcategory: (categoryId, s) => {
      const cat = categories.find((c) => c.id === categoryId);
      const exists = cat?.subcategories.some((x) => x.id === s.id);
      mapCategory(categoryId, (c) => ({ ...c, subcategories: upsert(c.subcategories, s) }));
      if (!hasToken || !isUuid(categoryId)) return;
      const body = { categoryId, nameEn: s.nameEn, nameBn: s.nameBn, slug: s.slug, isActive: s.isActive };
      const req = exists && isUuid(s.id) ? updateSubcategory({ id: s.id, body }) : createSubcategory(body);
      void req.unwrap().catch(() => warnApi(`Failed to save subcategory "${s.nameEn}".`));
    },
    toggleSubcategory: (categoryId, subId) => {
      const sub = categories.find((c) => c.id === categoryId)?.subcategories.find((s) => s.id === subId);
      mapCategory(categoryId, (c) => ({ ...c, subcategories: toggle(c.subcategories, subId) }));
      if (hasToken && sub && isUuid(subId)) {
        void updateSubcategory({ id: subId, body: { isActive: !sub.isActive } }).unwrap().catch(() => warnApi("Failed to update subcategory."));
      }
    },
    deleteSubcategory: (categoryId, subId) => {
      mapCategory(categoryId, (c) => ({ ...c, subcategories: c.subcategories.filter((s) => s.id !== subId) }));
      if (hasToken && isUuid(subId)) {
        void deleteSubcategoryMut(subId).unwrap().catch(() => warnApi("Failed to delete subcategory."));
      }
    },

    saveBrand: (b) => {
      const exists = brands.some((x) => x.id === b.id);
      setBrands((prev) => upsert(prev, b));
      if (!hasToken) return;
      const body = {
        name: b.name,
        slug: b.slug,
        countryOfOrigin: b.countryOfOrigin,
        headquarters: b.headquarters,
        establishedYear: b.establishedYear,
        dgdaLicenseNo: b.dgdaLicenseNo,
        description: b.description,
        isActive: b.isActive,
      };
      const req = exists && isUuid(b.id) ? updateBrand({ id: b.id, body }) : createBrand(body);
      void req.unwrap().catch(() => warnApi(`Failed to save brand "${b.name}" on server.`));
    },
    toggleBrand: (id) => {
      const cur = brands.find((b) => b.id === id);
      setBrands((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateBrand({ id, body: { isActive: !cur.isActive } }).unwrap().catch(() => warnApi("Failed to update brand status."));
      }
    },
    deleteBrand: (id) => {
      setBrands((prev) => prev.filter((b) => b.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteBrandMut(id).unwrap().catch(() => warnApi("Failed to delete brand on server."));
      }
    },

    saveUnit: (u) => {
      const exists = units.some((x) => x.id === u.id);
      setUnits((prev) => upsert(prev, u));
      if (!hasToken) return;
      const body = { nameEn: u.name, nameBn: u.nameBn, shortName: u.abbreviation, kind: u.kind, isActive: u.isActive };
      const req = exists && isUuid(u.id) ? updateUnit({ id: u.id, body }) : createUnit(body);
      void req.unwrap().catch(() => warnApi(`Failed to save unit "${u.name}".`));
    },
    toggleUnit: (id) => {
      const cur = units.find((u) => u.id === id);
      setUnits((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateUnit({ id, body: { isActive: !cur.isActive } }).unwrap().catch(() => warnApi("Failed to update unit status."));
      }
    },
    deleteUnit: (id) => {
      setUnits((prev) => prev.filter((u) => u.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteUnitMut(id).unwrap().catch(() => warnApi("Failed to delete unit."));
      }
    },

    saveDosageForm: (d) => {
      const exists = dosageForms.some((x) => x.id === d.id);
      setDosageForms((prev) => upsert(prev, d));
      if (!hasToken) return;
      const body = { nameEn: d.name, nameBn: d.nameBn, defaultBaseUnit: d.defaultBaseUnit, isActive: d.isActive };
      const req = exists && isUuid(d.id) ? updateDosageForm({ id: d.id, body }) : createDosageForm(body);
      void req.unwrap().catch(() => warnApi(`Failed to save dosage form "${d.name}".`));
    },
    toggleDosageForm: (id) => {
      const cur = dosageForms.find((d) => d.id === id);
      setDosageForms((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateDosageForm({ id, body: { isActive: !cur.isActive } }).unwrap().catch(() => warnApi("Failed to update dosage form."));
      }
    },
    deleteDosageForm: (id) => {
      setDosageForms((prev) => prev.filter((d) => d.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteDosageFormMut(id).unwrap().catch(() => warnApi("Failed to delete dosage form."));
      }
    },

    packBarcodes,
    setPackBarcodes,
    priceHistory,
    recordPrice,
  };

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
