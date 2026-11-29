"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import { api, errMsg, getToken, getWorkspaceId, Me, setWorkspaceId, signOut } from "@/lib/api";
import { WorkspaceContext } from "@/components/WorkspaceContext";
import { Logo } from "@/components/Logo";
import { Button, cx, ErrorBox, inputCls, Spinner } from "@/components/ui";

const NAV = [
  { href: "/app", label: "Library", icon: "M4 5h16M4 12h16M4 19h10" },
  { href: "/app/graph", label: "Graph", icon: "M6 6m-2 0a2 2 0 104 0 2 2 0 10-4 0M18 8m-2 0a2 2 0 104 0 2 2 0 10-4 0M10 18m-2 0a2 2 0 104 0 2 2 0 10-4 0M7.5 7l8.5 1M7 8l2 8M16.5 9.5L11 16.5" },
  { href: "/app/ask", label: "Ask", icon: "M4 5h16v11H8l-4 4z" },
  { href: "/app/analyses", label: "Analyses", icon: "M5 19V9M12 19V5M19 19v-7" },
  { href: "/app/settings", label: "Settings", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM4 12h2M18 12h2M12 4v2M12 18v2" },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [wsId, setWsIdState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const setWsId = useCallback((id: string) => {
    setWorkspaceId(id);
    setWsIdState(id);
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const m = await api.me();
      setMe(m);
      const stored = getWorkspaceId();
      const pick = m.workspaces.find((w) => w.id === stored)?.id ?? m.workspaces[0]?.id ?? null;
      if (pick) {
        setWorkspaceId(pick);
        setWsIdState(pick);
      }
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    refreshMe();
  }, [router, refreshMe]);

  useEffect(() => setMobileOpen(false), [pathname]);

  if (error && !me) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3">
          <ErrorBox message={`Could not reach the backend: ${error}`} />
          <div className="flex gap-2">
            <Button onClick={() => location.reload()}>Retry</Button>
            <Button variant="secondary" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const isActive = (href: string) =>
    href === "/app" ? pathname === "/app" || pathname.startsWith("/app/papers") : pathname.startsWith(href);

  const sidebar = (
    <div className="flex h-full flex-col gap-4 p-4">
      <Link href="/" className="flex items-center gap-2 px-2 font-semibold text-white">
        <Logo /> ScholarGraph
      </Link>
      <div className="space-y-1.5">
        <label className="px-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500">Workspace</label>
        <select
          className={cx(inputCls, "py-1.5")}
          value={wsId ?? ""}
          onChange={(e) => {
            if (e.target.value === "__new") setShowNew(true);
            else setWsId(e.target.value);
          }}
        >
          {!wsId && <option value="">No workspace</option>}
          {me.workspaces.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
          <option value="__new">+ New workspace...</option>
        </select>
      </div>
      <nav className="flex flex-col gap-0.5">
        {NAV.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className={cx(
              "flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
              isActive(n.href) ? "bg-indigo-500/15 text-indigo-200" : "text-zinc-400 hover:bg-zinc-800 hover:text-white",
            )}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={n.icon} />
            </svg>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto border-t border-zinc-800 pt-3">
        <div className="truncate px-2 text-sm text-zinc-200">{me.user.name || me.user.email}</div>
        <div className="truncate px-2 text-xs text-zinc-500">{me.user.email}</div>
        <Button variant="ghost" className="mt-2 w-full justify-start" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </div>
  );

  return (
    <WorkspaceContext.Provider value={wsId ? { me, wsId, setWsId, refreshMe } : null}>
      <div className="flex min-h-screen bg-zinc-950">
        <aside className="hidden w-60 shrink-0 border-r border-zinc-800 bg-zinc-950 md:block">
          <div className="sticky top-0 h-screen">{sidebar}</div>
        </aside>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-64 border-r border-zinc-800 bg-zinc-950">{sidebar}</aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3 md:hidden">
            <Button variant="ghost" onClick={() => setMobileOpen(true)} aria-label="Open menu">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </Button>
            <span className="font-semibold text-white">ScholarGraph</span>
          </div>
          <main className="min-w-0 flex-1">
            {wsId ? (
              children
            ) : (
              <div className="mx-auto max-w-md p-10 text-center">
                <h2 className="text-lg font-semibold text-white">Create your first workspace</h2>
                <p className="mt-1 text-sm text-zinc-400">Workspaces hold papers, the graph and analyses.</p>
                <Button className="mt-4" onClick={() => setShowNew(true)}>
                  New workspace
                </Button>
              </div>
            )}
          </main>
        </div>
      </div>
      {showNew && (
        <NewWorkspaceDialog
          orgs={me.orgs}
          onClose={() => setShowNew(false)}
          onCreated={async (id) => {
            setShowNew(false);
            setWsId(id);
            await refreshMe();
          }}
        />
      )}
    </WorkspaceContext.Provider>
  );
}

function NewWorkspaceDialog({
  orgs,
  onClose,
  onCreated,
}: {
  orgs: Me["orgs"];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [orgId, setOrgId] = useState(orgs[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const w = await api.createWorkspace(name, orgId || undefined);
      onCreated(w.id);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-lg border border-zinc-800 bg-zinc-900 p-5"
      >
        <h2 className="font-semibold text-white">New workspace</h2>
        <input
          autoFocus
          className={inputCls}
          placeholder="Workspace name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        {orgs.length > 1 && (
          <select className={inputCls} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            Create
          </Button>
        </div>
      </form>
    </div>
  );
}
