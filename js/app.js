import { api } from "./api.js";
import { exportPackages, exportProjects, exportVulnerabilities } from "./csv.js";
import { renderDashboard } from "./features/dashboard.js";
import { renderDependencies } from "./features/dependencies.js";
import { adjustGraphZoom, fitGraphView, highlightGraphPackage, loadGraph, resetGraphView, selectGraphPackage, selectGraphProject, syncGraphControls } from "./features/dependency-graph.js";
import { renderPackages } from "./features/packages.js";
import { renderProjects } from "./features/projects.js";
import { renderHealthAnalytics } from "./features/reports.js";
import { renderVulnerabilities } from "./features/vulnerabilities.js";
import { initForms, openDialog, removeRecord } from "./forms.js";
import { $, $$, esc, toast } from "./helpers.js";
import {
  apiConnected,
  months,
  setApiConnected,
  setGraphData,
  setRecords,
  views
} from "./state.js";

let initialized = false;
let navMenuOpen = false;

function setTheme(theme) {
  const selected = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = selected;
  try { localStorage.setItem("depgraph-theme", selected); } catch {}
  const button = $("#themeToggle");
  const label = selected === "dark" ? "Switch to light theme" : "Switch to dark theme";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", String(selected === "dark"));
  button.title = label;
  button.querySelector("use").setAttribute("href", selected === "dark" ? "#i-sun" : "#i-moon");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", selected === "dark" ? "#050711" : "#F4F7FC");
}

function mode(connected, error = "") {
  setApiConnected(connected);
  const badge = $("#connectionBadge");
  const connecting = error === "Connecting… ";
  const mongoUnavailable = /MongoDB/i.test(error);
  badge.textContent = connected ? "MongoDB connected" : connecting ? "Connecting" : mongoUnavailable ? "MongoDB unavailable" : "API unavailable";
  badge.classList.toggle("connected", connected);

  for (const id of ["overviewDataBanner", "projectsDataBanner", "dependenciesDataBanner", "vulnerabilitiesDataBanner", "reportsDataBanner"]) {
    const element = document.getElementById(id);
    if (!element) continue;
    element.classList.toggle("api-unavailable", !connected && error !== "Connecting… ");
    const message = connected
      ? id === "vulnerabilitiesDataBanner"
        ? "<strong>Recorded notes.</strong> Matches use stored identities and ranges; DepGraph does not run live scans or verify advisories."
        : id === "dependenciesDataBanner"
          ? "Version comparisons use only versions recorded in this dataset. They are not registry lookups."
          : "Records are loaded from MongoDB and saved through the DepGraph API."
      : connecting
        ? "Connecting to the DepGraph API…"
        : `<strong>${mongoUnavailable ? "MongoDB data is unavailable." : "DepGraph API is unavailable."}</strong> ` + esc(error || "Start the DepGraph server and retry.") + ' <button class="banner-retry" data-action="retry">Retry</button>';
    element.lastElementChild.innerHTML = message;
  }

  updateControls();
}

function updateControls() {
  $$("[data-open]").forEach(element => { element.disabled = !apiConnected; });
  $$('[data-action^="export-"]').forEach(element => { element.disabled = !apiConnected; });
  $$("[data-record-action]").forEach(element => { element.disabled = !apiConnected; });
}

function render() {
  renderDashboard();
  renderProjects();
  renderPackages();
  renderDependencies();
  renderVulnerabilities();
  renderHealthAnalytics();
  syncGraphControls();
  updateControls();
}

async function refresh() {
  mode(false, "Connecting… ");
  try {
    const health = await api("/api/health");
    if (!health.ok || health.database !== "connected") {
      throw new Error("MongoDB is not connected. Check the server database configuration and retry.");
    }

    const [projects, packages, dependencies, vulnerabilities, dashboardData] = await Promise.all([
      api("/api/projects?limit=500"),
      api("/api/packages?limit=500"),
      api("/api/dependencies?limit=500"),
      api("/api/vulnerabilities?limit=500"),
      api("/api/dashboard")
    ]);
    setRecords({ projects, packages, dependencies, vulnerabilities, dashboardData });
    mode(true);
    if (new URLSearchParams(window.location.search).has("projectId")) {
      setView("dependencies", "graph", "dependencyGraphSection");
    }
    render();
  } catch (error) {
    setRecords({ projects: [], packages: [], dependencies: [], vulnerabilities: [], dashboardData: null });
    setGraphData(null);
    mode(false, error.message);
    render();
  }
}

const navLabels = {
  overview: "Dashboard",
  projects: "Projects",
  packages: "Packages",
  dependencies: "Dependencies",
  graph: "Dependency Graph",
  vulnerabilities: "Vulnerabilities",
  reports: "Reports"
};

function setNavMenu(open) {
  navMenuOpen = Boolean(open);
  const header = $("#siteHeader");
  const button = $("#navMenuToggle");
  header.classList.toggle("menu-open", navMenuOpen);
  button.setAttribute("aria-expanded", String(navMenuOpen));
  const label = navMenuOpen ? "Close navigation menu" : "Open navigation menu";
  button.setAttribute("aria-label", label);
  button.title = label;
}

function initNavbar() {
  const header = $("#siteHeader");
  const menuToggle = $("#navMenuToggle");
  menuToggle.addEventListener("click", () => setNavMenu(!navMenuOpen));
  header.addEventListener("focusout", () => {
    requestAnimationFrame(() => {
      if (navMenuOpen && !header.contains(document.activeElement)) setNavMenu(false);
    });
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 1380 && navMenuOpen) setNavMenu(false);
  });
}

function setView(name, navId = "", targetSection = "") {
  if (!views[name]) return;
  const activeNav = navId || (name === "dependencies" ? "packages" : name);
  $$(".view").forEach(view => view.classList.toggle("active", view.id === "view-" + name));
  $$(".nav-link[data-nav-id]").forEach(button => {
    const active = button.dataset.navId === activeNav;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  $("#breadcrumbCurrent").textContent = navLabels[activeNav] || views[name];
  document.title = "DepGraph — " + (navLabels[activeNav] || views[name]);
  const returnFocusToMenu = navMenuOpen && window.innerWidth <= 1380;
  setNavMenu(false);
  if (returnFocusToMenu) $("#navMenuToggle").focus();
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  if (name === "dependencies") syncGraphControls();
  if (targetSection) {
    requestAnimationFrame(() => {
      const target = document.getElementById(targetSection);
      if (target) target.scrollIntoView({ behavior, block: "start" });
      if (targetSection === "dependencyGraphSection") fitGraphView();
    });
  } else {
    window.scrollTo({ top: 0, behavior });
  }
}

function openProjectGraph(projectId) {
  const graphLoad = selectGraphProject(projectId);
  if (!graphLoad) {
    toast("This project is no longer available. Refresh the project list and try again.");
    return;
  }
  setView("dependencies", "graph", "dependencyGraphSection");
  void graphLoad.then(fitGraphView);
}

function initGraphViewport() {
  const viewport = $("#graphViewport");
  let drag = null;
  viewport.addEventListener("pointerdown", event => {
    if (event.pointerType !== "mouse" || event.button !== 0 || event.target.closest?.(".graph-node")) return;
    drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
    viewport.classList.add("panning");
    viewport.setPointerCapture(event.pointerId);
  });
  viewport.addEventListener("pointermove", event => {
    if (!drag) return;
    viewport.scrollLeft = drag.left - (event.clientX - drag.x);
    viewport.scrollTop = drag.top - (event.clientY - drag.y);
  });
  const endDrag = () => {
    drag = null;
    viewport.classList.remove("panning");
  };
  viewport.addEventListener("pointerup", endDrag);
  viewport.addEventListener("pointercancel", endDrag);
  viewport.addEventListener("lostpointercapture", endDrag);

  const svg = $("#dependencyGraph");
  svg.addEventListener("pointerover", event => {
    const node = event.target.closest?.("[data-graph-package]");
    if (node) highlightGraphPackage(node.dataset.graphPackage);
  });
  svg.addEventListener("pointerout", event => {
    const node = event.target.closest?.("[data-graph-package]");
    if (!node) return;
    const next = event.relatedTarget?.closest?.("[data-graph-package]");
    if (next !== node) highlightGraphPackage("");
  });
}

function init() {
  if (initialized) return;
  initialized = true;

  setTheme(document.documentElement.dataset.theme);
  $("#themeToggle").addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  initNavbar();
  initGraphViewport();

  const date = new Date();
  $("#todayLabel").textContent = months[date.getMonth()] + " " + date.getDate() + ", " + date.getFullYear();

  $("#packageSearch").addEventListener("input", renderPackages);
  $("#ecosystemFilter").addEventListener("change", renderPackages);
  $("#statusFilter").addEventListener("change", renderPackages);
  $("#graphProject").addEventListener("change", event => {
    const graphLoad = selectGraphProject(event.target.value);
    if (graphLoad) void graphLoad.then(fitGraphView);
  });
  $("#graphPackage").addEventListener("change", event => void loadGraph($("#graphProject").value, event.target.value));

  $$('[data-action="export-packages"]').forEach(button => button.addEventListener("click", exportPackages));
  $$('[data-action="export-vulnerabilities"]').forEach(button => button.addEventListener("click", exportVulnerabilities));
  $$('[data-action="export-projects"]').forEach(button => button.addEventListener("click", exportProjects));

  document.addEventListener("click", event => {
    const navButton = event.target.closest(".nav-link[data-nav-id]");
    if (navButton) {
      setView(navButton.dataset.view, navButton.dataset.navId, navButton.dataset.targetSection || "");
      return;
    }
    if (navMenuOpen && !event.target.closest("#siteHeader")) setNavMenu(false);
    const projectCard = event.target.closest(".project-tile[data-project-graph-id]");
    if (projectCard && !event.target.closest("[data-record-action], [data-edit], [data-delete], button")) {
      event.preventDefault();
      openProjectGraph(projectCard.dataset.projectGraphId);
      return;
    }
    const graphNode = event.target.closest("[data-graph-package]");
    if (graphNode) {
      selectGraphPackage(graphNode.dataset.graphPackage);
      return;
    }
    const zoom = event.target.closest("[data-graph-zoom]");
    if (zoom) {
      adjustGraphZoom(zoom.dataset.graphZoom === "in" ? 1 : -1);
      return;
    }
    if (event.target.closest("[data-graph-fit]")) {
      fitGraphView();
      return;
    }
    if (event.target.closest("[data-graph-reset]")) {
      resetGraphView();
      return;
    }
    if (event.target.closest("[data-graph-clear]")) {
      selectGraphPackage("");
      return;
    }
    const graphRetry = event.target.closest("[data-retry-graph]");
    if (graphRetry) {
      void loadGraph(graphRetry.dataset.projectId, graphRetry.dataset.packageId || "");
      return;
    }
    const retry = event.target.closest('[data-action="retry"]');
    if (retry) {
      void refresh();
      return;
    }
    const open = event.target.closest("[data-open]");
    if (open) {
      openDialog(open.dataset.open);
      return;
    }
    const edit = event.target.closest("[data-edit]");
    if (edit) {
      openDialog(edit.dataset.edit, edit.dataset.id);
      return;
    }
    const remove = event.target.closest("[data-delete]");
    if (remove) {
      void removeRecord(remove.dataset.delete, remove.dataset.id, refresh);
      return;
    }
    const link = event.target.closest("[data-view-link]");
    if (link) setView(link.dataset.viewLink);
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && navMenuOpen) {
      setNavMenu(false);
      $("#navMenuToggle").focus();
    }
    const graphNode = event.target.closest("[data-graph-package]");
    if (graphNode && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      selectGraphPackage(graphNode.dataset.graphPackage);
    }
  });

  initForms(refresh);
  $("#notificationButton").addEventListener("click", () => toast("Notifications are not connected in this prototype."));
  $("#settingsButton").addEventListener("click", () => toast("Workspace settings are not part of this prototype."));

  mode(false, "Connecting… ");
  render();
  void refresh();
}

init();
