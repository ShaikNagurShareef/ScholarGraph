"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import { api, errMsg, getToken, getWorkspaceId, Me, setWorkspaceId, signOut } from "@/lib/api";
import { WorkspaceContext } from "@/components/WorkspaceContext";
import { Logo } from "@/components/Logo";
import { FileText, Library, LogOut, Menu, MessageSquare, Network, Settings } from "lucide-react";
import { Button, cx, ErrorBox, inputCls, Spinner } from "@/components/ui";

const NAV = [
  { href: "/app", label: "Library", icon: Library },
  { href: "/app/graph", label: "Graph", icon: Network },
  { href: "/app/ask", label: "Ask", icon: MessageSquare },
  { href: "/app/analyses", label: "Analyses", icon: FileText },
  { href: "/app/settings", label: "Settings", icon: Settings },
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
    <div className="flex h-full flex-col gap-6 p-4">
      <Link href="/" className="flex items-center gap-2 px-2 text-sm font-semibold text-white">
        <Logo /> ScholarGraph
      </Link>
      <div>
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
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              isActive(n.href) ? "bg-zinc-800 text-white" : "text-zinc-400 hover:bg-zinc-900 hover:text-white",
            )}
          >
            <n.icon className="h-4 w-4" strokeWidth={1.75} />
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto border-t border-zinc-800 pt-3">
        <div className="flex items-center gap-2 px-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-medium text-zinc-200">
            {(me.user.name || me.user.email).slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">{me.user.name || me.user.email}</span>
          <button onClick={signOut} title="Sign out" className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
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
              <Menu className="h-5 w-5" />
            </Button>
            <span className="font-semibold text-white">ScholarGraph</span>
          </div>
          <main className="min-w-0 flex-1">
            {wsId ? (
              children
            ) : (
              <div className="mx-auto max-w-md p-10 text-center">
                <h2 className="text-lg font-semibold text-white">No workspace</h2>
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
