import { Cpu, Network, Layers } from "lucide-react";

export default function ArchitecturePanel({ graph, onFocusFile }) {
  const stats = graph?.stats || {};
  const hubs = stats.top_hubs || [];
  const langs = stats.languages || {};
  const maxIn = Math.max(1, ...hubs.map((h) => h.in_degree || 0));
  const totalLangFiles = Math.max(
    1,
    Object.values(langs).reduce((acc, n) => acc + n, 0)
  );

  return (
    <div className="space-y-4">
      {/* Top Architectural Hubs */}
      <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-4">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            <Network className="h-3.5 w-3.5 text-sky-400" />
            Top Architectural Hubs
          </div>
          <span className="text-[11px] text-slate-500">Ranked by in-degree</span>
        </div>

        <div className="space-y-2">
          {hubs.length ? (
            hubs.map((h) => (
              <button
                key={h.file}
                type="button"
                onClick={() => onFocusFile(h.file)}
                className="block w-full rounded-lg p-2 text-left transition hover:bg-slate-800/60"
              >
                <div className="mb-1 flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="truncate font-medium text-slate-200">{h.file}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {h.in_degree} in · {h.lines} LOC
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 via-indigo-400 to-pink-500"
                    style={{ width: `${Math.max(8, (h.in_degree / maxIn) * 100)}%` }}
                  />
                </div>
              </button>
            ))
          ) : (
            <p className="text-xs text-slate-500">No modules indexed yet.</p>
          )}
        </div>
      </div>

      {/* Language Breakdown */}
      <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-4">
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <Layers className="h-3.5 w-3.5 text-emerald-400" />
          Language Breakdown
        </div>
        <div className="space-y-2.5">
          {Object.entries(langs).map(([lang, count]) => (
            <div key={lang}>
              <div className="mb-1 flex justify-between font-mono text-xs">
                <span className="capitalize text-slate-200">{lang}</span>
                <span className="text-slate-400">
                  {count} files ({Math.round((count / totalLangFiles) * 100)}%)
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400"
                  style={{ width: `${(count / totalLangFiles) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Pipeline Explanation */}
      <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-4">
        <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <Cpu className="h-3.5 w-3.5 text-pink-400" />
          Why AST GraphRAG?
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          Instead of chunking code into blind text windows, CodeMap builds a structural
          import graph directly from Python{" "}
          <code className="rounded bg-slate-800 px-1 py-0.5 text-sky-300">ast</code> and
          JS/TS module imports. Top lexical seed matches automatically expand 1 hop along
          dependency edges so the AI sees both the entry point and the helper modules it
          calls.
        </p>
      </div>
    </div>
  );
}
