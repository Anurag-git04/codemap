"""CodeMap — GraphRAG repository mapper and AI codebase Q&A.

CLI usage (compatible with Project 1 guide):
    python codemap.py build <path-or-github-url>   -> codemap.json + codemap.png
    python codemap.py files "<question>"            -> show GraphRAG-selected files (free, no AI)
    python codemap.py files "<question>" --no-graph -> show plain keyword RAG files (free, no AI)
    python codemap.py ask "<question>"              -> answer using GraphRAG
    python codemap.py ask "<question>" --no-graph   -> answer using plain keyword RAG
"""

from __future__ import annotations

import ast
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

import networkx as nx

HERE = Path(__file__).resolve().parent
MAP = HERE / "codemap.json"
REPOS_DIR = HERE / "repos"
MAPS_DIR = HERE / "data" / "maps"

SKIP_DIRS = {
    ".git",
    ".venv",
    "venv",
    "env",
    "node_modules",
    "__pycache__",
    "build",
    "dist",
    "site-packages",
    ".next",
    ".nuxt",
    "coverage",
    ".pytest_cache",
    ".mypy_cache",
}

STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "what", "how",
    "does", "where", "when", "why", "who", "which", "are", "was", "were",
    "can", "could", "should", "would", "into", "about", "there", "their",
    "have", "has", "had", "not", "but", "use", "used", "using",
}

JS_EXTENSIONS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")
SUPPORTED_EXTENSIONS = (".py",) + JS_EXTENSIONS


# ---------- GitHub Repo Helper ----------

def parse_github_target(target: str) -> tuple[str, str, str] | None:
    """Parse a GitHub URL or owner/repo shorthand into (clone_url, owner, repo)."""
    cleaned = target.strip().rstrip("/")
    m = re.match(r"^https?://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?(?:/.*)?$", cleaned)
    if m:
        owner, repo = m.group(1), m.group(2)
        return f"https://github.com/{owner}/{repo}.git", owner, repo

    m_short = re.match(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$", cleaned)
    if m_short and not Path(cleaned).exists():
        owner, repo = m_short.group(1), m_short.group(2)
        return f"https://github.com/{owner}/{repo}.git", owner, repo
    return None


def clone_github_repo(target: str, refresh: bool = False) -> tuple[Path, str]:
    """Shallow-clone a GitHub repository into repos/<owner>__<repo>."""
    parsed = parse_github_target(target)
    if not parsed:
        raise ValueError(f"Not a valid GitHub repository URL or owner/repo: {target}")

    clone_url, owner, repo = parsed
    REPOS_DIR.mkdir(parents=True, exist_ok=True)
    dest = REPOS_DIR / f"{owner}__{repo}"

    if dest.exists():
        if refresh:
            subprocess.run(
                ["git", "-C", str(dest), "pull", "--ff-only"],
                check=False,
                capture_output=True,
                text=True,
            )
        return dest, f"{owner}/{repo}"

    res = subprocess.run(
        ["git", "clone", "--depth", "1", clone_url, str(dest)],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        raise RuntimeError(f"git clone failed: {res.stderr.strip() or res.stdout.strip()}")
    return dest, f"{owner}/{repo}"


def resolve_repo_target(target: str, refresh: bool = False) -> tuple[Path, str, str | None]:
    """Resolve a local directory or GitHub URL into (root_path, display_name, source_url)."""
    parsed = parse_github_target(target)
    if parsed:
        clone_url, owner, repo = parsed
        dest, name = clone_github_repo(target, refresh=refresh)
        return dest, name, clone_url.removesuffix(".git")

    path = Path(target).expanduser().resolve()
    if not path.exists() or not path.is_dir():
        raise FileNotFoundError(f"Repository path not found: {target}")
    return path, path.name, None


# ---------- Step 1: Parse Source Files (Python AST + JS/TS) ----------

def _derive_package(rel: str) -> str:
    parts = rel.split("/")
    if len(parts) <= 1:
        return "(root)"
    return parts[0]


def _rebalance_packages(files: dict[str, dict[str, Any]]) -> None:
    """If most files live under a single wrapper folder (e.g. src/), group by subfolder."""
    if not files:
        return
    counts: dict[str, int] = {}
    for info in files.values():
        pkg = info.get("package", "(root)")
        counts[pkg] = counts.get(pkg, 0) + 1
    top_pkg, top_count = max(counts.items(), key=lambda kv: kv[1])
    if top_pkg != "(root)" and top_count / len(files) >= 0.65:
        for rel, info in files.items():
            parts = rel.split("/")
            if parts[0] == top_pkg and len(parts) >= 3:
                info["package"] = f"{parts[0]}/{parts[1]}"


def _extract_repo_overview(root: Path) -> str:
    """Read short README / package.json / pyproject summary for high-level repo questions."""
    snippets: list[str] = []
    pkg_json = root / "package.json"
    if pkg_json.exists():
        try:
            pkg = json.loads(pkg_json.read_text(errors="ignore"))
            desc = pkg.get("description") or ""
            name = pkg.get("name") or ""
            deps = list((pkg.get("dependencies") or {}).keys())[:15]
            if name or desc or deps:
                snippets.append(
                    f"package.json: name={name}; description={desc}; deps={', '.join(deps)}"
                )
        except Exception:
            pass

    for candidate in ("README.md", "readme.md", "README.rst", "pyproject.toml"):
        p = root / candidate
        if p.exists():
            text = p.read_text(errors="ignore").strip()
            if text:
                snippets.append(f"{candidate}:\n{text[:1500]}")
            break

    return "\n\n".join(snippets)[:2200]


def module_name(path: Path, root: Path) -> str:
    parts = list(path.relative_to(root).with_suffix("").parts)
    if parts and parts[-1] == "__init__":
        parts = parts[:-1]
    return ".".join(parts)


def _scan_python(path: Path, root: Path, src: str) -> dict[str, Any] | None:
    try:
        tree = ast.parse(src)
    except SyntaxError:
        return None

    defs: list[str] = []
    imports: list[tuple[str, int]] = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            defs.append(node.name)
        elif isinstance(node, ast.Import):
            imports.extend((a.name, 0) for a in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ""
            if base:
                imports.append((base, node.level))
            imports.extend(
                ((f"{base}." if base else "") + a.name, node.level)
                for a in node.names
            )

    doc = (ast.get_docstring(tree) or "").strip().split("\n")[0][:240]
    rel = path.relative_to(root).as_posix()
    return {
        "module": module_name(path, root),
        "language": "python",
        "defs": sorted(set(defs)) if defs else [],
        "defs_ordered": defs,
        "imports": imports,
        "doc": doc,
        "lines": src.count("\n") + 1,
        "package": rel.split("/")[0] if "/" in rel else "(root)",
    }


_JS_IMPORT_RE = re.compile(
    r"""(?:import\s+(?:[\s\S]*?\s+from\s+)?|export\s+[\s\S]*?\s+from\s+|require\s*\(\s*|import\s*\(\s*)['"]([^'"]+)['"]""",
    re.MULTILINE,
)
_JS_DEF_RE = re.compile(
    r"""(?:^|\n)\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\*?\s+([A-Za-z_$][\w$]*)|class\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>|(?:interface|type)\s+([A-Za-z_$][\w$]*))"""
)


def _scan_js_ts(path: Path, root: Path, src: str) -> dict[str, Any]:
    defs: list[str] = []
    for m in _JS_DEF_RE.finditer(src):
        name = next((g for g in m.groups() if g), None)
        if name and name not in defs:
            defs.append(name)

    imports = [(m.group(1), 0) for m in _JS_IMPORT_RE.finditer(src)]

    # Extract first JSDoc or leading comment line if present
    doc = ""
    doc_match = re.match(r"^\s*(?:/\*\*?([\s\S]*?)\*/|//\s*(.+))", src)
    if doc_match:
        raw = doc_match.group(1) or doc_match.group(2) or ""
        cleaned = " ".join(
            line.strip().lstrip("*").strip()
            for line in raw.splitlines()
            if line.strip().lstrip("*").strip()
        )
        doc = cleaned[:240]

    rel = path.relative_to(root).as_posix()
    ext = path.suffix.lower()
    lang = "typescript" if ext in (".ts", ".tsx") else "javascript"
    return {
        "module": rel,
        "language": lang,
        "defs": defs,
        "defs_ordered": defs,
        "imports": imports,
        "doc": doc,
        "lines": src.count("\n") + 1,
        "package": rel.split("/")[0] if "/" in rel else "(root)",
    }


def scan(root: str | Path) -> tuple[Path, dict[str, dict[str, Any]]]:
    """Scan all supported source files in root and extract symbols & imports."""
    root_path = Path(root).resolve()
    files: dict[str, dict[str, Any]] = {}

    for p in sorted(root_path.rglob("*")):
        if not p.is_file():
            continue
        rel_parts = set(p.relative_to(root_path).parts)
        if SKIP_DIRS & rel_parts:
            continue
        ext = p.suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            continue

        src = p.read_text(errors="ignore")
        if ext == ".py":
            info = _scan_python(p, root_path, src)
        else:
            info = _scan_js_ts(p, root_path, src)

        if info is not None:
            rel = p.relative_to(root_path).as_posix()
            files[rel] = info

    return root_path, files


# ---------- Step 2: Resolve Imports into Graph Edges ----------

def _resolve_python_edges(
    files: dict[str, dict[str, Any]],
    root: Path,
) -> set[tuple[str, str]]:
    py_files = {rel: f for rel, f in files.items() if f["language"] == "python"}
    mods = {f["module"]: rel for rel, f in py_files.items() if f["module"]}
    pkgs = {p.parent.name for p in root.rglob("__init__.py")} | {root.name}
    # Also include top-level package directories that contain python files
    for rel in py_files:
        if "/" in rel:
            pkgs.add(rel.split("/")[0])
        else:
            pkgs.add(Path(rel).stem)

    def find(dotted: str) -> str | None:
        if dotted in mods:
            return mods[dotted]
        hits = [m for m in mods if m.endswith("." + dotted)]
        return mods[hits[0]] if len(hits) == 1 else None

    edges: set[tuple[str, str]] = set()
    for rel, f in py_files.items():
        here = list(Path(rel).parent.parts)
        for mod, level in f["imports"]:
            if level:
                base = here[: len(here) - (level - 1)] if level > 1 else here
                full = ".".join(base + ([mod] if mod else []))
            elif mod.split(".")[0] in pkgs:
                full = mod
            else:
                continue

            tgt = find(full) or (find(full.rsplit(".", 1)[0]) if "." in full else None)
            if tgt and tgt != rel:
                edges.add((rel, tgt))
    return edges


def _resolve_js_edges(files: dict[str, dict[str, Any]]) -> set[tuple[str, str]]:
    js_files = {rel: f for rel, f in files.items() if f["language"] in ("javascript", "typescript")}
    file_set = set(js_files.keys())

    def resolve_spec(src_rel: str, spec: str) -> str | None:
        if not spec.startswith("."):
            # Handle @/ or src/ style aliases if present
            candidate_base = spec.lstrip("@/")
            for ext in ("", *JS_EXTENSIONS):
                for prefix in ("", "src/"):
                    cand = f"{prefix}{candidate_base}{ext}"
                    if cand in file_set:
                        return cand
                    for idx in JS_EXTENSIONS:
                        idx_cand = f"{prefix}{candidate_base}/index{idx}"
                        if idx_cand in file_set:
                            return idx_cand
            return None

        base_dir = Path(src_rel).parent
        joined = (base_dir / spec).as_posix()
        # Normalize .. segments purely via posixpath logic
        parts: list[str] = []
        for part in joined.split("/"):
            if part in ("", "."):
                continue
            if part == "..":
                if parts:
                    parts.pop()
            else:
                parts.append(part)
        norm = "/".join(parts)

        for ext in ("", *JS_EXTENSIONS):
            if f"{norm}{ext}" in file_set:
                return f"{norm}{ext}"
        for ext in JS_EXTENSIONS:
            if f"{norm}/index{ext}" in file_set:
                return f"{norm}/index{ext}"
        return None

    edges: set[tuple[str, str]] = set()
    for rel, f in js_files.items():
        for spec, _ in f["imports"]:
            tgt = resolve_spec(rel, spec)
            if tgt and tgt != rel:
                edges.add((rel, tgt))
    return edges


def _compute_metrics(
    files: dict[str, dict[str, Any]],
    edges: list[list[str] | tuple[str, str]],
) -> dict[str, Any]:
    g = nx.DiGraph()
    g.add_nodes_from(files.keys())
    g.add_edges_from(edges)

    try:
        pr = nx.pagerank(g) if g.number_of_edges() > 0 else {n: 1.0 / max(len(files), 1) for n in files}
    except Exception:
        pr = {n: 1.0 / max(len(files), 1) for n in files}

    max_pr = max(pr.values()) if pr else 1.0
    lang_counts: dict[str, int] = {}
    total_lines = 0

    for rel, info in files.items():
        in_deg = g.in_degree(rel)
        out_deg = g.out_degree(rel)
        info["in_degree"] = in_deg
        info["out_degree"] = out_deg
        info["pagerank"] = round(pr.get(rel, 0.0) / max_pr, 4) if max_pr else 0.0
        lang = info.get("language", "python")
        lang_counts[lang] = lang_counts.get(lang, 0) + 1
        total_lines += int(info.get("lines", 0))

    hubs = sorted(
        files.keys(),
        key=lambda r: (files[r]["in_degree"], files[r]["pagerank"], files[r]["lines"]),
        reverse=True,
    )[:8]

    return {
        "total_files": len(files),
        "total_edges": len(edges),
        "total_lines": total_lines,
        "languages": lang_counts,
        "components": nx.number_weakly_connected_components(g) if len(files) > 0 else 0,
        "top_hubs": [
            {
                "file": r,
                "in_degree": files[r]["in_degree"],
                "out_degree": files[r]["out_degree"],
                "pagerank": files[r]["pagerank"],
                "lines": files[r]["lines"],
            }
            for r in hubs
        ],
    }


def make_repo_id(name: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "_", name).strip("_").lower() or "repo"


def build(
    repo: str | Path,
    map_path: Path | None = None,
    save_png: bool = True,
    refresh: bool = False,
) -> dict[str, Any]:
    """Scan a local directory or GitHub URL, build the dependency graph, and save JSON (+PNG)."""
    root, display_name, source_url = resolve_repo_target(str(repo), refresh=refresh)
    root, files = scan(root)
    _rebalance_packages(files)

    py_edges = _resolve_python_edges(files, root)
    js_edges = _resolve_js_edges(files)
    edges = sorted(py_edges | js_edges)

    stats = _compute_metrics(files, edges)
    overview = _extract_repo_overview(root)
    repo_id = make_repo_id(display_name)

    data: dict[str, Any] = {
        "id": repo_id,
        "name": display_name,
        "source_url": source_url,
        "root": str(root),
        "overview": overview,
        "files": files,
        "edges": [list(e) for e in edges],
        "stats": stats,
    }

    target_map = map_path or MAP
    target_map.parent.mkdir(parents=True, exist_ok=True)
    target_map.write_text(json.dumps(data, indent=1), encoding="utf-8")

    # Also store in multi-repo registry for the Web UI
    MAPS_DIR.mkdir(parents=True, exist_ok=True)
    (MAPS_DIR / f"{repo_id}.json").write_text(json.dumps(data, indent=1), encoding="utf-8")

    print(f"Mapped {len(files)} files and {len(edges)} import links -> {target_map.name}")
    if save_png and len(files) > 0:
        draw(data, out_path=target_map.parent / "codemap.png")

    return data


# ---------- Step 3: Static PNG Visualization (CLI parity) ----------

def draw(data: dict[str, Any], out_path: Path | None = None) -> Path:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    g = nx.DiGraph()
    g.add_nodes_from(data["files"])
    g.add_edges_from(data["edges"])

    size = [300 + 45 * g.in_degree(n) for n in g]
    plt.figure(figsize=(14, 10))
    pos = nx.spring_layout(g, k=1.2, seed=7)
    nx.draw_networkx(
        g,
        pos,
        node_size=size,
        node_color="#FB5093",
        font_size=8,
        edge_color="#999999",
        arrows=True,
        arrowsize=10,
    )
    plt.axis("off")
    plt.tight_layout()
    png_path = out_path or (HERE / "codemap.png")
    plt.savefig(png_path, dpi=150)
    plt.close()
    print(f"Saved {png_path.name}")
    return png_path


# ---------- Step 4: GraphRAG Retrieval & Q&A ----------

def words(text: str) -> list[str]:
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text)
    return [
        w
        for w in re.split(r"[^a-z0-9]+", text.lower())
        if len(w) > 2 and w not in STOPWORDS
    ]


def stem(w: str) -> str:
    for suf in ("ing", "ies", "es", "s", "ed"):
        if w.endswith(suf) and len(w) > len(suf) + 3:
            return w[: -len(suf)]
    return w


def load_map(map_path: Path | None = None, repo_id: str | None = None) -> dict[str, Any]:
    if repo_id:
        candidate = MAPS_DIR / f"{repo_id}.json"
        if candidate.exists():
            return json.loads(candidate.read_text(encoding="utf-8"))
    target = map_path or MAP
    if not target.exists():
        raise FileNotFoundError("No codemap.json found. Build a repository map first.")
    return json.loads(target.read_text(encoding="utf-8"))


def retrieve_detailed(
    question: str,
    k: int = 3,
    use_graph: bool = True,
    map_data: dict[str, Any] | None = None,
    map_path: Path | None = None,
) -> dict[str, Any]:
    """Score files by symbol/doc/path overlap and optionally expand 1 hop over imports."""
    data = map_data or load_map(map_path=map_path)
    q_terms = {stem(w) for w in words(question)}

    scores: dict[str, float] = {}
    matched_map: dict[str, list[str]] = {}

    for rel, f in data["files"].items():
        defs_list = f.get("defs_ordered") or f.get("defs", [])
        # Give filename tokens slight extra relevance by repeating rel once
        text = f"{rel} {rel} {' '.join(defs_list)} {f.get('doc', '')}"
        toks = [stem(w) for w in words(text)]
        matched = sorted({w for w in q_terms if w in toks})
        score = sum(toks.count(w) for w in q_terms) / (1 + len(toks)) ** 0.5
        scores[rel] = round(score, 4)
        matched_map[rel] = matched

    top = [r for r in sorted(scores, key=scores.get, reverse=True)[:k] if scores[r] > 0]
    seed_mode = "lexical"

    if not top and data["files"]:
        # High-level / overview query fallback: pick top architectural hub modules
        seed_mode = "hub_fallback"
        non_test = [
            r for r in data["files"]
            if "test" not in r.lower() and not r.endswith("__init__.py")
        ]
        pool = non_test or list(data["files"].keys())
        top = sorted(
            pool,
            key=lambda r: (
                data["files"][r].get("pagerank", 0.0),
                data["files"][r].get("in_degree", 0),
                data["files"][r].get("out_degree", 0),
                data["files"][r].get("lines", 0),
            ),
            reverse=True,
        )[:k]
        seed_details = [
            {
                "file": r,
                "score": round(data["files"][r].get("pagerank", 0.0), 3),
                "matched_terms": ["architectural hub"],
            }
            for r in top
        ]
    else:
        seed_details = [
            {"file": r, "score": scores[r], "matched_terms": matched_map[r]}
            for r in top
        ]

    found = list(top)
    neighbor_details: list[dict[str, str]] = []
    active_edges: list[list[str]] = []

    if use_graph and top:
        seen_neighbors = set(found)
        for a, b in data["edges"]:
            for x, y, direction in ((a, b, "imports"), (b, a, "imported_by")):
                if (
                    x in top[:2]
                    and y not in seen_neighbors
                    and not y.endswith("__init__.py")
                    and not Path(y).name.startswith("index.")
                ):
                    seen_neighbors.add(y)
                    found.append(y)
                    neighbor_details.append({"file": y, "via": x, "direction": direction})

        picked = found[: k + 3]
        picked_set = set(picked)
        active_edges = [e for e in data["edges"] if e[0] in picked_set and e[1] in picked_set]
    else:
        picked = found
        picked_set = set(picked)
        active_edges = [e for e in data["edges"] if e[0] in picked_set and e[1] in picked_set]

    return {
        "question": question,
        "use_graph": use_graph,
        "seed_mode": seed_mode,
        "picked": picked,
        "plain_picked": top,
        "seed_files": seed_details,
        "neighbor_files": [n for n in neighbor_details if n["file"] in picked],
        "active_edges": active_edges,
    }


def retrieve(
    question: str,
    k: int = 3,
    use_graph: bool = True,
    map_data: dict[str, Any] | None = None,
) -> list[str]:
    """Return list of retrieved file paths (CLI-compatible signature)."""
    return retrieve_detailed(question, k=k, use_graph=use_graph, map_data=map_data)["picked"]


def ask(
    question: str,
    use_graph: bool = True,
    map_data: dict[str, Any] | None = None,
    model: str | None = None,
) -> tuple[list[str], str]:
    """Answer a question about the mapped codebase using retrieved files."""
    from llm import ask as llm_ask

    data = map_data or load_map()
    retrieval = retrieve_detailed(question, use_graph=use_graph, map_data=data)
    picked = retrieval["picked"]

    if not picked:
        return [], (
            "No matching files were found for that question in the mapped repository. "
            "Try including a function name, module name, or keyword from the codebase."
        )

    print("Files used:", ", ".join(picked), flush=True)
    ctx = ""
    if data.get("overview"):
        ctx += f"\n### REPO OVERVIEW (README / package metadata)\n{data['overview']}\n"
    root = Path(data["root"])
    for rel in picked:
        links = [b for a, b in data["edges"] if a == rel]
        code = (root / rel).read_text(errors="ignore")[:6000]
        ctx += f"\n### FILE {rel}\n# imports from: {', '.join(links) or '-'}\n{code}\n"

    prompt = (
        "Answer the question using ONLY these files from the repo. "
        "Name the exact file(s) and function/class name(s) you used. "
        "If the files don't contain the answer, say so clearly.\n\n"
        f"QUESTION: {question}\n{ctx}"
    )
    answer = llm_ask(
        prompt,
        system="You explain codebases clearly and concisely, citing exact file paths and symbol names.",
        model=model,
    )
    return picked, answer


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "build" and len(sys.argv) >= 3:
        build(sys.argv[2])
    elif cmd == "ask" and len(sys.argv) >= 3:
        _, reply = ask(sys.argv[2], use_graph="--no-graph" not in sys.argv)
        print(reply)
    elif cmd == "files" and len(sys.argv) >= 3:
        print(retrieve(sys.argv[2], use_graph="--no-graph" not in sys.argv))
    else:
        print(__doc__)
