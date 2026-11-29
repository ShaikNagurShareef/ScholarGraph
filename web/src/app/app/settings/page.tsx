"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { API_URL, ApiKey, api, CreatedApiKey, errMsg, Workspace } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, Card, CopyButton, Empty, ErrorBox, fmtDate, inputCls, PageHeader } from "@/components/ui";

export default function SettingsPage() {
  const { wsId, me } = useWorkspace();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [k, w] = await Promise.all([api.apiKeys(wsId), api.workspaces()]);
      setKeys(k);
      setWorkspaces(w);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [wsId]);

  useEffect(() => {
    setCreated(null);
    load();
  }, [load]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(await api.createApiKey(wsId, name.trim()));
      setName("");
      await load();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  const ws: Workspace | undefined = workspaces.find((w) => w.id === wsId) ?? me.workspaces.find((w) => w.id === wsId);
  const org = me.orgs.find((o) => o.id === ws?.org_id);
  const keyPlaceholder = created?.key ?? "sg_your_api_key";

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        scholargraph: {
          url: `${API_URL}/mcp`,
          headers: { Authorization: `Bearer ${keyPlaceholder}` },
        },
      },
    },
    null,
    2,
  );
  const curlSnippet = `export SG_API=${API_URL}
export SG_KEY=${keyPlaceholder}
export SG_WS=${wsId}

# add a paper
curl -X POST "$SG_API/workspaces/$SG_WS/papers" \\
  -H "Authorization: Bearer $SG_KEY" -H "Content-Type: application/json" \\
  -d '{"source":"1706.03762"}'

# ask a question (SSE stream)
curl -N -X POST "$SG_API/workspaces/$SG_WS/ask" \\
  -H "Authorization: Bearer $SG_KEY" -H "Content-Type: application/json" \\
  -d '{"question":"What is multi-head attention?"}'`;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <PageHeader title="Settings" />
      <ErrorBox message={error} />

      <Card>
        <h2 className="text-sm font-semibold text-white">Workspace</h2>
        <dl className="mt-3 grid grid-cols-[140px_1fr] gap-y-2 text-sm">
          <dt className="text-zinc-500">Name</dt>
          <dd className="text-zinc-200">{ws?.name}</dd>
          <dt className="text-zinc-500">Workspace ID</dt>
          <dd className="font-mono text-xs text-zinc-300">{wsId}</dd>
          <dt className="text-zinc-500">Organization</dt>
          <dd className="text-zinc-200">
            {org?.name ?? ws?.org_id}
            {org?.role && <span className="ml-2 text-xs text-zinc-500">({org.role})</span>}
          </dd>
          {ws?.paper_count != null && (
            <>
              <dt className="text-zinc-500">Papers</dt>
              <dd className="text-zinc-200">{ws.paper_count}</dd>
            </>
          )}
          <dt className="text-zinc-500">API URL</dt>
          <dd className="font-mono text-xs text-zinc-300">{API_URL}</dd>
        </dl>
      </Card>

      <Card>
        <h2 className="text-sm font-semibold text-white">API keys</h2>
        <p className="mt-1 text-xs text-zinc-500">Keys are scoped to this workspace and used by the CLI and MCP server.</p>
        <form onSubmit={create} className="mt-4 flex gap-2">
          <input
            className={inputCls}
            placeholder="Key name, e.g. laptop-cli"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={busy || !name.trim()}>
            Create key
          </Button>
        </form>
        {created && (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4">
            <p className="text-xs text-emerald-200">
              Copy this key now. It will not be shown again.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded bg-zinc-950 px-3 py-2 font-mono text-xs text-emerald-200">
                {created.key}
              </code>
              <CopyButton text={created.key} />
            </div>
          </div>
        )}
        <div className="mt-4">
          {keys === null ? null : keys.length === 0 ? (
            <Empty>No API keys yet.</Empty>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="py-2 font-medium">Name</th>
                  <th className="py-2 font-medium">Prefix</th>
                  <th className="py-2 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {keys.map((k) => (
                  <tr key={k.id}>
                    <td className="py-2 text-zinc-200">{k.name}</td>
                    <td className="py-2 font-mono text-xs text-zinc-400">{k.prefix}...</td>
                    <td className="py-2 text-xs text-zinc-500">{fmtDate(k.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-sm font-semibold text-white">MCP &amp; CLI usage</h2>
        <p className="mt-1 text-xs text-zinc-500">Connect an MCP client (e.g. Claude Code or Claude Desktop) to this workspace:</p>
        <Snippet text={mcpSnippet} />
        <p className="mt-4 text-xs text-zinc-500">Or call the REST API directly:</p>
        <Snippet text={curlSnippet} />
      </Card>
    </div>
  );
}

function Snippet({ text }: { text: string }) {
  return (
    <div className="relative mt-2">
      <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-4 pr-20 font-mono text-xs text-zinc-300 ring-1 ring-zinc-800">
        {text}
      </pre>
      <div className="absolute right-2 top-2">
        <CopyButton text={text} />
      </div>
    </div>
  );
}
