"""Integration tests against Postgres+pgvector (set TEST_DATABASE_URL) with a fake model provider."""

import os

import pytest

DB = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DB, reason="TEST_DATABASE_URL not set")


class FakeLLM:
    def generate(self, prompt, *, system="", model=None, schema=None, temperature=0.2, usage=None):
        from scholargraph.harness.core import Step

        if schema is Step:
            if "TOOL search_chunks RESULT" in prompt:
                import re

                cid = re.search(r'"chunk_id": "([0-9a-f]{32})"', prompt)
                return Step(thought="answer", tool_calls=[],
                            final_answer=f"Attention is used [chunk:{cid.group(1) if cid else 'x' * 32}].")
            from scholargraph.harness.core import ToolCall

            return Step(thought="search", tool_calls=[ToolCall(name="search_chunks",
                                                               arguments_json='{"query": "attention"}')],
                        final_answer="")
        return schema.model_validate({"verdicts": []}) if schema else "ok"

    def embed(self, texts, *, task="RETRIEVAL_DOCUMENT"):
        return [[1.0] + [0.0] * 767 for _ in texts]


@pytest.fixture(scope="module")
def client():
    os.environ["DATABASE_URL"] = DB
    os.environ["RUN_WORKER"] = "false"
    from fastapi.testclient import TestClient

    from scholargraph import llm
    from scholargraph.api import app

    llm.set_provider(FakeLLM())
    with TestClient(app) as c:
        yield c


def _signup(client, email):
    r = client.post("/auth/signup", json={"email": email, "password": "password123", "name": "T", "org_name": email})
    assert r.status_code == 200, r.text
    tok = r.json()["access_token"]
    h = {"Authorization": f"Bearer {tok}"}
    ws = client.get("/me", headers=h).json()["workspaces"][0]["id"]
    return h, ws


def test_tenant_isolation_and_api_keys(client):
    import uuid

    h1, ws1 = _signup(client, f"a{uuid.uuid4().hex[:6]}@x.io")
    h2, ws2 = _signup(client, f"b{uuid.uuid4().hex[:6]}@x.io")
    assert client.get(f"/workspaces/{ws1}/papers", headers=h1).status_code == 200
    assert client.get(f"/workspaces/{ws1}/papers", headers=h2).status_code == 404  # no cross-tenant access
    key = client.post(f"/workspaces/{ws1}/api-keys", json={"name": "ci"}, headers=h1).json()["key"]
    assert client.get(f"/workspaces/{ws1}/papers", headers={"X-API-Key": key}).status_code == 200
    assert client.get(f"/workspaces/{ws2}/papers", headers={"X-API-Key": key}).status_code in (403, 404)


def test_ask_agent_loop_with_citations(client):
    import uuid

    from scholargraph.db import Chunk, Paper, session

    h, ws = _signup(client, f"c{uuid.uuid4().hex[:6]}@x.io")
    with session() as db:
        p = Paper(workspace_id=ws, title="Attention Is All You Need", status="ready")
        db.add(p)
        db.flush()
        db.add(Chunk(workspace_id=ws, paper_id=p.id, section="3 Model", page=3,
                     text="Scaled dot-product attention computes attention weights.", embedding=[1.0] + [0.0] * 767))
        db.commit()
    with client.stream("POST", f"/workspaces/{ws}/ask", json={"question": "what is attention"}, headers=h) as r:
        body = "".join(r.iter_text())
    assert "event: answer" in body and "[C1]" in body and "3 Model" in body
