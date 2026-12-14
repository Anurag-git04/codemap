import { useEffect, useState } from "react";
import { KeyRound, X } from "lucide-react";

const MODEL_PRESETS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gpt-4o-mini"];

export default function SettingsModal({ open, config, onClose, onSave }) {
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(config?.model || "gemini-2.5-flash");
  const [baseUrl, setBaseUrl] = useState(
    config?.base_url || "https://generativelanguage.googleapis.com/v1beta/openai/"
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && config) {
      setModel(config.model || "gemini-2.5-flash");
      setBaseUrl(
        config.base_url || "https://generativelanguage.googleapis.com/v1beta/openai/"
      );
    }
  }, [open, config]);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        api_key: apiKey.trim() || null,
        model: model.trim() || null,
        base_url: baseUrl.trim() || null,
      });
      setApiKey("");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0d1422] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-white">LLM Provider Settings</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <p className="text-xs leading-relaxed text-slate-400">
            Graph building and <strong className="text-slate-200">Preview Retrieval</strong> run
            100% locally for free. Add a Gemini API key (free at{" "}
            <a
              href="https://aistudio.google.com/api-keys"
              target="_blank"
              rel="noreferrer"
              className="text-sky-400 underline hover:text-sky-300"
            >
              aistudio.google.com/api-keys
            </a>
            ) or any OpenAI-compatible key to enable AI answers.
          </p>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-300">
              API Key{" "}
              {config?.configured && (
                <span className="font-normal text-emerald-400">
                  (Active {config.key_hint})
                </span>
              )}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza... or sk-... (leave blank to keep current)"
              className="w-full rounded-lg border border-slate-700 bg-[#060911] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-300">Model</label>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060911] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {MODEL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setModel(preset)}
                  className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 font-mono text-[11px] text-slate-300 hover:border-sky-500 hover:text-sky-300"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-300">
              OpenAI-Compatible Base URL
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#060911] px-3 py-2 font-mono text-xs text-slate-100 outline-none focus:border-sky-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
