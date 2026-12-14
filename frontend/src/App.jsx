import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, FileCode2, MessageSquareCode } from "lucide-react";
import { api } from "./api";
import TopBar from "./components/TopBar";
import GraphCanvas from "./components/GraphCanvas";
import QAPanel from "./components/QAPanel";
import FileInspector from "./components/FileInspector";
import ArchitecturePanel from "./components/ArchitecturePanel";
import SettingsModal from "./components/SettingsModal";

const EMPTY_HIGHLIGHT = {
  active: false,
  seeds: new Set(),
  neighbors: new Set(),
  edgeKeys: new Set(),
};

export default function App() {
  const [repos, setRepos] = useState([]);
  const [graph, setGraph] = useState(null);
  const [activeRepoId, setActiveRepoId] = useState(null);
  const [config, setConfig] = useState({ configured: false, model: "gemini-2.5-flash" });

  const [activeTab, setActiveTab] = useState("qa");
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [focusTrigger, setFocusTrigger] = useState(null);
  const [inspectedFile, setInspectedFile] = useState(null);
  const [loadingFile, setLoadingFile] = useState(false);

  const [highlight, setHighlight] = useState(EMPTY_HIGHLIGHT);
  const [retrieval, setRetrieval] = useState(null);
  const [answerData, setAnswerData] = useState(null);

  const [indexing, setIndexing] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadingAsk, setLoadingAsk] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState({ text: "", isError: false });

  const notify = useCallback((text, isError = false, clearMs = 4500) => {
    setStatus({ text, isError });
    if (clearMs > 0) {
      clearTimeout(notify._timer);
      notify._timer = setTimeout(() => setStatus({ text: "", isError: false }), clearMs);
    }
  }, []);

  const refreshRepos = useCallback(async (preferredId = null) => {
    const res = await api.listRepos();
    setRepos(res.repos || []);
    return preferredId || res.repos?.[0]?.id || null;
  }, []);

  const loadRepoGraph = useCallback(
    async (repoId = null) => {
      const g = await api.getGraph(repoId);
      setGraph(g);
      setActiveRepoId(g.id);
      setSelectedNodeId(null);
      setInspectedFile(null);
      setHighlight(EMPTY_HIGHLIGHT);
      setRetrieval(null);
      setAnswerData(null);
      await refreshRepos(g.id);
    },
    [refreshRepos]
  );

  useEffect(() => {
    (async () => {
      try {
        const [cfg] = await Promise.all([api.getConfig(), loadRepoGraph()]);
        setConfig(cfg);
      } catch (err) {
        notify(err.message, true, 0);
      }
    })();
  }, [loadRepoGraph, notify]);

  const handleIndexRepo = async (target) => {
    setIndexing(true);
    notify(`Cloning & mapping ${target}...`, false, 0);
    try {
      const g = await api.indexRepo(target);
      setGraph(g);
      setActiveRepoId(g.id);
      setSelectedNodeId(null);
      setInspectedFile(null);
      setHighlight(EMPTY_HIGHLIGHT);
      setRetrieval(null);
      setAnswerData(null);
      await refreshRepos(g.id);
      notify(`Mapped ${g.name}: ${g.nodes.length} files, ${g.edges.length} import links.`);
    } catch (err) {
      notify(err.message, true, 7000);
    } finally {
      setIndexing(false);
    }
  };

  const handleSelectNode = async (path) => {
    setSelectedNodeId(path);
    setFocusTrigger({ id: path, ts: Date.now() });
    setActiveTab("inspector");
    setLoadingFile(true);
    try {
      const data = await api.getFile(activeRepoId, path);
      setInspectedFile(data);
    } catch (err) {
      notify(err.message, true);
    } finally {
      setLoadingFile(false);
    }
  };

  const applyRetrieval = (ret) => {
    const seeds = new Set((ret.seed_files || []).map((s) => s.file));
    const neighbors = new Set((ret.neighbor_files || []).map((n) => n.file));
    const edgeKeys = new Set((ret.active_edges || []).map(([s, t]) => `${s}->${t}`));
    setRetrieval(ret);
    setHighlight({
      active: seeds.size > 0 || neighbors.size > 0,
      seeds,
      neighbors,
      edgeKeys,
    });
  };

  const handlePreview = async (question, useGraph) => {
    setLoadingPreview(true);
    try {
      const res = await api.previewRetrieval({
        repo_id: activeRepoId,
        question,
        use_graph: useGraph,
      });
      applyRetrieval(res);
      notify(`Highlighted ${res.picked.length} retrieved files (0 LLM tokens used).`);
    } catch (err) {
      notify(err.message, true);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleAsk = async (question, useGraph, compare) => {
    setLoadingAsk(true);
    try {
      const res = await api.ask({
        repo_id: activeRepoId,
        question,
        use_graph: useGraph,
        compare,
      });
      applyRetrieval(res.retrieval);
      setAnswerData(res);
    } catch (err) {
      notify(err.message, true, 7000);
      if (err.message.toLowerCase().includes("api key")) {
        setSettingsOpen(true);
      }
    } finally {
      setLoadingAsk(false);
    }
  };

  const handleSaveConfig = async (payload) => {
    const updated = await api.saveConfig(payload);
    setConfig(updated);
    notify("LLM settings saved for this session.");
  };

  const selectedNode = useMemo(
    () => graph?.nodes?.find((n) => n.id === selectedNodeId) || null,
    [graph, selectedNodeId]
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#060911] text-slate-100">
      <TopBar
        repos={repos}
        activeRepoId={activeRepoId}
        onSelectRepo={(id) => loadRepoGraph(id)}
        onIndexRepo={handleIndexRepo}
        indexing={indexing}
        config={config}
        onOpenSettings={() => setSettingsOpen(true)}
        status={status}
      />

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1.45fr_1fr]">
        {/* Left/Center Graph Canvas */}
        <div className="min-h-[380px] lg:min-h-0">
          <GraphCanvas
            graph={graph}
            selectedNodeId={selectedNodeId}
            highlight={highlight}
            focusTrigger={focusTrigger}
            onSelectNode={handleSelectNode}
            onClearHighlight={() => setHighlight(EMPTY_HIGHLIGHT)}
          />
        </div>

        {/* Right Interactive Drawer */}
        <aside className="flex min-h-0 flex-col bg-[#090e1a]">
          <nav className="flex shrink-0 border-b border-slate-800/80 px-3">
            {[
              { id: "qa", label: "AI Q&A", icon: MessageSquareCode },
              { id: "inspector", label: "File Inspector", icon: FileCode2 },
              { id: "metrics", label: "Architecture", icon: BarChart3 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-3 text-xs font-semibold transition ${
                    active
                      ? "border-sky-400 text-sky-300"
                      : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {activeTab === "qa" && (
              <QAPanel
                graph={graph}
                retrieval={retrieval}
                answerData={answerData}
                loadingPreview={loadingPreview}
                loadingAsk={loadingAsk}
                onPreview={handlePreview}
                onAsk={handleAsk}
                onFocusFile={handleSelectNode}
              />
            )}

            {activeTab === "inspector" && (
              <FileInspector
                file={inspectedFile}
                node={selectedNode}
                loading={loadingFile}
                onSelectFile={handleSelectNode}
              />
            )}

            {activeTab === "metrics" && (
              <ArchitecturePanel graph={graph} onFocusFile={handleSelectNode} />
            )}
          </div>
        </aside>
      </main>

      <SettingsModal
        open={settingsOpen}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveConfig}
      />
    </div>
  );
}
