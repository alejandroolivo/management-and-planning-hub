const WEEK_DATE_FORMATTER = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "short" });

let detailState = null;
let itemType = "";
let itemId = "";
let itemLabel = "";
let detailConfig = null;
let weeks = [];
let startWeekDate = null;
let modalContext = null;

const $ = (selector) => document.querySelector(selector);

document.addEventListener("DOMContentLoaded", () => {
  itemType = document.body.dataset.itemType;
  itemId = document.body.dataset.itemId;
  itemLabel = document.body.dataset.itemLabel;
  bindDetailEvents();
  loadDetailConfig();
});

function bindDetailEvents() {
  $("#previousPeriod").addEventListener("click", () => movePeriod(-1));
  $("#nextPeriod").addEventListener("click", () => movePeriod(1));
  $("#currentWeek").addEventListener("click", goToCurrentWeek);
  $("#detailVisibleMonths").addEventListener("change", async (event) => {
    await saveSettings(Number(event.target.value), dateToWeekId(startWeekDate));
    await loadDetailConfig();
  });
  $("#exportPdfButton").addEventListener("click", exportDetailPdf);
  $("#exportCsvButton").addEventListener("click", exportDetailCsv);
  $("#addLocalResourceButton").addEventListener("click", () => openResourceModal());
  $("#addEpicButton").addEventListener("click", () => openEpicModal());
  $("#addTaskButton").addEventListener("click", () => openTaskModal());
  $("#closeDetailModal").addEventListener("click", closeDetailModal);
  $("#detailModalBackdrop").addEventListener("click", (event) => {
    if (event.target.id === "detailModalBackdrop") closeDetailModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeDetailModal();
  });
}

async function loadDetailConfig() {
  try {
    detailState = await apiRequest(`/api/details/${itemType}/${encodeURIComponent(itemId)}`);
    detailConfig = detailState.detail;
    startWeekDate = detailConfig.settings.start_week
      ? weekIdToMonday(detailConfig.settings.start_week)
      : startOfCurrentWeek(new Date());
    weeks = calculateWeeks(startWeekDate, detailConfig.settings.visible_months);
    renderDetailDashboard();
  } catch (error) {
    showToast(error.message || "No se pudo cargar el detalle");
  }
}

async function apiRequest(url, options = {}) {
  const fetchOptions = {
    method: options.method || "GET",
    headers: { "Content-Type": "application/json" },
  };
  if (options.body) {
    fetchOptions.body = JSON.stringify(options.body);
  }

  const response = await fetch(url, fetchOptions);
  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }
  if (!response.ok) {
    throw new Error(payload.error || "La operación no se pudo completar");
  }
  return payload;
}

function renderDetailDashboard() {
  $("#detailVisibleMonths").value = String(detailConfig.settings.visible_months);
  $("#weekRange").textContent = `${weeks[0].label} - ${weeks[weeks.length - 1].label}`;
  renderProjectProgress();
  renderDetailPlanningTable();
  renderLocalResourcesPanel();
}

function renderProjectProgress() {
  const host = $("#projectProgress");
  const progress = calculateProgress(detailConfig.tasks);
  host.innerHTML = `
    <div class="progress-summary-main">
      <div>
        <span class="progress-label">Progreso total</span>
        <strong>${progress.done}/${progress.total} tareas completadas</strong>
      </div>
      ${renderProgressBar(progress)}
      <span class="progress-percent">${progress.percent}%</span>
    </div>
  `;
}

function renderDetailPlanningTable() {
  const host = $("#detailPlanning");
  const epics = sorted(detailConfig.epics);

  if (!epics.length) {
    host.innerHTML = `<div class="empty-state">Sin epics todavía. Añade un epic para empezar a planificar tareas.</div>`;
    return;
  }

  const header = weeks.map((week) => `<th>${escapeHtml(week.label)}</th>`).join("");
  const rows = epics.map(renderEpicGroup).join("");
  host.innerHTML = `
    <table class="detail-table">
      <thead>
        <tr>
          <th>Epic / tarea</th>
          ${header}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderEpicGroup(epic, index, allEpics) {
  const tasks = sorted(detailConfig.tasks.filter((task) => task.epic_id === epic.id));
  const progress = calculateProgress(tasks);
  const taskRows = epic.collapsed ? "" : tasks.map((task, taskIndex) => renderTaskRow(task, taskIndex, tasks)).join("");
  const emptyTaskRow =
    !epic.collapsed && !tasks.length
      ? `<tr class="task-empty-row"><td colspan="${weeks.length + 1}">Sin tareas todavía</td></tr>`
      : "";

  return `
    <tr class="epic-row" style="--epic-color:${escapeAttribute(epic.color)}">
      <td colspan="${weeks.length + 1}">
        <div class="epic-row-content">
          <button class="icon-button compact-icon" type="button" onclick="toggleEpic('${epic.id}')">${epic.collapsed ? "+" : "-"}</button>
          <span class="epic-title">${escapeHtml(epic.title)}</span>
          <span class="epic-description">${escapeHtml(epic.description || "")}</span>
          <span class="epic-progress">
            ${renderProgressBar(progress)}
            <span>${progress.percent}%</span>
          </span>
          <span class="epic-actions">
            <button class="row-icon-button" type="button" title="Añadir tarea" aria-label="Añadir tarea" onclick="openTaskModal(null, '${epic.id}')">+</button>
            <button class="row-icon-button" type="button" title="Subir" aria-label="Subir" ${index === 0 ? "disabled" : ""} onclick="moveEpic('${epic.id}', -1)">&#8593;</button>
            <button class="row-icon-button" type="button" title="Bajar" aria-label="Bajar" ${index === allEpics.length - 1 ? "disabled" : ""} onclick="moveEpic('${epic.id}', 1)">&#8595;</button>
            <button class="row-icon-button" type="button" title="Editar" aria-label="Editar" onclick="openEpicModal('${epic.id}')">&#9881;</button>
          </span>
        </div>
      </td>
    </tr>
    ${emptyTaskRow}
    ${taskRows}
  `;
}

function renderTaskRow(task, index, siblingTasks) {
  const cells = weeks.map((week) => renderTaskWeekCell(task, week)).join("");
  const done = isTaskDone(task);
  return `
    <tr class="task-row ${done ? "task-done" : ""}">
      <td class="task-title-cell">
        <div class="task-title-line">
          <label class="task-done-checkbox" title="Marcar tarea como completada">
            <input type="checkbox" ${done ? "checked" : ""} onchange="toggleTaskDone('${task.id}')">
            <span></span>
          </label>
          <div class="task-copy">
            <strong>${escapeHtml(task.title)}</strong>
            <div class="task-description">${escapeHtml(task.description || task.status || "")}</div>
          </div>
          <span class="task-actions">
            <button class="row-icon-button" type="button" title="Subir" aria-label="Subir" ${index === 0 ? "disabled" : ""} onclick="moveTask('${task.id}', -1)">&#8593;</button>
            <button class="row-icon-button" type="button" title="Bajar" aria-label="Bajar" ${index === siblingTasks.length - 1 ? "disabled" : ""} onclick="moveTask('${task.id}', 1)">&#8595;</button>
            <button class="row-icon-button" type="button" title="Editar" aria-label="Editar" onclick="openTaskModal('${task.id}')">&#9881;</button>
          </span>
        </div>
      </td>
      ${cells}
    </tr>
  `;
}

function renderTaskWeekCell(task, week) {
  const assignments = getAssignmentsForCell(task.id, week.id);
  const content = assignments.length
    ? `<div class="detail-assignment-stack">${assignments.map(renderDetailAssignmentChip).join("")}</div>`
    : `<span class="empty-cell" aria-hidden="true">+</span>`;

  return `
    <td class="detail-week-cell">
      <button class="detail-week-button" type="button" onclick="openAssignmentModal('${task.id}', '${week.id}')">
        ${content}
      </button>
    </td>
  `;
}

function renderDetailAssignmentChip(assignment) {
  const resource = findById("resources", assignment.resource_id);
  return `
    <span class="detail-resource-chip" style="--resource-color:${escapeAttribute(resource?.color || "#98a2b3")}">
      ${escapeHtml(resource?.name || "Recurso eliminado")}
    </span>
  `;
}

function exportDetailPdf() {
  const exportWeeks = calculateExportWeeks();
  const progress = calculateProgress(detailConfig.tasks);
  const printable = window.open("", "_blank");

  if (!printable) {
    showToast("El navegador ha bloqueado la ventana de impresión");
    return;
  }

  printable.document.write(buildPrintableDocument(exportWeeks, progress));
  printable.document.close();
  printable.focus();
  printable.addEventListener("load", () => printable.print());
}

function exportDetailCsv() {
  const exportWeeks = calculateExportWeeks();
  const rows = [
    [
      "Tipo",
      "Elemento",
      "Epic",
      "Epic descripción",
      "Tarea",
      "Tarea descripción",
      "Estado",
      "Semana",
      "Etiqueta semana",
      "Recursos asignados",
      "Notas",
    ],
  ];

  sorted(detailConfig.epics).forEach((epic) => {
    const tasks = sorted(detailConfig.tasks.filter((task) => task.epic_id === epic.id));
    if (!tasks.length) {
      rows.push([
        itemType,
        detailState.item.name,
        epic.title,
        epic.description || "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
      return;
    }

    tasks.forEach((task) => {
      exportWeeks.forEach((week) => {
        const assignments = getAssignmentsForCell(task.id, week.id);
        rows.push([
          itemType,
          detailState.item.name,
          epic.title,
          epic.description || "",
          task.title,
          task.description || "",
          isTaskDone(task) ? "done" : task.status || "active",
          week.id,
          week.label,
          assignments.map((assignment) => findById("resources", assignment.resource_id)?.name || "Recurso eliminado").join(" | "),
          assignments.map((assignment) => assignment.notes || "").filter(Boolean).join(" | "),
        ]);
      });
    });
  });

  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeFileName(detailState.item.name)}_${dateToWeekId(startWeekDate)}_planning.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("CSV exportado");
}

function buildPrintableDocument(exportWeeks, progress) {
  const rows = sorted(detailConfig.epics).map((epic) => buildPrintableEpicRows(epic, exportWeeks)).join("");
  const weekHeaders = exportWeeks.map((week) => `<th>${escapeHtml(week.label)}<br><small>${escapeHtml(week.id)}</small></th>`).join("");

  return `
    <!doctype html>
    <html lang="es">
      <head>
        <meta charset="utf-8">
        <title>Planificación · ${escapeHtml(detailState.item.name)}</title>
        <style>
          @page { size: A4 landscape; margin: 10mm; }
          * { box-sizing: border-box; }
          body { color: #172033; font-family: Arial, sans-serif; font-size: 10px; }
          header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
          .brand { display: flex; align-items: center; gap: 10px; }
          .brand img { width: 72px; height: auto; }
          h1 { margin: 0; font-size: 18px; }
          p { margin: 3px 0 0; color: #475467; }
          .meta { text-align: right; font-size: 10px; color: #475467; }
          .progress { margin: 8px 0 12px; font-weight: 700; }
          table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          th, td { border: 1px solid #d9e0ea; padding: 4px; vertical-align: top; }
          th { background: #f3f6fa; text-align: left; font-size: 8px; }
          th:first-child, td:first-child { width: 220px; }
          .epic td { background: #eef6ff; border-left: 4px solid var(--epic-color); font-weight: 700; }
          .task-title { font-weight: 700; }
          .task-done .task-title { text-decoration: line-through; color: #667085; }
          .task-description { margin-top: 2px; color: #667085; font-size: 9px; }
          .status { display: inline-block; margin-top: 3px; border-radius: 999px; background: #eef2f7; padding: 1px 5px; font-size: 8px; font-weight: 700; }
          .resource { display: block; margin-bottom: 2px; border-left: 3px solid var(--resource-color); background: #f8fafc; padding: 2px 3px; font-weight: 700; }
          .notes { color: #667085; font-size: 8px; }
        </style>
      </head>
      <body>
        <header>
          <div class="brand">
            <img src="/assets/logo.png" alt="GFT Technologies">
            <div>
              <h1>${escapeHtml(detailState.item.name)}</h1>
              <p>Planificación detalle · ${escapeHtml(exportWeeks[0]?.label || "")} - ${escapeHtml(exportWeeks.at(-1)?.label || "")}</p>
            </div>
          </div>
          <div class="meta">
            <strong>Planning Hub</strong><br>
            ${escapeHtml(new Date().toLocaleDateString("es-ES"))}
          </div>
        </header>
        <div class="progress">Progreso total: ${progress.done}/${progress.total} tareas completadas (${progress.percent}%)</div>
        <table>
          <thead>
            <tr>
              <th>Epic / tarea</th>
              ${weekHeaders}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </body>
    </html>
  `;
}

function buildPrintableEpicRows(epic, exportWeeks) {
  const tasks = sorted(detailConfig.tasks.filter((task) => task.epic_id === epic.id));
  const progress = calculateProgress(tasks);
  const taskRows = tasks.map((task) => buildPrintableTaskRow(task, exportWeeks)).join("");
  return `
    <tr class="epic" style="--epic-color:${escapeAttribute(epic.color)}">
      <td colspan="${exportWeeks.length + 1}">
        ${escapeHtml(epic.title)} · ${progress.percent}%
        ${epic.description ? `<span class="task-description">${escapeHtml(epic.description)}</span>` : ""}
      </td>
    </tr>
    ${taskRows}
  `;
}

function buildPrintableTaskRow(task, exportWeeks) {
  const cells = exportWeeks.map((week) => {
    const assignments = getAssignmentsForCell(task.id, week.id);
    const content = assignments
      .map((assignment) => {
        const resource = findById("resources", assignment.resource_id);
        const notes = assignment.notes ? `<span class="notes">${escapeHtml(assignment.notes)}</span>` : "";
        return `<span class="resource" style="--resource-color:${escapeAttribute(resource?.color || "#98a2b3")}">${escapeHtml(resource?.name || "Recurso eliminado")}${notes}</span>`;
      })
      .join("");
    return `<td>${content}</td>`;
  }).join("");

  return `
    <tr class="${isTaskDone(task) ? "task-done" : ""}">
      <td>
        <div class="task-title">${escapeHtml(task.title)}</div>
        <div class="task-description">${escapeHtml(task.description || "")}</div>
        <span class="status">${escapeHtml(isTaskDone(task) ? "done" : task.status || "active")}</span>
      </td>
      ${cells}
    </tr>
  `;
}

function renderLocalResourcesPanel() {
  const host = $("#localResourcesPanel");
  const resources = sorted(detailConfig.resources);
  if (!resources.length) {
    host.innerHTML = `<div class="empty-state">Sin recursos todavía</div>`;
    return;
  }

  host.innerHTML = resources
    .map((resource, index) => {
      return `
        <div class="manager-row">
          <span class="color-dot" style="--dot-color:${escapeAttribute(resource.color)}"></span>
          <div>
            <div class="manager-title">
              ${escapeHtml(resource.name)}
              ${resource.active ? "" : '<span class="inactive-tag">Inactivo</span>'}
            </div>
            <div class="manager-subtitle">${escapeHtml(resource.role || "Sin descripción")}</div>
          </div>
          <div class="manager-actions">
            <button class="ghost-button" type="button" ${index === 0 ? "disabled" : ""} onclick="moveResource('${resource.id}', -1)">Subir</button>
            <button class="ghost-button" type="button" ${index === resources.length - 1 ? "disabled" : ""} onclick="moveResource('${resource.id}', 1)">Bajar</button>
            <button class="ghost-button" type="button" onclick="openResourceModal('${resource.id}')">Editar</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function openResourceModal(id = null) {
  const resource = id ? findById("resources", id) : null;
  modalContext = { mode: "resource", id };
  $("#detailModalKicker").textContent = itemLabel === "iniciativa" ? "Recursos de la iniciativa" : "Recursos del proyecto";
  $("#detailModalTitle").textContent = resource ? "Editar recurso" : "Añadir recurso";
  $("#detailModalBody").innerHTML = `
    <form class="form-grid" onsubmit="saveResource(event)">
      <div class="field">
        <label for="resourceName">Nombre</label>
        <input id="resourceName" required maxlength="120" value="${escapeAttribute(resource?.name || "")}">
      </div>
      <div class="field">
        <label for="resourceColor">Color</label>
        <input id="resourceColor" type="color" value="${escapeAttribute(resource?.color || "#4f46e5")}">
      </div>
      <div class="field full">
        <label for="resourceRole">Rol / descripción</label>
        <input id="resourceRole" maxlength="180" value="${escapeAttribute(resource?.role || "")}">
      </div>
      <label class="checkbox-field full"><input id="resourceActive" type="checkbox" ${resource?.active === false ? "" : "checked"}> Activo</label>
      <div class="field">
        <label for="resourceOrder">Orden</label>
        <input id="resourceOrder" type="number" min="1" step="1" value="${resource?.order || nextOrder(detailConfig.resources)}">
      </div>
      <div class="modal-actions full">
        ${resource ? `<button class="danger-button" type="button" onclick="deleteResource()">Eliminar</button>` : ""}
        <button class="secondary-button" type="button" onclick="closeDetailModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
  openDetailModal();
}

async function saveResource(event) {
  event.preventDefault();
  const payload = {
    name: $("#resourceName").value.trim(),
    role: $("#resourceRole").value.trim(),
    color: $("#resourceColor").value,
    active: $("#resourceActive").checked,
    order: Number($("#resourceOrder").value),
  };
  const url = modalContext.id
    ? detailApiUrl(`resources/${modalContext.id}`)
    : detailApiUrl("resources");
  const method = modalContext.id ? "PUT" : "POST";
  await saveAndReload(url, method, payload, "Recurso guardado");
}

async function deleteResource() {
  if (!confirm("¿Eliminar este recurso local y sus asignaciones?")) return;
  await deleteAndReload(detailApiUrl(`resources/${modalContext.id}`), "Recurso eliminado");
}

function openEpicModal(id = null) {
  const epic = id ? findById("epics", id) : null;
  modalContext = { mode: "epic", id };
  $("#detailModalKicker").textContent = "Epics";
  $("#detailModalTitle").textContent = epic ? "Editar epic" : "Añadir epic";
  $("#detailModalBody").innerHTML = `
    <form class="form-grid" onsubmit="saveEpic(event)">
      <div class="field">
        <label for="epicTitle">Título</label>
        <input id="epicTitle" required maxlength="180" value="${escapeAttribute(epic?.title || "")}">
      </div>
      <div class="field">
        <label for="epicColor">Color</label>
        <input id="epicColor" type="color" value="${escapeAttribute(epic?.color || "#4f46e5")}">
      </div>
      <div class="field full">
        <label for="epicDescription">Descripción</label>
        <input id="epicDescription" maxlength="300" value="${escapeAttribute(epic?.description || "")}">
      </div>
      <label class="checkbox-field full"><input id="epicCollapsed" type="checkbox" ${epic?.collapsed ? "checked" : ""}> Colapsado</label>
      <div class="field">
        <label for="epicOrder">Orden</label>
        <input id="epicOrder" type="number" min="1" step="1" value="${epic?.order || nextOrder(detailConfig.epics)}">
      </div>
      <div class="modal-actions full">
        ${epic ? `<button class="danger-button" type="button" onclick="deleteEpic()">Eliminar</button>` : ""}
        <button class="secondary-button" type="button" onclick="closeDetailModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
  openDetailModal();
}

async function saveEpic(event) {
  event.preventDefault();
  const payload = {
    title: $("#epicTitle").value.trim(),
    description: $("#epicDescription").value.trim(),
    color: $("#epicColor").value,
    collapsed: $("#epicCollapsed").checked,
    order: Number($("#epicOrder").value),
  };
  const url = modalContext.id ? detailApiUrl(`epics/${modalContext.id}`) : detailApiUrl("epics");
  const method = modalContext.id ? "PUT" : "POST";
  await saveAndReload(url, method, payload, "Epic guardado");
}

async function deleteEpic() {
  if (!confirm("¿Eliminar este epic, sus tareas y asignaciones?")) return;
  await deleteAndReload(detailApiUrl(`epics/${modalContext.id}`), "Epic eliminado");
}

function openTaskModal(id = null, epicId = "") {
  if (!detailConfig.epics.length) {
    showToast("Añade un epic antes de crear tareas");
    return;
  }
  const task = id ? findById("tasks", id) : null;
  modalContext = { mode: "task", id };
  $("#detailModalKicker").textContent = "Tareas";
  $("#detailModalTitle").textContent = task ? "Editar tarea" : "Añadir tarea";
  $("#detailModalBody").innerHTML = `
    <form class="form-grid" onsubmit="saveTask(event)">
      <div class="field">
        <label for="taskTitle">Título</label>
        <input id="taskTitle" required maxlength="180" value="${escapeAttribute(task?.title || "")}">
      </div>
      <div class="field">
        <label for="taskEpic">Epic</label>
        <select id="taskEpic" required>
          ${epicOptions(task?.epic_id || epicId)}
        </select>
      </div>
      <div class="field full">
        <label for="taskDescription">Descripción</label>
        <input id="taskDescription" maxlength="300" value="${escapeAttribute(task?.description || "")}">
      </div>
      <div class="field">
        <label for="taskStatus">Estado</label>
        <input id="taskStatus" maxlength="40" value="${escapeAttribute(task?.status || "active")}">
      </div>
      <div class="field">
        <label for="taskOrder">Orden</label>
        <input id="taskOrder" type="number" min="1" step="1" value="${task?.order || nextTaskOrder(task?.epic_id || epicId)}">
      </div>
      <div class="modal-actions full">
        ${task ? `<button class="danger-button" type="button" onclick="deleteTask()">Eliminar</button>` : ""}
        <button class="secondary-button" type="button" onclick="closeDetailModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
  openDetailModal();
}

async function saveTask(event) {
  event.preventDefault();
  const payload = {
    epic_id: $("#taskEpic").value,
    title: $("#taskTitle").value.trim(),
    description: $("#taskDescription").value.trim(),
    status: $("#taskStatus").value.trim() || "active",
    order: Number($("#taskOrder").value),
  };
  const url = modalContext.id ? detailApiUrl(`tasks/${modalContext.id}`) : detailApiUrl("tasks");
  const method = modalContext.id ? "PUT" : "POST";
  await saveAndReload(url, method, payload, "Tarea guardada");
}

async function deleteTask() {
  if (!confirm("¿Eliminar esta tarea y sus asignaciones?")) return;
  await deleteAndReload(detailApiUrl(`tasks/${modalContext.id}`), "Tarea eliminada");
}

function openAssignmentModal(taskId, weekId) {
  const task = findById("tasks", taskId);
  const week = weeks.find((entry) => entry.id === weekId);
  const assignments = getAssignmentsForCell(taskId, weekId);
  const selectedIds = new Set(assignments.map((assignment) => assignment.resource_id));
  modalContext = { mode: "assignment", taskId, weekId };

  $("#detailModalKicker").textContent = "Asignar recurso";
  $("#detailModalTitle").textContent = `${task.title} · ${week?.label || weekId}`;
  $("#detailModalBody").innerHTML = `
    <form onsubmit="saveAssignments(event)">
      <div class="assignment-resource-list">
        ${resourceCheckboxes(selectedIds)}
      </div>
      <div class="field full">
        <label for="assignmentNotes">Notas</label>
        <textarea id="assignmentNotes" placeholder="Opcional">${escapeHtml(assignments[0]?.notes || "")}</textarea>
      </div>
      <div class="modal-actions full">
        <button class="secondary-button" type="button" onclick="closeDetailModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
  openDetailModal();
}

async function saveAssignments(event) {
  event.preventDefault();
  const selectedResources = [...document.querySelectorAll("[data-assignment-resource]:checked")].map(
    (input) => input.value,
  );
  const existing = getAssignmentsForCell(modalContext.taskId, modalContext.weekId);
  const notes = $("#assignmentNotes").value.trim();

  try {
    for (const assignment of existing) {
      if (!selectedResources.includes(assignment.resource_id)) {
        await apiRequest(detailApiUrl(`assignments/${assignment.id}`), { method: "DELETE" });
      }
    }

    for (const resourceId of selectedResources) {
      const assignment = existing.find((entry) => entry.resource_id === resourceId);
      const payload = {
        task_id: modalContext.taskId,
        resource_id: resourceId,
        week: modalContext.weekId,
        notes,
      };
      if (assignment) {
        await apiRequest(detailApiUrl(`assignments/${assignment.id}`), { method: "PUT", body: payload });
      } else {
        await apiRequest(detailApiUrl("assignments"), { method: "POST", body: payload });
      }
    }

    closeDetailModal();
    await loadDetailConfig();
    showToast("Asignaciones guardadas");
  } catch (error) {
    showToast(error.message);
  }
}

async function toggleEpic(id) {
  const epic = findById("epics", id);
  const payload = { ...epic, collapsed: !epic.collapsed };
  await saveAndReload(detailApiUrl(`epics/${id}`), "PUT", payload, "Epic actualizado", false);
}

async function moveEpic(id, direction) {
  await moveOrderedItem("epics", id, direction);
}

async function moveResource(id, direction) {
  await moveOrderedItem("resources", id, direction);
}

async function moveTask(id, direction) {
  const task = findById("tasks", id);
  const siblings = sorted(detailConfig.tasks.filter((entry) => entry.epic_id === task.epic_id));
  await moveOrderedItem("tasks", id, direction, siblings);
}

async function toggleTaskDone(id) {
  const task = findById("tasks", id);
  const payload = payloadForCollection("tasks", {
    ...task,
    status: isTaskDone(task) ? "active" : "done",
  });
  await saveAndReload(detailApiUrl(`tasks/${id}`), "PUT", payload, "", false);
}

async function moveOrderedItem(collection, id, direction, scopedItems = null) {
  const items = scopedItems || sorted(detailConfig[collection]);
  const index = items.findIndex((item) => item.id === id);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= items.length) return;

  const current = items[index];
  const target = items[targetIndex];
  const currentPayload = payloadForCollection(collection, { ...current, order: target.order });
  const targetPayload = payloadForCollection(collection, { ...target, order: current.order });

  try {
    await apiRequest(detailApiUrl(`${collection}/${current.id}`), { method: "PUT", body: currentPayload });
    await apiRequest(detailApiUrl(`${collection}/${target.id}`), { method: "PUT", body: targetPayload });
    await loadDetailConfig();
  } catch (error) {
    showToast(error.message);
  }
}

function payloadForCollection(collection, item) {
  if (collection === "resources") {
    return {
      name: item.name,
      role: item.role || "",
      color: item.color,
      active: Boolean(item.active),
      order: item.order,
    };
  }
  if (collection === "epics") {
    return {
      title: item.title,
      description: item.description || "",
      color: item.color,
      order: item.order,
      collapsed: Boolean(item.collapsed),
    };
  }
  return {
    epic_id: item.epic_id,
    title: item.title,
    description: item.description || "",
    status: item.status || "active",
    order: item.order,
  };
}

function calculateProgress(tasks) {
  const total = tasks.length;
  const done = tasks.filter(isTaskDone).length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  return { total, done, percent };
}

function renderProgressBar(progress) {
  return `
    <span class="progress-bar" aria-label="${progress.percent}% completado">
      <span style="width:${progress.percent}%"></span>
    </span>
  `;
}

function isTaskDone(task) {
  const status = String(task.status || "").toLowerCase();
  return status === "done" || status === "completed" || status === "complete";
}

async function saveAndReload(url, method, payload, message, close = true) {
  try {
    await apiRequest(url, { method, body: payload });
    if (close) closeDetailModal();
    await loadDetailConfig();
    if (message) showToast(message);
  } catch (error) {
    showToast(error.message);
  }
}

async function deleteAndReload(url, message) {
  try {
    await apiRequest(url, { method: "DELETE" });
    closeDetailModal();
    await loadDetailConfig();
    showToast(message);
  } catch (error) {
    showToast(error.message);
  }
}

async function movePeriod(direction) {
  const offsetDays = weeks.length * 7 * direction;
  const nextStart = addDays(startWeekDate, offsetDays);
  await saveSettings(Number(detailConfig.settings.visible_months), dateToWeekId(nextStart));
  await loadDetailConfig();
}

async function goToCurrentWeek() {
  const currentStart = startOfCurrentWeek(new Date());
  await saveSettings(Number(detailConfig.settings.visible_months), dateToWeekId(currentStart));
  await loadDetailConfig();
}

async function saveSettings(visibleMonths, startWeek) {
  return apiRequest(detailApiUrl("settings"), {
    method: "PUT",
    body: {
      visible_months: visibleMonths,
      start_week: startWeek,
    },
  });
}

function calculateWeeks(startDate, visibleMonths) {
  const endDate = new Date(startDate);
  endDate.setMonth(endDate.getMonth() + Number(visibleMonths));
  const result = [];
  let cursor = new Date(startDate);
  while (cursor < endDate) {
    const weekId = dateToWeekId(cursor);
    result.push({
      id: weekId,
      label: `${weekId.split("-")[1]} · ${formatWeekDate(cursor)}`,
      start: new Date(cursor),
    });
    cursor = addDays(cursor, 7);
  }
  return result.length ? result : [{ id: dateToWeekId(startDate), label: formatWeekDate(startDate), start: startDate }];
}

function calculateExportWeeks() {
  const dates = weeks.map((week) => new Date(week.start));
  detailConfig.assignments.forEach((assignment) => {
    dates.push(weekIdToMonday(assignment.week));
  });

  const minDate = new Date(Math.min(...dates.map((date) => date.getTime())));
  const maxDate = new Date(Math.max(...dates.map((date) => date.getTime())));
  const result = [];
  let cursor = startOfCurrentWeek(minDate);
  while (cursor <= maxDate) {
    const weekId = dateToWeekId(cursor);
    result.push({
      id: weekId,
      label: `${weekId.split("-")[1]} · ${formatWeekDate(cursor)}`,
      start: new Date(cursor),
    });
    cursor = addDays(cursor, 7);
  }
  return result;
}

function dateToWeekId(date) {
  const value = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(value.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((value - yearStart) / 86400000 + 1) / 7);
  return `${value.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function weekIdToMonday(weekId) {
  const [yearPart, weekPart] = weekId.split("-W");
  const year = Number(yearPart);
  const week = Number(weekPart);
  const simple = new Date(year, 0, 1 + (week - 1) * 7);
  const day = simple.getDay() || 7;
  if (day <= 4) {
    simple.setDate(simple.getDate() - day + 1);
  } else {
    simple.setDate(simple.getDate() + 8 - day);
  }
  return startOfCurrentWeek(simple);
}

function startOfCurrentWeek(date) {
  const value = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = value.getDay() || 7;
  value.setDate(value.getDate() - day + 1);
  return value;
}

function addDays(date, days) {
  const value = new Date(date);
  value.setDate(value.getDate() + days);
  return value;
}

function formatWeekDate(date) {
  return capitalize(WEEK_DATE_FORMATTER.format(date).replace(".", ""));
}

function getAssignmentsForCell(taskId, weekId) {
  return detailConfig.assignments.filter((assignment) => assignment.task_id === taskId && assignment.week === weekId);
}

function resourceCheckboxes(selectedIds) {
  const resources = sorted(detailConfig.resources).filter((resource) => resource.active || selectedIds.has(resource.id));
  if (!resources.length) {
    return `<div class="empty-state">Sin recursos todavía</div>`;
  }
  return resources
    .map((resource) => {
      return `
        <label class="resource-checkbox">
          <input data-assignment-resource type="checkbox" value="${resource.id}" ${selectedIds.has(resource.id) ? "checked" : ""}>
          <span class="color-dot" style="--dot-color:${escapeAttribute(resource.color)}"></span>
          <span>${escapeHtml(resource.name)}</span>
        </label>
      `;
    })
    .join("");
}

function epicOptions(selectedId = "") {
  return sorted(detailConfig.epics)
    .map((epic) => `<option value="${epic.id}" ${epic.id === selectedId ? "selected" : ""}>${escapeHtml(epic.title)}</option>`)
    .join("");
}

function nextOrder(items) {
  const orders = items.map((item) => Number(item.order || 0));
  return (orders.length ? Math.max(...orders) : 0) + 1;
}

function nextTaskOrder(epicId) {
  const tasks = detailConfig.tasks.filter((task) => task.epic_id === epicId);
  return nextOrder(tasks);
}

function detailApiUrl(path) {
  return `/api/details/${itemType}/${encodeURIComponent(itemId)}/${path}`;
}

function sorted(items) {
  return [...items].sort((a, b) => {
    const orderDelta = Number(a.order || 9999) - Number(b.order || 9999);
    if (orderDelta) return orderDelta;
    return sortLabel(a).localeCompare(sortLabel(b));
  });
}

function sortLabel(item) {
  return item.name || item.title || "";
}

function findById(collection, id) {
  return detailConfig[collection].find((item) => item.id === id);
}

function openDetailModal() {
  const backdrop = $("#detailModalBackdrop");
  backdrop.classList.remove("hidden");
  backdrop.setAttribute("aria-hidden", "false");
}

function closeDetailModal() {
  const backdrop = $("#detailModalBackdrop");
  backdrop.classList.add("hidden");
  backdrop.setAttribute("aria-hidden", "true");
  modalContext = null;
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.add("hidden"), 2600);
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function safeFileName(value) {
  return String(value || "planning")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80) || "planning";
}

window.openResourceModal = openResourceModal;
window.saveResource = saveResource;
window.deleteResource = deleteResource;
window.openEpicModal = openEpicModal;
window.saveEpic = saveEpic;
window.deleteEpic = deleteEpic;
window.openTaskModal = openTaskModal;
window.saveTask = saveTask;
window.deleteTask = deleteTask;
window.openAssignmentModal = openAssignmentModal;
window.saveAssignments = saveAssignments;
window.toggleEpic = toggleEpic;
window.toggleTaskDone = toggleTaskDone;
window.moveEpic = moveEpic;
window.moveTask = moveTask;
window.moveResource = moveResource;
