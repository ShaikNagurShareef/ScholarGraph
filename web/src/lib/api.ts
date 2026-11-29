"use client";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:7860").replace(/\/$/, "");

const TOKEN_KEY = "sg_token";
const WS_KEY = "sg_ws";

// ---------- storage ----------
function safeGet(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export const getToken = () => safeGet(TOKEN_KEY);
export const setToken = (t: string | null) => safeSet(TOKEN_KEY, t);
export const getWorkspaceId = () => safeGet(WS_KEY);
export const setWorkspaceId = (id: string | null) => safeSet(WS_KEY, id);

export function signOut() {
  setToken(null);
  setWorkspaceId(null);
  if (typeof window !== "undefined") window.location.href = "/login";
}

// ---------- types ----------
export type Id = string;

export interface TokenResponse {
  access_token: string;
  token_type: string;
}
export interface Me {
  user: { id: Id; email: string; name: string; is_admin?: boolean };
  orgs: { id: Id; name: string; role: string }[];
  workspaces: { id: Id; name: string; org_id: Id; role?: string }[];
}
export interface Workspace {
  id: Id;
  name: string;
  org_id: Id;
  paper_count?: number;
}
export interface ApiKey {
  id: Id;
  name: string;
  prefix: string;
  created_at: string;
}
export interface CreatedApiKey {
  id: Id;
  name: string;
  key: string;
}
export type PaperStatus = "queued" | "processing" | "ready" | "failed";
export interface PaperSummary {
  id: Id;
  title: string | null;
  authors: string[];
  year: number | null;
  venue: string | null;
  arxiv_id: string | null;
  doi: string | null;
  status: PaperStatus;
  tldr: string | null;
  error?: string | null;
  progress?: string | null;
  source?: string | null;
  counts?: { claims: number; verified_claims: number; equations: number; results: number; analyses: number };
  created_at: string;
}
export interface Claim {
  id: Id;
  kind: string;
  text: string;
  section: string | null;
  page: number | null;
  quote: string | null;
  confidence: number | null;
  verified: boolean | null;
}
export interface Equation {
  id: Id;
  label: string | null;
  latex: string;
  role: string | null;
  section: string | null;
  page: number | null;
  symbols: { symbol: string; meaning: string }[];
  depends_on: string[];
}
export interface Result {
  id: Id;
  method: string;
  dataset: string;
  metric: string;
  value: string | number;
  setting: string | null;
  is_proposed: boolean;
  quote: string | null;
}
export interface Concept {
  id: Id;
  kind: string;
  name: string;
  role: string | null;
}
export interface Repository {
  id: Id;
  url: string;
  stars: number | null;
  score: number | null;
  official: boolean;
  license: string | null;
  source: string | null;
}
export type AnalysisKind = "math" | "novelty" | "review" | "repos" | "litreview" | "buildon";
export interface AnalysisRef {
  id: Id;
  kind: AnalysisKind;
  status: string;
  created_at: string;
}
export interface PaperDetail extends Omit<PaperSummary, "created_at"> {
  abstract: string | null;
  problem_statement: string | null;
  claims: Claim[];
  equations: Equation[];
  results: Result[];
  concepts: Concept[];
  repositories: Repository[];
  analyses: AnalysisRef[];
  url?: string | null;
}
export interface Job {
  id: Id;
  kind: string;
  status: "queued" | "running" | "done" | "failed";
  error: string | null;
  progress: string | null;
  paper_id: Id | null;
  created_at: string;
}
export interface GraphNodeData {
  id: string;
  label: string;
  type: string;
  kind?: string;
  year?: number;
  community?: number;
  [k: string]: unknown;
}
export interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  relation: string;
}
export interface GraphResponse {
  elements: { nodes: { data: GraphNodeData }[]; edges: { data: GraphEdgeData }[] };
  stats: { nodes: number; edges: number; communities: number };
}
export interface Citation {
  marker: string;
  chunk_id: string;
  paper_id: string;
  paper_title: string;
  section: string | null;
  page: number | null;
  quote: string;
  supported?: boolean;
}
export interface AskStep {
  type: "tool_call" | "tool_result" | "status";
  name: string;
  summary: string;
}
export interface AskAnswer {
  text: string;
  citations: Citation[];
}
export interface AnalysisSummary {
  id: Id;
  kind: AnalysisKind;
  paper_id: Id | null;
  paper_title: string | null;
  status: string;
  error?: string | null;
  options?: AnalysisOptions;
  created_at: string;
}
export interface AnalysisDetail {
  id: Id;
  kind: AnalysisKind;
  paper_id: Id | null;
  status: string;
  markdown: string | null;
  data: unknown;
  created_at: string;
  session_id: string | null;
  error: string | null;
  options?: AnalysisOptions;
}
export interface Stats {
  papers: number; ready: number; failed: number; processing: number; concepts: number; claims: number;
  verified_claims: number; equations: number; results: number; repositories: number; analyses: number;
}
export interface SessionSummary {
  session_id: string; agent: string; task: string; status: string; error?: string | null;
  user: { id: string; email: string; name: string } | null; workspace: { id: string; name: string } | null;
  analysis_id?: string | null; paper_id?: string | null; steps: number; tool_calls: number;
  input_tokens: number; output_tokens: number; started_at: string; ended_at: string; duration_s: number;
}
export interface SessionEvent { id: number; type: string; payload: Record<string, unknown>; ts: string }
export interface AuditRow { id: number; ts: string; action: string; target: string; user_email: string | null; workspace: string | null; workspace_id: string | null }
export interface AdminOverview {
  users: number; orgs: number; workspaces: number; papers: number; papers_by_status: Record<string, number>;
  claims: number; verified_claims: number; equations: number; results: number; concepts: number; repositories: number;
  analyses: number; analyses_by_kind: Record<string, number>; agent_sessions: number; agent_sessions_7d: number;
  jobs_failed: number; jobs_pending: number; input_tokens: number; output_tokens: number;
  papers_per_day: { date: string; count: number }[];
}
export interface AdminPaper {
  id: string; title: string; authors: string[]; year: number | null; arxiv_id: string | null; status: PaperStatus;
  error: string | null; created_at: string; workspace_id: string; workspace: string; org: string; org_id: string;
  claims: number; equations: number; results: number; analyses: number;
}
export interface AdminUser {
  id: string; email: string; name: string; is_admin: boolean; created_at: string; last_login_at: string | null;
  orgs: { org: string; role: string }[]; agent_sessions: number;
}
export type AnnotationKind = "claim" | "limitation" | "result" | "equation" | "figure" | "table";
export interface PdfAnnotation {
  id: string; kind: AnnotationKind; ref_id: string | null; page: number; rects: number[][];
  label: string; text: string; explanation: string;
}
export interface AnnotationsResponse { has_pdf: boolean; pages: number[][]; items: PdfAnnotation[] }
export interface CorpusClaim {
  id: string; paper_id: string; paper_title: string; year: number | null; kind: string; text: string; quote: string;
  section: string; page: number | null; verified: boolean;
}
export interface CorpusEquation {
  id: string; paper_id: string; paper_title: string; label: string; latex: string; role: string; page: number | null;
  description: string; symbols: { symbol: string; meaning: string }[]; depends_on: string[];
}
export interface CorpusResult {
  id: string; paper_id: string; paper_title: string; year: number | null; method: string; dataset: string; metric: string;
  value: string; setting: string; is_proposed: boolean; verified: boolean;
}
export interface CorpusConcept {
  id: string; kind: string; name: string; description: string; certified: boolean;
  papers: { paper_id: string; paper_title: string; role: string }[];
}
export interface AnalysisOptions {
  venue?: string;
  mode?: string;
  topic?: string;
}

// ---------- core fetch ----------
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function handle401() {
  setToken(null);
  if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
    window.location.href = "/login";
  }
}

export async function rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const method = (init.method ?? "GET").toUpperCase();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch (e) {
    // transient network failure (cold start / connection reset): retry idempotent reads once
    if (method !== "GET" || init.signal?.aborted) throw e;
    await new Promise((r) => setTimeout(r, 900));
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  }
  if (res.status === 401 && token) {
    handle401();
  }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      else if (body?.message) msg = body.message;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  return res;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await rawFetch(path, init);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

const ws = (wsId: string) => `/workspaces/${encodeURIComponent(wsId)}`;

// ---------- job worker nudge (serverless backend) ----------
let drainInFlight = false;

/** Fire-and-forget POST /jobs/drain; at most one outstanding request per tab. */
export function drainJobs(wsId: string): void {
  if (drainInFlight || typeof window === "undefined") return;
  drainInFlight = true;
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    fetch(`${API_URL}${ws(wsId)}/jobs/drain`, { method: "POST", headers, keepalive: true })
      .catch(() => undefined)
      .finally(() => {
        drainInFlight = false;
      });
  } catch {
    drainInFlight = false;
  }
}

function withDrain<T>(wsId: string, p: Promise<T>): Promise<T> {
  return p.then((r) => {
    drainJobs(wsId);
    return r;
  });
}

// ---------- endpoints ----------
export const api = {
  healthz: () => req<{ status: string }>("/healthz"),

  signup: (b: { email: string; password: string; name: string; org_name: string }) =>
    req<TokenResponse>("/auth/signup", json("POST", b)),
  login: (b: { email: string; password: string }) => req<TokenResponse>("/auth/login", json("POST", b)),
  me: () => req<Me>("/me"),

  workspaces: () => req<Workspace[]>("/workspaces"),
  createWorkspace: (name: string, org_id?: string) =>
    req<Workspace>("/workspaces", json("POST", { name, ...(org_id ? { org_id } : {}) })),

  revokeApiKey: (w: string, id: string) => req<void>(`${ws(w)}/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" }),
  apiKeys: (w: string) => req<ApiKey[]>(`${ws(w)}/api-keys`),
  createApiKey: (w: string, name: string) => req<CreatedApiKey>(`${ws(w)}/api-keys`, json("POST", { name })),

  papers: (w: string) => req<PaperSummary[]>(`${ws(w)}/papers`),
  addPaper: (w: string, source: string) =>
    withDrain(w, req<{ paper_id: string; job_id: string }>(`${ws(w)}/papers`, json("POST", { source }))),
  uploadPaper: (w: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return withDrain(w, req<{ paper_id: string; job_id: string }>(`${ws(w)}/papers/upload`, { method: "POST", body: fd }));
  },
  paper: (w: string, pid: string) => req<PaperDetail>(`${ws(w)}/papers/${encodeURIComponent(pid)}`),
  deletePaper: (w: string, pid: string) => req<void>(`${ws(w)}/papers/${encodeURIComponent(pid)}`, { method: "DELETE" }),

  jobs: (w: string) => req<Job[]>(`${ws(w)}/jobs`),
  annotations: (w: string, pid: string, refresh = false) =>
    req<AnnotationsResponse>(`${ws(w)}/papers/${encodeURIComponent(pid)}/annotations${refresh ? "?refresh=true" : ""}`),
  pdfBytes: async (w: string, pid: string) => (await rawFetch(`${ws(w)}/papers/${encodeURIComponent(pid)}/pdf`)).arrayBuffer(),
  downloadPdf: async (w: string, pid: string, annotated: boolean) => {
    const res = await rawFetch(`${ws(w)}/papers/${encodeURIComponent(pid)}/pdf${annotated ? "?annotated=true" : ""}`);
    const blob = await res.blob();
    const m = (res.headers.get("Content-Disposition") || "").match(/filename="?([^";]+)"?/);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = m?.[1] || "paper.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  corpusClaims: (w: string) => req<CorpusClaim[]>(`${ws(w)}/claims`),
  corpusEquations: (w: string) => req<CorpusEquation[]>(`${ws(w)}/equations`),
  corpusResults: (w: string) => req<CorpusResult[]>(`${ws(w)}/results`),
  corpusConcepts: (w: string) => req<CorpusConcept[]>(`${ws(w)}/concepts`),
  stats: (w: string) => req<Stats>(`${ws(w)}/stats`),
  retryPaper: (w: string, pid: string) =>
    withDrain(w, req<{ paper_id: string; job_id: string }>(`${ws(w)}/papers/${encodeURIComponent(pid)}/retry`, { method: "POST" })),
  retryFailed: (w: string) => withDrain(w, req<{ retried: number }>(`${ws(w)}/papers/retry-failed`, { method: "POST" })),
  retryAnalysis: (w: string, id: string) =>
    withDrain(w, req<{ analysis_id: string }>(`${ws(w)}/analyses/${encodeURIComponent(id)}/retry`, { method: "POST" })),
  activity: (w: string) => req<SessionSummary[]>(`${ws(w)}/activity?limit=100`),
  session: (w: string, sid: string) => req<SessionEvent[]>(`${ws(w)}/activity/${encodeURIComponent(sid)}`),
  audit: (w: string) => req<AuditRow[]>(`${ws(w)}/audit`),
  admin: {
    overview: () => req<AdminOverview>(`/admin/overview`),
    papers: (status?: string) => req<AdminPaper[]>(`/admin/papers${status ? `?status=${status}` : ""}`),
    users: () => req<AdminUser[]>(`/admin/users`),
    activity: () => req<SessionSummary[]>(`/admin/activity?limit=200`),
    session: (sid: string) => req<SessionEvent[]>(`/admin/activity/${encodeURIComponent(sid)}`),
    audit: () => req<AuditRow[]>(`/admin/audit`),
  },

  graph: (w: string, types: string[]) =>
    req<GraphResponse>(`${ws(w)}/graph?types=${encodeURIComponent(types.join(","))}`),
  graphPath: (w: string, src: string, dst: string) =>
    req<{ path: string[] }>(`${ws(w)}/graph/path?src=${encodeURIComponent(src)}&dst=${encodeURIComponent(dst)}`),
  exportGraph: async (w: string, format: "graphml" | "jsonld") => {
    const res = await rawFetch(`${ws(w)}/graph/export?format=${format}`);
    const blob = await res.blob();
    const cd = res.headers.get("Content-Disposition") || "";
    const m = cd.match(/filename="?([^";]+)"?/);
    const filename = m?.[1] || `scholargraph.${format === "graphml" ? "graphml" : "jsonld"}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  createAnalysis: (w: string, b: { kind: AnalysisKind; paper_id?: string; options?: AnalysisOptions }) =>
    withDrain(w, req<{ analysis_id: string; job_id: string }>(`${ws(w)}/analyses`, json("POST", { options: {}, ...b }))),
  analyses: (w: string) => req<AnalysisSummary[]>(`${ws(w)}/analyses`),
  analysis: (w: string, id: string) => req<AnalysisDetail>(`${ws(w)}/analyses/${encodeURIComponent(id)}`),
};

// ---------- SSE (POST) ----------
export interface AskHandlers {
  onStep?: (s: AskStep) => void;
  onAnswer?: (a: AskAnswer) => void;
  onError?: (message: string) => void;
  onDone?: () => void;
}

export async function ask(
  w: string,
  body: { question: string; paper_id?: string },
  handlers: AskHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await rawFetch(`${ws(w)}/ask`, {
    ...json("POST", body),
    headers: { Accept: "text/event-stream" },
    signal,
  });
  if (!res.body) throw new Error("No response body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;

  const dispatch = (block: string) => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (!dataLines.length && event === "message") return;
    let data: unknown = {};
    const raw = dataLines.join("\n");
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      data = { text: raw, message: raw };
    }
    const d = data as Record<string, unknown>;
    switch (event) {
      case "step":
        handlers.onStep?.(d as unknown as AskStep);
        break;
      case "answer":
        handlers.onAnswer?.({ text: String(d.text ?? ""), citations: (d.citations as Citation[]) ?? [] });
        break;
      case "error":
        handlers.onError?.(String(d.message ?? "Unknown error"));
        break;
      case "done":
        finished = true;
        handlers.onDone?.();
        break;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const p of parts) dispatch(p);
  }
  if (buffer.trim()) dispatch(buffer);
  if (!finished) handlers.onDone?.();
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
