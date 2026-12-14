"""FastAPI backend for CodeMap — interactive GraphRAG repository visualizer & AI Q&A."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import codemap
import llm

HERE = Path(__file__).resolve().parent
FRONTEND_DIST = HERE / "frontend" / "dist"
FRONTEND_ASSETS = FRONTEND_DIST / "assets"

app = FastAPI(title="CodeMap GraphRAG API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class IndexRepoRequest(BaseModel):
    target: str = Field(..., min_length=1, description="GitHub URL, owner/repo, or local folder path")
    refresh: bool = False


class RetrieveRequest(BaseModel):
    question: str = Field(..., min_length=1)
    repo_id: str | None = None
    use_graph: bool = True
    k: int = Field(default=3, ge=1, le=8)


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1)
    repo_id: str | None = None
    use_graph: bool = True
    compare: bool = False


class ConfigRequest(BaseModel):
    api_key: str | None = None
    base_url: str | None = None
    model: str | None = None


def _format_graph_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Convert raw codemap JSON into frontend-friendly nodes, edges, and stats."""
    files = data.get("files", {})
    edges = data.get("edges", [])

    incoming: dict[str, list[str]] = {rel: [] for rel in files}
    outgoing: dict[str, list[str]] = {rel: [] for rel in files}
    for src, dst in edges:
        if src in outgoing and dst in incoming:
            outgoing[src].append(dst)
            incoming[dst].append(src)

    nodes = []
    for rel, info in files.items():
        nodes.append(
            {
                "id": rel,
                "label": Path(rel).name,
                "path": rel,
                "module": info.get("module", rel),
                "language": info.get("language", "python"),
                "package": info.get("package", "(root)"),
                "lines": info.get("lines", 0),
                "defs": info.get("defs_ordered") or info.get("defs", []),
                "doc": info.get("doc", ""),
                "in_degree": info.get("in_degree", len(incoming[rel])),
                "out_degree": info.get("out_degree", len(outgoing[rel])),
                "pagerank": info.get("pagerank", 0.0),
                "imports": outgoing[rel],
                "imported_by": incoming[rel],
            }
        )

    return {
        "id": data.get("id") or codemap.make_repo_id(data.get("name", Path(data["root"]).name)),
        "name": data.get("name") or Path(data["root"]).name,
        "source_url": data.get("source_url"),
        "root": data["root"],
        "stats": data.get("stats", {}),
        "nodes": nodes,
        "edges": [{"source": s, "target": d} for s, d in edges],
    }


def _resolve_map(repo_id: str | None = None) -> dict[str, Any]:
    try:
        return codemap.load_map(repo_id=repo_id)
    except FileNotFoundError:
        # Auto-index CodeMap itself on first boot so the UI opens with a live graph
        return codemap.build(HERE, save_png=False)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
def get_config() -> dict[str, Any]:
    return llm.get_config()


@app.post("/api/config")
def update_config(req: ConfigRequest) -> dict[str, Any]:
    return llm.configure(api_key=req.api_key, base_url=req.base_url, model=req.model)


@app.get("/api/repos")
def list_repos() -> dict[str, Any]:
    codemap.MAPS_DIR.mkdir(parents=True, exist_ok=True)
    repos: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for path in sorted(codemap.MAPS_DIR.glob("*.json")):
        try:
            data = codemap.load_map(map_path=path)
            rid = data.get("id") or path.stem
            seen_ids.add(rid)
            stats = data.get("stats", {})
            repos.append(
                {
                    "id": rid,
                    "name": data.get("name", rid),
                    "source_url": data.get("source_url"),
                    "total_files": stats.get("total_files", len(data.get("files", {}))),
                    "total_edges": stats.get("total_edges", len(data.get("edges", []))),
                    "languages": stats.get("languages", {}),
                }
            )
        except Exception:
            continue

    if not repos:
        data = _resolve_map()
        stats = data.get("stats", {})
        repos.append(
            {
                "id": data["id"],
                "name": data["name"],
                "source_url": data.get("source_url"),
                "total_files": stats.get("total_files", len(data.get("files", {}))),
                "total_edges": stats.get("total_edges", len(data.get("edges", []))),
                "languages": stats.get("languages", {}),
            }
        )

    return {"repos": repos}


@app.post("/api/repos/index")
async def index_repo(req: IndexRepoRequest) -> dict[str, Any]:
    try:
        data = await run_in_threadpool(
            codemap.build,
            req.target.strip(),
            None,
            False,
            req.refresh,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if not data.get("files"):
        raise HTTPException(
            status_code=422,
            detail="No supported Python, JavaScript, or TypeScript source files found in this repository.",
        )

    return _format_graph_payload(data)


@app.get("/api/graph")
def get_graph(repo_id: str | None = Query(default=None)) -> dict[str, Any]:
    data = _resolve_map(repo_id=repo_id)
    return _format_graph_payload(data)


@app.get("/api/file")
def get_file(
    path: str = Query(..., min_length=1),
    repo_id: str | None = Query(default=None),
) -> dict[str, Any]:
    data = _resolve_map(repo_id=repo_id)
    if path not in data["files"]:
        raise HTTPException(status_code=404, detail=f"File not in code map: {path}")

    root = Path(data["root"]).resolve()
    target = (root / path).resolve()
    if root not in target.parents and target != root:
        raise HTTPException(status_code=403, detail="Access denied outside repository root")
    if not target.exists():
        raise HTTPException(status_code=404, detail="Source file no longer exists on disk")

    content = target.read_text(errors="ignore")
    info = data["files"][path]
    edges = data.get("edges", [])
    imports = [b for a, b in edges if a == path]
    imported_by = [a for a, b in edges if b == path]

    return {
        "path": path,
        "language": info.get("language", "python"),
        "module": info.get("module", path),
        "lines": info.get("lines", content.count("\n") + 1),
        "defs": info.get("defs_ordered") or info.get("defs", []),
        "doc": info.get("doc", ""),
        "imports": imports,
        "imported_by": imported_by,
        "content": content,
    }


@app.post("/api/retrieve")
def preview_retrieval(req: RetrieveRequest) -> dict[str, Any]:
    data = _resolve_map(repo_id=req.repo_id)
    return codemap.retrieve_detailed(
        req.question,
        k=req.k,
        use_graph=req.use_graph,
        map_data=data,
    )


@app.post("/api/ask")
async def ask_repo(req: AskRequest) -> dict[str, Any]:
    data = _resolve_map(repo_id=req.repo_id)
    retrieval = codemap.retrieve_detailed(
        req.question,
        use_graph=req.use_graph,
        map_data=data,
    )

    if not llm.is_configured():
        raise HTTPException(
            status_code=400,
            detail="LLM API key is not configured. Add GEMINI_API_KEY in Settings or your .env file. (Tip: use 'Preview Retrieval' to inspect GraphRAG file selection for free without an API key!)",
        )

    t0 = time.perf_counter()
    try:
        picked, answer = await run_in_threadpool(
            codemap.ask,
            req.question,
            req.use_graph,
            data,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM request failed: {exc}") from exc
    elapsed_ms = round((time.perf_counter() - t0) * 1000)

    result: dict[str, Any] = {
        "question": req.question,
        "use_graph": req.use_graph,
        "answer": answer,
        "picked": picked,
        "retrieval": retrieval,
        "elapsed_ms": elapsed_ms,
        "model": llm.get_config()["model"],
    }

    if req.compare:
        t1 = time.perf_counter()
        plain_retrieval = codemap.retrieve_detailed(
            req.question,
            use_graph=False,
            map_data=data,
        )
        try:
            plain_picked, plain_answer = await run_in_threadpool(
                codemap.ask,
                req.question,
                False,
                data,
            )
        except Exception as exc:
            plain_picked = plain_retrieval["picked"]
            plain_answer = f"Comparison request failed: {exc}"
        result["comparison"] = {
            "use_graph": False,
            "picked": plain_picked,
            "answer": plain_answer,
            "retrieval": plain_retrieval,
            "elapsed_ms": round((time.perf_counter() - t1) * 1000),
        }

    return result


if FRONTEND_ASSETS.exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_ASSETS)), name="assets")


@app.get("/")
def serve_index() -> FileResponse:
    index_file = FRONTEND_DIST / "index.html"
    if not index_file.exists():
        raise HTTPException(
            status_code=503,
            detail="React frontend build not found. Run 'cd frontend && npm run build' or use Vite dev server on port 5173.",
        )
    return FileResponse(index_file)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("server:app", host="127.0.0.1", port=8000, reload=True)
