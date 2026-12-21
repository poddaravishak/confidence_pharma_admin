"use client";

import { apiErrorMessage } from "@/lib/api/types";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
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

  const [categories, setCategories] = useState<Category[]>([]);
  const [brands, setBrands] = useState<CatalogBrand[]>([]);
  const [units, setUnits] = useState<CatalogUnit[]>([]);
  const [dosageForms, setDosageForms] = useState<DosageForm[]>([]);
  const [packBarcodes, setPackBarcodeState] = useState<Record<string, Record<string, string>>>({});
  const [priceHistory, setPriceHistory] = useState<Record<string, PriceChange[]>>({});

  const [resyncTick, setResyncTick] = useState(0);
  useEffect(() => {
    if (catQuery.data?.items) setCategories(catQuery.data.items);
  }, [catQuery.data, resyncTick]);
  useEffect(() => {
    if (brandQuery.data?.items) setBrands(brandQuery.data.items);
  }, [brandQuery.data, resyncTick]);
  useEffect(() => {
    if (unitQuery.data?.items) setUnits(unitQuery.data.items);
  }, [unitQuery.data, resyncTick]);
  useEffect(() => {
    if (dosageQuery.data?.items) setDosageForms(dosageQuery.data.items);
  }, [dosageQuery.data, resyncTick]);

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

  /**
   * When the server refuses a change, the screen must not keep showing it as if it was saved:
   * put every list back to the last server copy and ask the server again.
   */
  const serverQueries = [catQuery, brandQuery, unitQuery, dosageQuery];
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
      void req.unwrap().catch(failed(`Category "${c.nameEn}"`));
    },
    toggleCategory: (id) => {
      const cur = categories.find((c) => c.id === id);
      setCategories((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateCategory({ id, body: { isActive: !cur.isActive } }).unwrap().catch(failed("Category status"));
      }
    },
    deleteCategory: (id) => {
      setCategories((prev) => prev.filter((c) => c.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteCategoryMut(id).unwrap().catch(failed("Deleting the category"));
      }
    },
    saveSubcategory: (categoryId, s) => {
      const cat = categories.find((c) => c.id === categoryId);
      const exists = cat?.subcategories.some((x) => x.id === s.id);
      mapCategory(categoryId, (c) => ({ ...c, subcategories: upsert(c.subcategories, s) }));
      if (!hasToken || !isUuid(categoryId)) return;
      const body = { categoryId, nameEn: s.nameEn, nameBn: s.nameBn, slug: s.slug, isActive: s.isActive };
      const req = exists && isUuid(s.id) ? updateSubcategory({ id: s.id, body }) : createSubcategory(body);
      void req.unwrap().catch(failed(`Subcategory "${s.nameEn}"`));
    },
    toggleSubcategory: (categoryId, subId) => {
      const sub = categories.find((c) => c.id === categoryId)?.subcategories.find((s) => s.id === subId);
      mapCategory(categoryId, (c) => ({ ...c, subcategories: toggle(c.subcategories, subId) }));
      if (hasToken && sub && isUuid(subId)) {
        void updateSubcategory({ id: subId, body: { isActive: !sub.isActive } }).unwrap().catch(failed("Subcategory status"));
      }
    },
    deleteSubcategory: (categoryId, subId) => {
      mapCategory(categoryId, (c) => ({ ...c, subcategories: c.subcategories.filter((s) => s.id !== subId) }));
      if (hasToken && isUuid(subId)) {
        void deleteSubcategoryMut(subId).unwrap().catch(failed("Deleting the subcategory"));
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
      void req.unwrap().catch(failed(`Brand "${b.name}"`));
    },
    toggleBrand: (id) => {
      const cur = brands.find((b) => b.id === id);
      setBrands((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateBrand({ id, body: { isActive: !cur.isActive } }).unwrap().catch(failed("Brand status"));
      }
    },
    deleteBrand: (id) => {
      setBrands((prev) => prev.filter((b) => b.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteBrandMut(id).unwrap().catch(failed("Deleting the brand"));
      }
    },

    saveUnit: (u) => {
      const exists = units.some((x) => x.id === u.id);
      setUnits((prev) => upsert(prev, u));
      if (!hasToken) return;
      const body = { nameEn: u.name, nameBn: u.nameBn, shortName: u.abbreviation, kind: u.kind, isActive: u.isActive };
      const req = exists && isUuid(u.id) ? updateUnit({ id: u.id, body }) : createUnit(body);
      void req.unwrap().catch(failed(`Unit "${u.name}"`));
    },
    toggleUnit: (id) => {
      const cur = units.find((u) => u.id === id);
      setUnits((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateUnit({ id, body: { isActive: !cur.isActive } }).unwrap().catch(failed("Unit status"));
      }
    },
    deleteUnit: (id) => {
      setUnits((prev) => prev.filter((u) => u.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteUnitMut(id).unwrap().catch(failed("Deleting the unit"));
      }
    },

    saveDosageForm: (d) => {
      const exists = dosageForms.some((x) => x.id === d.id);
      setDosageForms((prev) => upsert(prev, d));
      if (!hasToken) return;
      const body = { nameEn: d.name, nameBn: d.nameBn, defaultBaseUnit: d.defaultBaseUnit, isActive: d.isActive };
      const req = exists && isUuid(d.id) ? updateDosageForm({ id: d.id, body }) : createDosageForm(body);
      void req.unwrap().catch(failed(`Dosage form "${d.name}"`));
    },
    toggleDosageForm: (id) => {
      const cur = dosageForms.find((d) => d.id === id);
      setDosageForms((prev) => toggle(prev, id));
      if (hasToken && cur && isUuid(id)) {
        void updateDosageForm({ id, body: { isActive: !cur.isActive } }).unwrap().catch(failed("Dosage form status"));
      }
    },
    deleteDosageForm: (id) => {
      setDosageForms((prev) => prev.filter((d) => d.id !== id));
      if (hasToken && isUuid(id)) {
        void deleteDosageFormMut(id).unwrap().catch(failed("Deleting the dosage form"));
      }
    },

    packBarcodes,
    setPackBarcodes,
    priceHistory,
    recordPrice,
  };

  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}
