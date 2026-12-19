import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Role, StaffUser } from "@/lib/types";

/**
 * Signed-in staff session. Tokens come from POST /auth/login and are rotated by
 * the API client (lib/api/baseApi.ts) when the access token expires.
 * Persisted in localStorage so a page reload keeps the user signed in.
 */
export interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: StaffUser | null;
  role: Role | null;
  /** false until the saved session was read from localStorage on the client. */
  hydrated: boolean;
}

export const AUTH_STORAGE_KEY = "cp-auth";

const initialState: AuthState = {
  accessToken: null,
  refreshToken: null,
  user: null,
  role: null,
  hydrated: false,
};

export interface SessionPayload {
  accessToken: string;
  refreshToken: string;
  user: StaffUser;
  role: Role;
}

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    sessionStarted(state, action: PayloadAction<SessionPayload>) {
      state.accessToken = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken;
      state.user = action.payload.user;
      state.role = action.payload.role;
      state.hydrated = true;
    },
    tokensRefreshed(state, action: PayloadAction<Partial<SessionPayload> & { accessToken: string }>) {
      state.accessToken = action.payload.accessToken;
      if (action.payload.refreshToken) state.refreshToken = action.payload.refreshToken;
      if (action.payload.user) state.user = action.payload.user;
      if (action.payload.role) state.role = action.payload.role;
    },
    profileLoaded(state, action: PayloadAction<{ user: StaffUser; role: Role }>) {
      state.user = action.payload.user;
      state.role = action.payload.role;
    },
    sessionRestored(state, action: PayloadAction<Partial<AuthState> | null>) {
      Object.assign(state, action.payload ?? {});
      state.hydrated = true;
    },
    signedOut(state) {
      state.accessToken = null;
      state.refreshToken = null;
      state.user = null;
      state.role = null;
      state.hydrated = true;
    },
  },
});

export const { sessionStarted, tokensRefreshed, profileLoaded, sessionRestored, signedOut } = authSlice.actions;
export default authSlice.reducer;

/** Reads the saved session (client only). */
export function loadSavedSession(): Partial<AuthState> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<AuthState>;
    return saved.accessToken && saved.user ? saved : null;
  } catch {
    return null;
  }
}

export function saveSession(state: AuthState) {
  if (typeof window === "undefined" || !state.hydrated) return;
  if (!state.accessToken) {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    return;
  }
  const { accessToken, refreshToken, user, role } = state;
  window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ accessToken, refreshToken, user, role }));
}
