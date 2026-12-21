import { configureStore, type Middleware } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import { baseApi } from "@/lib/api/baseApi";
import authReducer, { saveSession } from "./authSlice";

/**
 * Any change saved on the server (order, payment, expense, stock, return…) can move the
 * dashboard, analytics, cash balances, customer dues and stock. Refresh those right away
 * instead of waiting for the next poll. Only screens that are open refetch.
 */
const SKIP_REFRESH = new Set(["login", "logout", "refresh", "refreshToken", "markNotificationRead", "markAllNotificationsRead"]);
const refreshTotals: Middleware = (api) => (next) => (action) => {
  const result = next(action);
  const a = action as { type?: string; meta?: { arg?: { endpointName?: string } } };
  if (a.type === `${baseApi.reducerPath}/executeMutation/fulfilled` && !SKIP_REFRESH.has(a.meta?.arg?.endpointName ?? "")) {
    api.dispatch(
      baseApi.util.invalidateTags([
        { type: "Analytics", id: "DASHBOARD" },
        { type: "Wallet", id: "LIST" },
        { type: "Customer", id: "LIST" },
        { type: "Receivable", id: "LIST" },
        { type: "Supplier", id: "LIST" },
        { type: "Batch", id: "LIST" },
      ])
    );
  }
  return result;
};

export function makeStore() {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      [baseApi.reducerPath]: baseApi.reducer,
    },
    middleware: (getDefault) => getDefault().concat(baseApi.middleware, refreshTotals),
    devTools: process.env.NODE_ENV !== "production",
  });

  // Keep the saved session in step with token refreshes and sign-out.
  let lastAuth = store.getState().auth;
  store.subscribe(() => {
    const auth = store.getState().auth;
    if (auth !== lastAuth) {
      lastAuth = auth;
      saveSession(auth);
      // Signing out drops every cached list so the next user never sees them.
      if (!auth.accessToken && auth.hydrated) store.dispatch(baseApi.util.resetApiState());
    }
  });

  // refetchOnFocus / refetchOnReconnect
  setupListeners(store.dispatch);
  return store;
}

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
