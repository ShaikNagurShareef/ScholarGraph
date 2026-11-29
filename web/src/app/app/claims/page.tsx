"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BadgeCheck, CircleAlert, MapPin, Quote, Search } from "lucide-react";
import { api, CorpusClaim, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Alert, Badge, Card, EmptyState, Input, PageHeader, Segmented, Select, Skeleton, Tone, Tooltip } from "@/components/ui";

const TONE: Record<string, Tone> = { contribution: "blue", empirical: "teal", theoretical: "violet", methodological: "gray", limitation: "amber" };
const KIND_HINT: Record<string, string> = {
  contribution: "What the paper claims as new",
  empirical: "A finding backed by experiments",
  theoretical: "A formal or analytical statement",
  methodological: "How the method works or is built",
  limitation: "A weakness the authors acknowledge",
};

function ClaimsInner() {
  const { wsId } = useWorkspace();
  const params = useSearchParams();
  const [rows, setRows] = useState<CorpusClaim[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [v, setV] = useState<"all" | "verified" | "unverified">((params.get("verified") as "verified") ?? "all");
  const [kind, setKind] = useState(params.get("kind") ?? "");
  const [q, setQ] = useState("");
  useEffect(() => {
    api.corpusClaims(wsId).then(setRows).catch((e) => setError(errMsg(e)));
  }, [wsId]);
  const kinds = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.kind))), [rows]);
  const list = (rows ?? []).filter((r) => {
    if (v === "verified" && !r.verified) return false;
    if (v === "unverified" && r.verified) return false;
    if (kind && r.kind !== kind) return false;
    const n = q.trim().toLowerCase();
    return !n || [r.text, r.quote, r.paper_title].some((x) => x?.toLowerCase().includes(n));
  });
  return (
    <>
      <PageHeader title="Claims" crumbs={[{ label: "Corpus" }]} meta={rows && <span>{list.length} of {rows.length}</span>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented value={v} onChange={setV} options={[{ key: "all", label: "All" }, { key: "verified", label: "Verified" }, { key: "unverified", label: "Unverified" }]} />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} className="w-48">
          <option value="">All types</option>
          {kinds.map((k) => (
            <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>
          ))}
        </Select>
        <Input icon={Search} placeholder="Search claims" className="ml-auto w-72" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <Alert>{error}</Alert>}
      {rows === null ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState icon={Quote} title="No claims match" />
      ) : (
        <div className="grid gap-3">
          {list.map((c) => (
            <Card key={c.id} className="!p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Tooltip content={KIND_HINT[c.kind]}>
                  <Badge tone={TONE[c.kind] ?? "gray"}>{c.kind[0].toUpperCase() + c.kind.slice(1)}</Badge>
                </Tooltip>
                {c.verified ? (
                  <Tooltip content="Supporting quote found verbatim in the paper">
                    <Badge tone="green"><BadgeCheck className="h-3.5 w-3.5" /> Verified</Badge>
                  </Tooltip>
                ) : (
                  <Tooltip content="Quote could not be matched to the text — treat with care">
                    <Badge tone="amber"><CircleAlert className="h-3.5 w-3.5" /> Unverified</Badge>
                  </Tooltip>
                )}
                <Link href={`/app/papers/${c.paper_id}`} className="ml-1 max-w-[420px] truncate text-[13px] font-medium text-ink-600 hover:text-brand-700">
                  {c.paper_title}
                </Link>
                <Tooltip content="Open the highlighted passage in the PDF" className="ml-auto">
                  <Link href={`/app/papers/${c.paper_id}?tab=reader&ref=${c.id}`} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-50">
                    <MapPin className="h-3.5 w-3.5" />
                    {[c.section && `§ ${c.section.slice(0, 32)}`, c.page != null && `p. ${c.page}`].filter(Boolean).join(" · ") || "Locate"}
                  </Link>
                </Tooltip>
              </div>
              <p className="mt-3 text-[15px] font-medium leading-7 text-ink-900">{c.text}</p>
              {c.quote && <blockquote className="mt-2 border-l-2 border-ink-200 pl-4 text-sm leading-6 text-ink-600">“{c.quote}”</blockquote>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

export default function ClaimsPage() {
  return (
    <Suspense>
      <ClaimsInner />
    </Suspense>
  );
}
