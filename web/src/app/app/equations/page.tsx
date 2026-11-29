"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MapPin, Search, Sigma } from "lucide-react";
import { api, CorpusEquation, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Tex } from "@/components/Markdown";
import { Alert, Badge, Card, EmptyState, Input, PageHeader, Select, Skeleton, Tooltip } from "@/components/ui";

const ROLE_HINT: Record<string, string> = {
  definition: "Introduces a quantity or operation",
  objective: "What the model optimizes",
  update_rule: "How parameters or states change per step",
  bound: "A guarantee or inequality",
  assumption: "A condition the analysis relies on",
  derived: "Follows from earlier equations",
};

export default function EquationsPage() {
  const { wsId } = useWorkspace();
  const [rows, setRows] = useState<CorpusEquation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    api.corpusEquations(wsId).then(setRows).catch((e) => setError(errMsg(e)));
  }, [wsId]);
  const list = (rows ?? []).filter((r) => (!role || r.role === role) && (!q.trim() || [r.description, r.paper_title, r.latex].some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()))));
  return (
    <>
      <PageHeader title="Equations" crumbs={[{ label: "Corpus" }]} meta={rows && <span>{list.length} of {rows.length}</span>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Select value={role} onChange={(e) => setRole(e.target.value)} className="w-52">
          <option value="">All roles</option>
          {Object.keys(ROLE_HINT).map((k) => (
            <option key={k} value={k}>{k.replace("_", " ")}</option>
          ))}
        </Select>
        <Input icon={Search} placeholder="Search equations" className="ml-auto w-72" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <Alert>{error}</Alert>}
      {rows === null ? (
        <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-40 rounded-xl" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState icon={Sigma} title="No equations" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {list.map((e) => (
            <Card key={e.id} pad={false} className="flex flex-col overflow-hidden">
              <div className="flex items-center gap-2 border-b border-ink-100 px-4 py-2.5">
                <Tooltip content="Open this equation, highlighted in the PDF">
                  <Link href={`/app/papers/${e.paper_id}?tab=reader&ref=${e.id}`} className="inline-flex items-center gap-1 rounded-md bg-ink-900 px-2 py-0.5 text-xs font-semibold text-white hover:bg-brand-700">
                    <MapPin className="h-3 w-3" /> {e.label ? `Eq. ${e.label}` : "Equation"}
                  </Link>
                </Tooltip>
                <Tooltip content={ROLE_HINT[e.role] ?? e.role}>
                  <Badge>{(e.role ?? "").replace("_", " ")}</Badge>
                </Tooltip>
                <Link href={`/app/papers/${e.paper_id}?tab=equations`} className="ml-auto max-w-[50%] truncate text-xs font-medium text-ink-500 hover:text-brand-700">
                  {e.paper_title}
                </Link>
              </div>
              <div className="flex-1 overflow-x-auto px-4 py-4 text-[15px]">
                <Tex latex={e.latex} display />
              </div>
              {e.description && <p className="border-t border-ink-100 bg-ink-50/60 px-4 py-2.5 text-[13px] leading-5 text-ink-600">{e.description}</p>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
