"use client";

import React from "react";
import { InventoryProvider } from "@/components/inventory/InventoryProvider";
import { AppStoreProvider } from "@/lib/store/AppStore";
import { CatalogProvider } from "@/components/catalog/CatalogProvider";
import { PurchaseProvider } from "@/components/purchases/PurchaseProvider";
import { FinanceProvider } from "@/components/finance/FinanceProvider";
import { ReduxProvider } from "@/components/providers/ReduxProvider";

/**
 * Root client providers. Inventory sits outside the app store so orders and returns can move stock;
 * purchasing (POs, goods receipts, supplier payments) needs both, so it sits inside the app store;
 * payroll and expenses (FinanceProvider) read riders from the app store;
 * catalog master data (categories, brands, units) lives at the root so it survives navigation.
 * Redux (auth session + RTK Query API cache) wraps everything so any provider or page can call the API.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ReduxProvider>
    <InventoryProvider>
      <AppStoreProvider>
        <PurchaseProvider>
          <FinanceProvider>
            <CatalogProvider>{children}</CatalogProvider>
          </FinanceProvider>
        </PurchaseProvider>
      </AppStoreProvider>
    </InventoryProvider>
    </ReduxProvider>
  );
}
