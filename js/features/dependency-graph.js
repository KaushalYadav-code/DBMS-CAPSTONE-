import { api } from "../api.js";
import {
  apiConnected,
  graphData,
  graphProjectId,
  graphSelectedPackageId,
  projects,
  setGraphData,
  setGraphSelectedPackageId,
  setGraphSelection
} from "../state.js";
import { $, comparisonLabel, esc, options } from "../helpers.js";

let graphSize = null;
let graphScale = 1;
let hoverPackageId = "";
let activeGraphRequest = null;
let graphRequestSequence = 0;

function requestedProjectIdFromUrl() {
  return new URLSearchParams(window.location.search).get("projectId") || "";
}

function updateProjectIdInUrl(projectId) {
  const url = new URL(window.location.href);
  if (projectId) url.searchParams.set("projectId", projectId);
  else url.searchParams.delete("projectId");
  window.history.replaceState(window.history.state, "", url);
}

export function syncGraphControls() {
  const projectSelect = $("#graphProject");
  const packageSelect = $("#graphPackage");
  if (!projectSelect || !packageSelect) return;
  const requestedProjectId = requestedProjectIdFromUrl();
  if (!apiConnected || !projects.length) {
    projectSelect.innerHTML = '<option value="">' + (apiConnected ? "No projects available" : "Projects unavailable") + '</option>';
    packageSelect.innerHTML = '<option value="">Select a package</option>';
    setGraphData(null);
    setGraphSelection("", "");
    renderGraph();
    if (apiConnected && requestedProjectId) {
      $("#graphDetails").innerHTML = '<div class="empty-state graph-error"><p>The requested project is unavailable or has been deleted. No projects are currently available.</p></div>';
    }
    return;
  }
  if (requestedProjectId && !projects.some(project => project.id === requestedProjectId)) {
    projectSelect.innerHTML = '<option value="">Requested project unavailable</option>' + options(projects, project => project.name);
    packageSelect.innerHTML = '<option value="">Select a package</option>';
    projectSelect.value = "";
    setGraphData(null);
    setGraphSelection("", "");
    renderGraph();
    $("#graphDetails").innerHTML = '<div class="empty-state graph-error"><p>The project ID in this link is invalid or the project was deleted. Choose an available project from the selector.</p></div>';
    return;
  }
  const previous = requestedProjectId || graphProjectId || projectSelect.value;
  projectSelect.innerHTML = options(projects, project => project.name);
  const chosen = projects.some(project => project.id === previous) ? previous : projects[0].id;
  projectSelect.value = chosen;
  if (chosen !== graphProjectId || !graphData || graphData.project?.id !== chosen) {
    const packageId = chosen === graphProjectId ? graphSelectedPackageId : "";
    const requestKey = chosen + "\u0000" + packageId;
    if (activeGraphRequest?.key !== requestKey) void loadGraph(chosen, packageId);
  }
}

export function selectGraphProject(projectId) {
  if (!projects.some(project => project.id === projectId)) return null;
  updateProjectIdInUrl(projectId);
  setGraphSelection(projectId, "");
  const projectSelect = $("#graphProject");
  if (projectSelect) projectSelect.value = projectId;
  return loadGraph(projectId);
}

function syncGraphPackageOptions() {
  const select = $("#graphPackage");
  if (!select) return;
  const nodes = (graphData?.nodes || []).filter(node => node.kind === "package");
  const selectedIsValid = nodes.some(node => node.packageId === graphSelectedPackageId);
  if (!selectedIsValid) setGraphSelectedPackageId("");
  select.innerHTML = '<option value="">Select a package</option>' + nodes.map(node =>
    '<option value="' + esc(node.packageId) + '">' + esc(node.package.name + "@" + node.package.version + " · " + node.package.ecosystem) + '</option>'
  ).join("");
  select.value = graphSelectedPackageId;
}

export async function loadGraph(projectId, packageId = "") {
  if (!projectId || !apiConnected) {
    setGraphData(null);
    renderGraph();
    return;
  }
  const requestKey = projectId + "\u0000" + packageId;
  if (activeGraphRequest?.key === requestKey) return activeGraphRequest.promise;
  const requestId = ++graphRequestSequence;
  setGraphSelection(projectId, packageId);
  const query = new URLSearchParams({ projectId });
  if (packageId) query.set("packageId", packageId);
  setGraphData(null);
  renderGraph();
  $("#graphDetails").innerHTML = '<div class="empty-state">Loading dependency graph from MongoDB…</div>';
  const promise = (async () => {
    try {
      const result = await api("/api/graph?" + query.toString());
      if (requestId !== graphRequestSequence || $("#graphProject").value !== projectId) return;
      setGraphData(result);
      syncGraphPackageOptions();
      renderGraph();
    } catch (error) {
      if (requestId !== graphRequestSequence || $("#graphProject").value !== projectId) return;
      setGraphData(null);
      renderGraph();
      $("#graphDetails").innerHTML =
        '<div class="empty-state graph-error"><p>Could not load this dependency graph: ' + esc(error.message) + '</p>' +
        '<button class="small-action" type="button" data-retry-graph data-project-id="' + esc(projectId) +
        '" data-package-id="' + esc(packageId) + '">Retry graph</button></div>';
    }
  })();
  activeGraphRequest = { key: requestKey, promise };
  try {
    await promise;
  } finally {
    if (activeGraphRequest?.promise === promise) activeGraphRequest = null;
  }
}

export function selectGraphPackage(packageId) {
  setGraphSelectedPackageId(packageId);
  const select = $("#graphPackage");
  if (select) select.value = packageId;
  void loadGraph(graphProjectId, packageId);
}

export function adjustGraphZoom(direction) {
  if (!graphSize) return;
  graphScale = Math.max(0.45, Math.min(2.2, graphScale * (direction > 0 ? 1.2 : 1 / 1.2)));
  applyGraphSize();
}

export function fitGraphView() {
  if (!graphSize) return;
  const viewport = $("#graphViewport");
  if (!viewport) return;
  const availableWidth = Math.max(240, viewport.clientWidth - 24);
  const availableHeight = Math.max(220, viewport.clientHeight - 24);
  graphScale = Math.max(0.45, Math.min(1, availableWidth / graphSize.width, availableHeight / graphSize.height));
  applyGraphSize();
  viewport.scrollTo({ left: 0, top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function resetGraphView() {
  if (!graphSize) return;
  graphScale = 1;
  applyGraphSize();
  const viewport = $("#graphViewport");
  viewport?.scrollTo({ left: 0, top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function applyGraphSize() {
  const svg = $("#dependencyGraph");
  if (!svg || !graphSize) return;
  svg.setAttribute("width", String(Math.round(graphSize.width * graphScale)));
  svg.setAttribute("height", String(Math.round(graphSize.height * graphScale)));
  svg.style.width = Math.round(graphSize.width * graphScale) + "px";
  svg.style.height = Math.round(graphSize.height * graphScale) + "px";
}

export function highlightGraphPackage(packageId) {
  hoverPackageId = packageId || "";
  const svg = $("#dependencyGraph");
  if (!svg) return;
  const targetId = hoverPackageId || graphSelectedPackageId;
  const related = new Set();
  if (targetId) {
    svg.querySelectorAll(".graph-edge").forEach(edge => {
      const source = edge.dataset.sourcePackage || "";
      const target = edge.dataset.targetPackage || "";
      const connected = source === targetId || target === targetId;
      edge.classList.toggle("highlighted", connected);
      edge.classList.toggle("dimmed", !connected);
      if (connected) {
        if (source) related.add(source);
        if (target) related.add(target);
      }
    });
    svg.querySelectorAll("[data-graph-package]").forEach(node => {
      const id = node.dataset.graphPackage;
      node.classList.toggle("related", id !== targetId && related.has(id));
      node.classList.toggle("dimmed", id !== targetId && !related.has(id));
    });
  } else {
    svg.querySelectorAll(".graph-edge").forEach(edge => edge.classList.remove("highlighted", "dimmed"));
    svg.querySelectorAll(".graph-node").forEach(node => node.classList.remove("related", "dimmed"));
  }
}

export function renderGraph() {
  const svg = $("#dependencyGraph");
  const details = $("#graphDetails");
  if (!svg || !details) return;
  if (!graphData) {
    graphSize = null;
    svg.innerHTML = "";
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.style.width = "";
    svg.style.height = "";
    details.innerHTML = '<div class="empty-state">' + (apiConnected ? "Choose a project to load its dependency graph." : "Reconnect to DepGraph to load dependency records.") + '</div>';
    return;
  }

  if (graphData.project?.id !== graphProjectId) graphScale = 1;
  const nodes = graphData.nodes || [];
  const edges = graphData.edges || [];
  const root = nodes.find(node => node.kind === "project");
  if (!root) {
    graphSize = null;
    svg.innerHTML = "";
    details.innerHTML = '<div class="empty-state">This project has no graph root.</div>';
    return;
  }

  const depth = new Map([[root.id, 0]]);
  const queue = [root.id];
  const outgoing = new Map();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) || [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }
  for (let index = 0; index < queue.length; index++) {
    const from = queue[index];
    for (const target of outgoing.get(from) || []) {
      if (!depth.has(target)) {
        depth.set(target, (depth.get(from) || 0) + 1);
        queue.push(target);
      }
    }
  }

  const packagesAtDepth = new Map();
  for (const node of nodes.filter(item => item.kind === "package")) {
    const level = depth.get(node.id) || 1;
    const list = packagesAtDepth.get(level) || [];
    list.push(node);
    packagesAtDepth.set(level, list);
  }
  for (const list of packagesAtDepth.values()) list.sort((a, b) => a.label.localeCompare(b.label));

  const nodeWidth = 220;
  const nodeHeight = 78;
  const columnGap = 286;
  const rowGap = 112;
  const maxDepth = Math.max(0, ...packagesAtDepth.keys());
  const maxRows = Math.max(1, ...Array.from(packagesAtDepth.values(), list => list.length));
  const width = Math.max(600, 48 + maxDepth * columnGap + nodeWidth + 28);
  const height = Math.max(300, maxRows * rowGap + 90);
  const positions = new Map([[root.id, { x: 24, y: height / 2 - nodeHeight / 2 }]]);
  for (const [level, list] of packagesAtDepth) {
    const start = height / 2 - (list.length * rowGap) / 2;
    list.forEach((node, index) => positions.set(node.id, { x: 24 + level * columnGap, y: start + index * rowGap }));
  }

  const packageMap = new Map(nodes.filter(node => node.kind === "package").map(node => [node.packageId, node]));
  const edgeMarkup = edges.map(edge => {
    const from = positions.get(edge.source);
    const to = positions.get(edge.target);
    if (!from || !to) return "";
    const forward = to.x >= from.x;
    const sourceX = from.x + (forward ? nodeWidth : 0);
    const targetX = to.x + (forward ? 0 : nodeWidth);
    const sourceY = from.y + nodeHeight / 2;
    const targetY = to.y + nodeHeight / 2;
    const curve = Math.max(35, Math.abs(targetX - sourceX) * 0.45);
    const status = edge.versionIntelligence?.behindComparison ? " behind" : "";
    const review = edge.reviewStatus === "review" ? " review" : "";
    const target = packageMap.get(edge.targetPackageId);
    const vulnerable = target?.vulnerabilities?.some(item => item.matchStatus === "affected" && item.status !== "Resolved" && item.status !== "Accepted") ? " vulnerable" : "";
    const relationship = edge.sourcePackageId ? "transitive" : "direct";
    const sourceName = edge.sourcePackageId ? packageMap.get(edge.sourcePackageId)?.package?.name : graphData.project?.name;
    const targetName = target?.package?.name;
    const tooltip = (relationship === "direct" ? "Direct project dependency" : "Package dependency") + ": " +
      (sourceName || "source") + " → " + (targetName || "target") + " · " + (edge.versionConstraint || "No declared range");
    return '<path class="graph-edge ' + relationship + status + review + vulnerable + '" data-source-package="' +
      esc(edge.sourcePackageId || "") + '" data-target-package="' + esc(edge.targetPackageId || "") + '" d="M ' +
      sourceX + " " + sourceY + " C " + (sourceX + (forward ? curve : -curve)) + " " + sourceY + ", " +
      (targetX - (forward ? curve : -curve)) + " " + targetY + ", " + targetX + " " + targetY +
      '"><title>' + esc(tooltip) + "</title></path>";
  }).join("");

  const selected = graphSelectedPackageId;
  const nodeMarkup = nodes.map(node => {
    const position = positions.get(node.id);
    if (!position) return "";
    const packageRecord = node.package || {};
    const intelligence = node.versionIntelligence || {};
    const behind = intelligence.state === "behind-comparison";
    const vulnerable = (node.vulnerabilities || []).some(item => item.matchStatus === "affected" && item.status !== "Resolved" && item.status !== "Accepted");
    const className = node.kind === "project" ? "project" :
      (behind ? "behind" : "") + (vulnerable ? " vulnerable" : "") + (selected === node.packageId ? " selected" : "");
    const rawLabel = String(node.label || "");
    const firstLine = rawLabel.length > 31 ? rawLabel.slice(0, 30) + "…" : rawLabel;
    const secondLine = rawLabel.length > 31 ? rawLabel.slice(30, 58) + (rawLabel.length > 58 ? "…" : "") : "";
    const meta = node.kind === "project" ? "Project root · " + (graphData.project?.ecosystem || "") :
      behind ? packageRecord.version + " → " + intelligence.comparisonVersion :
      intelligence.state === "at-or-above-comparison" ? "At or above " + intelligence.comparisonVersion :
      "No comparison version";
    const interactive = node.kind === "package"
      ? 'role="button" tabindex="0" data-graph-package="' + esc(node.packageId) + '" aria-label="Select ' + esc(packageRecord.name + " " + packageRecord.version) + '"'
      : 'role="img"';
    const openFindings = (node.vulnerabilities || []).filter(item => item.status !== "Resolved" && item.status !== "Accepted");
    const title = node.kind === "project" ? node.label : [
      packageRecord.name + "@" + packageRecord.version + " · " + packageRecord.ecosystem,
      comparisonLabel({ versionIntelligence: intelligence }) + (intelligence.comparisonVersion ? " (" + intelligence.comparisonVersion + ")" : ""),
      ...openFindings.map(item => item.identifier + " · " + item.severity + " · " +
        (item.verificationStatus === "sample" ? "sample data" : item.verificationStatus === "verified" ? "user marked verified" : "unverified note"))
    ].join(" · ");
    const labelMarkup = '<text class="graph-label" x="' + (position.x + 13) + '" y="' + (position.y + 24) + '">' +
      esc(firstLine) + (secondLine ? '<tspan x="' + (position.x + 13) + '" dy="15">' + esc(secondLine) + "</tspan>" : "") + "</text>";
    const metaY = position.y + (secondLine ? 63 : 53);
    return '<g class="graph-node ' + className + '" ' + interactive + '><title>' + esc(title) + '</title><rect x="' +
      position.x + '" y="' + position.y + '" width="' + nodeWidth + '" height="' + nodeHeight + '" rx="11"/>' +
      labelMarkup + '<text class="graph-meta" x="' + (position.x + 13) + '" y="' + metaY + '">' + esc(meta) + "</text></g>";
  }).join("");

  const previousProjectId = graphSize?.projectId;
  const shouldFitGraph = !graphSize || previousProjectId !== graphProjectId;
  if (previousProjectId && previousProjectId !== graphProjectId) graphScale = 1;
  graphSize = { width, height, projectId: graphProjectId };
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Dependency graph for " + (graphData.project?.name || "selected project") + ", " + nodes.filter(node => node.kind === "package").length + " packages");
  svg.innerHTML = '<defs><marker id="graphArrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto"><path d="M0,0 L9,4.5 L0,9 z" fill="var(--cyan)"/></marker></defs>' +
    edgeMarkup + nodeMarkup;
  applyGraphSize();
  if (shouldFitGraph && $("#view-dependencies")?.classList.contains("active")) fitGraphView();
  highlightGraphPackage(hoverPackageId);

  const selectedNode = nodes.find(node => node.packageId === selected);
  const directDependencies = selected ? edges.filter(edge => edge.sourcePackageId === selected) : [];
  const directDependents = selected ? edges.filter(edge => edge.targetPackageId === selected && edge.sourcePackageId) : [];
  const membership = selected ? edges.filter(edge => edge.source === root.id && edge.targetPackageId === selected) : [];
  const renderList = (items, empty) => items.length
    ? "<ul>" + items.map(item => '<li class="graph-detail-item">' + esc(item) + "</li>").join("") + "</ul>"
    : "<p>" + esc(empty) + "</p>";

  if (!selectedNode && nodes.filter(node => node.kind === "package").length === 0) {
    details.innerHTML = '<div class="graph-detail-group graph-empty"><h3>No dependencies recorded</h3><p>This project is connected to MongoDB, but it has no dependency links yet. Add a relationship to create the first edge in this graph.</p></div>';
    return;
  }

  if (!selectedNode) {
    details.innerHTML = '<div class="graph-detail-group"><h3>Project graph</h3><p>' +
      nodes.filter(node => node.kind === "package").length + " package nodes · " + edges.length +
      ' stored links. Select a package node or use the package selector.</p></div><div class="graph-detail-group"><h3>Reading the graph</h3><p>Arrows point from project or source package to the package it depends on. Solid electric-blue edges are direct project links; dashed cyan edges are package-to-package links. Amber marks a stored comparison gap; coral marks an open note whose stored affected range includes the installed version.</p></div>';
    return;
  }

  const packageRecord = selectedNode.package || {};
  const intelligence = selectedNode.versionIntelligence || {};
  const findings = selectedNode.vulnerabilities || [];
  const activeFindings = findings.filter(item => item.status !== "Resolved" && item.status !== "Accepted");
  const dependencyNames = directDependencies.map(edge => {
    const target = packageMap.get(edge.targetPackageId)?.package || {};
    return target.name + "@" + target.version + (edge.versionConstraint ? " · " + edge.versionConstraint : "");
  });
  const dependentNames = directDependents.map(edge => {
    const source = packageMap.get(edge.sourcePackageId)?.package || {};
    return source.name + "@" + source.version;
  });
  const declaredRanges = membership.map(edge => edge.versionConstraint || "No declared range");
  const findingNames = activeFindings.map(item => item.identifier + " · " + item.severity + " · " +
    item.matchStatus + " · " + (item.verificationStatus === "sample" ? "sample data" :
      item.verificationStatus === "verified" ? "user marked verified" : "unverified note"));
  details.innerHTML = '<div class="graph-detail-group"><h3>' + esc(packageRecord.name) + "@" +
    esc(packageRecord.version) + " · " + esc(packageRecord.ecosystem) + "</h3><p>" +
    esc(comparisonLabel({ versionIntelligence: intelligence })) +
    (intelligence.comparisonVersion ? " (" + esc(intelligence.comparisonVersion) + ")" : "") +
    '</p><p>Declared project range: ' + esc(declaredRanges.join(", ") || "No direct project link") +
    '</p></div><div class="graph-detail-group"><h3>Direct dependencies · ' + directDependencies.length + "</h3>" +
    renderList(dependencyNames, "No package-to-package dependencies are stored for this package.") +
    '</div><div class="graph-detail-group"><h3>Direct dependents · ' + directDependents.length + "</h3>" +
    renderList(dependentNames, "No package in this project directly depends on the selected package.") +
    '</div><div class="graph-detail-group"><h3>Matched vulnerability notes · ' + activeFindings.length + "</h3>" +
    renderList(findingNames, "No open stored notes match this package identity.") + "</div>";
}
