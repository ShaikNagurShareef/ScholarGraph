"""Agent harness: typed tool registry, hooks, permissions, sessions, context management and the agent loop.

The loop is provider-independent: each turn the model returns a structured `Step` (thought + tool calls or a final
answer). Read-only tools in a turn run in parallel; write tools run in order.
"""

from __future__ import annotations

import json
import logging
import re
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import yaml
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import SessionEvent
from ..db import session as new_session
from ..llm import Usage, get_provider

log = logging.getLogger("scholargraph.harness")
PKG = Path(__file__).resolve().parent.parent


# ------------------------------------------------------------------ registry
@dataclass
class Tool:
    name: str
    description: str
    input_model: type[BaseModel]
    fn: Callable[["ToolContext", Any], Any]
    tags: frozenset[str] = frozenset({"read"})

    def schema(self) -> dict:
        s = self.input_model.model_json_schema()
        return {"name": self.name, "description": self.description, "tags": sorted(self.tags),
                "parameters": {"type": "object", "properties": s.get("properties", {}), "required": s.get("required", [])}}


class Registry:
    def __init__(self) -> None:
        self.tools: dict[str, Tool] = {}

    def register(self, name: str, description: str, input_model: type[BaseModel], tags: set[str] | None = None):
        def deco(fn):
            self.tools[name] = Tool(name, description, input_model, fn, frozenset(tags or {"read"}))
            return fn
        return deco

    def subset(self, names: list[str] | None) -> list[Tool]:
        if not names or names == ["*"]:
            return list(self.tools.values())
        return [self.tools[n] for n in names if n in self.tools]


REGISTRY = Registry()


# ------------------------------------------------------------------ context / sessions
class Denied(Exception):
    pass


@dataclass
class ToolContext:
    db_factory: Callable[[], Session]
    workspace_id: str
    user_id: str | None
    session_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    mode: str = "auto"  # auto | ask | readonly
    emit: Callable[[str, dict], None] = lambda _t, _d: None
    citations: dict[str, dict] = field(default_factory=dict)
    usage: Usage = field(default_factory=Usage)
    tool_calls: int = 0
    depth: int = 0
    handles: dict[str, str] = field(default_factory=dict)

    def log_event(self, type_: str, payload: dict) -> None:
        try:
            with self.db_factory() as db:
                db.add(SessionEvent(session_id=self.session_id, workspace_id=self.workspace_id, user_id=self.user_id,
                                    type=type_,
                                    payload=json.loads(json.dumps(payload, default=str))))
                db.commit()
        except Exception as e:  # noqa: BLE001
            log.warning("session log failed: %s", e)


# ------------------------------------------------------------------ hooks
PreHook = Callable[[ToolContext, Tool, BaseModel], None]
PostHook = Callable[[ToolContext, Tool, BaseModel, Any], None]


def budget_guard(ctx: ToolContext, tool: Tool, args: BaseModel) -> None:
    if ctx.tool_calls >= get_settings().max_tool_calls:
        raise Denied("tool-call budget exhausted for this session")


def permission_guard(ctx: ToolContext, tool: Tool, args: BaseModel) -> None:
    if ctx.mode == "readonly" and tool.tags & {"write", "clone", "network"}:
        raise Denied(f"{tool.name} is not allowed in readonly mode")
    if ctx.mode == "ask" and "clone" in tool.tags:
        raise Denied(f"{tool.name} requires approval (ask mode)")


def provenance_logger(ctx: ToolContext, tool: Tool, args: BaseModel, result: Any) -> None:
    ctx.log_event("tool_result", {"tool": tool.name, "args": args.model_dump(),
                                  "result_preview": str(result)[:2000]})


PRE_HOOKS: list[PreHook] = [budget_guard, permission_guard]
POST_HOOKS: list[PostHook] = [provenance_logger]


# ------------------------------------------------------------------ subagents + skills
@dataclass
class AgentDef:
    name: str
    description: str
    tools: list[str]
    model: str
    prompt: str


def _parse_md(path: Path) -> tuple[dict, str]:
    raw = path.read_text()
    if raw.startswith("---"):
        _, fm, body = raw.split("---", 2)
        return yaml.safe_load(fm) or {}, body.strip()
    return {}, raw


def load_agents() -> dict[str, AgentDef]:
    out = {}
    for p in sorted((PKG / "agents").glob("*.md")):
        fm, body = _parse_md(p)
        out[fm.get("name", p.stem)] = AgentDef(fm.get("name", p.stem), fm.get("description", ""),
                                               fm.get("tools", ["*"]), fm.get("model", "lead"), body)
    return out


def list_skills() -> dict[str, str]:
    out = {}
    for p in sorted((PKG / "skills").glob("*/SKILL.md")):
        fm, _ = _parse_md(p)
        out[fm.get("name", p.parent.name)] = fm.get("description", "")
    return out


def read_skill(name: str) -> str:
    p = PKG / "skills" / name / "SKILL.md"
    if not p.exists():
        raise FileNotFoundError(f"unknown skill {name}; available: {', '.join(list_skills())}")
    return _parse_md(p)[1]


# ------------------------------------------------------------------ the loop
class ToolCall(BaseModel):
    name: str
    arguments_json: str = Field(description="JSON object with the tool arguments")


class Step(BaseModel):
    thought: str = Field(description="brief reasoning about what to do next (1-3 sentences)")
    tool_calls: list[ToolCall] = Field(description="tools to call now; empty when giving the final answer")
    final_answer: str = Field(description="final answer in markdown when done; empty while still calling tools")


CITE_RE = re.compile(r"\[chunk:([0-9a-f]{32})\]")
# groups like [chunk:a, chunk:b] / [chunk:a; b] / (chunk:a) and bare chunk:a mentions
CITE_GROUP_RE = re.compile(r"[\[(]\s*(?:chunk:)?[0-9a-f]{32}(?:\s*[,;]\s*(?:chunk:)?[0-9a-f]{32})*\s*[\])]")
BARE_CITE_RE = re.compile(r"chunk:([0-9a-f]{32})")
HEX_RE = re.compile(r"[0-9a-f]{32}")


def _system_prompt(agent: AgentDef, tools: list[Tool], memory: str) -> str:
    tool_specs = json.dumps([t.schema() for t in tools], indent=1)
    skills = "\n".join(f"- {k}: {v}" for k, v in list_skills().items())
    return f"""{agent.prompt}

## Operating rules
- Work in steps. Each step return JSON: thought, tool_calls (list of {{name, arguments_json}}), final_answer.
- Call tools to gather evidence before answering. Several read-only tool calls may be issued in one step.
- Every factual sentence in the final answer must cite evidence chunks as [chunk:<chunk_id>] using ids returned by
  search tools — one id per bracket, e.g. [chunk:<id1>][chunk:<id2>]. Never invent chunk ids, never list ids
  outside brackets. If the corpus lacks evidence, say so explicitly.
- When you have enough evidence, return tool_calls=[] and the final_answer.

## Project memory (RESEARCH.md)
{memory or '(empty)'}

## Skills (load full text with load_skill)
{skills}

## Tools
{tool_specs}
"""


def _clip(ctx: ToolContext, result: Any) -> str:
    s = result if isinstance(result, str) else json.dumps(result, default=str, ensure_ascii=False)
    lim = get_settings().tool_result_chars
    if len(s) <= lim:
        return s
    handle = f"h{len(ctx.handles) + 1}"
    ctx.handles[handle] = s
    return s[:lim] + f"\n...[truncated {len(s) - lim} chars; full result stored as handle {handle}]"


def _run_tool(ctx: ToolContext, tools: dict[str, Tool], call: ToolCall) -> tuple[str, str]:
    tool = tools.get(call.name)
    if tool is None:
        return call.name, f"ERROR: unknown tool {call.name}"
    try:
        args = tool.input_model.model_validate(json.loads(call.arguments_json or "{}"))
    except (ValidationError, json.JSONDecodeError) as e:
        return call.name, f"ERROR: invalid arguments: {e}"
    try:
        for h in PRE_HOOKS:
            h(ctx, tool, args)
        ctx.tool_calls += 1
        ctx.emit("step", {"type": "tool_call", "name": tool.name, "summary": call.arguments_json[:300]})
        result = tool.fn(ctx, args)
        for ph in POST_HOOKS:
            ph(ctx, tool, args, result)
        out = _clip(ctx, result)
        ctx.emit("step", {"type": "tool_result", "name": tool.name, "summary": out[:300]})
        return tool.name, out
    except Denied as e:
        return tool.name, f"DENIED: {e}"
    except Exception as e:  # noqa: BLE001
        log.exception("tool %s failed", tool.name)
        return tool.name, f"ERROR: {type(e).__name__}: {e}"


def run_agent(ctx: ToolContext, agent_name: str, task: str, memory: str = "") -> str:
    s = get_settings()
    agents = load_agents()
    agent = agents.get(agent_name) or agents["lead"]
    tools = REGISTRY.subset(agent.tools)
    if ctx.depth > 0:
        tools = [t for t in tools if t.name != "delegate"]
    tmap = {t.name: t for t in tools}
    model = s.sg_model_lead if agent.model == "lead" else s.sg_model_fast
    system = _system_prompt(agent, tools, memory)
    transcript: list[str] = [f"TASK: {task}"]
    ctx.log_event("agent_start", {"agent": agent.name, "task": task, "depth": ctx.depth})
    llm = get_provider()
    for turn in range(s.max_turns):
        prompt = "\n\n".join(transcript)
        if len(prompt) > 120_000:  # compaction of old turns with the fast model
            summary = llm.generate("Summarize the key findings and evidence ids (keep every chunk id) from this agent "
                                   "transcript:\n" + "\n\n".join(transcript[1:-2]), model=s.sg_model_fast,
                                   usage=ctx.usage)
            transcript = [transcript[0], f"SUMMARY OF EARLIER STEPS:\n{summary}", *transcript[-2:]]
            prompt = "\n\n".join(transcript)
        if turn == s.max_turns - 1:
            prompt += "\n\nThis is the last turn: give your final_answer now."
        step: Step = llm.generate(prompt, system=system, schema=Step, model=model, usage=ctx.usage)
        ctx.log_event("model_step", step.model_dump())
        if step.thought:
            ctx.emit("step", {"type": "status", "name": agent.name, "summary": step.thought[:300]})
        if not step.tool_calls:
            ctx.log_event("agent_end", {"agent": agent.name, "answer": step.final_answer})
            return step.final_answer or "(no answer)"
        calls = step.tool_calls[:8]
        reads = [c for c in calls if c.name in tmap and tmap[c.name].tags <= {"read"}]
        writes = [c for c in calls if c not in reads]
        results: list[tuple[str, str]] = []
        if reads:
            with ThreadPoolExecutor(max_workers=min(4, len(reads))) as ex:
                results.extend(ex.map(lambda c: _run_tool(ctx, tmap, c), reads))
        for c in writes:
            results.append(_run_tool(ctx, tmap, c))
        transcript.append(f"STEP {turn + 1} THOUGHT: {step.thought}\n" + "\n".join(
            f"TOOL {name} RESULT:\n{res}" for name, res in results))
    return "Turn limit reached without a final answer."


def finalize_citations(ctx: ToolContext, answer: str) -> tuple[str, list[dict]]:
    """Citation guard: keep only citations to chunks actually retrieved in this session; renumber as [C1].."""
    markers: dict[str, str] = {}
    cites: list[dict] = []

    def mark(cid: str) -> str | None:
        info = ctx.citations.get(cid)
        if info is None:
            return None  # unsupported citation dropped
        if cid not in markers:
            markers[cid] = f"C{len(markers) + 1}"
            cites.append({"marker": markers[cid], "chunk_id": cid, **info})
        return markers[cid]

    def group(m: re.Match) -> str:
        if "chunk:" not in m.group(0) and m.group(0).startswith("("):
            return m.group(0)  # a plain parenthesised hex string that is not a citation
        out = [mk for mk in (mark(cid) for cid in HEX_RE.findall(m.group(0))) if mk]
        return "".join(f"[{mk}]" for mk in dict.fromkeys(out))

    text = CITE_GROUP_RE.sub(group, answer)
    text = BARE_CITE_RE.sub(lambda m: f"[{mark(m.group(1))}]" if mark(m.group(1)) else "", text)
    text = re.sub(r"\[\s*\]", "", text)
    text = re.sub(r"(\[C\d+\])(?:\s*\1)+", r"\1", text)
    text = re.sub(r"[ \t]+([.,;:])", r"\1", text)
    return text, cites


class CiteVerdict(BaseModel):
    marker: str
    supported: bool


class CiteCheck(BaseModel):
    verdicts: list[CiteVerdict]


def cite_check(ctx: ToolContext, answer: str, cites: list[dict]) -> tuple[str, dict]:
    """Re-read each cited chunk and flag sentences whose citation does not support them."""
    if not cites:
        return answer, {"checked": 0, "unsupported": 0}
    sentences = re.split(r"(?<=[.!?])\s+", answer)
    pairs = []
    for c in cites:
        sent = next((s for s in sentences if f"[{c['marker']}]" in s), "")
        pairs.append({"marker": c["marker"], "sentence": sent[:600], "evidence": c.get("quote", "")[:1500]})
    try:
        res: CiteCheck = get_provider().generate(
            "For each item decide if the evidence supports the sentence's claim attributed to that marker.\n"
            + json.dumps(pairs, ensure_ascii=False), schema=CiteCheck, model=get_settings().sg_model_fast,
            usage=ctx.usage)
    except Exception as e:  # noqa: BLE001
        log.warning("cite_check failed: %s", e)
        return answer, {"checked": 0, "unsupported": 0, "error": str(e)}
    bad = {v.marker for v in res.verdicts if not v.supported}
    for m in bad:
        answer = answer.replace(f"[{m}]", f"[{m}⚠]")
    for c in cites:
        c["supported"] = c["marker"] not in bad
    return answer, {"checked": len(res.verdicts), "unsupported": len(bad)}


def new_context(workspace_id: str, user_id: str | None, emit=None, mode: str = "auto") -> ToolContext:
    return ToolContext(db_factory=new_session, workspace_id=workspace_id, user_id=user_id,
                       emit=emit or (lambda _t, _d: None), mode=mode)


def timed(fn):
    def wrap(*a, **k):
        t = time.time()
        try:
            return fn(*a, **k)
        finally:
            log.info("%s took %.2fs", fn.__name__, time.time() - t)
    return wrap
