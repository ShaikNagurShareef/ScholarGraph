"""`sg` CLI — talks to a ScholarGraph API (hosted or local) with an API key."""

from __future__ import annotations

import json
import os
import sys
import time

import httpx
import typer

app = typer.Typer(help="ScholarGraph CLI")
API = os.environ.get("SG_API_URL", "http://localhost:7860").rstrip("/")
KEY = os.environ.get("SG_API_KEY", "")
WS = os.environ.get("SG_WORKSPACE", "")


def _c() -> httpx.Client:
    if not KEY or not WS:
        typer.echo("Set SG_API_KEY and SG_WORKSPACE (create a key in Settings).", err=True)
        raise typer.Exit(1)
    return httpx.Client(base_url=f"{API}/workspaces/{WS}", headers={"X-API-Key": KEY}, timeout=120)


@app.command()
def ingest(source: str, wait: bool = True):
    """Ingest an arXiv id / DOI / URL, or a local PDF path."""
    with _c() as c:
        if os.path.exists(source):
            with open(source, "rb") as f:
                r = c.post("/papers/upload", files={"file": (os.path.basename(source), f, "application/pdf")})
        else:
            r = c.post("/papers", json={"source": source})
        r.raise_for_status()
        pid = r.json()["paper_id"]
        typer.echo(f"paper {pid} queued")
        while wait:
            p = c.get(f"/papers/{pid}").json()
            typer.echo(f"  status: {p['status']}")
            if p["status"] in ("ready", "failed"):
                break
            time.sleep(5)


@app.command()
def papers():
    with _c() as c:
        for p in c.get("/papers").json():
            typer.echo(f"{p['id']}  [{p['status']}]  {p['title'][:90]}")


@app.command()
def ask(question: str, paper: str = typer.Option(None)):
    """Ask the lead agent; streams agent steps and prints a cited answer."""
    with _c() as c, c.stream("POST", "/ask", json={"question": question, "paper_id": paper}) as r:
        event = None
        for line in r.iter_lines():
            if line.startswith("event: "):
                event = line[7:]
            elif line.startswith("data: "):
                d = json.loads(line[6:])
                if event == "step":
                    typer.echo(f"  · {d.get('type')}: {d.get('name')} {d.get('summary', '')[:120]}", err=True)
                elif event == "answer":
                    typer.echo("\n" + d["text"] + "\n")
                    for ct in d["citations"]:
                        typer.echo(f"[{ct['marker']}] {ct['paper_title']} — {ct['section']} p.{ct['page']}")
                elif event == "error":
                    typer.echo(f"error: {d['message']}", err=True)


def _analysis(kind: str, paper: str | None, **options):
    with _c() as c:
        r = c.post("/analyses", json={"kind": kind, "paper_id": paper, "options": options})
        r.raise_for_status()
        aid = r.json()["analysis_id"]
        while True:
            a = c.get(f"/analyses/{aid}").json()
            if a["status"] in ("done", "failed"):
                typer.echo(a["markdown"] or a["error"])
                return
            typer.echo(f"  {a['status']}…", err=True)
            time.sleep(5)


@app.command()
def math(paper: str):
    _analysis("math", paper)


@app.command()
def novelty(paper: str):
    _analysis("novelty", paper)


@app.command()
def review(paper: str, venue: str = "neurips", mode: str = "review"):
    _analysis("review", paper, venue=venue, mode=mode)


@app.command()
def repos(paper: str):
    _analysis("repos", paper)


@app.command()
def buildon(paper: str):
    _analysis("buildon", paper)


@app.command()
def litreview(topic: str):
    _analysis("litreview", None, topic=topic)


@app.command("graph-export")
def graph_export(fmt: str = "graphml", out: str = "scholargraph.graphml"):
    with _c() as c:
        r = c.get("/graph/export", params={"format": fmt})
        open(out, "wb").write(r.content)
        typer.echo(f"wrote {out}")


if __name__ == "__main__":
    sys.exit(app())
