import { apiConnected, projects } from "../state.js";
import { $, esc, initials, stats } from "../helpers.js";

export function renderProjects() {
  $("#projectGrid").innerHTML = projects.map(project => {
    const summary = stats(project);
    const projectId = esc(project.id);
    const projectName = esc(project.name);
    return '<article class="project-tile" data-project-graph-id="' + projectId + '">' +
      '<a class="project-card-link" href="?projectId=' + encodeURIComponent(project.id) + '" aria-label="Open dependency graph for ' + projectName + '">' +
      '<div class="project-tile-content"><div class="project-tile-top"><span class="project-icon">' + esc(initials(project.name)) + '</span><div><h3>' + projectName + '</h3><div class="cell-sub">' + esc(project.owner || "Unassigned") + '</div></div></div>' +
      '<p>' + esc(project.description || "No description added yet.") + '</p>' +
      '<div class="tile-meta"><span><strong>' + summary.total + '</strong> links · ' + summary.behind + ' behind comparison</span><span class="health-pill ' + (summary.score === null ? "" : summary.score >= 80 ? "healthy" : "review") + '">' + esc(summary.health) + (summary.score === null ? "" : ' · ' + summary.score + '/100') + '</span></div>' +
      '<div class="cell-sub project-risk-summary">' + summary.affected + ' dependency links match an open affected-version note.</div></div></a>' +
      '<div class="tile-actions"><button type="button" class="small-action" data-record-action data-edit="project" data-id="' + projectId + '">Edit</button><button type="button" class="small-action danger" data-record-action data-delete="project" data-id="' + projectId + '">Delete</button></div></article>';
  }).join("") || '<div class="empty-state">' + (apiConnected ? "No projects yet. Create your first project to get started." : "Project records are hidden until the API reconnects.") + "</div>";
}
