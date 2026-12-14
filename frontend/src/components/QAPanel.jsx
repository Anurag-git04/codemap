import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, GitCompare, Loader2, Sparkles } from "lucide-react";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdown(md) {
  let html = escapeHtml(md);
  html = html.replace(
    /```(\w*)\n([\s\S]*?)```/g,
    (_, _lang, code) =>
      `<pre class="my-2 overflow-x-auto rounded-lg border border-slate-800 bg-[#060911] p-3 font-mono text-xs text-slate-200"><code>${code}</code></pre>`
  );
  html = html.replace(
    /`([^`\n]+)`/g,
    '<code class="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11.5px] text-sky-300">$1</code>'
  );
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-white">$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/^### (.+)$/gm, '<h4 class="mt-3 mb-1 text-xs font-bold uppercase text-sky-300">$1</h4>');
  html = html.replace(/^## (.+)$/gm, '<h3 class="mt-3 mb-1 text-sm font-bold text-white">$1</h3>');
  html = html.replace(/^- (.+)$/gm, '<li class="ml-4 list-disc">$1</li>');
  html = html.replace(/\n\n+/g, "<br><br>").replace(/\n/g, "<br>");
  return html;
}

export default function QAPanel({
  graph,
  retrieval,
  answerData,
  loadingPreview,
  loadingAsk,
  onPreview,
  onAsk,
  onFocusFile,
}) {
  const [question, setQuestion] = useState("");
  const [useGraph, setUseGraph] = useState(true);
  const [compare, setCompare] = useState(false);
  const resultAnchorRef = useRef(null);

  useEffect(() => {
    if (retrieval || answerData) {
      resultAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [retrieval, answerData]);

  const sampleQuestions = useMemo(() => {
    const hubs = (graph?.stats?.top_hubs || []).slice(0, 2).map((h) => h.file.split("/").pop());
    const name = graph?.name || "this repo";
    return [
      `How do the main modules in ${name} connect together?`,
      hubs[0]
        ? `What does ${hubs[0]} do and which files depend on it?`
        : "Where is the core logic implemented?",
      "How does configuration or error handling work across files?",
    ];
  }, [graph]);

  return (
    <div className="space-y-4">
      {/* Composer */}
      <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-3.5">
        <label
          htmlFor="qa-question"
          className="mb-1.5 block text-xs font-semibold text-slate-300"
        >
          Ask about this repository
        </label>
        <textarea
          id="qa-question"
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. How does requests follow redirects? Or how does GraphRAG retrieve neighbors?"
          className="w-full resize-y rounded-lg border border-slate-700/80 bg-[#060911] p-2.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
        />

        <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-slate-400">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={useGraph}
              onChange={(e) => setUseGraph(e.target.checked)}
              className="accent-emerald-400"
            />
            <span>GraphRAG (1-hop expansion)</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={compare}
              onChange={(e) => setCompare(e.target.checked)}
              className="accent-sky-400"
            />
            <GitCompare className="h-3.5 w-3.5 text-sky-400" />
            <span>Compare vs Plain RAG</span>
          </label>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={loadingPreview || !question.trim()}
            onClick={() => onPreview(question.trim(), useGraph)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingPreview ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
            Preview Retrieval (Free)
          </button>

          <button
            type="button"
            disabled={loadingAsk || !question.trim()}
            onClick={() => onAsk(question.trim(), useGraph, compare)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-3 py-2 text-xs font-semibold text-white shadow-md shadow-sky-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingAsk ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {loadingAsk ? "Thinking..." : "Ask AI"}
          </button>
        </div>

        {/* Sample question chips */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {sampleQuestions.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuestion(q);
                onPreview(q, useGraph);
              }}
              className="rounded-full border border-slate-700/80 bg-slate-800/40 px-2.5 py-1 text-left text-[11px] text-slate-300 transition hover:border-sky-500/50 hover:bg-sky-500/10 hover:text-sky-200"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Retrieval Subgraph Card */}
      {retrieval && (
        <div ref={resultAnchorRef} className="rounded-xl border border-slate-800 bg-[#0d1422] p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Retrieval Subgraph
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                retrieval.use_graph
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-pink-500/40 bg-pink-500/15 text-pink-300"
              }`}
            >
              {retrieval.use_graph ? "GraphRAG (Seeds + 1-Hop)" : "Plain RAG (--no-graph)"}
            </span>
          </div>

          <div className="space-y-2.5">
            <div>
              <div className="mb-1 text-[11px] font-medium text-slate-400">
                {retrieval.seed_mode === "hub_fallback"
                  ? "Seed Hubs (Overview Fallback — Ranked by PageRank)"
                  : "Seed Matches (Lexical + Symbol Score)"}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {retrieval.seed_files?.length ? (
                  retrieval.seed_files.map((s) => (
                    <button
                      key={s.file}
                      type="button"
                      onClick={() => onFocusFile(s.file)}
                      title={`Score ${s.score} · Terms: ${s.matched_terms.join(", ")}`}
                      className="rounded-full border border-pink-500/40 bg-pink-500/15 px-2.5 py-0.5 font-mono text-[11px] text-pink-200 transition hover:bg-pink-500/25"
                    >
                      {s.file} ({s.score})
                    </button>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">No lexical seed matches found.</span>
                )}
              </div>
            </div>

            <div>
              <div className="mb-1 text-[11px] font-medium text-slate-400">
                Graph-Expanded Neighbors (1-Hop Import Walk)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {retrieval.neighbor_files?.length ? (
                  retrieval.neighbor_files.map((n) => (
                    <button
                      key={n.file}
                      type="button"
                      onClick={() => onFocusFile(n.file)}
                      title={`Connected via ${n.via} (${n.direction})`}
                      className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] text-emerald-200 transition hover:bg-emerald-500/25"
                    >
                      {n.file}{" "}
                      <span className="opacity-70">← {n.via.split("/").pop()}</span>
                    </button>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">
                    None added (disabled or seeds had no unpicked neighbors).
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Answers */}
      {answerData ? (
        <div className="space-y-3">
          {[
            {
              title: answerData.use_graph
                ? `GraphRAG · ${answerData.model}`
                : `Plain RAG · ${answerData.model}`,
              isGraph: answerData.use_graph,
              payload: answerData,
            },
            ...(answerData.comparison
              ? [
                  {
                    title: "Plain Keyword RAG (--no-graph)",
                    isGraph: false,
                    payload: answerData.comparison,
                  },
                ]
              : []),
          ].map((block, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-800 bg-[#0d1422] p-4"
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    block.isGraph
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-pink-500/40 bg-pink-500/15 text-pink-300"
                  }`}
                >
                  {block.title}
                </span>
                <span className="text-[11px] text-slate-500">
                  {block.payload.elapsed_ms} ms · {block.payload.picked.length} files
                </span>
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {block.payload.picked.map((file) => (
                  <button
                    key={file}
                    type="button"
                    onClick={() => onFocusFile(file)}
                    className="rounded-full border border-slate-700 bg-slate-800/70 px-2 py-0.5 font-mono text-[10.5px] text-slate-300 hover:border-sky-500 hover:text-sky-300"
                  >
                    {file}
                  </button>
                ))}
              </div>

              <div
                className="text-xs leading-relaxed text-slate-200"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(block.payload.answer) }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-700/80 bg-[#0b101b] p-4 text-xs leading-relaxed text-slate-400">
          <p className="font-semibold text-slate-200">How GraphRAG works here:</p>
          <ol className="my-2 list-decimal space-y-1 pl-4">
            <li>Parses Python AST &amp; JS/TS imports into a directed dependency graph.</li>
            <li>
              Scores files by symbol, path, and docstring overlap (<em>Seed Match</em>).
            </li>
            <li>Walks 1-hop import edges to pull in connected context files automatically.</li>
          </ol>
          <p>
            Try <strong className="text-emerald-300">Preview Retrieval (Free)</strong> to
            highlight the subgraph on the canvas with zero API tokens.
          </p>
        </div>
      )}
    </div>
  );
}
