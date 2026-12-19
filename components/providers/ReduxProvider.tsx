"use client";

import React, { useEffect, useState } from "react";
import { Provider } from "react-redux";
import { makeStore, type AppStore } from "@/lib/redux/store";
import { loadSavedSession, sessionRestored } from "@/lib/redux/authSlice";

/** One Redux store per browser tab; restores the saved sign-in after mount. */
export function ReduxProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState<AppStore>(() => makeStore());

  useEffect(() => {
    store.dispatch(sessionRestored(loadSavedSession()));
  }, [store]);

  return <Provider store={store}>{children}</Provider>;
}
