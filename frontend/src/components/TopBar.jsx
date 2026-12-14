import { useState } from "react";
import { GitBranch, KeyRound, Loader2, Search, Sparkles } from "lucide-react";

const PRESETS = [
  { label: "This Workspace", target: "." },
  { label: "psf/requests", target: "https://github.com/psf/requests" },
  { label: "pallets/flask", target: "https://github.com/pallets/flask" },
  { label: "encode/httpx", target: "https://github.com/encode/httpx" },
];

export default function TopBar({
  repos,
  activeRepoId,
  onSelectRepo,
  onIndexRepo,
  indexing,
  config,
  onOpenSettings,
  status,
}) {
  const [targetInput, setTargetInput] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!targetInput.trim() || indexing) return;
    onIndexRepo(targetInput.trim());
  };

  const handlePreset = (target) => {
    setTargetInput(target);
    onIndexRepo(target);
  };

  return (
    <header className="shrink-0 border-b border-slate-800/80 bg-[#0b101b]/95 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
        {/* Brand */}
        <div className="flex items-center gap-2.5 pr-1">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-500/30 bg-gradient-to-br from-sky-500/20 via-indigo-500/15 to-pink-500/20 text-sky-400 shadow-inner shadow-sky-500/10">
            <GitBranch className="h-4.5 w-4.5" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base font-bold tracking-tight text-white">CodeMap</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-pink-500/35 bg-pink-500/15 px-2 py-0.5 text-[11px] font-semibold text-pink-300">
              <Sparkles className="h-2.5 w-2.5" />
              GraphRAG
            </span>
          </div>
        </div>

        {/* GitHub URL / Path Form */}
        <form onSubmit={handleSubmit} className="flex min-w-[260px] flex-1 max-w-2xl items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="GitHub URL (https://github.com/psf/requests), owner/repo, or local path..."
              className="w-full rounded-lg border border-slate-700/70 bg-[#060911] py-2 pl-8 pr-3 font-mono text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
            />
          </div>
          <button
            type="submit"
            disabled={indexing || !targetInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-sky-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {indexing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {indexing ? "Mapping..." : "Map Repo"}
          </button>
        </form>

        {/* Repo Switcher & API Settings */}
        <div className="ml-auto flex items-center gap-2">
          <select
            value={activeRepoId || ""}
            onChange={(e) => onSelectRepo(e.target.value)}
            aria-label="Switch mapped repository"
            className="max-w-[210px] rounded-lg border border-slate-700/70 bg-[#060911] px-2.5 py-2 text-xs font-medium text-slate-200 outline-none transition focus:border-sky-500"
          >
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.total_files} files)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-800/50 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                config?.configured
                  ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                  : "bg-amber-400 shadow-[0_0_8px_#fbbf24]"
              }`}
            />
            <KeyRound className="h-3.5 w-3.5 text-slate-400" />
            <span>{config?.configured ? config.model : "Set API Key"}</span>
          </button>
        </div>
      </div>

      {/* Preset Chips & Live Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 bg-[#080d17]/90 px-4 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-slate-500">Quick Try:</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={indexing}
              onClick={() => handlePreset(p.target)}
              className="rounded-full border border-slate-700/70 bg-slate-800/50 px-2.5 py-0.5 font-mono text-[11px] text-slate-300 transition hover:border-sky-500/60 hover:bg-sky-500/10 hover:text-sky-300 disabled:opacity-50"
            >
              {p.label}
            </button>
          ))}
        </div>

        {status?.text && (
          <div
            className={`rounded-full border px-3 py-0.5 text-[11px] font-medium ${
              status.isError
                ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                : "border-sky-500/35 bg-sky-500/10 text-sky-300"
            }`}
          >
            {status.text}
          </div>
        )}
      </div>
    </header>
  );
}
