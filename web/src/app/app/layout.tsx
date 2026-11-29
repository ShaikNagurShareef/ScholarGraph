"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FormEvent, ReactNode, useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  Check,
  ChevronsUpDown,
  FileStack,
  FlaskConical,
  Library,
  LogOut,
  Menu as MenuIcon,
  MessageSquareText,
  Network,
  Plus,
  Quote,
  Sigma,
  Table2,
  Lightbulb,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { api, errMsg, getToken, getWorkspaceId, Me, setWorkspaceId, signOut } from "@/lib/api";
import { WorkspaceContext } from "@/components/WorkspaceContext";
import { Wordmark } from "@/components/Logo";
import { Alert, Avatar, Button, cx, Field, Input, Menu, Modal, Spinner, Toaster, toast, Tooltip } from "@/components/ui";

const NAV = [
  {
    group: "Research",
    items: [
      { href: "/app", label: "Library", icon: Library },
      { href: "/app/graph", label: "Knowledge graph", icon: Network },
      { href: "/app/ask", label: "Ask", icon: MessageSquareText },
      { href: "/app/analyses", label: "Analyses", icon: FlaskConical },
    ],
  },
  {
    group: "Corpus",
    items: [
      { href: "/app/claims", label: "Claims", icon: Quote },
      { href: "/app/equations", label: "Equations", icon: Sigma },
      { href: "/app/results", label: "Results", icon: Table2 },
      { href: "/app/concepts", label: "Concepts", icon: Lightbulb },
    ],
  },
  {
    group: "Workspace",
    items: [
      { href: "/app/activity", label: "Agent activity", icon: Activity },
      { href: "/app/settings", label: "Settings", icon: Settings },
    ],
  },
];

const ADMIN_NAV = {
  group: "Administration",
  items: [
    { href: "/app/admin", label: "Overview", icon: BarChart3 },
    { href: "/app/admin/papers", label: "All papers", icon: FileStack },
    { href: "/app/admin/users", label: "Users", icon: Users },
    { href: "/app/admin/activity", label: "Agent audit", icon: ShieldCheck },
    { href: "/app/admin/audit", label: "Audit log", icon: ScrollText },
  ],
};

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
        <div className="w-full max-w-md space-y-4">
          <Alert>Service unavailable — {error}</Alert>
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

  const groups = me.user.is_admin ? [...NAV, ADMIN_NAV] : NAV;
  const isActive = (href: string) => {
    if (href === "/app") return pathname === "/app" || pathname.startsWith("/app/papers");
    if (href === "/app/analyses") return pathname.startsWith("/app/analyses");
    if (href === "/app/admin") return pathname === "/app/admin";
    return pathname.startsWith(href);
  };
  const ws = me.workspaces.find((w) => w.id === wsId);
  const fullBleed = pathname === "/app/graph";

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-4 pt-5">
        <Link href="/app">
          <Wordmark />
        </Link>
      </div>

      <div className="px-3">
        <Menu
          align="left"
          className="block w-full"
          trigger={() => (
            <button className="flex w-full items-center gap-2.5 rounded-lg border border-ink-200 bg-white px-2.5 py-2 text-left shadow-xs transition-colors hover:bg-ink-50">
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-50 text-xs font-semibold text-brand-700">
                {(ws?.name ?? "W").slice(0, 1).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-ink-900">{ws?.name ?? "No workspace"}</span>
                <span className="block truncate text-xs text-ink-500">{me.orgs[0]?.name ?? "Workspace"}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 text-ink-400" />
            </button>
          )}
          items={[
            ...me.workspaces.map((w) => ({
              label: w.name,
              icon: w.id === wsId ? Check : undefined,
              onClick: () => setWsId(w.id),
            })),
            "divider" as const,
            { label: "New workspace", icon: Plus, onClick: () => setShowNew(true) },
          ]}
        />
      </div>

      <nav className="scroll-thin mt-5 flex-1 space-y-6 overflow-y-auto px-3">
        {groups.map((g) => (
          <div key={g.group}>
            <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{g.group}</div>
            <div className="space-y-0.5">
              {g.items.map((n) => {
                const on = isActive(n.href);
                return (
                  <Link
                    key={n.href}
                    href={n.href}
                    className={cx(
                      "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                      on ? "bg-brand-50 text-brand-700" : "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
                    )}
                  >
                    <n.icon className={cx("h-[18px] w-[18px]", on ? "text-brand-600" : "text-ink-400")} strokeWidth={1.9} />
                    {n.label}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="flex items-center gap-1 border-t border-ink-200 p-3">
        <div className="min-w-0 flex-1">
        <Menu
          align="left"
          direction="up"
          className="block w-full"
          trigger={() => (
            <button className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-ink-100">
              <Avatar name={me.user.name || me.user.email} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-ink-900">
                  {me.user.name || me.user.email.split("@")[0]}
                  {me.user.is_admin && (
                    <span className="rounded bg-ink-900 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-white">
                      Admin
                    </span>
                  )}
                </span>
                <span className="block truncate text-xs text-ink-500">{me.user.email}</span>
              </span>
            </button>
          )}
          items={[
            { label: "Settings", icon: Settings, onClick: () => router.push("/app/settings") },
            "divider",
            { label: "Sign out", icon: LogOut, onClick: signOut },
          ]}
        />
        </div>
        <Tooltip content="Sign out">
          <button
            onClick={signOut}
            aria-label="Sign out"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-red-50 hover:text-red-600"
          >
            <LogOut className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>
      </div>
    </div>
  );

  return (
    <WorkspaceContext.Provider value={wsId ? { me, wsId, setWsId, refreshMe } : null}>
      <div className="flex min-h-screen">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-ink-200 bg-ink-50 lg:block">{sidebar}</aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-40 bg-ink-950/30 lg:hidden" onClick={() => setMobileOpen(false)}>
            <aside className="h-full w-[264px] border-r border-ink-200 bg-ink-50" onClick={(e) => e.stopPropagation()}>
              {sidebar}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col lg:pl-[264px]">
          <div className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-ink-200 bg-white px-4 lg:hidden">
            <button onClick={() => setMobileOpen(true)} className="rounded-lg p-1.5 text-ink-600 hover:bg-ink-100" aria-label="Menu">
              <MenuIcon className="h-5 w-5" />
            </button>
            <Wordmark />
            <button onClick={signOut} className="ml-auto rounded-lg p-1.5 text-ink-600 hover:bg-ink-100" aria-label="Sign out">
              <LogOut className="h-5 w-5" />
            </button>
          </div>
          <main className={cx("min-w-0 flex-1 bg-white", !fullBleed && "px-5 py-8 sm:px-8 lg:px-12 lg:py-10")}>
            {wsId ? (
              <div className={cx(!fullBleed && "mx-auto max-w-[1240px]")}>{children}</div>
            ) : (
              <NoWorkspace onCreate={() => setShowNew(true)} />
            )}
          </main>
        </div>
      </div>

      <NewWorkspaceModal
        open={showNew}
        onClose={() => setShowNew(false)}
        onCreated={async (id) => {
          await refreshMe();
          setWsId(id);
          setShowNew(false);
          toast.ok("Workspace created");
        }}
      />
      <Toaster />
    </WorkspaceContext.Provider>
  );
}

function NoWorkspace({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="text-lg font-semibold text-ink-900">Create your first workspace</div>
      <Button className="mt-5" icon={Plus} onClick={onCreate}>
        New workspace
      </Button>
    </div>
  );
}

function NewWorkspaceModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const w = await api.createWorkspace(name.trim());
      setName("");
      onCreated(w.id);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New workspace"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button form="new-ws" type="submit" loading={busy}>
            Create workspace
          </Button>
        </>
      }
    >
      <form id="new-ws" onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Radiology report generation" />
        </Field>
        {err && <Alert>{err}</Alert>}
      </form>
    </Modal>
  );
}
