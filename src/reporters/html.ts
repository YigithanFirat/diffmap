import type { ImpactReport } from "../types.js";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function serializeForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

export function formatHtmlReport(report: ImpactReport): string {
  const safeRange = escapeHtml(report.range);
  const serialized = serializeForScript(report);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>diffmap — Impact Report (${safeRange})</title>
  <style>
    :root {
      --bg: #0d1117;
      --surface: #161b22;
      --surface-2: #1f2630;
      --border: #30363d;
      --text: #e6edf3;
      --muted: #8b949e;
      --changed: #f85149;
      --changed-bg: rgba(248, 81, 73, 0.16);
      --impacted: #d29922;
      --impacted-bg: rgba(210, 153, 34, 0.16);
      --entrypoint: #a371f7;
      --entrypoint-bg: rgba(163, 113, 247, 0.18);
      --test: #3fb950;
      --test-bg: rgba(63, 185, 80, 0.16);
      --accent: #58a6ff;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      height: 100vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 20px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      flex-wrap: wrap;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .brand h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .range-pill {
      font-family: var(--mono);
      font-size: 12px;
      padding: 3px 8px;
      border-radius: 6px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--accent);
    }

    .risk-badge {
      font-size: 12px;
      font-weight: 700;
      padding: 4px 10px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .risk-low { background: var(--test-bg); color: var(--test); border: 1px solid var(--test); }
    .risk-medium { background: var(--impacted-bg); color: var(--impacted); border: 1px solid var(--impacted); }
    .risk-high { background: var(--changed-bg); color: var(--changed); border: 1px solid var(--changed); }
    .risk-critical { background: var(--changed); color: #fff; border: 1px solid var(--changed); }

    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .search-input {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 13px;
      min-width: 210px;
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); }

    .btn {
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }
    .btn:hover { border-color: var(--accent); }
    .btn.active { background: var(--accent); color: #0d1117; border-color: var(--accent); font-weight: 600; }

    .metrics {
      display: flex;
      gap: 12px;
      padding: 10px 20px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      color: var(--muted);
      align-items: center;
      flex-wrap: wrap;
    }

    .metric strong {
      color: var(--text);
      font-size: 14px;
      margin-right: 4px;
    }

    .legend {
      margin-left: auto;
      display: flex;
      gap: 12px;
      align-items: center;
    }

    .dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      margin-right: 5px;
    }

    main {
      display: grid;
      grid-template-columns: 1fr 360px;
      flex: 1;
      min-height: 0;
    }

    @media (max-width: 960px) {
      main { grid-template-columns: 1fr; grid-template-rows: 1fr 280px; }
    }

    .canvas-wrap {
      position: relative;
      overflow: hidden;
      background:
        radial-gradient(circle at 1px 1px, rgba(139, 148, 158, 0.14) 1px, transparent 0);
      background-size: 24px 24px;
      cursor: grab;
    }
    .canvas-wrap:active { cursor: grabbing; }

    svg#graph {
      width: 100%;
      height: 100%;
      display: block;
    }

    .zoom-bar {
      position: absolute;
      bottom: 14px;
      left: 14px;
      display: flex;
      gap: 6px;
      background: var(--surface);
      padding: 6px;
      border-radius: 8px;
      border: 1px solid var(--border);
    }

    aside {
      background: var(--surface);
      border-left: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .panel-section {
      padding: 14px 16px;
      border-bottom: 1px solid var(--border);
      overflow-y: auto;
    }

    .panel-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 14px 16px;
    }

    h2 {
      margin: 0 0 10px 0;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }

    .file-title {
      font-family: var(--mono);
      font-size: 13px;
      word-break: break-all;
      margin-bottom: 8px;
      font-weight: 600;
    }

    .pill {
      display: inline-block;
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      font-weight: 600;
      margin-right: 6px;
    }

    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .list li {
      font-family: var(--mono);
      font-size: 12px;
      padding: 6px 8px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      word-break: break-all;
    }

    .clickable { cursor: pointer; }
    .clickable:hover { border-color: var(--accent); color: var(--accent); }

    .reason-item {
      font-family: var(--sans) !important;
      color: var(--text);
    }

    .copy-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }

    .empty-state {
      color: var(--muted);
      font-size: 13px;
      line-height: 1.5;
    }

    .node-group { cursor: pointer; transition: opacity 0.15s; }
    .node-group.dimmed { opacity: 0.18; }
    .edge-path { fill: none; transition: opacity 0.15s, stroke-width 0.15s; }
    .edge-path.dimmed { opacity: 0.08; }
    .edge-label { font-family: var(--mono); font-size: 10px; fill: var(--muted); pointer-events: none; }
    .edge-label.dimmed { opacity: 0.08; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <h1>diffmap</h1>
      <span class="range-pill">${safeRange}</span>
      <span id="risk-badge" class="risk-badge"></span>
    </div>
    <div class="controls">
      <input id="search" class="search-input" type="search" placeholder="Filter files or symbols..." />
      <button class="btn active" data-filter="all">All</button>
      <button class="btn" data-filter="changed">Changed</button>
      <button class="btn" data-filter="impacted">Impacted</button>
      <button class="btn" data-filter="entrypoint">Entrypoints</button>
      <button class="btn" data-filter="test">Tests</button>
    </div>
  </header>

  <div class="metrics">
    <span class="metric"><strong id="m-changed">0</strong>Changed</span>
    <span class="metric"><strong id="m-impacted">0</strong>Impacted</span>
    <span class="metric"><strong id="m-entry">0</strong>Entrypoints</span>
    <span class="metric"><strong id="m-tests">0</strong>Tests</span>
    <div class="legend">
      <span><span class="dot" style="background:var(--changed)"></span>Changed</span>
      <span><span class="dot" style="background:var(--impacted)"></span>Impacted</span>
      <span><span class="dot" style="background:var(--entrypoint)"></span>Entrypoint</span>
      <span><span class="dot" style="background:var(--test)"></span>Test</span>
    </div>
  </div>

  <main>
    <div class="canvas-wrap" id="canvas-wrap">
      <svg id="graph" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#6e7681" />
          </marker>
          <marker id="arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#58a6ff" />
          </marker>
        </defs>
        <g id="viewport"></g>
      </svg>
      <div class="zoom-bar">
        <button class="btn" id="zoom-in" title="Zoom in">+</button>
        <button class="btn" id="zoom-out" title="Zoom out">-</button>
        <button class="btn" id="zoom-reset" title="Reset view">Reset</button>
      </div>
    </div>

    <aside>
      <div class="panel-section" id="inspector">
        <h2>Inspector</h2>
        <div class="empty-state">Click any node in the graph to inspect its changed symbols, upstream causes, and downstream blast radius.</div>
      </div>
      <div class="panel-scroll" id="overview"></div>
    </aside>
  </main>

  <script>
    const REPORT = ${serialized};

    const roleColors = {
      changed: { stroke: "#f85149", bg: "rgba(248, 81, 73, 0.16)", text: "#ffa198" },
      impacted: { stroke: "#d29922", bg: "rgba(210, 153, 34, 0.16)", text: "#e3b341" },
      entrypoint: { stroke: "#a371f7", bg: "rgba(163, 113, 247, 0.18)", text: "#d2a8ff" },
      test: { stroke: "#3fb950", bg: "rgba(63, 185, 80, 0.16)", text: "#7ee787" }
    };

    // Header & KPIs
    const riskEl = document.getElementById("risk-badge");
    riskEl.textContent = REPORT.risk.level + " (" + REPORT.risk.score + "/100)";
    riskEl.className = "risk-badge risk-" + REPORT.risk.level;
    document.getElementById("m-changed").textContent = REPORT.changedFiles.length;
    document.getElementById("m-impacted").textContent = REPORT.impactedNodes.length;
    document.getElementById("m-entry").textContent = REPORT.affectedEntrypoints.length;
    document.getElementById("m-tests").textContent = REPORT.affectedTests.length;

    // Build unified node map
    const nodes = new Map();
    for (const cf of REPORT.changedFiles) {
      nodes.set(cf.path, {
        id: cf.path,
        role: "changed",
        depth: 0,
        status: cf.status,
        symbols: cf.changedSymbols || [],
        matchedSymbols: [],
        incoming: [],
        outgoing: []
      });
    }
    for (const n of REPORT.impactedNodes) {
      if (!nodes.has(n.file)) {
        const role = n.isTest ? "test" : (n.isEntrypoint ? "entrypoint" : "impacted");
        nodes.set(n.file, {
          id: n.file,
          role,
          depth: n.depth,
          status: null,
          symbols: [],
          matchedSymbols: n.matchedSymbols || [],
          incoming: [],
          outgoing: []
        });
      }
    }

    const edges = REPORT.edges.filter(e => nodes.has(e.from) && nodes.has(e.to));
    for (const e of edges) {
      nodes.get(e.from).outgoing.push({ target: e.to, symbols: e.symbols });
      nodes.get(e.to).incoming.push({ source: e.from, symbols: e.symbols });
    }

    // Layered layout by depth
    const columns = new Map();
    for (const node of nodes.values()) {
      if (!columns.has(node.depth)) columns.set(node.depth, []);
      columns.get(node.depth).push(node);
    }

    const NODE_W = 240;
    const NODE_H = 56;
    const COL_GAP = 110;
    const ROW_GAP = 22;

    const sortedDepths = Array.from(columns.keys()).sort((a, b) => a - b);
    for (const depth of sortedDepths) {
      const col = columns.get(depth);
      col.sort((a, b) => a.id.localeCompare(b.id));
      col.forEach((node, idx) => {
        node.x = 40 + depth * (NODE_W + COL_GAP);
        node.y = 40 + idx * (NODE_H + ROW_GAP);
      });
    }

    let selectedId = null;
    let activeFilter = "all";
    let searchTerm = "";
    let scale = 1;
    let tx = 0;
    let ty = 0;

    const svgNS = "http://www.w3.org/2000/svg";
    const viewport = document.getElementById("viewport");

    function updateTransform() {
      viewport.setAttribute("transform", "translate(" + tx + "," + ty + ") scale(" + scale + ")");
    }

    function getConnectedSet(rootId) {
      const connected = new Set([rootId]);
      // Downstream BFS
      const qDown = [rootId];
      while (qDown.length) {
        const cur = qDown.shift();
        const node = nodes.get(cur);
        if (!node) continue;
        for (const out of node.outgoing) {
          if (!connected.has(out.target)) {
            connected.add(out.target);
            qDown.push(out.target);
          }
        }
      }
      // Upstream BFS
      const qUp = [rootId];
      while (qUp.length) {
        const cur = qUp.shift();
        const node = nodes.get(cur);
        if (!node) continue;
        for (const inc of node.incoming) {
          if (!connected.has(inc.source)) {
            connected.add(inc.source);
            qUp.push(inc.source);
          }
        }
      }
      return connected;
    }

    function matchesSearchAndFilter(node) {
      if (activeFilter !== "all" && node.role !== activeFilter) return false;
      if (!searchTerm) return true;
      const q = searchTerm.toLowerCase();
      if (node.id.toLowerCase().includes(q)) return true;
      if (node.symbols.some(s => s.name.toLowerCase().includes(q))) return true;
      if (node.matchedSymbols.some(s => s.toLowerCase().includes(q))) return true;
      return false;
    }

    function truncate(str, max) {
      return str.length > max ? "..." + str.slice(-(max - 3)) : str;
    }

    function renderGraph() {
      viewport.innerHTML = "";
      const highlightSet = selectedId ? getConnectedSet(selectedId) : null;

      // Render edges first
      for (const e of edges) {
        const src = nodes.get(e.from);
        const dst = nodes.get(e.to);
        const x1 = src.x + NODE_W;
        const y1 = src.y + NODE_H / 2;
        const x2 = dst.x;
        const y2 = dst.y + NODE_H / 2;
        const cx = (x1 + x2) / 2;

        const isHighlighted = !highlightSet || (highlightSet.has(e.from) && highlightSet.has(e.to));
        const isVisible = matchesSearchAndFilter(src) || matchesSearchAndFilter(dst);
        const dimmed = !isHighlighted || !isVisible;

        const path = document.createElementNS(svgNS, "path");
        path.setAttribute("d", "M " + x1 + " " + y1 + " C " + cx + " " + y1 + ", " + cx + " " + y2 + ", " + x2 + " " + y2);
        path.setAttribute("class", "edge-path" + (dimmed ? " dimmed" : ""));
        path.setAttribute("stroke", highlightSet && !dimmed ? "#58a6ff" : "#484f58");
        path.setAttribute("stroke-width", highlightSet && !dimmed ? "2" : "1.4");
        if (dst.role === "test") path.setAttribute("stroke-dasharray", "5,4");
        path.setAttribute("marker-end", highlightSet && !dimmed ? "url(#arrow-active)" : "url(#arrow)");
        viewport.appendChild(path);

        if (e.symbols && e.symbols.length > 0 && e.symbols.length <= 2) {
          const label = document.createElementNS(svgNS, "text");
          label.setAttribute("x", String(cx));
          label.setAttribute("y", String((y1 + y2) / 2 - 5));
          label.setAttribute("text-anchor", "middle");
          label.setAttribute("class", "edge-label" + (dimmed ? " dimmed" : ""));
          label.textContent = truncate(e.symbols.join(", "), 22);
          viewport.appendChild(label);
        }
      }

      // Render nodes
      for (const node of nodes.values()) {
        const colors = roleColors[node.role];
        const isVisible = matchesSearchAndFilter(node);
        const isHighlighted = !highlightSet || highlightSet.has(node.id);
        const dimmed = !isVisible || !isHighlighted;

        const g = document.createElementNS(svgNS, "g");
        g.setAttribute("class", "node-group" + (dimmed ? " dimmed" : ""));
        g.setAttribute("transform", "translate(" + node.x + "," + node.y + ")");

        const rect = document.createElementNS(svgNS, "rect");
        rect.setAttribute("width", String(NODE_W));
        rect.setAttribute("height", String(NODE_H));
        rect.setAttribute("rx", "8");
        rect.setAttribute("fill", "#161b22");
        rect.setAttribute("stroke", selectedId === node.id ? "#58a6ff" : colors.stroke);
        rect.setAttribute("stroke-width", selectedId === node.id ? "2.5" : "1.5");
        g.appendChild(rect);

        const bar = document.createElementNS(svgNS, "rect");
        bar.setAttribute("width", "5");
        bar.setAttribute("height", String(NODE_H));
        bar.setAttribute("rx", "3");
        bar.setAttribute("fill", colors.stroke);
        g.appendChild(bar);

        const title = document.createElementNS(svgNS, "text");
        title.setAttribute("x", "14");
        title.setAttribute("y", "23");
        title.setAttribute("fill", "#e6edf3");
        title.setAttribute("font-family", "var(--mono)");
        title.setAttribute("font-size", "12");
        title.setAttribute("font-weight", "600");
        title.textContent = truncate(node.id, 30);
        g.appendChild(title);

        const sub = document.createElementNS(svgNS, "text");
        sub.setAttribute("x", "14");
        sub.setAttribute("y", "42");
        sub.setAttribute("fill", "#8b949e");
        sub.setAttribute("font-family", "var(--mono)");
        sub.setAttribute("font-size", "10.5");
        const exported = node.symbols.filter(s => s.exported).map(s => s.name);
        const hint = exported.length > 0
          ? exported.slice(0, 2).join(", ")
          : (node.matchedSymbols.length > 0 ? "<- " + node.matchedSymbols.slice(0, 2).join(", ") : node.role + " (depth " + node.depth + ")");
        sub.textContent = truncate(hint, 33);
        g.appendChild(sub);

        g.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectNode(selectedId === node.id ? null : node.id);
        });

        viewport.appendChild(g);
      }

      updateTransform();
    }

    function escapeDom(text) {
      const div = document.createElement("div");
      div.textContent = text;
      return div.innerHTML;
    }

    function selectNode(id) {
      selectedId = id;
      renderGraph();
      renderInspector();
    }

    function renderInspector() {
      const el = document.getElementById("inspector");
      if (!selectedId || !nodes.has(selectedId)) {
        el.innerHTML = '<h2>Inspector</h2><div class="empty-state">Click any node in the graph to inspect its changed symbols, upstream causes, and downstream blast radius.</div>';
        return;
      }

      const node = nodes.get(selectedId);
      const colors = roleColors[node.role];
      let html = '<h2>Selected File</h2>';
      html += '<div class="file-title">' + escapeDom(node.id) + '</div>';
      html += '<div style="margin-bottom:10px">';
      html += '<span class="pill" style="background:' + colors.bg + ';color:' + colors.text + ';border:1px solid ' + colors.stroke + '">' + node.role + '</span>';
      html += '<span class="pill" style="background:var(--surface-2);color:var(--muted)">depth ' + node.depth + '</span>';
      html += '</div>';

      if (node.symbols.length > 0) {
        html += '<h2>Changed Symbols (' + node.symbols.length + ')</h2><ul class="list">';
        for (const s of node.symbols.slice(0, 12)) {
          html += '<li>' + escapeDom(s.name) + ' <span style="color:var(--muted)">(' + s.kind + (s.exported ? ", exported" : "") + ')</span></li>';
        }
        html += '</ul>';
      }

      if (node.incoming.length > 0) {
        html += '<h2 style="margin-top:12px">Impacted By (' + node.incoming.length + ')</h2><ul class="list">';
        for (const inc of node.incoming) {
          html += '<li class="clickable" data-jump="' + escapeDom(inc.source) + '">' + escapeDom(inc.source) + '</li>';
        }
        html += '</ul>';
      }

      if (node.outgoing.length > 0) {
        html += '<h2 style="margin-top:12px">Affects (' + node.outgoing.length + ')</h2><ul class="list">';
        for (const out of node.outgoing) {
          html += '<li class="clickable" data-jump="' + escapeDom(out.target) + '">' + escapeDom(out.target) + '</li>';
        }
        html += '</ul>';
      }

      el.innerHTML = html;
      el.querySelectorAll("[data-jump]").forEach(item => {
        item.addEventListener("click", () => selectNode(item.getAttribute("data-jump")));
      });
    }

    function renderOverview() {
      const el = document.getElementById("overview");
      let html = '<h2>Risk Factors</h2><ul class="list" style="margin-bottom:16px">';
      for (const r of REPORT.risk.reasons) {
        html += '<li class="reason-item">' + escapeDom(r) + '</li>';
      }
      html += '</ul>';

      if (REPORT.affectedTests.length > 0) {
        html += '<div class="copy-row"><h2 style="margin:0">Affected Tests (' + REPORT.affectedTests.length + ')</h2>';
        html += '<button class="btn" id="copy-tests">Copy paths</button></div>';
        html += '<ul class="list" style="margin-bottom:16px">';
        for (const t of REPORT.affectedTests) {
          html += '<li class="clickable" data-jump="' + escapeDom(t) + '">' + escapeDom(t) + '</li>';
        }
        html += '</ul>';
      }

      if (REPORT.affectedEntrypoints.length > 0) {
        html += '<h2>Affected Entrypoints (' + REPORT.affectedEntrypoints.length + ')</h2><ul class="list">';
        for (const ep of REPORT.affectedEntrypoints) {
          html += '<li class="clickable" data-jump="' + escapeDom(ep) + '">' + escapeDom(ep) + '</li>';
        }
        html += '</ul>';
      }

      el.innerHTML = html;
      el.querySelectorAll("[data-jump]").forEach(item => {
        item.addEventListener("click", () => selectNode(item.getAttribute("data-jump")));
      });

      const copyBtn = document.getElementById("copy-tests");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          navigator.clipboard?.writeText(REPORT.affectedTests.join(" "));
          copyBtn.textContent = "Copied!";
          setTimeout(() => { copyBtn.textContent = "Copy paths"; }, 1400);
        });
      }
    }

    // Pan & Zoom
    const wrap = document.getElementById("canvas-wrap");
    let dragging = false;
    let startX = 0;
    let startY = 0;

    wrap.addEventListener("mousedown", (e) => {
      if (e.target.closest(".node-group") || e.target.closest(".zoom-bar")) return;
      dragging = true;
      startX = e.clientX - tx;
      startY = e.clientY - ty;
    });
    window.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      tx = e.clientX - startX;
      ty = e.clientY - startY;
      updateTransform();
    });
    window.addEventListener("mouseup", () => { dragging = false; });
    wrap.addEventListener("click", (e) => {
      if (!e.target.closest(".node-group") && !e.target.closest(".zoom-bar")) {
        selectNode(null);
      }
    });
    wrap.addEventListener("wheel", (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      scale = Math.max(0.3, Math.min(2.5, scale * factor));
      updateTransform();
    }, { passive: false });

    document.getElementById("zoom-in").addEventListener("click", () => { scale = Math.min(2.5, scale * 1.2); updateTransform(); });
    document.getElementById("zoom-out").addEventListener("click", () => { scale = Math.max(0.3, scale * 0.8); updateTransform(); });
    document.getElementById("zoom-reset").addEventListener("click", () => { scale = 1; tx = 0; ty = 0; updateTransform(); });

    document.getElementById("search").addEventListener("input", (e) => {
      searchTerm = e.target.value.trim();
      renderGraph();
    });

    document.querySelectorAll("[data-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-filter]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        activeFilter = btn.getAttribute("data-filter");
        renderGraph();
      });
    });

    renderOverview();
    renderGraph();
  </script>
</body>
</html>
`;
}
