"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { api, errMsg, setToken, setWorkspaceId } from "@/lib/api";
import { Logo } from "@/components/Logo";
import { Button, ErrorBox, inputCls } from "@/components/ui";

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
      const t =
        mode === "login"
          ? await api.login({ email, password })
          : await api.signup({ email, password, name, org_name: org });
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
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 flex items-center justify-center gap-2 font-semibold text-white">
          <Logo /> ScholarGraph
        </Link>
        <form onSubmit={submit} className="space-y-4 rounded-lg border border-zinc-800 bg-zinc-900/60 p-6">
          <h1 className="text-lg font-semibold text-white">{mode === "login" ? "Log in" : "Create your account"}</h1>
          {mode === "signup" && (
            <Field label="Name">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
          )}
          <Field label="Email">
            <input
              className={inputCls}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <Field label="Password">
            <input
              className={inputCls}
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === "signup" ? 8 : undefined}
            />
          </Field>
          {mode === "signup" && (
            <Field label="Organization name">
              <input className={inputCls} value={org} onChange={(e) => setOrg(e.target.value)} required />
            </Field>
          )}
          <ErrorBox message={error} />
          <Button type="submit" disabled={busy} className="w-full py-2">
            {busy ? "Please wait..." : mode === "login" ? "Log in" : "Sign up"}
          </Button>
          <p className="text-center text-sm text-zinc-400">
            {mode === "login" ? (
              <>
                No account?{" "}
                <Link href="/signup" className="text-indigo-400 hover:text-indigo-300">
                  Sign up
                </Link>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <Link href="/login" className="text-indigo-400 hover:text-indigo-300">
                  Log in
                </Link>
              </>
            )}
          </p>
        </form>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-zinc-400">{label}</span>
      {children}
    </label>
  );
}
