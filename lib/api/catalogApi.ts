import type { Category, InventoryItem, Subcategory } from "@/lib/types";
import type { CatalogBrand, CatalogUnit, DosageForm } from "@/lib/db/catalog-data";
import { baseApi, listQuery, pageTags, unwrap, unwrapPage } from "./baseApi";
import type { ApiEnvelope, ListArgs, Paged } from "./types";

export interface PriceChangeEntry {
  id?: string;
  at: string;
  by: string;
  costPrice: number;
  sellingPrice: number;
  mrp: number;
  note: string;
}

export interface ApiProduct {
  id: string;
  sku: string;
  categoryId: string;
  subcategoryId?: string | null;
  brandId: string;
  nameEn: string;
  nameBn?: string | null;
  genericName: string;
  medicineType: string;
  strength?: string | null;
  dosageForm?: string | null;
  dgdaRegNo?: string | null;
  barcode?: string | null;
  baseUnit: string;
  packUnit: string;
  unitsPerPack: number;
  mrp: number;
  basePurchasePrice: number;
  baseSellingPrice: number;
  vatPct: number;
  maxDiscountPct: number;
  minOrderQty: number;
  reorderLevel: number;
  minStockLevel: number;
  maxStockLevel: number;
  avgDailySales: number;
  leadTimeDays: number;
  defaultSupplierId?: string | null;
  defaultWarehouseId?: string | null;
  defaultLocation?: string | null;
  isPrescriptionRequired: boolean;
  isControlled: boolean;
  isColdChain: boolean;
  storageCondition?: string | null;
  visibleTo?: string[] | null;
  imageUrl?: string | null;
  imageUrls?: string[];
  description?: string | null;
  status: "ACTIVE" | "DRAFT" | "INACTIVE";
  isActive: boolean;
  category: string;
  brand: string;
  totalStockUnits: number;
  createdAt?: string;
  packSizes?: Array<{
    id: string;
    packNameEn: string;
    packNameBn: string;
    multiplierToBase: number;
    packMrp: number;
    packSellingPrice: number;
    isBase?: boolean;
    isDefault: boolean;
    isSellable?: boolean;
    isPurchaseUnit?: boolean;
    barcode?: string | null;
  }>;
  quantityPricingTiers?: Array<{
    id?: string;
    packSizeId?: string | null;
    minQuantity: number;
    maxQuantity: number | null;
    unitPrice: number;
    discountPct: number;
  }>;
}

/** Converts an API product record to the admin UI's InventoryItem shape. */
export function apiProductToItem(p: ApiProduct): InventoryItem {
  const defaultPack = p.packSizes?.find((s) => s.isDefault);
  const allTiers = p.quantityPricingTiers ?? [];
  return {
    id: p.id,
    sku: p.sku,
    name: p.nameEn,
    nameBn: p.nameBn ?? undefined,
    genericName: p.genericName,
    brand: p.brand,
    category: p.category,
    medicineType: p.medicineType,
    strength: p.strength ?? undefined,
    dosageForm: p.dosageForm ?? undefined,
    dgdaRegNo: p.dgdaRegNo ?? undefined,
    barcode: p.barcode ?? undefined,
    description: p.description ?? undefined,
    baseUnit: p.baseUnit,
    packUnit: p.packUnit,
    unitsPerPack: p.unitsPerPack,
    costPrice: p.basePurchasePrice,
    sellingPrice: p.baseSellingPrice,
    mrp: p.mrp,
    vatPct: p.vatPct,
    maxDiscountPct: p.maxDiscountPct,
    minOrderQty: p.minOrderQty,
    reorderLevel: p.reorderLevel,
    minStockLevel: p.minStockLevel,
    maxStockLevel: p.maxStockLevel,
    avgDailySales: p.avgDailySales ?? 0,
    leadTimeDays: p.leadTimeDays ?? 3,
    supplierId: p.defaultSupplierId ?? "",
    defaultWarehouseId: p.defaultWarehouseId ?? undefined,
    defaultLocation: p.defaultLocation ?? undefined,
    isPrescriptionRequired: p.isPrescriptionRequired,
    isControlled: p.isControlled,
    isColdChain: p.isColdChain,
    storageCondition: p.storageCondition ?? "Cool & dry place (<25°C)",
    visibleTo: p.visibleTo as InventoryItem["visibleTo"],
    imageUrls: p.imageUrls?.length ? p.imageUrls : p.imageUrl ? [p.imageUrl] : [],
    status: p.status,
    isActive: p.isActive,
    createdAt: p.createdAt,
    packSizes: (p.packSizes ?? []).map((ps) => ({
      id: ps.id,
      packNameEn: ps.packNameEn,
      packNameBn: ps.packNameBn,
      multiplierToBase: ps.multiplierToBase,
      packMrp: ps.packMrp,
      packSellingPrice: ps.packSellingPrice,
      isDefault: ps.isDefault,
      isSellable: ps.isSellable,
      isPurchaseUnit: ps.isPurchaseUnit,
      barcode: ps.barcode ?? undefined,
      pricingTiers: allTiers
        .filter((t) => t.packSizeId === ps.id)
        .map((t) => ({
          minQuantity: t.minQuantity,
          maxQuantity: t.maxQuantity,
          unitPrice: t.unitPrice,
          discountPct: t.discountPct,
        })),
    })),
    pricingTiers: allTiers
      .filter((t) => !t.packSizeId || (defaultPack && t.packSizeId === defaultPack.id))
      .map((t) => ({
        minQuantity: t.minQuantity,
        maxQuantity: t.maxQuantity,
        unitPrice: t.unitPrice,
        discountPct: t.discountPct,
      })),
  };
}

const deriveSkuPrefix = (name: string) =>
  name.replace(/[^a-zA-Z0-9]/g, "").slice(0, 3).toUpperCase() || "BRD";

function mapBrand(raw: Record<string, unknown>): CatalogBrand {
  const name = String(raw.name ?? "");
  const skuPrefix = String(raw.skuPrefix ?? "").trim().toUpperCase() || deriveSkuPrefix(name);
  return {
    id: String(raw.id),
    name,
    slug: String(raw.slug ?? ""),
    skuPrefix,
    countryOfOrigin: String(raw.countryOfOrigin ?? "Bangladesh"),
    headquarters: String(raw.headquarters ?? ""),
    totalProductsCount: Number(raw.totalProductsCount ?? 0),
    establishedYear: raw.establishedYear != null ? Number(raw.establishedYear) : undefined,
    dgdaLicenseNo: raw.dgdaLicenseNo ? String(raw.dgdaLicenseNo) : undefined,
    description: raw.description ? String(raw.description) : undefined,
    isActive: Boolean(raw.isActive ?? true),
  };
}

export const catalogApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    /* Categories */
    categories: b.query<Paged<Category>, ListArgs | void>({
      query: (args) => listQuery("/categories", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Category[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Category", res),
    }),
    createCategory: b.mutation<Category, Partial<Category>>({
      query: (body) => ({ url: "/categories", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Category>) => unwrap(r),
      invalidatesTags: [{ type: "Category", id: "LIST" }],
    }),
    updateCategory: b.mutation<Category, { id: string; body: Partial<Category> }>({
      query: ({ id, body }) => ({ url: `/categories/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Category>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Category", id }, { type: "Category", id: "LIST" }],
    }),
    deleteCategory: b.mutation<void, string>({
      query: (id) => ({ url: `/categories/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Category", id: "LIST" }],
    }),

    /* Subcategories */
    createSubcategory: b.mutation<Subcategory, Partial<Subcategory> & { categoryId: string }>({
      query: (body) => ({ url: "/subcategories", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Subcategory>) => unwrap(r),
      invalidatesTags: [{ type: "Category", id: "LIST" }],
    }),
    updateSubcategory: b.mutation<Subcategory, { id: string; body: Partial<Subcategory> & { categoryId?: string } }>({
      query: ({ id, body }) => ({ url: `/subcategories/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Subcategory>) => unwrap(r),
      invalidatesTags: [{ type: "Category", id: "LIST" }],
    }),
    deleteSubcategory: b.mutation<void, string>({
      query: (id) => ({ url: `/subcategories/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Category", id: "LIST" }],
    }),

    /* Brands */
    brands: b.query<Paged<CatalogBrand>, ListArgs | void>({
      query: (args) => listQuery("/brands", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return { ...page, items: page.items.map(mapBrand) };
      },
      providesTags: (res) => pageTags("Brand", res),
    }),
    createBrand: b.mutation<CatalogBrand, Partial<CatalogBrand>>({
      query: (body) => ({ url: "/brands", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => mapBrand(unwrap(r)),
      invalidatesTags: [{ type: "Brand", id: "LIST" }],
    }),
    updateBrand: b.mutation<CatalogBrand, { id: string; body: Partial<CatalogBrand> }>({
      query: ({ id, body }) => ({ url: `/brands/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => mapBrand(unwrap(r)),
      invalidatesTags: (_r, _e, { id }) => [{ type: "Brand", id }, { type: "Brand", id: "LIST" }],
    }),
    deleteBrand: b.mutation<void, string>({
      query: (id) => ({ url: `/brands/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Brand", id: "LIST" }],
    }),

    /* Units */
    units: b.query<Paged<CatalogUnit>, ListArgs | void>({
      query: (args) => listQuery("/units", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return {
          ...page,
          items: page.items.map((u) => ({
            id: String(u.id),
            name: String(u.nameEn ?? u.name ?? ""),
            nameBn: String(u.nameBn ?? ""),
            abbreviation: String(u.shortName ?? u.abbreviation ?? ""),
            kind: (u.kind as CatalogUnit["kind"]) ?? "BOTH",
            isActive: Boolean(u.isActive ?? true),
          })),
        };
      },
      providesTags: (res) => pageTags("Unit", res),
    }),
    createUnit: b.mutation<CatalogUnit, { nameEn: string; nameBn: string; shortName: string; kind: CatalogUnit["kind"]; isActive: boolean }>({
      query: (body) => ({ url: "/units", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => {
        const u = unwrap(r);
        return {
          id: String(u.id),
          name: String(u.nameEn ?? u.name ?? ""),
          nameBn: String(u.nameBn ?? ""),
          abbreviation: String(u.shortName ?? u.abbreviation ?? ""),
          kind: (u.kind as CatalogUnit["kind"]) ?? "BOTH",
          isActive: Boolean(u.isActive ?? true),
        };
      },
      invalidatesTags: [{ type: "Unit", id: "LIST" }],
    }),
    updateUnit: b.mutation<CatalogUnit, { id: string; body: Partial<{ nameEn: string; nameBn: string; shortName: string; kind: CatalogUnit["kind"]; isActive: boolean }> }>({
      query: ({ id, body }) => ({ url: `/units/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => {
        const u = unwrap(r);
        return {
          id: String(u.id),
          name: String(u.nameEn ?? u.name ?? ""),
          nameBn: String(u.nameBn ?? ""),
          abbreviation: String(u.shortName ?? u.abbreviation ?? ""),
          kind: (u.kind as CatalogUnit["kind"]) ?? "BOTH",
          isActive: Boolean(u.isActive ?? true),
        };
      },
      invalidatesTags: (_r, _e, { id }) => [{ type: "Unit", id }, { type: "Unit", id: "LIST" }],
    }),
    deleteUnit: b.mutation<void, string>({
      query: (id) => ({ url: `/units/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "Unit", id: "LIST" }],
    }),

    /* Dosage forms */
    dosageForms: b.query<Paged<DosageForm>, ListArgs | void>({
      query: (args) => listQuery("/dosage-forms", args ?? undefined),
      transformResponse: (r: ApiEnvelope<Array<Record<string, unknown>>>) => {
        const page = unwrapPage(r);
        return {
          ...page,
          items: page.items.map((d) => ({
            id: String(d.id),
            name: String(d.nameEn ?? d.name ?? ""),
            nameBn: String(d.nameBn ?? ""),
            defaultBaseUnit: String(d.defaultBaseUnit ?? ""),
            isActive: Boolean(d.isActive ?? true),
          })),
        };
      },
      providesTags: (res) => pageTags("DosageForm", res),
    }),
    createDosageForm: b.mutation<DosageForm, { nameEn: string; nameBn: string; defaultBaseUnit: string; isActive: boolean }>({
      query: (body) => ({ url: "/dosage-forms", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => {
        const d = unwrap(r);
        return {
          id: String(d.id),
          name: String(d.nameEn ?? d.name ?? ""),
          nameBn: String(d.nameBn ?? ""),
          defaultBaseUnit: String(d.defaultBaseUnit ?? ""),
          isActive: Boolean(d.isActive ?? true),
        };
      },
      invalidatesTags: [{ type: "DosageForm", id: "LIST" }],
    }),
    updateDosageForm: b.mutation<DosageForm, { id: string; body: Partial<{ nameEn: string; nameBn: string; defaultBaseUnit: string; isActive: boolean }> }>({
      query: ({ id, body }) => ({ url: `/dosage-forms/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<Record<string, unknown>>) => {
        const d = unwrap(r);
        return {
          id: String(d.id),
          name: String(d.nameEn ?? d.name ?? ""),
          nameBn: String(d.nameBn ?? ""),
          defaultBaseUnit: String(d.defaultBaseUnit ?? ""),
          isActive: Boolean(d.isActive ?? true),
        };
      },
      invalidatesTags: (_r, _e, { id }) => [{ type: "DosageForm", id }, { type: "DosageForm", id: "LIST" }],
    }),
    deleteDosageForm: b.mutation<void, string>({
      query: (id) => ({ url: `/dosage-forms/${id}`, method: "DELETE" }),
      invalidatesTags: [{ type: "DosageForm", id: "LIST" }],
    }),

    /* Products */
    products: b.query<Paged<ApiProduct>, ListArgs | void>({
      query: (args) => listQuery("/products", args ?? undefined),
      transformResponse: (r: ApiEnvelope<ApiProduct[]>) => unwrapPage(r),
      providesTags: (res) => pageTags("Product", res),
    }),
    product: b.query<ApiProduct, string>({
      query: (id) => `/products/${id}`,
      transformResponse: (r: ApiEnvelope<ApiProduct>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "Product", id }],
    }),
    createProduct: b.mutation<ApiProduct, Record<string, unknown>>({
      query: (body) => ({ url: "/products", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<ApiProduct>) => unwrap(r),
      invalidatesTags: [{ type: "Product", id: "LIST" }, { type: "Batch", id: "LIST" }, { type: "Movement", id: "LIST" }],
    }),
    updateProduct: b.mutation<ApiProduct, { id: string; body: Record<string, unknown> }>({
      query: ({ id, body }) => ({ url: `/products/${id}`, method: "PATCH", body }),
      transformResponse: (r: ApiEnvelope<ApiProduct>) => unwrap(r),
      invalidatesTags: (_r, _e, { id }) => [
        { type: "Product", id },
        { type: "Product", id: "LIST" },
        { type: "PriceHistory", id },
      ],
    }),
    deleteProduct: b.mutation<void, string>({
      query: (id) => ({ url: `/products/${id}`, method: "DELETE" }),
      invalidatesTags: (_r, _e, id) => [{ type: "Product", id }, { type: "Product", id: "LIST" }],
    }),

    /* Price history */
    priceHistory: b.query<PriceChangeEntry[], string>({
      query: (productId) => `/products/${productId}/price-history`,
      transformResponse: (r: ApiEnvelope<PriceChangeEntry[]>) => unwrap(r),
      providesTags: (_r, _e, id) => [{ type: "PriceHistory", id }],
    }),
    recordPriceChange: b.mutation<PriceChangeEntry, { productId: string; body: Omit<PriceChangeEntry, "at" | "by" | "id"> }>({
      query: ({ productId, body }) => ({ url: `/products/${productId}/price-history`, method: "POST", body }),
      transformResponse: (r: ApiEnvelope<PriceChangeEntry>) => unwrap(r),
      invalidatesTags: (_r, _e, { productId }) => [{ type: "PriceHistory", id: productId }],
    }),
  }),
});

export const {
  useCategoriesQuery,
  useCreateCategoryMutation,
  useUpdateCategoryMutation,
  useDeleteCategoryMutation,
  useCreateSubcategoryMutation,
  useUpdateSubcategoryMutation,
  useDeleteSubcategoryMutation,
  useBrandsQuery,
  useCreateBrandMutation,
  useUpdateBrandMutation,
  useDeleteBrandMutation,
  useUnitsQuery,
  useCreateUnitMutation,
  useUpdateUnitMutation,
  useDeleteUnitMutation,
  useDosageFormsQuery,
  useCreateDosageFormMutation,
  useUpdateDosageFormMutation,
  useDeleteDosageFormMutation,
  useProductsQuery,
  useProductQuery,
  useCreateProductMutation,
  useUpdateProductMutation,
  useDeleteProductMutation,
  usePriceHistoryQuery,
  useRecordPriceChangeMutation,
} = catalogApi;
