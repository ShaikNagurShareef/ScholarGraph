"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { api, API_URL, ApiKey, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import {
  Alert,
  Button,
  Card,
  CardHeader,
  CopyButton,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  relTime,
  table,
  toast,
} from "@/components/ui";

export default function SettingsPage() {
  const { wsId, me } = useWorkspace();
  const ws = me.workspaces.find((w) => w.id === wsId);
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);

  const load = useCallback(() => {
    api.apiKeys(wsId).then(setKeys).catch((e) => setError(errMsg(e)));
  }, [wsId]);
  useEffect(load, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const k = await api.createApiKey(wsId, name.trim() || "API key");
      setNewKey(k.key);
      setName("");
      setCreating(false);
      load();
    } catch (e) {
      toast.err(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(k: ApiKey) {
    if (!confirm(`Revoke “${k.name}”? Clients using it stop working immediately.`)) return;
    try {
      await api.revokeApiKey(wsId, k.id);
      toast.ok("Key revoked");
      load();
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  const snippet = `export SG_API_URL=${API_URL}
export SG_WORKSPACE=${wsId}
export SG_API_KEY=sg_…

sg ingest 1706.03762
sg ask "What does scaled dot-product attention assume?"
sg review <paper_id> --venue iclr`;

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card pad={false}>
          <CardHeader title="Workspace" />
          <dl className="divide-y divide-ink-100 text-sm">
            <Row k="Name" v={ws?.name} />
            <Row k="Organization" v={me.orgs[0]?.name} />
            <Row k="Your role" v={<span className="capitalize">{ws?.role ?? me.orgs[0]?.role}</span>} />
            <Row k="Workspace ID" v={<span className="flex items-center gap-2 font-mono text-xs">{wsId}<CopyButton text={wsId} /></span>} />
          </dl>
        </Card>
        <Card pad={false}>
          <CardHeader title="Command line" />
          <div className="p-5">
            <pre className="overflow-x-auto rounded-lg bg-ink-950 p-4 font-mono text-[12.5px] leading-6 text-ink-200">{snippet}</pre>
          </div>
        </Card>
      </div>

      <Card pad={false} className="mt-6 overflow-hidden">
        <CardHeader
          title="API keys"
          icon={KeyRound}
          actions={
            <Button size="sm" icon={Plus} onClick={() => setCreating(true)}>
              Create key
            </Button>
          }
        />
        {error && <div className="p-5"><Alert>{error}</Alert></div>}
        {keys && keys.length === 0 ? (
          <EmptyState icon={KeyRound} title="No API keys" compact />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Name</th>
                  <th className={table.th}>Key</th>
                  <th className={table.th}>Created</th>
                  <th className={table.th} />
                </tr>
              </thead>
              <tbody>
                {(keys ?? []).map((k) => (
                  <tr key={k.id} className={table.tr}>
                    <td className={`${table.td} font-medium text-ink-900`}>{k.name}</td>
                    <td className={`${table.td} font-mono text-[13px]`}>{k.prefix}••••••••</td>
                    <td className={`${table.td} text-[13px] text-ink-500`}>{relTime(k.created_at)}</td>
                    <td className={`${table.td} text-right`}>
                      <IconButton icon={Trash2} label="Revoke" onClick={() => revoke(k)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Create API key"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>Cancel</Button>
            <Button form="key" type="submit" loading={busy}>Create</Button>
          </>
        }
      >
        <form id="key" onSubmit={create}>
          <Field label="Name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="CI pipeline" />
          </Field>
        </form>
      </Modal>

      <Modal open={!!newKey} onClose={() => setNewKey(null)} title="Your new API key" footer={<Button onClick={() => setNewKey(null)}>Done</Button>}>
        <Alert tone="amber">Copy it now — it won’t be shown again.</Alert>
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-ink-200 bg-ink-50 p-3">
          <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-900">{newKey}</code>
          {newKey && <CopyButton text={newKey} />}
        </div>
      </Modal>
    </>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3.5">
      <dt className="text-ink-500">{k}</dt>
      <dd className="text-right font-medium text-ink-900">{v}</dd>
    </div>
  );
}
