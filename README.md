# CodeMap — GraphRAG Codebase Visualizer & AI Explorer

An interactive **GraphRAG** developer tool that maps any Python, JavaScript, or TypeScript GitHub repository into a directed import dependency graph, visualizes architectural hubs in an interactive canvas UI, and answers codebase questions by traversing structural code links instead of flat text chunks.

## Key Features

- **AST & Module Dependency Graph (`codemap.py`)**:
  - Uses Python's `ast` module for Python files and regex/module resolution for JS/TS (`.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`) to build an accurate directed import graph (`nodes` = files, `edges` = internal imports).
  - Computes **NetworkX** graph metrics (`in_degree`, `out_degree`, `pagerank`, connected components, top architectural hubs).
  - Accepts any **GitHub URL** (`https://github.com/psf/requests`), `owner/repo` shorthand, or local repository directory.
- **Explainable GraphRAG vs. Plain RAG**:
  - Scores files by stemmed symbol, path, and docstring matches (**Seed Matches**), then walks 1-hop import edges to pull in connected dependencies (**Graph Neighbors**).
  - Includes **Preview Retrieval (Free)** mode to inspect selected subgraphs with zero LLM tokens, plus side-by-side **GraphRAG vs. Plain RAG (`--no-graph`)** comparison.
- **Interactive React + Tailwind Frontend (`frontend/` + `server.py`)**:
  - Built with React 19, Vite, Tailwind CSS, and Lucide icons.
  - 60fps HTML5 Canvas graph visualizer with Force-Directed, Package Cluster, and Dependency Tier layouts.
  - Pan, zoom, drag nodes, search files/symbols, click nodes to inspect source code + imports/imported-by links, and watch active GraphRAG traversal paths glow in real time.
- **Provider-Agnostic LLM Client (`llm.py`)**:
  - Uses the OpenAI SDK pointed at Google Gemini's OpenAI-compatible endpoint by default, and supports swapping to OpenAI, Groq, or local Ollama via `LLM_BASE_URL` and `LLM_MODEL`.

## Quick Start

### 1. Install Dependencies
```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# Mac/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Configure API Key (Optional for Graphing & Free Retrieval Preview)
Get a free Gemini API key at [aistudio.google.com/api-keys](https://aistudio.google.com/api-keys), or copy `.env.example` to `.env`:
```bash
copy .env.example .env
# Edit .env and set GEMINI_API_KEY=your-key
```
*(You can also enter your API key and switch models directly in the Web UI's **API Settings** modal.)*

### 3. Build Frontend & Launch the Web App
```bash
# Build the React production bundle (served by FastAPI)
cd frontend
npm install
npm run build
cd ..

# Start FastAPI
uvicorn server:app --reload
```
Open **http://127.0.0.1:8000** in your browser.
*(For React hot-reload during development, also run `cd frontend && npm run dev` and open `http://localhost:5173` — Vite proxies `/api` to FastAPI automatically.)*

### 4. CLI Usage
```bash
# Map any local directory or GitHub repo (outputs codemap.json + codemap.png)
python codemap.py build https://github.com/psf/requests

# Preview which files GraphRAG vs plain keyword RAG picks (free, no AI call)
python codemap.py files "How does requests follow redirects?" --no-graph
python codemap.py files "How does requests follow redirects?"

# Ask the AI using GraphRAG (or compare with --no-graph)
python codemap.py ask "How does requests follow redirects?"
```

## Run Tests
```bash
pytest -v
```

## Resume Bullet Ideas
- *Built **CodeMap**, a full-stack GraphRAG code intelligence platform (FastAPI, NetworkX, Python AST, HTML5 Canvas) that parses multi-language GitHub repositories into directed import graphs and improves retrieval context coverage via 1-hop dependency traversal.*
- *Engineered an interactive force-directed & hierarchical dependency visualizer with real-time subgraph highlighting, PageRank hub detection, and side-by-side GraphRAG vs. lexical RAG evaluation.*
