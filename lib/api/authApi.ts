import type { Role, StaffUser } from "@/lib/types";
import { baseApi, unwrap } from "./baseApi";
import type { ApiEnvelope } from "./types";
import { profileLoaded, sessionStarted, signedOut, type SessionPayload } from "@/lib/redux/authSlice";

export const authApi = baseApi.injectEndpoints({
  overrideExisting: true,
  endpoints: (b) => ({
    login: b.mutation<SessionPayload, { email: string; password: string }>({
      query: (body) => ({ url: "/auth/login", method: "POST", body }),
      transformResponse: (r: ApiEnvelope<SessionPayload>) => unwrap(r),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(sessionStarted(data));
        } catch {
          /* the login form shows the error */
        }
      },
    }),
    me: b.query<{ user: StaffUser; role: Role }, void>({
      query: () => "/auth/me",
      transformResponse: (r: ApiEnvelope<{ user: StaffUser; role: Role }>) => unwrap(r),
      providesTags: ["Me"],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(profileLoaded(data));
        } catch {
          /* 401 is handled by the base query */
        }
      },
    }),
    logout: b.mutation<void, { refreshToken: string | null }>({
      query: ({ refreshToken }) => ({ url: "/auth/logout", method: "POST", body: { refreshToken } }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        // Sign out locally right away; the server call only revokes the refresh token.
        dispatch(signedOut());
        await queryFulfilled.catch(() => undefined);
      },
    }),
    changePassword: b.mutation<void, { currentPassword: string; newPassword: string }>({
      query: (body) => ({ url: "/auth/change-password", method: "POST", body }),
    }),
  }),
});

export const { useLoginMutation, useMeQuery, useLogoutMutation, useChangePasswordMutation } = authApi;
