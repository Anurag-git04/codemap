"""Tests for CodeMap GraphRAG engine and FastAPI endpoints."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

import codemap
import llm
import server


def _create_sample_repo(tmp_path: Path) -> Path:
    pkg = tmp_path / "sample_app"
    pkg.mkdir(parents=True)
    (pkg / "__init__.py").write_text("", encoding="utf-8")
    (pkg / "sessions.py").write_text(
        '"""Manage HTTP sessions and redirect handling."""\n'
        "from .cookies import CookieStore\n\n"
        "def follow_redirects(url: str) -> str:\n"
        "    store = CookieStore()\n"
        "    return store.get(url)\n",
        encoding="utf-8",
    )
    (pkg / "cookies.py").write_text(
        '"""Cookie storage utilities."""\n'
        "class CookieStore:\n"
        "    def get(self, key: str) -> str:\n"
        "        return key\n",
        encoding="utf-8",
    )
    (pkg / "utils.py").write_text(
        '"""String formatting helpers."""\n'
        "def slugify(text: str) -> str:\n"
        "    return text.lower().replace(' ', '-')\n",
        encoding="utf-8",
    )

    # Also add a small TypeScript module pair to verify multi-language mapping
    web = tmp_path / "web"
    web.mkdir()
    (web / "api.ts").write_text(
        "// Fetch helper\nexport function fetchGraph() { return {}; }\n",
        encoding="utf-8",
    )
    (web / "app.ts").write_text(
        'import { fetchGraph } from "./api";\nexport const initApp = () => fetchGraph();\n',
        encoding="utf-8",
    )
    return tmp_path


def test_build_and_graphrag_expansion(tmp_path: Path, monkeypatch) -> None:
    repo_dir = _create_sample_repo(tmp_path / "repo")
    monkeypatch.setattr(codemap, "MAPS_DIR", tmp_path / "maps")
    map_file = tmp_path / "codemap.json"

    data = codemap.build(repo_dir, map_path=map_file, save_png=False)

    assert map_file.exists()
    assert data["stats"]["total_files"] == 6
    assert ["sample_app/sessions.py", "sample_app/cookies.py"] in data["edges"]
    assert ["web/app.ts", "web/api.ts"] in data["edges"]

    # Plain RAG only finds sessions.py for "redirects followed"
    plain = codemap.retrieve("How are redirects followed?", use_graph=False, map_data=data)
    assert plain == ["sample_app/sessions.py"]

    # GraphRAG expands along the import edge to include cookies.py
    detailed = codemap.retrieve_detailed("How are redirects followed?", use_graph=True, map_data=data)
    assert "sample_app/sessions.py" in detailed["picked"]
    assert "sample_app/cookies.py" in detailed["picked"]
    assert detailed["neighbor_files"][0]["via"] == "sample_app/sessions.py"

    # Broad overview query with no lexical matches falls back to architectural hubs
    overview_ret = codemap.retrieve_detailed("simple what this project do", use_graph=True, map_data=data)
    assert overview_ret["seed_mode"] == "hub_fallback"
    assert len(overview_ret["picked"]) >= 2


def test_github_url_parser() -> None:
    assert codemap.parse_github_target("https://github.com/psf/requests") == (
        "https://github.com/psf/requests.git",
        "psf",
        "requests",
    )
    assert codemap.parse_github_target("pallets/flask") == (
        "https://github.com/pallets/flask.git",
        "pallets",
        "flask",
    )


def test_fastapi_endpoints(tmp_path: Path, monkeypatch) -> None:
    repo_dir = _create_sample_repo(tmp_path / "repo")
    maps_dir = tmp_path / "maps"
    monkeypatch.setattr(codemap, "MAPS_DIR", maps_dir)
    monkeypatch.setattr(codemap, "MAP", tmp_path / "codemap.json")

    client = TestClient(server.app)

    res_index = client.post("/api/repos/index", json={"target": str(repo_dir)})
    assert res_index.status_code == 200
    payload = res_index.json()
    repo_id = payload["id"]
    assert len(payload["nodes"]) == 6
    assert len(payload["edges"]) == 2

    res_file = client.get("/api/file", params={"repo_id": repo_id, "path": "sample_app/sessions.py"})
    assert res_file.status_code == 200
    assert "follow_redirects" in res_file.json()["defs"]
    assert "sample_app/cookies.py" in res_file.json()["imports"]

    res_ret = client.post(
        "/api/retrieve",
        json={"repo_id": repo_id, "question": "How does follow redirects work?", "use_graph": True},
    )
    assert res_ret.status_code == 200
    assert "sample_app/cookies.py" in res_ret.json()["picked"]

    # Ask without API key should return clear 400 rather than crashing
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    llm.configure(api_key="")
    res_ask = client.post(
        "/api/ask",
        json={"repo_id": repo_id, "question": "How does follow redirects work?"},
    )
    assert res_ask.status_code == 400
    assert "API key" in res_ask.json()["detail"]
