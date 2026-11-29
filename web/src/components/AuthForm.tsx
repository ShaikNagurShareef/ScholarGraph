"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { BadgeCheck, GitFork, Network, Sigma } from "lucide-react";
import { api, errMsg, setToken, setWorkspaceId } from "@/lib/api";
import { Wordmark } from "@/components/Logo";
import { Alert, Button, Field, Input } from "@/components/ui";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const t = mode === "login" ? await api.login({ email, password }) : await api.signup({ email, password, name, org_name: org });
      setToken(t.access_token);
      setWorkspaceId(null);
      router.push("/app");
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(480px,44%)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link href="/"><Wordmark /></Link>
        <div className="flex flex-1 items-center justify-center">
          <form onSubmit={submit} className="w-full max-w-[380px] space-y-5">
            <div>
              <h1 className="text-[26px] font-semibold tracking-tight text-ink-900">{mode === "login" ? "Sign in" : "Create your account"}</h1>
              <p className="mt-1.5 text-sm text-ink-500">
                {mode === "login" ? "New to ScholarGraph? " : "Already have an account? "}
                <Link href={mode === "login" ? "/signup" : "/login"} className="font-medium text-brand-600 hover:text-brand-700">
                  {mode === "login" ? "Create an account" : "Sign in"}
                </Link>
              </p>
            </div>
            {mode === "signup" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Full name">
                  <Input value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="Organization">
                  <Input value={org} onChange={(e) => setOrg(e.target.value)} />
                </Field>
              </div>
            )}
            <Field label="Work email">
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </Field>
            <Field label="Password">
              <Input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {mode === "login" ? "Sign in" : "Create account"}
            </Button>
          </form>
        </div>
        <div className="text-xs text-ink-400">© {new Date().getFullYear()} ScholarGraph</div>
      </div>

      <div className="relative hidden overflow-hidden bg-ink-950 lg:block">
        <div className="absolute inset-0 opacity-[0.35]" style={{ backgroundImage: "radial-gradient(#344054 1px, transparent 1px)", backgroundSize: "22px 22px" }} />
        <div className="relative flex h-full flex-col justify-center px-14">
          <div className="max-w-md">
            <div className="text-[34px] font-semibold leading-tight tracking-tight text-white">Research intelligence, with receipts.</div>
            <div className="mt-10 space-y-3">
              {[
                [BadgeCheck, "Quote-verified claims", "text-emerald-400"],
                [Network, "Typed knowledge graph", "text-brand-300"],
                [Sigma, "Equation-level math audit", "text-amber-300"],
                [GitFork, "Paper-to-code mapping", "text-pink-300"],
              ].map(([I, t, c]) => {
                const Icon = I as typeof Sigma;
                return (
                  <div key={t as string} className="flex items-center gap-3.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3.5 backdrop-blur">
                    <Icon className={`h-5 w-5 ${c}`} />
                    <span className="text-[15px] font-medium text-white/90">{t as string}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
