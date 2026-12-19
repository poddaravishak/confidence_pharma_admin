import { configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import { baseApi } from "@/lib/api/baseApi";
import authReducer, { saveSession } from "./authSlice";

export function makeStore() {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      [baseApi.reducerPath]: baseApi.reducer,
    },
    middleware: (getDefault) => getDefault().concat(baseApi.middleware),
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
