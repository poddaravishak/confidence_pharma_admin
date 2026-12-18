"use client";

import React from "react";
import { InventoryProvider } from "@/components/inventory/InventoryProvider";
import { AppStoreProvider } from "@/lib/store/AppStore";
import { CatalogProvider } from "@/components/catalog/CatalogProvider";
import { PurchaseProvider } from "@/components/purchases/PurchaseProvider";

/**
 * Root client providers. Inventory sits outside the app store so orders and returns can move stock;
 * purchasing (POs, goods receipts, supplier payments) needs both, so it sits inside the app store;
 * catalog master data (categories, brands, units) lives at the root so it survives navigation.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <InventoryProvider>
      <AppStoreProvider>
        <PurchaseProvider>
          <CatalogProvider>{children}</CatalogProvider>
        </PurchaseProvider>
      </AppStoreProvider>
    </InventoryProvider>
  );
}
