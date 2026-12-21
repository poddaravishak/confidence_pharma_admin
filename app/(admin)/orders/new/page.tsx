"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  CircleAlert,
  CreditCard,
  Minus,
  PackagePlus,
  Plus,
  RotateCcw,
  ShieldAlert,
  Snowflake,
  Store,
  Tag,
  Trash2,
  TriangleAlert,
  UserPlus,
  UserRound,
} from "lucide-react";
import { Customer, InventoryItem, Order, PaymentChannel, QuantityPricingTier } from "@/lib/types";
import { buildOrderLine, isClosedStatus, orderTotals } from "@/lib/orders";
import { packLabel } from "@/lib/inventory";
import { UnitLevel, defaultSaleLevel, formatQty, pluralUnit, qtyText, sellableLevels, unitLevels } from "@/lib/units";
import { UnitSelect } from "@/components/units";
import { TierQuote, quoteTier, tierDiscountPct, tierRangeLabel, tierTable } from "@/lib/pricing";
import { useDeliveryRulesQuery } from "@/lib/api/ordersApi";
import { useSettingsQuery, useUpdateSettingSectionMutation } from "@/lib/api/adminApi";
import { apiErrorMessage } from "@/lib/api/types";
import { useAppStore } from "@/lib/store/AppStore";
import { useInventory } from "@/components/inventory/InventoryProvider";
import { AccessDenied } from "@/components/auth";
import { cn, formatCurrency } from "@/lib/utils";
import { Badge, Card, CardHeader, EmptyState, Field, PageHeader, SearchInput, Switch, btn, inputClass } from "@/components/ui";
import { CustomerFormModal } from "@/components/receivables/CustomerFormModal";
import { DELIVERY_TYPE_META, customerTypeLabel, isCreditMethod, methodForChannel } from "@/components/orders/shared";

type DeliveryType = NonNullable<Order["deliveryType"]>;

interface DraftLine {
  key: string;
  productId: string;
  /** Quantity in the chosen unit. */
  packs: number;
  /** Unit of the product's ladder (lib/units.ts). */
  levelId: string;
  manualDiscount: number;
  /** Optional manual override when a quantity pricing tier is active. null = follow tier. */
  discountOverride: number | null;
}

/** Stock of one product in base units (shared by every line of it). */
interface BaseStock {
  sellable: number;
  reserved: number;
  free: number;
  /** Base units asked for by all lines of this product in this order. */
  ordered: number;
}

const DEFAULT_ZONE = { zoneName: "Default delivery zone", minOrderForFreeDelivery: 5000, standardDeliveryFee: 100, expressDeliveryFee: 250 };
const COLD_CHAIN_SURCHARGE = 50;
const DEFAULT_MAX_DISCOUNT = 10;

const round2 = (n: number) => Math.round(n * 100) / 100;

interface DiscountSlab {
  minQty: number;
  maxQty: number | null;
  discountPct: number;
}

const EXAMPLE_DISCOUNT_SLABS: DiscountSlab[] = [
  { minQty: 1, maxQty: 100, discountPct: 0 },
  { minQty: 101, maxQty: 500, discountPct: 5 },
  { minQty: 501, maxQty: 1000, discountPct: 15 },
];

function matchSlab(slabs: DiscountSlab[], qty: number): DiscountSlab | undefined {
  return [...slabs]
    .sort((a, b) => a.minQty - b.minQty)
    .find((s) => qty >= s.minQty && (s.maxQty === null || qty <= s.maxQty));
}

function slabRangeLabel(s: DiscountSlab, unitName: string): string {
  const range =
    s.maxQty === null ? `${s.minQty}+` : s.minQty === s.maxQty ? `${s.minQty}` : `${s.minQty}–${s.maxQty}`;
  return `${range} ${pluralUnit(unitName, s.maxQty ?? 2)}`;
}

const VERIFICATION_META: Record<Customer["verificationStatus"], { label: string; badge: string }> = {
  APPROVED: { label: "KYC approved", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  PENDING: { label: "KYC pending", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  UNDER_REVIEW: { label: "KYC under review", badge: "bg-amber-50 text-amber-800 border-amber-200" },
  REJECTED: { label: "KYC rejected", badge: "bg-rose-50 text-rose-700 border-rose-200" },
  SUSPENDED: { label: "Suspended", badge: "bg-rose-50 text-rose-700 border-rose-200" },
};

/** Why a customer can't order (null when they can). */
function customerBlock(c: Customer): string | null {
  if (c.verificationStatus === "SUSPENDED") return "This account is suspended. Orders are blocked until a manager reactivates it.";
  if (c.verificationStatus === "REJECTED") return "KYC was rejected. The customer must resubmit documents before ordering.";
  if (c.verificationStatus !== "APPROVED" && !c.isExceptionApproval) return "KYC isn't approved yet. Approve the customer in Customers & KYC first.";
  return null;
}

const isSellable = (i: InventoryItem) => i.isActive && (i.status === undefined || i.status === "ACTIVE");

export default function NewOrderPage() {
  const router = useRouter();
  const { customers, orders, settings, can, createOrder, notify } = useAppStore();
  const zoneRules = useDeliveryRulesQuery().data ?? [];
  const serverSettingsQ = useSettingsQuery(undefined, { skip: !can("settings", "view") });
  const [saveSettingSection, { isLoading: savingSlabs }] = useUpdateSettingSectionMutation();
  const { items, itemById, stockByItem } = useInventory();

  const savedDiscounts = serverSettingsQ.data?.discounts ?? settings.discounts;
  const [slabsEnabled, setSlabsEnabled] = useState(false);
  const [discountSlabs, setDiscountSlabs] = useState<DiscountSlab[]>([]);
  const [slabsDirty, setSlabsDirty] = useState(false);
  const [slabsEditorOpen, setSlabsEditorOpen] = useState(false);
  const [slabsSynced, setSlabsSynced] = useState(false);

  React.useEffect(() => {
    if (slabsSynced || !savedDiscounts) return;
    setSlabsEnabled(Boolean(savedDiscounts.enabled));
    setDiscountSlabs(Array.isArray(savedDiscounts.slabs) ? savedDiscounts.slabs : []);
    setSlabsSynced(true);
  }, [savedDiscounts, slabsSynced]);

  const activeGlobalSlabs = useMemo(
    () =>
      slabsEnabled
        ? [...discountSlabs]
            .filter((s) => s.minQty >= 1 && Number.isFinite(s.discountPct))
            .sort((a, b) => a.minQty - b.minQty)
        : [],
    [slabsEnabled, discountSlabs]
  );

  const persistDiscountSlabs = async () => {
    const cleaned = [...discountSlabs]
      .filter((s) => s.minQty >= 1)
      .map((s) => ({
        minQty: Math.floor(s.minQty),
        maxQty: s.maxQty === null || !Number.isFinite(s.maxQty) ? null : Math.floor(s.maxQty),
        discountPct: Math.min(100, Math.max(0, Number(s.discountPct) || 0)),
      }))
      .sort((a, b) => a.minQty - b.minQty);
    setDiscountSlabs(cleaned);
    try {
      await saveSettingSection({
        section: "discounts",
        value: { enabled: slabsEnabled, slabs: cleaned },
      }).unwrap();
      setSlabsDirty(false);
      notify("Quantity discount rules saved.");
    } catch (err) {
      notify(apiErrorMessage(err, "Could not save discount rules."), "warning");
    }
  };

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [showAllCustomers, setShowAllCustomers] = useState(false);
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [deliveryType, setDeliveryType] = useState<DeliveryType>("STANDARD");
  const [applyDeliveryCharge, setApplyDeliveryCharge] = useState(false);
  const [chargeOverride, setChargeOverride] = useState<number | null>(null);
  const [showProfitDetails, setShowProfitDetails] = useState(false);
  const [payment, setPayment] = useState<PaymentChannel>("CASH");
  const [notes, setNotes] = useState("");
  const [triedSubmit, setTriedSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const canAddCustomer = can("customers", "create");

  const pickCustomer = (c: Customer) => {
    setCustomerId(c.id);
    setChargeOverride(null);
    if (c.creditLimit <= 0 && payment === "CREDIT") setPayment("CASH");
  };

  /** Prefill the new-customer form with what was typed in the search box. */
  const newCustomerDefaults = (() => {
    const q = customerQuery.trim();
    if (!q) return undefined;
    return /^[+\d\s-]{6,}$/.test(q) ? { phone: q } : { businessName: q };
  })();

  /* ---------- customer picker ---------- */
  const hiddenCustomers = customers.filter((c) => c.verificationStatus !== "APPROVED").length;
  const customerResults = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return customers
      .filter((c) => showAllCustomers || c.verificationStatus === "APPROVED")
      .filter(
        (c) =>
          !q ||
          `${c.businessName} ${c.ownerName} ${c.address.upazilaArea}`.toLowerCase().includes(q) ||
          (digits.length >= 3 && c.phone.replace(/\D/g, "").includes(digits))
      )
      .slice(0, 8);
  }, [customers, customerQuery, showAllCustomers]);

  /** Credit tied up in open (undelivered) credit orders, per customer. */
  const openCredit = useMemo(() => {
    const m: Record<string, number> = {};
    for (const o of orders) {
      if (isClosedStatus(o.orderStatus) || !isCreditMethod(o.paymentMethod)) continue;
      m[o.customerId] = (m[o.customerId] ?? 0) + o.grandTotal;
    }
    return m;
  }, [orders]);

  const creditInfo = (c: Customer) => {
    const open = openCredit[c.id] ?? 0;
    return { open, available: Math.max(0, c.creditLimit - c.currentDue - open) };
  };

  /* ---------- stock reserved by open, not-yet-dispatched orders (base units) ---------- */
  const reserved = useMemo(() => {
    const m: Record<string, number> = {};
    for (const o of orders) {
      if (isClosedStatus(o.orderStatus)) continue;
      for (const l of o.items) {
        if (l.batchAllocations?.length) continue;
        const per = l.unitsPerPack ?? itemById[l.productId]?.unitsPerPack ?? 1;
        m[l.productId] = (m[l.productId] ?? 0) + l.quantity * per;
      }
    }
    return m;
  }, [orders, itemById]);

  /** Base units asked for per product across every line of this order. */
  const orderedBase = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of lines) {
      const item = itemById[l.productId];
      if (!item) continue;
      const level = unitLevels(item).find((u) => u.id === l.levelId) ?? defaultSaleLevel(item);
      m[l.productId] = (m[l.productId] ?? 0) + Math.max(0, Math.floor(l.packs || 0)) * level.factor;
    }
    return m;
  }, [lines, itemById]);

  /** Base units per product of the lines priced by the product tiers. */
  const inheritBase = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of lines) {
      const item = itemById[l.productId];
      if (!item) continue;
      const level = unitLevels(item).find((u) => u.id === l.levelId) ?? defaultSaleLevel(item);
      if (tierTable(item, level).countUnit.id !== defaultSaleLevel(item).id) continue;
      m[l.productId] = (m[l.productId] ?? 0) + Math.max(0, Math.floor(l.packs || 0)) * level.factor;
    }
    return m;
  }, [lines, itemById]);

  const baseStock = (item: InventoryItem): BaseStock => {
    const sellable = stockByItem[item.id]?.sellable ?? 0;
    const res = reserved[item.id] ?? 0;
    return { sellable, reserved: res, free: Math.max(0, sellable - res), ordered: orderedBase[item.id] ?? 0 };
  };

  /* ---------- product search ---------- */
  const productResults = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return [];
    return items
      .filter(isSellable)
      .filter((i) => !customer || !i.visibleTo?.length || i.visibleTo.includes(customer.customerType))
      .filter((i) => `${i.name} ${i.genericName} ${i.brand} ${i.sku}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [items, productQuery, customer]);

  const addProduct = (item: InventoryItem, levelId = defaultSaleLevel(item).id) => {
    setLines((prev) => {
      const hit = prev.find((l) => l.productId === item.id && l.levelId === levelId);
      if (hit) return prev.map((l) => (l.key === hit.key ? { ...l, packs: l.packs + 1 } : l));
      const isDefault = levelId === defaultSaleLevel(item).id;
      return [
        ...prev,
        {
          key: `${item.id}-${levelId}-${Date.now()}`,
          productId: item.id,
          levelId,
          packs: isDefault ? Math.max(1, item.minOrderQty ?? 1) : 1,
          manualDiscount: 0,
          discountOverride: null,
        },
      ];
    });
    setProductQuery("");
  };

  /** Change a line's unit; merges into an existing line of that unit. */
  const changeUnit = (key: string, levelId: string) =>
    setLines((prev) => {
      const line = prev.find((l) => l.key === key);
      if (!line) return prev;
      const twin = prev.find((l) => l.key !== key && l.productId === line.productId && l.levelId === levelId);
      if (twin) return prev.filter((l) => l.key !== key).map((l) => (l.key === twin.key ? { ...l, packs: l.packs + line.packs } : l));
      return prev.map((l) => (l.key === key ? { ...l, levelId } : l));
    });

  const patchLine = (key: string, patch: Partial<DraftLine>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  /* ---------- priced lines ---------- */
  const priced = lines
    .filter((l) => itemById[l.productId])
    .map((l) => {
      const item = itemById[l.productId];
      const levels = unitLevels(item);
      const level = levels.find((u) => u.id === l.levelId) ?? defaultSaleLevel(item);
      const sale = defaultSaleLevel(item);
      const qty = Math.max(1, Math.floor(l.packs || 0));
      // Own pack tiers count this unit; otherwise the product tiers count every
      // inheriting line of the product in the default unit (lib/pricing.ts).
      const quote = quoteTier(item, level, qty, inheritBase[item.id] ?? 0);
      const tier = quote.tier;
      const maxDisc = item.maxDiscountPct ?? DEFAULT_MAX_DISCOUNT;
      const matchedGlobalSlab =
        !tier && activeGlobalSlabs.length > 0 ? matchSlab(activeGlobalSlabs, qty) : undefined;
      const autoSource: "PRODUCT" | "GLOBAL" | null = tier
        ? "PRODUCT"
        : matchedGlobalSlab
          ? "GLOBAL"
          : null;
      const autoDiscountPct = tier
        ? quote.discountPct
        : matchedGlobalSlab
          ? matchedGlobalSlab.discountPct
          : 0;
      const isOverridden = l.discountOverride !== null && l.discountOverride !== undefined;
      const discountPct = isOverridden
        ? Math.min(Math.max(0, l.discountOverride!), 100)
        : autoSource
          ? autoDiscountPct
          : Math.min(Math.max(0, l.manualDiscount || 0), 100);
      const line = buildOrderLine(l.key, item, qty, discountPct, undefined, level.id);
      return {
        draft: l,
        item,
        level,
        sale,
        units: sellableLevels(item),
        quote,
        tier,
        maxDisc,
        discountPct,
        isOverridden,
        autoSource,
        autoDiscountPct,
        matchedGlobalSlab,
        globalSlabs: activeGlobalSlabs,
        line,
        stock: baseStock(item),
      };
    });

  const requiresCold = priced.some((p) => p.item.isColdChain);
  const effectiveType: DeliveryType = requiresCold ? "COLD_CHAIN" : deliveryType;

  /* ---------- delivery charge ---------- */
  const zone =
    (customer &&
      zoneRules.find(
        (z) => z.isActive && (z.areasCovered ?? []).some((a) => a.toLowerCase() === customer.address.upazilaArea.toLowerCase())
      )) ||
    DEFAULT_ZONE;
  const goodsNet = round2(priced.reduce((s, p) => s + p.line.lineTotal, 0));
  const defaultCharge =
    effectiveType === "EXPRESS"
      ? zone.expressDeliveryFee
      : effectiveType === "COLD_CHAIN"
        ? zone.standardDeliveryFee + COLD_CHAIN_SURCHARGE
        : goodsNet >= zone.minOrderForFreeDelivery
          ? 0
          : zone.standardDeliveryFee;
  const deliveryCharge = applyDeliveryCharge ? (chargeOverride ?? defaultCharge) : 0;

  const totals = orderTotals(
    priced.map((p) => p.line),
    deliveryCharge
  );
  const cogs = round2(priced.reduce((s, p) => s + p.line.cogsCost, 0));
  const margin = round2(goodsNet - cogs);
  const marginPct = goodsNet > 0 ? (margin / goodsNet) * 100 : 0;

  /* ---------- payment ---------- */
  const methods = settings.payments.filter((p) => p.enabled);
  const paymentEnabled = methods.some((m) => m.id === payment);
  const isCredit = payment === "CREDIT";
  const credit = customer ? creditInfo(customer) : null;
  const overLimit = Boolean(customer && isCredit && credit && totals.grandTotal > credit.available);
  const noCreditLine = Boolean(customer && isCredit && customer.creditLimit <= 0);

  /* ---------- validation ---------- */
  const errors: string[] = [];
  const warnings: string[] = [];
  const block = customer ? customerBlock(customer) : null;
  if (!customer) errors.push("Choose a customer.");
  else if (block) errors.push(block);
  if (!priced.length) errors.push("Add at least one product.");
  if (!paymentEnabled) errors.push("Choose a payment method.");
  if (noCreditLine) errors.push("This customer has no credit line. Choose cash or mobile payment.");
  else if (overLimit && settings.credit.blockOverLimitOrders)
    errors.push(`Order exceeds available credit by ${formatCurrency(totals.grandTotal - (credit?.available ?? 0))}. Over-limit credit orders are blocked in settings.`);
  else if (overLimit) warnings.push(`Order exceeds available credit by ${formatCurrency(totals.grandTotal - (credit?.available ?? 0))}.`);
  if (deliveryCharge < 0) errors.push("Delivery charge can't be negative.");
  const shortProducts = new Set(priced.filter((p) => p.stock.ordered > p.stock.free).map((p) => p.item.id));
  if (shortProducts.size)
    warnings.push(`${shortProducts.size} ${shortProducts.size === 1 ? "product exceeds" : "products exceed"} free stock and may be short at packing.`);
  if (customer?.isExceptionApproval && customer.verificationStatus !== "APPROVED")
    warnings.push("Customer is ordering under a KYC exception approval.");
  if (customer && !isCredit && customer.currentDue > customer.creditLimit && customer.creditLimit > 0)
    warnings.push(`Customer already owes ${formatCurrency(customer.currentDue)}, above their credit limit. Collect dues on delivery.`);

  const canConfirm = can("orders", "edit");

  const submit = async (confirm: boolean) => {
    setTriedSubmit(true);
    if (errors.length || !customer || submitting) return;
    setSubmitting(true);
    // Saved on the server first; on failure the reason is shown and the form stays as it is.
    const order = await createOrder({
      customerId: customer.id,
      lines: priced.map((p) => ({ productId: p.item.id, packs: p.line.quantity, discountPct: p.discountPct, levelId: p.level.id })),
      deliveryType: effectiveType,
      deliveryCharge,
      paymentMethod: methodForChannel(payment, settings.credit.defaultTermsDays),
      notes: notes.trim() || undefined,
      confirm,
    });
    if (!order) {
      setSubmitting(false);
      return;
    }
    notify(`${order.orderNumber} ${confirm ? "placed and confirmed" : "placed"} for ${customer.businessName}.`);
    router.push(`/orders/${order.id}`);
  };

  if (!can("orders", "create")) return <AccessDenied module="orders" />;

  return (
    <div className="space-y-5">
      <PageHeader
        breadcrumb={
          <Link href="/orders" className="hover:text-brand-primary hover:underline">
            Orders
          </Link>
        }
        title="New order"
        description="Take a phone or WhatsApp order for an approved customer."
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          {/* 1. Customer */}
          <Card>
            <CardHeader
              title="1. Customer"
              description="Pick an existing customer, or add a new one if they are not in the list yet."
              actions={
                !customer && canAddCustomer ? (
                  <button type="button" className={btn.primary} onClick={() => setAddingCustomer(true)}>
                    <UserPlus className="size-4" aria-hidden />
                    Add new customer
                  </button>
                ) : undefined
              }
            />
            <div className="p-4 sm:p-5">
              {customer ? (
                <SelectedCustomer
                  customer={customer}
                  credit={creditInfo(customer)}
                  block={block}
                  onChange={() => {
                    setCustomerId(null);
                    setChargeOverride(null);
                  }}
                />
              ) : (
                <div className="space-y-3">
                  <p className="text-sm font-medium text-apptext-primary">Find an existing customer</p>
                  <SearchInput value={customerQuery} onChange={setCustomerQuery} placeholder="Search by shop, owner, area or phone" />
                  {hiddenCustomers > 0 && (
                    <Switch
                      checked={showAllCustomers}
                      onChange={setShowAllCustomers}
                      label="Show unverified and suspended customers"
                      description={`${hiddenCustomers} hidden. They are shown for reference but can't order.`}
                    />
                  )}
                  {customerResults.length === 0 ? (
                    <div className="space-y-3">
                      <EmptyState
                        icon={UserRound}
                        title="No customers found"
                        description={canAddCustomer ? "Check the spelling, or add them as a new customer." : "Check the spelling or search by phone number."}
                      />
                      {canAddCustomer && (
                        <div className="flex justify-center">
                          <button type="button" className={btn.primary} onClick={() => setAddingCustomer(true)}>
                            <UserPlus className="size-4" aria-hidden />
                            Add {customerQuery.trim() ? `“${customerQuery.trim()}”` : "a new customer"}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {customerResults.map((c) => {
                        const ci = creditInfo(c);
                        const blocked = customerBlock(c);
                        return (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => pickCustomer(c)}
                              className="flex w-full flex-col gap-1 px-3 py-2.5 text-left transition hover:bg-surface sm:flex-row sm:items-center sm:justify-between"
                            >
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-apptext-primary">{c.businessName}</span>
                                  {blocked && <Badge className={VERIFICATION_META[c.verificationStatus].badge}>{VERIFICATION_META[c.verificationStatus].label}</Badge>}
                                </span>
                                <span className="block text-xs text-apptext-secondary">
                                  {customerTypeLabel(c.customerType)} · {c.address.upazilaArea} · <span className="tabular-nums">{c.phone}</span>
                                </span>
                              </span>
                              <span className="shrink-0 text-xs text-apptext-secondary sm:text-right">
                                Available credit
                                <span className="block font-semibold tabular-nums text-apptext-primary">{formatCurrency(ci.available)}</span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* 2. Products */}
          <Card>
            <CardHeader
              title="2. Products"
              description="Prices are per pack. Quantity tiers apply automatically; otherwise a manual discount up to the product's limit."
            />
            <div className="space-y-4 p-4 sm:p-5">
              <div>
                <SearchInput value={productQuery} onChange={setProductQuery} placeholder="Search product, generic, brand or SKU" />
                {productQuery.trim() && (
                  <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {productResults.length === 0 ? (
                      <li className="px-3 py-4 text-center text-sm text-apptext-secondary">No active product matches “{productQuery}”.</li>
                    ) : (
                      productResults.map((i) => {
                        const st = baseStock(i);
                        const sale = defaultSaleLevel(i);
                        const others = sellableLevels(i).filter((u) => u.id !== sale.id);
                        return (
                          <li key={i.id} className="flex flex-col sm:flex-row sm:items-center">
                            <button
                              type="button"
                              onClick={() => addProduct(i)}
                              className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:bg-surface"
                            >
                              <span className="min-w-0">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-apptext-primary">{i.name}</span>
                                  {i.isColdChain && <Snowflake className="size-3.5 text-sky-600" aria-label="Cold chain" />}
                                </span>
                                <span className="block truncate text-xs text-apptext-secondary">
                                  {i.genericName} · {i.brand} · {packLabel(i)}
                                </span>
                              </span>
                              <span className="shrink-0 text-right text-xs">
                                <span className="block font-semibold tabular-nums text-apptext-primary">
                                  {formatCurrency(sale.price)} <span className="font-normal text-apptext-secondary">/ {sale.name.toLowerCase()}</span>
                                </span>
                                <span className={cn("tabular-nums", st.free <= 0 ? "text-rose-600" : "text-apptext-secondary")}>
                                  {st.free <= 0 ? "Out of stock" : `${formatQty(st.free, i, "sale")} free`}
                                </span>
                              </span>
                              <Plus className="size-4 shrink-0 text-brand-primary" aria-hidden />
                            </button>
                            {others.length > 0 && st.free > 0 && (
                              <span className="flex shrink-0 flex-wrap gap-1 px-3 pb-2.5 sm:pb-0 sm:pl-0">
                                {others.map((u) => (
                                  <button
                                    key={u.id}
                                    type="button"
                                    onClick={() => addProduct(i, u.id)}
                                    className="rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 transition hover:border-brand-blue hover:text-brand-primary"
                                    aria-label={`Add ${i.name} by the ${u.name.toLowerCase()}`}
                                  >
                                    + {u.name} · {formatCurrency(u.price)}
                                  </button>
                                ))}
                              </span>
                            )}
                          </li>
                        );
                      })
                    )}
                  </ul>
                )}
              </div>

              {priced.length === 0 ? (
                <EmptyState icon={PackagePlus} title="No products yet" description="Search above and tap a product to add it to the order." />
              ) : (
                <ul className="space-y-3">
                  {priced.map((p) => (
                    <LineEditor
                      key={p.draft.key}
                      p={p}
                      onPacks={(n) => patchLine(p.draft.key, { packs: n })}
                      onUnit={(id) => changeUnit(p.draft.key, id)}
                      onDiscount={(n) =>
                        patchLine(
                          p.draft.key,
                          p.autoSource
                            ? { discountOverride: n }
                            : { manualDiscount: n, discountOverride: null }
                        )
                      }
                      onResetDiscount={() => patchLine(p.draft.key, { discountOverride: null })}
                      onRemove={() => removeLine(p.draft.key)}
                    />
                  ))}
                </ul>
              )}

              {/* Quantity-based discount rules (applies to any unit: Piece / Tablet / Strip / Box) */}
              <div className="rounded-xl border border-slate-200 bg-surface/60 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-apptext-primary">
                      <Tag className="size-4 text-brand-primary" aria-hidden />
                      Quantity-based discount rules
                    </p>
                    <p className="text-xs text-apptext-secondary">
                      {slabsEnabled && activeGlobalSlabs.length > 0
                        ? `${activeGlobalSlabs.length} active slab(s) — applies automatically to any Piece, Tablet, Strip or Box order line unless the product has its own tiers.`
                        : "Optional. Auto-apply discounts by quantity (e.g. 1–100: 0%, 101–500: 5%, 501–1000: 15%). You can always change any line manually."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Switch
                      checked={slabsEnabled}
                      onChange={(on) => {
                        setSlabsEnabled(on);
                        setSlabsDirty(true);
                        if (on) {
                          setSlabsEditorOpen(true);
                          if (discountSlabs.length === 0) setDiscountSlabs(EXAMPLE_DISCOUNT_SLABS.map((s) => ({ ...s })));
                        }
                      }}
                      label={slabsEnabled ? "On" : "Off"}
                    />
                    <button
                      type="button"
                      onClick={() => setSlabsEditorOpen((o) => !o)}
                      className={btn.small}
                    >
                      {slabsEditorOpen ? "Hide rules" : "Configure slabs"}
                    </button>
                  </div>
                </div>

                {!slabsEditorOpen && slabsEnabled && activeGlobalSlabs.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {activeGlobalSlabs.map((s, idx) => (
                      <span
                        key={`${s.minQty}-${s.maxQty ?? "max"}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-1 text-xs tabular-nums text-slate-700"
                      >
                        <span className="font-medium">
                          {s.maxQty === null ? `${s.minQty}+` : `${s.minQty}–${s.maxQty}`}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="font-semibold text-emerald-700">{s.discountPct}% off</span>
                      </span>
                    ))}
                  </div>
                )}

                {slabsEditorOpen && (
                  <div className="mt-3 space-y-2.5 border-t border-slate-200 pt-3">
                    {discountSlabs.length === 0 ? (
                      <p className="text-xs text-apptext-secondary">
                        No slabs yet. Load the example or add your own ranges below.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {discountSlabs.map((s, idx) => (
                          <div key={idx} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
                            <Field label={idx === 0 ? "From qty" : "From"}>
                              {(id) => (
                                <input
                                  id={id}
                                  type="number"
                                  min={1}
                                  className={cn(inputClass, "tabular-nums")}
                                  value={s.minQty}
                                  onChange={(e) => {
                                    const next = [...discountSlabs];
                                    next[idx] = { ...next[idx], minQty: Math.max(1, Math.floor(Number(e.target.value) || 1)) };
                                    setDiscountSlabs(next);
                                    setSlabsDirty(true);
                                  }}
                                />
                              )}
                            </Field>
                            <Field label={idx === 0 ? "To qty (blank = ∞)" : "To"}>
                              {(id) => (
                                <input
                                  id={id}
                                  type="number"
                                  min={1}
                                  placeholder="∞"
                                  className={cn(inputClass, "tabular-nums")}
                                  value={s.maxQty ?? ""}
                                  onChange={(e) => {
                                    const next = [...discountSlabs];
                                    const v = e.target.value.trim();
                                    next[idx] = { ...next[idx], maxQty: v === "" ? null : Math.max(1, Math.floor(Number(v) || 1)) };
                                    setDiscountSlabs(next);
                                    setSlabsDirty(true);
                                  }}
                                />
                              )}
                            </Field>
                            <Field label={idx === 0 ? "Discount %" : "%"}>
                              {(id) => (
                                <input
                                  id={id}
                                  type="number"
                                  min={0}
                                  max={100}
                                  step={0.5}
                                  className={cn(inputClass, "tabular-nums")}
                                  value={s.discountPct}
                                  onChange={(e) => {
                                    const next = [...discountSlabs];
                                    next[idx] = { ...next[idx], discountPct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) };
                                    setDiscountSlabs(next);
                                    setSlabsDirty(true);
                                  }}
                                />
                              )}
                            </Field>
                            <button
                              type="button"
                              aria-label="Remove slab"
                              onClick={() => {
                                setDiscountSlabs((prev) => prev.filter((_, i) => i !== idx));
                                setSlabsDirty(true);
                              }}
                              className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const lastMax = discountSlabs[discountSlabs.length - 1]?.maxQty ?? 0;
                          setDiscountSlabs((prev) => [
                            ...prev,
                            { minQty: lastMax + 1, maxQty: lastMax + 500, discountPct: 0 },
                          ]);
                          setSlabsDirty(true);
                        }}
                        className={btn.small}
                      >
                        <Plus className="size-3.5" aria-hidden />
                        Add slab
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDiscountSlabs(EXAMPLE_DISCOUNT_SLABS.map((s) => ({ ...s })));
                          setSlabsEnabled(true);
                          setSlabsDirty(true);
                        }}
                        className={btn.small}
                      >
                        Load example (1–100 / 101–500 / 501–1000)
                      </button>
                      {can("settings", "edit") && (
                        <button
                          type="button"
                          onClick={() => void persistDiscountSlabs()}
                          disabled={savingSlabs || !slabsDirty}
                          className={cn(btn.primary, "ml-auto py-1.5 text-xs")}
                        >
                          {savingSlabs ? "Saving…" : slabsDirty ? "Save rules" : "Saved"}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* 3. Delivery & payment */}
          <Card>
            <CardHeader title="3. Delivery and payment" />
            <div className="space-y-5 p-4 sm:p-5">
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-apptext-primary">Delivery type</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(Object.keys(DELIVERY_TYPE_META) as DeliveryType[]).map((t) => {
                    const m = DELIVERY_TYPE_META[t];
                    const Icon = m.icon;
                    const disabled = requiresCold && t !== "COLD_CHAIN";
                    const active = effectiveType === t;
                    return (
                      <label
                        key={t}
                        className={cn(
                          "flex cursor-pointer gap-2.5 rounded-xl border p-3 transition",
                          active ? "border-brand-primary bg-brand-light/40 ring-1 ring-brand-primary" : "border-slate-200 hover:bg-surface",
                          disabled && "cursor-not-allowed opacity-50"
                        )}
                      >
                        <input
                          type="radio"
                          name="delivery-type"
                          className="sr-only"
                          checked={active}
                          disabled={disabled}
                          onChange={() => {
                            setDeliveryType(t);
                            setChargeOverride(null);
                          }}
                        />
                        <Icon className={cn("mt-0.5 size-4 shrink-0", active ? "text-brand-primary" : "text-slate-400")} aria-hidden />
                        <span>
                          <span className="block text-sm font-medium text-apptext-primary">{m.label}</span>
                          <span className="block text-xs text-apptext-secondary">{m.hint}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {requiresCold && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-sky-800">
                    <Snowflake className="size-3.5" aria-hidden />
                    Cold chain is required because the order has refrigerated items.
                  </p>
                )}
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-3">
                  <Switch
                    checked={applyDeliveryCharge}
                    onChange={(on) => {
                      setApplyDeliveryCharge(on);
                      if (!on) setChargeOverride(null);
                    }}
                    label="Add delivery charge"
                    description={
                      applyDeliveryCharge
                        ? "Included in the order total."
                        : "Optional. Off by default (৳ 0 delivery fee)."
                    }
                  />
                  {applyDeliveryCharge && (
                    <Field
                      label="Delivery charge (৳)"
                      hint={
                        chargeOverride === null ? (
                          <>
                            {zone.zoneName}:{" "}
                            {effectiveType === "STANDARD"
                              ? `free over ${formatCurrency(zone.minOrderForFreeDelivery)}, else ${formatCurrency(zone.standardDeliveryFee)}`
                              : effectiveType === "EXPRESS"
                                ? `express ${formatCurrency(zone.expressDeliveryFee)}`
                                : `standard ${formatCurrency(zone.standardDeliveryFee)} + ${formatCurrency(COLD_CHAIN_SURCHARGE)} cold box`}
                          </>
                        ) : (
                          <button type="button" className="font-medium text-brand-primary hover:underline" onClick={() => setChargeOverride(null)}>
                            Reset to zone default ({formatCurrency(defaultCharge)})
                          </button>
                        )
                      }
                    >
                      {(id) => (
                        <input
                          id={id}
                          type="number"
                          min={0}
                          step={10}
                          inputMode="numeric"
                          className={cn(inputClass, "tabular-nums")}
                          value={deliveryCharge}
                          onChange={(e) => setChargeOverride(e.target.value === "" ? 0 : Number(e.target.value))}
                        />
                      )}
                    </Field>
                  )}
                </div>
                <Field label="Notes for packing and delivery" hint="Printed on the challan.">
                  {(id) => (
                    <textarea
                      id={id}
                      rows={2}
                      className={inputClass}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g. Call before arrival, long expiry only"
                    />
                  )}
                </Field>
              </div>

              <fieldset>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <legend className="text-sm font-medium text-apptext-primary">Payment method</legend>
                  <Link href="/settings/payments" className="text-xs font-medium text-brand-primary hover:underline">
                    Manage payment methods
                  </Link>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {methods.map((m) => {
                    const creditDisabled = m.id === "CREDIT" && customer !== null && customer.creditLimit <= 0;
                    const active = payment === m.id;
                    return (
                      <label
                        key={m.id}
                        className={cn(
                          "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 transition",
                          active ? "border-brand-primary bg-brand-light/40 ring-1 ring-brand-primary" : "border-slate-200 hover:bg-surface",
                          creditDisabled && "cursor-not-allowed opacity-50"
                        )}
                      >
                        <input
                          type="radio"
                          name="payment"
                          className="size-4 border-slate-300 text-brand-primary focus:ring-brand-blue"
                          checked={active}
                          disabled={creditDisabled}
                          onChange={() => setPayment(m.id)}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-apptext-primary">
                            {m.id === "CASH" ? "Cash on delivery" : m.id === "CREDIT" ? `Credit ${settings.credit.defaultTermsDays} days` : m.label}
                          </span>
                          {m.id === "CREDIT" && customer && (
                            <span className="block text-xs tabular-nums text-apptext-secondary">
                              {customer.creditLimit <= 0 ? "No credit line" : `${formatCurrency(creditInfo(customer).available)} available`}
                            </span>
                          )}
                          {m.accountRef && m.id !== "CREDIT" && <span className="block text-xs tabular-nums text-apptext-secondary">{m.accountRef}</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          </Card>
        </div>

        {/* Summary */}
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader title="Order summary" description={customer ? customer.businessName : "No customer selected"} />
            <div className="space-y-3 p-4 sm:p-5">
              <dl className="space-y-1.5 text-sm">
                <SumRow label={`Subtotal (${priced.length} ${priced.length === 1 ? "line" : "lines"})`} value={formatCurrency(totals.subtotal)} />
                <SumRow label="Discount" value={`− ${formatCurrency(totals.discount)}`} tone={totals.discount > 0 ? "text-emerald-700" : undefined} />
                {applyDeliveryCharge && (
                  <SumRow label={`Delivery (${DELIVERY_TYPE_META[effectiveType].label.toLowerCase()})`} value={deliveryCharge === 0 ? "Free" : formatCurrency(deliveryCharge)} />
                )}
                <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                  <dt className="font-semibold text-apptext-primary">Grand total</dt>
                  <dd className="text-xl font-bold tabular-nums text-brand-primary">{formatCurrency(totals.grandTotal)}</dd>
                </div>
                <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs text-apptext-secondary select-none">
                  <input
                    type="checkbox"
                    className="size-3.5 rounded border-slate-300 text-brand-primary focus:ring-brand-blue"
                    checked={showProfitDetails}
                    onChange={(e) => setShowProfitDetails(e.target.checked)}
                  />
                  Show margin &amp; COGS
                </label>
                {showProfitDetails && (
                  <>
                    <div className="flex justify-between text-xs text-apptext-secondary">
                      <dt>Gross margin on goods</dt>
                      <dd className={cn("tabular-nums font-medium", margin < 0 ? "text-rose-600" : "text-emerald-700")}>
                        {formatCurrency(margin)} · {marginPct.toFixed(1)}%
                      </dd>
                    </div>
                    <div className="flex justify-between text-xs text-apptext-secondary">
                      <dt title="Cost of Goods Sold — purchase cost of these items">COGS (purchase cost)</dt>
                      <dd className="tabular-nums">{formatCurrency(cogs)}</dd>
                    </div>
                  </>
                )}
              </dl>

              {customer && isCredit && credit && (
                <div className={cn("rounded-lg px-3 py-2 text-xs", overLimit ? "bg-rose-50 text-rose-800" : "bg-surface text-apptext-secondary")}>
                  <p className="flex items-center gap-1.5 font-medium">
                    <CreditCard className="size-3.5" aria-hidden />
                    Credit check
                  </p>
                  <p className="mt-0.5 tabular-nums">
                    {formatCurrency(totals.grandTotal)} of {formatCurrency(credit.available)} available
                    {overLimit ? " — over limit" : ""}
                  </p>
                </div>
              )}

              {(triedSubmit ? errors : []).length > 0 && (
                <ul role="alert" className="space-y-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {errors.map((e) => (
                    <li key={e} className="flex gap-1.5">
                      <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {e}
                    </li>
                  ))}
                </ul>
              )}
              {warnings.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {warnings.map((w) => (
                    <li key={w} className="flex gap-1.5">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {w}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-col gap-2">
                {canConfirm && (
                  <button className={btn.primary} onClick={() => submit(true)} disabled={submitting || (triedSubmit && errors.length > 0)}>
                    <BadgeCheck className="size-4" aria-hidden />
                    Place & confirm
                  </button>
                )}
                <button
                  className={canConfirm ? btn.secondary : btn.primary}
                  onClick={() => submit(false)}
                  disabled={submitting || (triedSubmit && errors.length > 0)}
                >
                  Place order
                </button>
                <Link href="/orders" className={btn.ghost}>
                  Cancel
                </Link>
              </div>
              <p className="text-xs text-apptext-secondary">
                Stock is picked FEFO and issued when the order is dispatched on a delivery run.
              </p>
            </div>
          </Card>
        </aside>
      </div>

      {addingCustomer && (
        <CustomerFormModal
          defaults={newCustomerDefaults}
          onClose={() => setAddingCustomer(false)}
          onSaved={(c) => {
            pickCustomer(c);
            setCustomerQuery("");
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pieces                                                              */
/* ------------------------------------------------------------------ */

function SumRow({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-apptext-secondary">{label}</dt>
      <dd className={cn("tabular-nums text-apptext-primary", tone)}>{value}</dd>
    </div>
  );
}

function SelectedCustomer({
  customer: c,
  credit,
  block,
  onChange,
}: {
  customer: Customer;
  credit: { open: number; available: number };
  block: string | null;
  onChange: () => void;
}) {
  const v = VERIFICATION_META[c.verificationStatus];
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand-primary">
            <Store className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-apptext-primary">{c.businessName}</p>
            <p className="text-xs text-apptext-secondary">
              {customerTypeLabel(c.customerType)} · {c.ownerName} · <span className="tabular-nums">{c.phone}</span>
            </p>
            <p className="text-xs text-apptext-secondary">{c.address.fullAddress}</p>
            <div className="mt-1">
              <Badge className={v.badge}>{v.label}</Badge>
            </div>
          </div>
        </div>
        <button type="button" className={btn.small} onClick={onChange}>
          Change
        </button>
      </div>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Credit limit", formatCurrency(c.creditLimit)],
          ["Current due", formatCurrency(c.currentDue)],
          ["Open credit orders", formatCurrency(credit.open)],
          ["Available credit", formatCurrency(credit.available)],
        ].map(([k, val], i) => (
          <div key={k} className={cn("rounded-lg bg-surface px-3 py-2", i === 3 && "bg-brand-light/50")}>
            <dt className="text-xs text-apptext-secondary">{k}</dt>
            <dd className={cn("text-sm font-semibold tabular-nums", i === 3 ? "text-brand-primary" : "text-apptext-primary")}>{val}</dd>
          </div>
        ))}
      </dl>
      {block && (
        <p role="alert" className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {block}
        </p>
      )}
    </div>
  );
}

interface PricedLine {
  draft: DraftLine;
  item: InventoryItem;
  /** Unit this line is ordered in. */
  level: UnitLevel;
  /** The product's default sale unit (tiers count in it). */
  sale: UnitLevel;
  /** Units customers may order in. */
  units: UnitLevel[];
  quote: TierQuote;
  tier?: QuantityPricingTier;
  maxDisc: number;
  discountPct: number;
  isOverridden: boolean;
  autoSource: "PRODUCT" | "GLOBAL" | null;
  autoDiscountPct: number;
  matchedGlobalSlab?: DiscountSlab;
  globalSlabs: DiscountSlab[];
  line: ReturnType<typeof buildOrderLine>;
  stock: BaseStock;
}

function LineEditor({
  p,
  onPacks,
  onUnit,
  onDiscount,
  onResetDiscount,
  onRemove,
}: {
  p: PricedLine;
  onPacks: (n: number) => void;
  onUnit: (levelId: string) => void;
  onDiscount: (n: number) => void;
  onResetDiscount: () => void;
  onRemove: () => void;
}) {
  const { item, line, stock, tier, level, sale } = p;
  const unit = level.name;
  const base = item.baseUnit;
  const lineBase = line.quantity * level.factor;
  // Stock is shared by every line of this product, so compare the product total.
  const overFree = stock.ordered > stock.free;
  const overSellable = stock.ordered > stock.sellable;
  const otherLinesBase = stock.ordered - lineBase;
  const maxHere = Math.max(0, Math.floor((stock.sellable - otherLinesBase) / level.factor));
  const saleEquivalent = lineBase / sale.factor;
  const belowMin = level.id === sale.id && item.minOrderQty !== undefined && line.quantity < item.minOrderQty;
  const aboveMax = p.discountPct > p.maxDisc && p.maxDisc > 0;
  const { table, next } = p.quote;
  const countName = table.countUnit.name;
  const ownPackTiers = table.countUnit.id === level.id && level.id !== sale.id;
  const hasProductTiers = table.tiers.length > 0;
  const hasGlobalSlabs = !hasProductTiers && p.globalSlabs.length > 0;

  const unitCost = round2(item.costPrice * level.factor);
  const unitSale = round2(line.unitPrice * (1 - p.discountPct / 100));
  const unitBaseSale = level.factor > 0 ? round2(unitSale / level.factor) : unitSale;
  const lineProfit = round2(line.lineTotal - line.cogsCost);
  const profitPct = line.lineTotal > 0 ? (lineProfit / line.lineTotal) * 100 : 0;
  const remainingBase = stock.free - stock.ordered;
  const packQtyInStock = sale.factor > 1 ? Math.floor(stock.sellable / sale.factor) : null;
  const remPackLabel = sale.factor > 1 && remainingBase >= 0 ? formatQty(remainingBase, item, "sale") : null;

  return (
    <li className="rounded-xl border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 font-medium text-apptext-primary">
            {item.name}
            {item.isColdChain && (
              <Badge className="border-sky-200 bg-sky-50 text-sky-800">
                <Snowflake className="size-3" aria-hidden />
                Cold chain
              </Badge>
            )}
            {item.isPrescriptionRequired && <Badge className="border-slate-200 bg-slate-50 text-slate-600">Rx</Badge>}
          </p>
          <p className="text-xs text-apptext-secondary">
            {level.isBase ? `Selling per ${base.toLowerCase()}` : `Selling per ${unit.toLowerCase()} (×${level.factor.toLocaleString("en-US")} ${pluralUnit(base, level.factor).toLowerCase()})`}
            {" · "}
            {formatCurrency(unitSale)}/{unit.toLowerCase()}
            {!level.isBase && ` (${formatCurrency(unitBaseSale)}/${base.toLowerCase()})`}
            {level.isBase && sale.factor > 1 && ` · ${packLabel(item)}`}
          </p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.name} (${unit})`}
          className="-m-1 rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-[auto_auto_minmax(0,1fr)_auto] sm:items-end">
        <div>
          <span className="mb-1.5 block text-xs font-medium text-apptext-secondary">
            Quantity ({pluralUnit(unit, line.quantity).toLowerCase()})
          </span>
          <div className="flex items-center">
            <button
              type="button"
              aria-label="Decrease quantity"
              className="rounded-l-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              disabled={line.quantity <= 1}
              onClick={() => onPacks(Math.max(1, line.quantity - 1))}
            >
              <Minus className="size-4" />
            </button>
            <input
              type="number"
              min={1}
              inputMode="numeric"
              aria-label={`Quantity of ${item.name} in ${pluralUnit(unit, 2).toLowerCase()}`}
              className="w-16 border-y border-slate-200 px-2 py-[7px] text-center text-sm tabular-nums focus:border-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              value={p.draft.packs}
              onChange={(e) => onPacks(Math.max(0, Math.floor(Number(e.target.value))))}
              onBlur={() => p.draft.packs < 1 && onPacks(1)}
            />
            <button
              type="button"
              aria-label="Increase quantity"
              className="rounded-r-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
              onClick={() => onPacks(line.quantity + 1)}
            >
              <Plus className="size-4" />
            </button>
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-apptext-secondary">Unit</span>
          <UnitSelect item={item} levels={p.units} value={level.id} onChange={onUnit} ariaLabel={`Unit for ${item.name}`} className="py-[7px]" />
        </div>

        <div className="col-span-2 sm:col-span-1">
          <Field
            label={
              p.autoSource
                ? p.isOverridden
                  ? `Discount % (custom · auto ${p.autoDiscountPct}%)`
                  : `Discount % (auto: ${p.autoDiscountPct}%)`
                : "Discount % (optional)"
            }
            error={aboveMax ? `Above product limit (${p.maxDisc}%) — allowed for admin` : undefined}
          >
            {(id) => (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  id={id}
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  inputMode="decimal"
                  className={cn(
                    inputClass,
                    "tabular-nums sm:max-w-[7rem]",
                    p.isOverridden && p.autoSource && "border-amber-400 bg-amber-50/40"
                  )}
                  value={p.discountPct}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "") {
                      if (p.autoSource) onResetDiscount();
                      else onDiscount(0);
                    } else {
                      onDiscount(Math.min(100, Math.max(0, Number(raw) || 0)));
                    }
                  }}
                />
                {p.isOverridden && p.autoSource && (
                  <button
                    type="button"
                    onClick={onResetDiscount}
                    title={`Reset to auto discount (${p.autoDiscountPct}%)`}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-brand-primary hover:bg-brand-light/50"
                  >
                    <RotateCcw className="size-3" aria-hidden />
                    Use {p.autoDiscountPct}%
                  </button>
                )}
              </div>
            )}
          </Field>
        </div>

        <div className="col-span-2 text-right sm:col-span-1">
          <span className="block text-xs text-apptext-secondary">Line total</span>
          <span className="text-base font-semibold tabular-nums text-apptext-primary">{formatCurrency(line.lineTotal)}</span>
        </div>
      </div>

      {/* Stock & unit count */}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
        <span className="rounded-md bg-brand-light/60 px-2 py-0.5 font-medium tabular-nums text-brand-primary">
          {qtyText(line.quantity, unit)} = {qtyText(lineBase, base)}
          {!level.isBase && level.id !== sale.id && sale.factor > 1 && ` (${Number.isInteger(saleEquivalent) ? saleEquivalent : saleEquivalent.toFixed(2)} ${sale.name.toLowerCase()})`}
        </span>
        <span className={cn("tabular-nums", overSellable ? "text-rose-600" : overFree ? "text-amber-700" : "text-apptext-secondary")}>
          Stock: <strong className="font-semibold text-apptext-primary">{qtyText(stock.sellable, base)}</strong>
          {packQtyInStock !== null && ` (${formatQty(stock.sellable, item, "sale")})`}
          {stock.reserved > 0 && ` · ${qtyText(stock.reserved, base)} reserved`}
        </span>
        {!overFree && (
          <span className="tabular-nums text-apptext-secondary">
            After order: <strong className="font-medium text-apptext-primary">{qtyText(Math.max(0, remainingBase), base)}</strong>
            {remPackLabel && remainingBase > 0 && ` (${remPackLabel})`}
          </span>
        )}
        {overSellable ? (
          <span className="flex items-center gap-1 font-medium text-rose-600">
            <TriangleAlert className="size-3.5" aria-hidden />
            Only {qtyText(maxHere, unit)} left for this line
          </span>
        ) : overFree ? (
          <span className="flex items-center gap-1 font-medium text-amber-700">
            <TriangleAlert className="size-3.5" aria-hidden />
            Exceeds free stock ({qtyText(stock.free, base)})
          </span>
        ) : null}
        {belowMin && <span className="font-medium text-amber-700">Minimum order is {item.minOrderQty}</span>}
        {next && (
          <span className="flex items-center gap-1 text-brand-primary">
            <Tag className="size-3" aria-hidden />
            Add {qtyText(next.more, countName).toLowerCase()} for {next.discountPct}% off
            {!ownPackTiers && level.id !== sale.id && ` (${table.countUnit.name.toLowerCase()} tiers)`}
          </span>
        )}
      </div>

      {/* Quantity-based discount slabs (product tiers OR global rules — click any slab to jump to its min qty) */}
      {(hasProductTiers || hasGlobalSlabs) && (
        <div className="mt-2.5 rounded-lg border border-emerald-200/70 bg-emerald-50/40 px-3 py-2">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-emerald-900">
              <Tag className="size-3.5 text-emerald-700" aria-hidden />
              Quantity discount slabs ({hasProductTiers ? (ownPackTiers ? unit : countName) : `${unit} · global rule`})
            </span>
            {p.isOverridden && p.autoSource ? (
              <span className="font-medium text-amber-700">
                Manual override: {p.discountPct}% (slab was {p.autoDiscountPct}%)
              </span>
            ) : p.autoSource === "PRODUCT" && tier ? (
              <span className="text-emerald-700">
                Active: {tierRangeLabel(tier, countName)} → {p.discountPct}% off
              </span>
            ) : p.autoSource === "GLOBAL" && p.matchedGlobalSlab ? (
              <span className="text-emerald-700">
                Active: {slabRangeLabel(p.matchedGlobalSlab, unit)} → {p.discountPct}% off
              </span>
            ) : (
              <span className="text-apptext-secondary">Below first discount slab</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {hasProductTiers
              ? table.tiers.map((t, idx) => {
                  const disc = tierDiscountPct(t, table.listPrice);
                  const isActive =
                    tier !== undefined &&
                    t.minQuantity === tier.minQuantity &&
                    t.maxQuantity === tier.maxQuantity;
                  const targetQty =
                    ownPackTiers || level.id === sale.id
                      ? t.minQuantity
                      : Math.max(1, Math.ceil((t.minQuantity * table.countUnit.factor) / level.factor));
                  return (
                    <button
                      key={`${t.minQuantity}-${t.maxQuantity ?? "max"}-${idx}`}
                      type="button"
                      onClick={() => onPacks(targetQty)}
                      title={`Click to set quantity to ${targetQty} ${pluralUnit(unit, targetQty).toLowerCase()}`}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs tabular-nums transition",
                        isActive
                          ? "border-emerald-500 bg-emerald-600 font-semibold text-white shadow-sm"
                          : "border-emerald-200 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                      )}
                    >
                      <span>{tierRangeLabel(t, countName)}</span>
                      <span className={isActive ? "text-emerald-100" : "text-slate-400"}>→</span>
                      <span className={cn("font-semibold", isActive ? "text-white" : disc > 0 ? "text-emerald-700" : "text-slate-500")}>
                        {disc}% off
                      </span>
                    </button>
                  );
                })
              : p.globalSlabs.map((s, idx) => {
                  const isActive =
                    p.matchedGlobalSlab !== undefined &&
                    s.minQty === p.matchedGlobalSlab.minQty &&
                    s.maxQty === p.matchedGlobalSlab.maxQty;
                  return (
                    <button
                      key={`g-${s.minQty}-${s.maxQty ?? "max"}-${idx}`}
                      type="button"
                      onClick={() => onPacks(s.minQty)}
                      title={`Click to set quantity to ${s.minQty} ${pluralUnit(unit, s.minQty).toLowerCase()}`}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs tabular-nums transition",
                        isActive
                          ? "border-emerald-500 bg-emerald-600 font-semibold text-white shadow-sm"
                          : "border-emerald-200 bg-white text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                      )}
                    >
                      <span>{slabRangeLabel(s, unit)}</span>
                      <span className={isActive ? "text-emerald-100" : "text-slate-400"}>→</span>
                      <span className={cn("font-semibold", isActive ? "text-white" : s.discountPct > 0 ? "text-emerald-700" : "text-slate-500")}>
                        {s.discountPct}% off
                      </span>
                    </button>
                  );
                })}
          </div>
        </div>
      )}

      {/* Cost / Sale / Profit breakdown */}
      <dl className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-surface px-3 py-2 text-xs">
        <div>
          <dt className="text-apptext-secondary">Cost (kina)</dt>
          <dd className="font-semibold tabular-nums text-apptext-primary">
            {formatCurrency(line.cogsCost)}
            <span className="ml-1 font-normal text-slate-500">({formatCurrency(unitCost)}/{unit.toLowerCase()})</span>
          </dd>
        </div>
        <div>
          <dt className="text-apptext-secondary">Sale</dt>
          <dd className="font-semibold tabular-nums text-apptext-primary">
            {formatCurrency(line.lineTotal)}
            <span className="ml-1 font-normal text-slate-500">({formatCurrency(unitSale)}/{unit.toLowerCase()})</span>
          </dd>
        </div>
        <div className="text-right">
          <dt className="text-apptext-secondary">Profit</dt>
          <dd className={cn("font-semibold tabular-nums", lineProfit > 0 ? "text-emerald-700" : lineProfit < 0 ? "text-rose-600" : "text-apptext-secondary")}>
            {lineProfit > 0 ? "+" : ""}{formatCurrency(lineProfit)}
            <span className="ml-1 font-normal">({profitPct.toFixed(1)}%)</span>
          </dd>
        </div>
      </dl>
    </li>
  );
}
