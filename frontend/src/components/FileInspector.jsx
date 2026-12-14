import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, Code2, Copy, FileCode2 } from "lucide-react";

export default function FileInspector({ file, node, loading, onSelectFile }) {
  const [copied, setCopied] = useState(false);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-800 bg-[#0d1422] p-6 text-center text-xs text-slate-400">
        Loading source file...
      </div>
    );
  }

  if (!file) {
    return (
      <div className="rounded-xl border border-dashed border-slate-700/80 bg-[#0b101b] p-5 text-xs leading-relaxed text-slate-400">
        Click any node on the interactive graph or any file chip in AI Q&amp;A to inspect
        its symbols, dependency edges, and source code.
      </div>
    );
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(file.content || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const linesPreview = (file.content || "").split("\n").slice(0, 400);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <FileCode2 className="h-4 w-4 shrink-0 text-sky-400" />
            <h2 className="truncate font-mono text-sm font-bold text-white" title={file.path}>
              {file.path}
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            {file.doc || "No module docstring detected."}
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-sky-300">
          {file.language}
        </span>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-4 gap-2">
        {[
          { label: "Lines", value: file.lines },
          { label: "In", value: file.imported_by.length },
          { label: "Out", value: file.imports.length },
          { label: "PageRank", value: node?.pagerank ?? 0 },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-lg border border-slate-800 bg-[#0d1422] px-2.5 py-2"
          >
            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
              {stat.label}
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-slate-100">
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Outgoing Imports */}
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <ArrowUpRight className="h-3.5 w-3.5 text-sky-400" />
          Imports ({file.imports.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {file.imports.length ? (
            file.imports.map((dep) => (
              <button
                key={dep}
                type="button"
                onClick={() => onSelectFile(dep)}
                className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[11px] text-sky-300 transition hover:bg-sky-500/20"
              >
                {dep}
              </button>
            ))
          ) : (
            <span className="text-xs text-slate-500">No internal imports</span>
          )}
        </div>
      </div>

      {/* Incoming Imports */}
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-400" />
          Imported By ({file.imported_by.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {file.imported_by.length ? (
            file.imported_by.map((dep) => (
              <button
                key={dep}
                type="button"
                onClick={() => onSelectFile(dep)}
                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300 transition hover:bg-emerald-500/20"
              >
                {dep}
              </button>
            ))
          ) : (
            <span className="text-xs text-slate-500">Not imported by other repo files</span>
          )}
        </div>
      </div>

      {/* Symbols */}
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <Code2 className="h-3.5 w-3.5 text-pink-400" />
          Functions &amp; Classes ({file.defs.length})
        </div>
        <div className="flex flex-wrap gap-1.5">
          {file.defs.length ? (
            file.defs.slice(0, 40).map((sym, idx) => (
              <span
                key={`${sym}-${idx}`}
                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-300"
              >
                {sym}
              </span>
            ))
          ) : (
            <span className="text-xs text-slate-500">No top-level symbols detected</span>
          )}
        </div>
      </div>

      {/* Source Viewer */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#060911]">
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0d1422] px-3 py-1.5">
          <span className="text-[11px] font-medium text-slate-400">Source Preview</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <pre className="max-h-[340px] overflow-auto p-3 font-mono text-[11.5px] leading-5 text-slate-300">
          {linesPreview
            .map((line, i) => `${String(i + 1).padStart(4, " ")} | ${line}`)
            .join("\n")}
        </pre>
      </div>
    </div>
  );
}
