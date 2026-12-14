import { useEffect, useRef, useState } from "react";
import { Maximize2, Minus, Plus, Search, Tag, X } from "lucide-react";

const PACKAGE_PALETTE = [
  "#38bdf8",
  "#a78bfa",
  "#f472b6",
  "#34d399",
  "#fbbf24",
  "#fb7185",
  "#60a5fa",
  "#2dd4bf",
  "#f97316",
  "#c084fc",
];

export default function GraphCanvas({
  graph,
  selectedNodeId,
  highlight,
  focusTrigger,
  onSelectNode,
  onClearHighlight,
}) {
  const canvasRef = useRef(null);
  const simRef = useRef({
    nodes: [],
    nodeById: new Map(),
    edges: [],
    packages: [],
    layout: "force",
    camera: { x: 0, y: 0, zoom: 1 },
    drag: { mode: null, node: null, startX: 0, startY: 0, camX: 0, camY: 0, moved: false },
    alpha: 1.0,
    hoveredId: null,
  });

  const [layout, setLayout] = useState("force");
  const [showLabels, setShowLabels] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [tooltip, setTooltip] = useState(null);

  const propsRef = useRef({ selectedNodeId, highlight, showLabels, searchQuery });
  propsRef.current = { selectedNodeId, highlight, showLabels, searchQuery };

  const applyLayoutPositions = (mode) => {
    const sim = simRef.current;
    sim.layout = mode;
    sim.alpha = mode === "force" ? 1.0 : 0.4;

    if (mode === "cluster") {
      const pkgs = sim.packages;
      const ringRadius = Math.max(180, pkgs.length * 48);
      const centers = new Map();
      pkgs.forEach((pkg, i) => {
        const a = (i / Math.max(pkgs.length, 1)) * Math.PI * 2;
        centers.set(pkg, { x: Math.cos(a) * ringRadius, y: Math.sin(a) * ringRadius });
      });
      sim.nodes.forEach((n, idx) => {
        const c = centers.get(n.package) || { x: 0, y: 0 };
        const angle = idx * 2.39996;
        const r = 22 + (idx % 7) * 15;
        n.x = c.x + Math.cos(angle) * r;
        n.y = c.y + Math.sin(angle) * r;
        n.vx = 0;
        n.vy = 0;
      });
    } else if (mode === "hierarchy") {
      const tiers = new Map();
      sim.nodes.forEach((n) => {
        const score = n.in_degree - n.out_degree;
        const tier = Math.max(-3, Math.min(4, Math.round(score)));
        if (!tiers.has(tier)) tiers.set(tier, []);
        tiers.get(tier).push(n);
      });
      const sortedTiers = [...tiers.keys()].sort((a, b) => a - b);
      const rowGap = 115;
      sortedTiers.forEach((tier, rowIdx) => {
        const rowNodes = tiers.get(tier);
        const colGap = 135;
        const startX = -((rowNodes.length - 1) * colGap) / 2;
        const y = (rowIdx - (sortedTiers.length - 1) / 2) * rowGap;
        rowNodes.forEach((n, colIdx) => {
          n.x = startX + colIdx * colGap;
          n.y = y;
          n.vx = 0;
          n.vy = 0;
        });
      });
    }
  };

  const fitToView = () => {
    const sim = simRef.current;
    const canvas = canvasRef.current;
    if (!canvas || !sim.nodes.length) return;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    sim.nodes.forEach((n) => {
      minX = Math.min(minX, n.x - 45);
      maxX = Math.max(maxX, n.x + 45);
      minY = Math.min(minY, n.y - 45);
      maxY = Math.max(maxY, n.y + 45);
    });
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    sim.camera.x = (minX + maxX) / 2;
    sim.camera.y = (minY + maxY) / 2;
    sim.camera.zoom = Math.min(
      1.6,
      Math.max(0.25, Math.min(rect.width / w, rect.height / h) * 0.8)
    );
  };

  // Load graph data into simulation
  useEffect(() => {
    if (!graph) return;
    const sim = simRef.current;
    const pkgSet = [...new Set(graph.nodes.map((n) => n.package))];
    const pkgColorMap = new Map();
    pkgSet.forEach((pkg, idx) => {
      pkgColorMap.set(pkg, PACKAGE_PALETTE[idx % PACKAGE_PALETTE.length]);
    });

    const count = Math.max(graph.nodes.length, 1);
    const largeGraph = count > 38;
    sim.packages = pkgSet;
    sim.nodes = graph.nodes.map((n, idx) => {
      const angle = (idx / count) * Math.PI * 2;
      const radius = 160 + Math.sqrt(count) * 44;
      const maxR = largeGraph ? 17 : 24;
      const minR = largeGraph ? 6.5 : 8.5;
      return {
        ...n,
        x: Math.cos(angle) * radius + (Math.random() - 0.5) * 40,
        y: Math.sin(angle) * radius + (Math.random() - 0.5) * 40,
        vx: 0,
        vy: 0,
        radius: Math.min(maxR, minR + Math.sqrt(n.in_degree + 1) * (largeGraph ? 2.6 : 3.8) + n.pagerank * 4),
        color: pkgColorMap.get(n.package) || "#38bdf8",
      };
    });
    sim.nodeById = new Map(sim.nodes.map((n) => [n.id, n]));
    sim.edges = graph.edges
      .map((e) => ({
        source: sim.nodeById.get(e.source),
        target: sim.nodeById.get(e.target),
        key: `${e.source}->${e.target}`,
      }))
      .filter((e) => e.source && e.target);

    applyLayoutPositions(sim.layout);
    fitToView();
  }, [graph]);

  // Focus node when requested from side panels
  useEffect(() => {
    if (!focusTrigger?.id) return;
    const sim = simRef.current;
    const node = sim.nodeById.get(focusTrigger.id);
    if (!node) return;
    sim.camera.x = node.x;
    sim.camera.y = node.y;
    if (sim.camera.zoom < 0.9) sim.camera.zoom = 1.05;
  }, [focusTrigger]);

  // Main render + physics animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const resize = () => {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let rafId = 0;
    const render = (ts) => {
      const time = ts * 0.001;
      const sim = simRef.current;
      const { selectedNodeId: selId, highlight: hl, showLabels: labelsOn, searchQuery: sq } =
        propsRef.current;

      // Physics step (force mode)
      if (sim.layout === "force" && sim.alpha >= 0.01 && sim.nodes.length > 0) {
        const nodes = sim.nodes;
        const nLen = nodes.length;
        const repulsion = Math.min(18000, 2600 + nLen * 145);

        for (let i = 0; i < nLen; i++) {
          const a = nodes[i];
          for (let j = i + 1; j < nLen; j++) {
            const b = nodes[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let distSq = dx * dx + dy * dy;
            if (distSq < 1) {
              dx = (Math.random() - 0.5) * 2;
              dy = (Math.random() - 0.5) * 2;
              distSq = 4;
            }
            if (distSq > 420000) continue;
            const dist = Math.sqrt(distSq);
            const minGap = a.radius + b.radius + 36;
            let force = (repulsion / distSq) * sim.alpha;
            if (dist < minGap) {
              force += (minGap - dist) * 0.28;
            }
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }

        const idealDist = Math.min(210, 115 + nLen * 1.15);
        for (const e of sim.edges) {
          const dx = e.target.x - e.source.x;
          const dy = e.target.y - e.source.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const delta = (dist - idealDist) * 0.032 * sim.alpha;
          const fx = (dx / dist) * delta;
          const fy = (dy / dist) * delta;
          e.source.vx += fx;
          e.source.vy += fy;
          e.target.vx -= fx;
          e.target.vy -= fy;
        }

        for (const n of nodes) {
          if (sim.drag.mode === "node" && sim.drag.node === n) {
            n.vx = 0;
            n.vy = 0;
            continue;
          }
          n.vx += -n.x * 0.006 * sim.alpha;
          n.vy += -n.y * 0.006 * sim.alpha;
          n.vx *= 0.82;
          n.vy *= 0.82;
          n.x += n.vx;
          n.y += n.vy;
        }
        sim.alpha *= 0.991;
      }

      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);

      ctx.save();
      ctx.translate(rect.width / 2, rect.height / 2);
      ctx.scale(sim.camera.zoom, sim.camera.zoom);
      ctx.translate(-sim.camera.x, -sim.camera.y);

      const query = sq.trim().toLowerCase();
      const isMatch = (n) =>
        !query ||
        n.path.toLowerCase().includes(query) ||
        n.defs.some((d) => d.toLowerCase().includes(query));

      // Draw edges
      for (const e of sim.edges) {
        const isActiveEdge = hl.active && hl.edgeKeys.has(e.key);
        const touchesSelected =
          selId && (e.source.id === selId || e.target.id === selId);

        let alpha = 0.25;
        let stroke = "#64748b";
        let width = 1.15 / Math.sqrt(sim.camera.zoom);

        if (hl.active) {
          if (isActiveEdge) {
            alpha = 0.94;
            stroke = "#38bdf8";
            width = 2.4 / Math.sqrt(sim.camera.zoom);
          } else {
            alpha = 0.06;
          }
        } else if (touchesSelected) {
          alpha = 0.9;
          stroke = e.source.id === selId ? "#38bdf8" : "#10b981";
          width = 2.1 / Math.sqrt(sim.camera.zoom);
        }

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;

        const dx = e.target.x - e.source.x;
        const dy = e.target.y - e.source.y;
        const dist = Math.hypot(dx, dy) || 1;
        const ux = dx / dist;
        const uy = dy / dist;
        const sx = e.source.x + ux * (e.source.radius + 2);
        const sy = e.source.y + uy * (e.source.radius + 2);
        const tx = e.target.x - ux * (e.target.radius + 5);
        const ty = e.target.y - uy * (e.target.radius + 5);

        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        const arrowLen = Math.min(9, 6 + width * 1.5);
        const angle = Math.atan2(ty - sy, tx - sx);
        ctx.fillStyle = stroke;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(
          tx - arrowLen * Math.cos(angle - Math.PI / 7),
          ty - arrowLen * Math.sin(angle - Math.PI / 7)
        );
        ctx.lineTo(
          tx - arrowLen * Math.cos(angle + Math.PI / 7),
          ty - arrowLen * Math.sin(angle + Math.PI / 7)
        );
        ctx.closePath();
        ctx.fill();

        if (isActiveEdge) {
          const t = (time * 0.55) % 1;
          ctx.fillStyle = "#f472b6";
          ctx.beginPath();
          ctx.arc(
            sx + (tx - sx) * t,
            sy + (ty - sy) * t,
            3.3 / Math.sqrt(sim.camera.zoom),
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.restore();
      }

      // Draw nodes
      for (const n of sim.nodes) {
        const isSeed = hl.active && hl.seeds.has(n.id);
        const isNeighbor = hl.active && hl.neighbors.has(n.id);
        const isSelected = selId === n.id;
        const isHovered = sim.hoveredId === n.id;
        const searchMatched = isMatch(n);

        let fill = n.color;
        let alpha = searchMatched ? 0.96 : 0.16;

        if (hl.active) {
          if (isSeed) {
            fill = "#ec4899";
            alpha = 1.0;
          } else if (isNeighbor) {
            fill = "#10b981";
            alpha = 1.0;
          } else {
            alpha = searchMatched ? 0.2 : 0.07;
          }
        }

        ctx.save();
        ctx.globalAlpha = alpha;

        if (isSeed || isNeighbor || isSelected) {
          const pulse = isSeed ? 1 + 0.16 * Math.sin(time * 4) : 1.1;
          ctx.beginPath();
          ctx.arc(n.x, n.y, (n.radius + 7) * pulse, 0, Math.PI * 2);
          ctx.fillStyle = isSeed
            ? "rgba(236, 72, 153, 0.28)"
            : isNeighbor
            ? "rgba(16, 185, 129, 0.26)"
            : "rgba(56, 189, 248, 0.28)";
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();

        ctx.lineWidth = isSelected || isHovered ? 2.5 : 1.2;
        ctx.strokeStyle =
          isSelected || isHovered ? "#ffffff" : "rgba(6, 9, 17, 0.9)";
        ctx.stroke();

        const dense = sim.nodes.length > 38;
        const importantLabel = isSeed || isNeighbor || isSelected || isHovered || (query && searchMatched);
        const showThisLabel =
          importantLabel ||
          (labelsOn && (!dense || sim.camera.zoom > 0.72 || n.in_degree >= 2));

        if (
          showThisLabel &&
          (sim.camera.zoom > 0.28 || importantLabel)
        ) {
          const fontSize = Math.max(9.5, Math.min(12.5, 10.5 / Math.sqrt(sim.camera.zoom)));
          ctx.font = `${isSeed || isSelected ? "600" : "500"} ${fontSize}px "JetBrains Mono", monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          const labelY = n.y + n.radius + 5;
          if (importantLabel) {
            const tw = ctx.measureText(n.label).width;
            ctx.fillStyle = "rgba(6, 9, 17, 0.85)";
            ctx.fillRect(n.x - tw / 2 - 4, labelY - 2, tw + 8, fontSize + 4);
          }
          ctx.fillStyle =
            isSeed || isNeighbor || isSelected ? "#ffffff" : "#cbd5e1";
          ctx.fillText(n.label, n.x, labelY);
        }

        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const screenToWorld = (sx, sy) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const cam = simRef.current.camera;
    return {
      x: (sx - rect.width / 2) / cam.zoom + cam.x,
      y: (sy - rect.height / 2) / cam.zoom + cam.y,
    };
  };

  const findNodeAt = (sx, sy) => {
    const { x, y } = screenToWorld(sx, sy);
    const sim = simRef.current;
    for (let i = sim.nodes.length - 1; i >= 0; i--) {
      const n = sim.nodes[i];
      if (Math.hypot(n.x - x, n.y - y) <= n.radius + 5 / sim.camera.zoom) {
        return n;
      }
    }
    return null;
  };

  const handlePointerDown = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = findNodeAt(sx, sy);
    const sim = simRef.current;

    sim.drag = {
      mode: hit ? "node" : "pan",
      node: hit,
      startX: e.clientX,
      startY: e.clientY,
      camX: sim.camera.x,
      camY: sim.camera.y,
      moved: false,
    };
    canvasRef.current.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const sim = simRef.current;

    if (sim.drag.mode === "node" && sim.drag.node) {
      if (Math.hypot(e.clientX - sim.drag.startX, e.clientY - sim.drag.startY) > 3) {
        sim.drag.moved = true;
      }
      const world = screenToWorld(sx, sy);
      sim.drag.node.x = world.x;
      sim.drag.node.y = world.y;
      sim.alpha = Math.max(sim.alpha, 0.25);
      return;
    }

    if (sim.drag.mode === "pan") {
      const dx = e.clientX - sim.drag.startX;
      const dy = e.clientY - sim.drag.startY;
      if (Math.hypot(dx, dy) > 3) sim.drag.moved = true;
      sim.camera.x = sim.drag.camX - dx / sim.camera.zoom;
      sim.camera.y = sim.drag.camY - dy / sim.camera.zoom;
      return;
    }

    const hit = findNodeAt(sx, sy);
    sim.hoveredId = hit ? hit.id : null;
    canvasRef.current.style.cursor = hit ? "pointer" : "grab";

    if (hit) {
      setTooltip({
        node: hit,
        x: Math.min(rect.width - 285, sx + 14),
        y: Math.min(rect.height - 95, sy + 14),
      });
    } else {
      setTooltip(null);
    }
  };

  const handlePointerUp = (e) => {
    const sim = simRef.current;
    if (!sim.drag.moved && sim.drag.mode === "node" && sim.drag.node) {
      onSelectNode(sim.drag.node.id);
    }
    sim.drag.mode = null;
    sim.drag.node = null;
    if (canvasRef.current.hasPointerCapture(e.pointerId)) {
      canvasRef.current.releasePointerCapture(e.pointerId);
    }
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const rect = canvasRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const sim = simRef.current;
    const before = screenToWorld(sx, sy);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    sim.camera.zoom = Math.max(0.2, Math.min(3.5, sim.camera.zoom * factor));
    const after = screenToWorld(sx, sy);
    sim.camera.x += before.x - after.x;
    sim.camera.y += before.y - after.y;
  };

  const stats = graph?.stats || {};

  return (
    <section className="bg-dot-grid relative h-full w-full overflow-hidden border-r border-slate-800/80 bg-[#060911]">
      {/* Ambient glows */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_45%_45%,rgba(56,189,248,0.08),transparent_55%),radial-gradient(circle_at_75%_20%,rgba(236,72,153,0.06),transparent_45%)]" />

      {/* Top Graph Toolbar */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter files or symbols..."
            className="w-56 rounded-lg border border-slate-700/80 bg-[#0b101b]/90 py-1.5 pl-8 pr-7 text-xs text-slate-100 placeholder-slate-500 backdrop-blur-md outline-none focus:border-sky-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-slate-700/70 bg-[#0b101b]/90 p-1 backdrop-blur-md">
          <select
            value={layout}
            onChange={(e) => {
              setLayout(e.target.value);
              applyLayoutPositions(e.target.value);
              fitToView();
            }}
            className="rounded-lg border border-slate-700/70 bg-[#060911] px-2 py-1 text-xs text-slate-200 outline-none"
          >
            <option value="force">Force Graph</option>
            <option value="cluster">Package Clusters</option>
            <option value="hierarchy">Dependency Tiers</option>
          </select>

          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              showLabels
                ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                : "border-transparent text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Tag className="h-3 w-3" />
            Labels
          </button>

          <button
            type="button"
            onClick={() => {
              simRef.current.camera.zoom = Math.min(3.5, simRef.current.camera.zoom * 1.25);
            }}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800"
            title="Zoom in"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              simRef.current.camera.zoom = Math.max(0.2, simRef.current.camera.zoom * 0.8);
            }}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800"
            title="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToView}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800"
            title="Fit graph to view"
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>

          {highlight.active && (
            <button
              type="button"
              onClick={onClearHighlight}
              className="rounded-lg border border-pink-500/40 bg-pink-500/15 px-2.5 py-1 text-xs font-medium text-pink-200 hover:bg-pink-500/25"
            >
              Clear Highlight
            </button>
          )}
        </div>
      </div>

      {/* Interactive Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className="block h-full w-full touch-none"
      />

      {/* Hover Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-20 max-w-[280px] rounded-xl border border-slate-700 bg-[#0b101b]/95 p-2.5 text-xs shadow-2xl backdrop-blur-md"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <div className="truncate font-mono font-bold text-white">{tooltip.node.path}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {tooltip.node.language} · {tooltip.node.lines} lines · in:{tooltip.node.in_degree}{" "}
            out:{tooltip.node.out_degree}
          </div>
          {tooltip.node.defs?.length > 0 && (
            <div className="mt-1.5 truncate font-mono text-[10.5px] text-sky-300">
              {tooltip.node.defs.slice(0, 5).join(", ")}
            </div>
          )}
        </div>
      )}

      {/* Floating Bottom-Left HUD */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-xl border border-slate-800 bg-[#0b101b]/90 px-3.5 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-4 text-xs text-slate-400">
          <span>
            <strong className="text-slate-100">{stats.total_files ?? graph?.nodes?.length ?? 0}</strong>{" "}
            files
          </span>
          <span>
            <strong className="text-slate-100">{stats.total_edges ?? graph?.edges?.length ?? 0}</strong>{" "}
            import links
          </span>
          <span>
            <strong className="text-slate-100">{(stats.total_lines ?? 0).toLocaleString()}</strong>{" "}
            LOC
          </span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-pink-500 shadow-[0_0_8px_#ec4899]" />
            Seed Match
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981]" />
            Graph Neighbor (1-hop)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full bg-sky-400" />
            Module (size = imports)
          </span>
        </div>
      </div>

      {/* Active Retrieval Banner on Canvas */}
      {highlight.active && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-[#0b101b]/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
          <span className="h-2 w-2 animate-pulse rounded-full bg-pink-500" />
          <span className="text-slate-200">
            Active Subgraph:{" "}
            <strong className="text-pink-300">{highlight.seeds.size}</strong> seeds +{" "}
            <strong className="text-emerald-300">{highlight.neighbors.size}</strong>{" "}
            neighbors
          </span>
        </div>
      )}
    </section>
  );
}
