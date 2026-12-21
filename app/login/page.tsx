"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { useAppStore } from "@/lib/store/AppStore";
import { btn, inputClass } from "@/components/ui";
import { cn } from "@/lib/utils";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { login, currentUser, currentRole, hydrated } = useAppStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (hydrated && currentUser && currentRole) router.replace(params.get("next") || currentRole.homePath);
  }, [hydrated, currentUser, currentRole, params, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return setError("Enter your email.");
    if (password.length < 4) return setError("Enter your password.");
    setError(null);
    setBusy(true);
    try {
      const role = await login(email.trim(), password);
      const next = params.get("next");
      router.replace(next && role.homePath !== "/rider" ? next : role.homePath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-brand-primary p-10 text-white lg:flex">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-blue/30 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-brand-green/20 blur-3xl" aria-hidden />
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/confidence-pharma-logo.jpg" alt="Confidence Pharma" className="h-14 w-auto rounded-lg bg-white p-2" />
        </div>
        <div className="relative max-w-md space-y-4">
          <h1 className="text-balance text-3xl font-bold leading-tight">Business control center for B2B pharma distribution</h1>
          <p className="text-pretty text-white/75">
            Orders, FEFO inventory, delivery runs, doorstep returns, rider cash settlement and real-time P&amp;L in one place.
          </p>
          <ul className="space-y-2 text-sm text-white/85">
            {["Role-based access for every team", "Partial delivery and returns back to stock", "Rider mobile panel with OTP proof"].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-brand-green" aria-hidden /> {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/50">© 2026 Confidence Pharma Ltd.</p>
      </div>

      {/* Form */}
      <div className="flex items-center justify-center bg-surface px-4 py-10 sm:px-8">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/confidence-pharma-logo.jpg" alt="Confidence Pharma" className="h-12 w-auto" />
          </div>
          <div>
            <h2 className="text-2xl font-bold text-apptext-primary">Sign in</h2>
            <p className="mt-1 text-sm text-apptext-secondary">Sign in with your staff email and password.</p>
          </div>

          <form onSubmit={(e) => void submit(e)} className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-apptext-primary">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-apptext-primary">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={cn(inputClass, "pl-9 pr-10")}
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-label={show ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600"
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
            <button type="submit" disabled={busy} className={cn(btn.primary, "w-full py-2.5 disabled:opacity-60")}>
              {busy ? "Signing in…" : "Sign in"} <ArrowRight className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
