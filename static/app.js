const ALLOWED_PERCENTAGES = [20, 25, 33, 50, 75, 100];
const KANBAN_STATUSES = [
  { id: "todo", label: "To Do" },
  { id: "in_progress", label: "In Progress" },
  { id: "blocked", label: "Blocked" },
  { id: "completed", label: "Completed" },
];
const MONTH_FORMATTER = new Intl.DateTimeFormat("es-ES", { month: "short", year: "numeric" });
const LONG_MONTH_FORMATTER = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric" });

let config = null;
let months = [];
let capacityByResourceMonth = {};
let modalContext = null;

const $ = (selector) => document.querySelector(selector);

document.addEventListener("DOMContentLoaded", () => {
  bindGlobalEvents();
  loadConfig();
});

function bindGlobalEvents() {
  $("#refreshButton").addEventListener("click", loadConfig);
  $("#visibleMonths").addEventListener("change", async (event) => {
    await apiRequest("/api/settings", {
      method: "PUT",
      body: { visible_months: Number(event.target.value) },
    });
    await loadConfig();
  });

  document.querySelectorAll("[data-open-manager]").forEach((button) => {
    button.addEventListener("click", () => openManagerModal(button.dataset.openManager));
  });
  document.querySelectorAll("[data-view-tab]").forEach((button) => {
    button.addEventListener("click", () => switchView(button.dataset.viewTab));
  });
  $("#addKanbanTaskButton").addEventListener("click", () => openKanbanTaskModal());

  $("#closeModal").addEventListener("click", closeModal);
  $("#modalBackdrop").addEventListener("click", (event) => {
    if (event.target.id === "modalBackdrop") closeModal();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeModal();
  });
}

async function loadConfig() {
  try {
    config = await apiRequest("/api/config");
    months = calculateMonths(config.settings.visible_months);
    capacityByResourceMonth = calculateResourceCapacity();
    renderDashboard();
  } catch (error) {
    showToast(error.message || "No se pudo cargar la configuración");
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
  let payload = null;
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

function renderDashboard() {
  $("#visibleMonths").value = String(config.settings.visible_months);
  $("#projectCount").textContent = config.projects.length;
  $("#initiativeCount").textContent = config.initiatives.length;
  $("#resourceCount").textContent = config.resources.filter((resource) => resource.active).length;
  $("#dateRange").textContent = `${months[0].label} - ${months[months.length - 1].label}`;

  renderCapacityWarnings();
  renderPlanningTable("project");
  renderPlanningTable("initiative");
  renderResourcesPanel();
  renderProjectsPanel();
  renderInitiativesPanel();
  renderKanbanBoard();
}

function switchView(view) {
  document.querySelectorAll("[data-view-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.viewTab === view);
  });
  $("#planningView").classList.toggle("active", view === "planning");
  $("#kanbanView").classList.toggle("active", view === "kanban");
}

function calculateMonths(count) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return Array.from({ length: count }, (_, index) => {
    const value = new Date(start.getFullYear(), start.getMonth() + index, 1);
    const id = `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
    return {
      id,
      label: capitalize(MONTH_FORMATTER.format(value).replace(".", "")),
      longLabel: capitalize(LONG_MONTH_FORMATTER.format(value)),
    };
  });
}

function calculateResourceCapacity() {
  const totals = {};
  config.allocations.forEach((allocation) => {
    const key = `${allocation.resource_id}:${allocation.month}`;
    totals[key] = (totals[key] || 0) + Number(allocation.percentage);
  });
  return totals;
}

function renderCapacityWarnings() {
  const host = $("#capacityWarnings");
  const activeResources = sorted(config.resources).filter((resource) => resource.active);
  const summaries = activeResources
    .map((resource) => {
      const over = [];
      const under = [];

      months.forEach((month) => {
        const total = capacityByResourceMonth[`${resource.id}:${month.id}`] || 0;
        const entry = { label: month.label, total };
        if (total > 100) over.push(entry);
        if (total < 100) under.push(entry);
      });

      return { resource, over, under };
    })
    .filter((summary) => summary.over.length || summary.under.length);

  if (!summaries.length) {
    host.innerHTML = `<div class="capacity-ok">Todos los recursos están al 100% en el rango visible.</div>`;
    return;
  }

  host.innerHTML = `
    <div class="capacity-table-wrap">
      <table class="capacity-table">
        <thead>
          <tr>
            <th>Recurso</th>
            <th>Sobreasignación</th>
            <th>Infraasignación</th>
          </tr>
        </thead>
        <tbody>
          ${summaries.map(renderCapacitySummaryRow).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderCapacitySummaryRow(summary) {
  const overPreview = summary.over.slice(0, 4);
  const underPreview = summary.under.slice(0, 4);
  const hiddenOverCount = summary.over.length - overPreview.length;
  const hiddenUnderCount = summary.under.length - underPreview.length;

  return `
    <tr class="${summary.over.length ? "has-overload" : ""}">
      <td>
        <span class="capacity-resource">
          <span class="color-dot" style="--dot-color:${escapeAttribute(summary.resource.color)}"></span>
          <strong>${escapeHtml(summary.resource.name)}</strong>
        </span>
      </td>
      <td>
        ${renderCapacityCell(overPreview, hiddenOverCount, "danger")}
      </td>
      <td>
        ${renderCapacityCell(underPreview, hiddenUnderCount, "muted")}
      </td>
    </tr>
  `;
}

function renderCapacityCell(entries, hiddenCount, tone) {
  if (!entries.length) {
    return `<span class="capacity-empty">-</span>`;
  }
  return `
    <span class="capacity-inline">
      ${entries.map((entry) => renderCapacityPill(entry, tone)).join("")}
      ${hiddenCount > 0 ? `<span class="capacity-more">+${hiddenCount}</span>` : ""}
    </span>
  `;
}

function renderCapacityPill(entry, tone) {
  return `<span class="capacity-pill ${tone}">${escapeHtml(entry.label)} · ${entry.total}%</span>`;
}

function renderPlanningTable(type) {
  const host = type === "project" ? $("#projectsPlanning") : $("#initiativesPlanning");
  const items = type === "project" ? sorted(config.projects) : sorted(config.initiatives);
  const emptyText = type === "project" ? "No hay proyectos todavía." : "No hay iniciativas todavía.";

  if (!items.length) {
    host.innerHTML = `<div class="empty-state">${emptyText}</div>`;
    return;
  }

  const header = months.map((month) => `<th>${escapeHtml(month.label)}</th>`).join("");
  const rows = items.map((item) => renderPlanningRow(type, item)).join("");
  host.innerHTML = `
    <table class="planning-table">
      <thead>
        <tr>
          <th>${type === "project" ? "Proyecto" : "Iniciativa"}</th>
          ${header}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function renderPlanningRow(type, item) {
  const metadata = type === "project" ? item.client : item.description;
  const cells = months.map((month) => renderPlanningCell(type, item.id, month.id)).join("");
  const detailPath = type === "project" ? `/projects/${encodeURIComponent(item.id)}` : `/initiatives/${encodeURIComponent(item.id)}`;
  const documentationUrl = type === "project" ? safeDocumentationUrl(item.documentation_url) : "";
  return `
    <tr>
      <td class="item-cell" style="--item-color:${escapeAttribute(item.color)}">
        <div class="item-name">${escapeHtml(item.name)}</div>
        <div class="item-meta">${escapeHtml(metadata || item.status || "")}</div>
        <div class="item-links">
          <a class="detail-link" href="${detailPath}">Plan detalle</a>
          ${documentationUrl ? `<a class="detail-link doc-link" href="${escapeAttribute(documentationUrl)}" target="_blank" rel="noopener noreferrer">Documentación</a>` : ""}
        </div>
      </td>
      ${cells}
    </tr>
  `;
}

function renderPlanningCell(type, itemId, month) {
  const allocations = getCellAllocations(type, itemId, month);
  const content = allocations.length
    ? `<div class="allocation-stack">${allocations.map(renderAllocationChip).join("")}</div>`
    : `<span class="empty-cell" aria-hidden="true">+</span>`;

  return `
    <td class="month-cell">
      <button class="month-cell-button" type="button" onclick="openAllocationModal('${type}', '${itemId}', '${month}')">
        ${content}
      </button>
    </td>
  `;
}

function renderAllocationChip(allocation) {
  const resource = findById("resources", allocation.resource_id);
  const resourceName = resource ? resource.name : "Recurso eliminado";
  const resourceColor = resource ? resource.color : "#98a2b3";
  const overloaded = (capacityByResourceMonth[`${allocation.resource_id}:${allocation.month}`] || 0) > 100;
  return `
    <span class="allocation-chip ${overloaded ? "overloaded" : ""}" style="--resource-color:${escapeAttribute(resourceColor)}">
      <span class="chip-name">${escapeHtml(resourceName)}</span>
      <span class="chip-percent">${allocation.percentage}%</span>
    </span>
  `;
}

function renderResourcesPanel() {
  const host = $("#resourcesPanel");
  const resources = sorted(config.resources);
  if (!resources.length) {
    host.innerHTML = `<div class="empty-state">Añade el primer recurso del equipo.</div>`;
    return;
  }
  host.innerHTML = resources
    .map((resource, index) =>
      renderManagerRow({
        collection: "resources",
        item: resource,
        title: resource.name,
        subtitle: resource.role,
        inactive: !resource.active,
        index,
        total: resources.length,
      }),
    )
    .join("");
}

function renderProjectsPanel() {
  const host = $("#projectsPanel");
  const projects = sorted(config.projects);
  if (!projects.length) {
    host.innerHTML = `<div class="empty-state">Añade el primer proyecto.</div>`;
    return;
  }
  host.innerHTML = projects
    .map((project, index) =>
      renderManagerRow({
        collection: "projects",
        item: project,
        title: project.name,
        subtitle: project.client || project.status,
        index,
        total: projects.length,
      }),
    )
    .join("");
}

function renderInitiativesPanel() {
  const host = $("#initiativesPanel");
  const initiatives = sorted(config.initiatives);
  if (!initiatives.length) {
    host.innerHTML = `<div class="empty-state">Añade la primera iniciativa.</div>`;
    return;
  }
  host.innerHTML = initiatives
    .map((initiative, index) =>
      renderManagerRow({
        collection: "initiatives",
        item: initiative,
        title: initiative.name,
        subtitle: initiative.description || initiative.status,
        index,
        total: initiatives.length,
      }),
    )
    .join("");
}

function renderKanbanBoard() {
  const host = $("#kanbanBoard");
  const tasks = sorted(config.kanban_tasks || []);
  host.innerHTML = KANBAN_STATUSES.map((status) => renderKanbanColumn(status, tasks)).join("");
  bindKanbanDragEvents();
}

function renderKanbanColumn(status, tasks) {
  const columnTasks = tasks.filter((task) => task.status === status.id);
  const cards = columnTasks.length
    ? columnTasks.map(renderKanbanCard).join("")
    : `<div class="kanban-empty">Sin tareas</div>`;

  return `
    <section class="kanban-column" data-kanban-status="${status.id}">
      <header class="kanban-column-header">
        <span>${status.label}</span>
        <strong>${columnTasks.length}</strong>
      </header>
      <div class="kanban-column-body">
        ${cards}
      </div>
    </section>
  `;
}

function renderKanbanCard(task) {
  const relation = getKanbanRelation(task);
  return `
    <article class="kanban-card" draggable="true" data-kanban-task-id="${task.id}">
      <div class="kanban-card-heading">
        <strong>${escapeHtml(task.title)}</strong>
        <button class="row-icon-button" type="button" title="Editar" aria-label="Editar" onclick="openKanbanTaskModal('${task.id}')">&#9881;</button>
      </div>
      ${task.description ? `<p>${escapeHtml(task.description)}</p>` : ""}
      <div class="kanban-card-footer">
        ${relation ? `<span class="kanban-tag" style="--tag-color:${escapeAttribute(relation.color)}">${escapeHtml(relation.label)}</span>` : `<span class="kanban-tag neutral">Sin relación</span>`}
      </div>
    </article>
  `;
}

function bindKanbanDragEvents() {
  document.querySelectorAll(".kanban-card").forEach((card) => {
    card.addEventListener("dragstart", (event) => {
      event.dataTransfer.setData("text/plain", card.dataset.kanbanTaskId);
      card.classList.add("dragging");
    });
    card.addEventListener("dragend", () => card.classList.remove("dragging"));
  });

  document.querySelectorAll(".kanban-column").forEach((column) => {
    column.addEventListener("dragover", (event) => {
      event.preventDefault();
      column.classList.add("drag-over");
    });
    column.addEventListener("dragleave", () => column.classList.remove("drag-over"));
    column.addEventListener("drop", async (event) => {
      event.preventDefault();
      column.classList.remove("drag-over");
      const taskId = event.dataTransfer.getData("text/plain");
      await moveKanbanTaskToStatus(taskId, column.dataset.kanbanStatus);
    });
  });
}

async function moveKanbanTaskToStatus(taskId, status) {
  const task = findById("kanban_tasks", taskId);
  if (!task || task.status === status) return;
  const payload = {
    ...kanbanTaskPayload(task),
    status,
    order: nextKanbanOrder(status),
  };

  try {
    await apiRequest(`/api/kanban/tasks/${taskId}`, { method: "PUT", body: payload });
    await loadConfig();
    showToast("Tarea movida");
  } catch (error) {
    showToast(error.message);
  }
}

function openKanbanTaskModal(id = null) {
  const task = id ? findById("kanban_tasks", id) : null;
  modalContext = { mode: "kanban", id };

  $("#modalKicker").textContent = "Kanban personal";
  $("#modalTitle").textContent = task ? "Editar tarea" : "Añadir tarea";
  $("#modalBody").innerHTML = renderKanbanTaskForm(task);
  openModal();
}

function renderKanbanTaskForm(task) {
  return `
    <form class="form-grid" onsubmit="saveKanbanTask(event)">
      <div class="field full">
        <label for="kanbanTitle">Título</label>
        <input id="kanbanTitle" required maxlength="180" value="${escapeAttribute(task?.title || "")}">
      </div>
      <div class="field full">
        <label for="kanbanDescription">Descripción</label>
        <textarea id="kanbanDescription" maxlength="500" placeholder="Opcional">${escapeHtml(task?.description || "")}</textarea>
      </div>
      <div class="field">
        <label for="kanbanStatus">Estado</label>
        <select id="kanbanStatus">
          ${kanbanStatusOptions(task?.status || "todo")}
        </select>
      </div>
      <div class="field">
        <label for="kanbanOrder">Orden</label>
        <input id="kanbanOrder" type="number" min="1" step="1" value="${task?.order || nextKanbanOrder(task?.status || "todo")}">
      </div>
      <div class="field">
        <label for="kanbanRelatedType">Relación</label>
        <select id="kanbanRelatedType" onchange="renderKanbanRelatedSelector()">
          <option value="" ${!task?.related_type ? "selected" : ""}>Sin relación</option>
          <option value="project" ${task?.related_type === "project" ? "selected" : ""}>Proyecto</option>
          <option value="initiative" ${task?.related_type === "initiative" ? "selected" : ""}>Iniciativa</option>
        </select>
      </div>
      <div class="field">
        <label for="kanbanRelatedId">Proyecto / iniciativa</label>
        <select id="kanbanRelatedId">
          ${kanbanRelatedOptions(task?.related_type || "", task?.related_id || "")}
        </select>
      </div>
      <div class="modal-actions full">
        ${task ? `<button class="danger-button" type="button" onclick="deleteKanbanTask()">Eliminar</button>` : ""}
        <button class="secondary-button" type="button" onclick="closeModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
}

function renderKanbanRelatedSelector() {
  const type = $("#kanbanRelatedType").value;
  $("#kanbanRelatedId").innerHTML = kanbanRelatedOptions(type, "");
}

async function saveKanbanTask(event) {
  event.preventDefault();
  const payload = {
    title: $("#kanbanTitle").value.trim(),
    description: $("#kanbanDescription").value.trim(),
    status: $("#kanbanStatus").value,
    related_type: $("#kanbanRelatedType").value,
    related_id: $("#kanbanRelatedType").value ? $("#kanbanRelatedId").value : "",
    order: Number($("#kanbanOrder").value),
  };
  const url = modalContext.id ? `/api/kanban/tasks/${modalContext.id}` : "/api/kanban/tasks";
  const method = modalContext.id ? "PUT" : "POST";

  try {
    await apiRequest(url, { method, body: payload });
    closeModal();
    await loadConfig();
    switchView("kanban");
    showToast("Tarea guardada");
  } catch (error) {
    showToast(error.message);
  }
}

async function deleteKanbanTask() {
  if (!confirm("¿Eliminar esta tarea personal?")) return;
  try {
    await apiRequest(`/api/kanban/tasks/${modalContext.id}`, { method: "DELETE" });
    closeModal();
    await loadConfig();
    switchView("kanban");
    showToast("Tarea eliminada");
  } catch (error) {
    showToast(error.message);
  }
}

function renderManagerRow({ collection, item, title, subtitle, inactive = false, index, total }) {
  return `
    <div class="manager-row">
      <span class="color-dot" style="--dot-color:${escapeAttribute(item.color)}"></span>
      <div>
        <div class="manager-title">
          ${escapeHtml(title)}
          ${inactive ? '<span class="inactive-tag">Inactivo</span>' : ""}
        </div>
        <div class="manager-subtitle">${escapeHtml(subtitle || "Sin descripción")}</div>
      </div>
      <div class="manager-actions">
        <button class="row-icon-button" type="button" title="Subir" aria-label="Subir" ${index === 0 ? "disabled" : ""} onclick="moveItem('${collection}', '${item.id}', -1)">&#8593;</button>
        <button class="row-icon-button" type="button" title="Bajar" aria-label="Bajar" ${index === total - 1 ? "disabled" : ""} onclick="moveItem('${collection}', '${item.id}', 1)">&#8595;</button>
        <button class="row-icon-button" type="button" title="Editar" aria-label="Editar" onclick="openManagerModal('${collection}', '${item.id}')">&#9881;</button>
      </div>
    </div>
  `;
}

function openAllocationModal(type, itemId, month) {
  const item = findById(type === "project" ? "projects" : "initiatives", itemId);
  const monthInfo = months.find((entry) => entry.id === month) || { label: month };
  modalContext = { mode: "allocation", type, itemId, month };

  $("#modalKicker").textContent = "Asignación";
  $("#modalTitle").textContent = `${item.name} · ${monthInfo.label}`;
  $("#modalBody").innerHTML = renderAllocationModalBody(type, itemId, month);
  openModal();
}

function renderAllocationModalBody(type, itemId, month) {
  const allocations = getCellAllocations(type, itemId, month);
  const existing = allocations.length
    ? allocations.map(renderAllocationEditorRow).join("")
    : `<div class="empty-state">No hay asignaciones en esta celda.</div>`;

  return `
    <div class="allocation-editor-list">${existing}</div>
    <hr class="section-divider">
    <form id="allocationForm" class="form-grid" onsubmit="saveAllocation(event)">
      <div class="field">
        <label for="allocationResource">Recurso</label>
        <select id="allocationResource" required>
          ${resourceOptions()}
        </select>
      </div>
      <div class="field">
        <label for="allocationPercentage">Porcentaje</label>
        <select id="allocationPercentage" required>
          ${percentageOptions()}
        </select>
      </div>
      <div class="field full">
        <label for="allocationExtension">Extender asignación</label>
        <select id="allocationExtension">
          ${extensionOptions()}
        </select>
        <p class="field-hint">Crea la misma asignación en el mes seleccionado y, si eliges extensión, también en los meses siguientes.</p>
      </div>
      <div class="field full">
        <label for="allocationNotes">Notas</label>
        <textarea id="allocationNotes" placeholder="Opcional"></textarea>
      </div>
      <div class="modal-actions full">
        <button class="secondary-button" type="button" onclick="closeModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
}

function renderAllocationEditorRow(allocation) {
  const resource = findById("resources", allocation.resource_id);
  return `
    <div class="allocation-editor-row" id="allocation-row-${allocation.id}">
      <strong>${escapeHtml(resource ? resource.name : "Recurso eliminado")}</strong>
      <select data-allocation-field="percentage">
        ${percentageOptions(allocation.percentage)}
      </select>
      <input data-allocation-field="notes" value="${escapeAttribute(allocation.notes || "")}" placeholder="Notas">
      <button class="secondary-button" type="button" onclick="updateAllocation('${allocation.id}')">Guardar</button>
      <button class="danger-button" type="button" onclick="deleteAllocation('${allocation.id}')">Eliminar</button>
    </div>
  `;
}

async function saveAllocation(event) {
  event.preventDefault();
  const context = { ...modalContext };
  const extensionMonths = Number($("#allocationExtension").value);
  const basePayload = {
    type: modalContext.type,
    item_id: modalContext.itemId,
    resource_id: $("#allocationResource").value,
    percentage: Number($("#allocationPercentage").value),
    notes: $("#allocationNotes").value.trim(),
  };

  try {
    const targetMonths = Array.from({ length: extensionMonths + 1 }, (_, index) =>
      addMonthsToMonthId(context.month, index),
    );

    for (const month of targetMonths) {
      await saveAllocationForMonth({ ...basePayload, month });
    }

    await loadConfig();
    openAllocationModal(context.type, context.itemId, context.month);
    const message =
      extensionMonths === 0
        ? "Asignación guardada"
        : `Asignación guardada en ${targetMonths.length} meses`;
    showToast(message);
  } catch (error) {
    showToast(error.message);
  }
}

async function saveAllocationForMonth(payload) {
  const existing = findMatchingAllocation(payload);
  if (existing) {
    return apiRequest(`/api/allocations/${existing.id}`, { method: "PUT", body: payload });
  }
  return apiRequest("/api/allocations", { method: "POST", body: payload });
}

async function updateAllocation(id) {
  const allocation = config.allocations.find((entry) => entry.id === id);
  const row = $(`#allocation-row-${id}`);
  const payload = {
    ...allocation,
    percentage: Number(row.querySelector('[data-allocation-field="percentage"]').value),
    notes: row.querySelector('[data-allocation-field="notes"]').value.trim(),
  };

  try {
    await apiRequest(`/api/allocations/${id}`, { method: "PUT", body: payload });
    await loadConfig();
    openAllocationModal(modalContext.type, modalContext.itemId, modalContext.month);
    showToast("Asignación actualizada");
  } catch (error) {
    showToast(error.message);
  }
}

async function deleteAllocation(id) {
  if (!confirm("¿Eliminar esta asignación?")) return;
  try {
    await apiRequest(`/api/allocations/${id}`, { method: "DELETE" });
    await loadConfig();
    openAllocationModal(modalContext.type, modalContext.itemId, modalContext.month);
    showToast("Asignación eliminada");
  } catch (error) {
    showToast(error.message);
  }
}

function openManagerModal(collection, id = null) {
  modalContext = { mode: "manager", collection, id };
  const item = id ? findById(collection, id) : null;
  const labels = getCollectionLabels(collection);

  $("#modalKicker").textContent = labels.kicker;
  $("#modalTitle").textContent = item ? `Editar ${labels.single}` : `Añadir ${labels.single}`;
  $("#modalBody").innerHTML = renderManagerForm(collection, item);
  openModal();
}

function renderManagerForm(collection, item) {
  const isResource = collection === "resources";
  const isProject = collection === "projects";
  const labels = getCollectionLabels(collection);
  const name = item?.name || "";
  const secondary = item ? (isResource ? item.role : isProject ? item.client : item.description) : "";
  const status = item?.status || "active";
  const documentationUrl = item?.documentation_url || "";
  const color = item?.color || (isResource ? "#4f46e5" : isProject ? "#0ea5e9" : "#22c55e");
  const order = item?.order || nextLocalOrder(collection);
  const active = item?.active ?? true;

  return `
    <form class="form-grid" onsubmit="saveManagerItem(event)">
      <div class="field">
        <label for="managerName">Nombre</label>
        <input id="managerName" required maxlength="160" value="${escapeAttribute(name)}">
      </div>
      <div class="field">
        <label for="managerColor">Color</label>
        <input id="managerColor" type="color" value="${escapeAttribute(color)}">
      </div>
      <div class="field full">
        <label for="managerSecondary">${labels.secondary}</label>
        <input id="managerSecondary" maxlength="240" value="${escapeAttribute(secondary || "")}">
      </div>
      ${
        isProject
          ? `<div class="field full"><label for="managerDocumentationUrl">Link documentación</label><input id="managerDocumentationUrl" maxlength="500" placeholder="https://..." value="${escapeAttribute(documentationUrl)}"></div>`
          : ""
      }
      ${
        isResource
          ? `<label class="checkbox-field full"><input id="managerActive" type="checkbox" ${active ? "checked" : ""}> Activo</label>`
          : `<div class="field"><label for="managerStatus">Estado</label><input id="managerStatus" maxlength="40" value="${escapeAttribute(status)}"></div>`
      }
      <div class="field">
        <label for="managerOrder">Orden</label>
        <input id="managerOrder" type="number" min="1" step="1" value="${Number(order)}">
      </div>
      <div class="modal-actions full">
        ${item ? `<button class="danger-button" type="button" onclick="deleteManagerItem()">Eliminar</button>` : ""}
        <button class="secondary-button" type="button" onclick="closeModal()">Cancelar</button>
        <button class="primary-button" type="submit">Guardar</button>
      </div>
    </form>
  `;
}

async function saveManagerItem(event) {
  event.preventDefault();
  const { collection, id } = modalContext;
  const payload = managerPayload(collection);
  const method = id ? "PUT" : "POST";
  const url = id ? `/api/${collection}/${id}` : `/api/${collection}`;

  try {
    await apiRequest(url, { method, body: payload });
    closeModal();
    await loadConfig();
    showToast("Cambios guardados");
  } catch (error) {
    showToast(error.message);
  }
}

function managerPayload(collection) {
  const isResource = collection === "resources";
  const isProject = collection === "projects";
  const secondaryValue = $("#managerSecondary").value.trim();
  const base = {
    name: $("#managerName").value.trim(),
    color: $("#managerColor").value,
    order: Number($("#managerOrder").value),
  };

  if (isResource) {
    return {
      ...base,
      role: secondaryValue,
      active: $("#managerActive").checked,
    };
  }

  if (isProject) {
    return {
      ...base,
      client: secondaryValue,
      status: $("#managerStatus").value.trim() || "active",
      documentation_url: normalizeDocumentationUrl($("#managerDocumentationUrl").value),
    };
  }

  return {
    ...base,
    description: secondaryValue,
    status: $("#managerStatus").value.trim() || "active",
  };
}

async function deleteManagerItem() {
  const { collection, id } = modalContext;
  if (!confirm("¿Eliminar este elemento y sus asignaciones relacionadas?")) return;

  try {
    await apiRequest(`/api/${collection}/${id}`, { method: "DELETE" });
    closeModal();
    await loadConfig();
    showToast("Elemento eliminado");
  } catch (error) {
    showToast(error.message);
  }
}

function createResource(payload) {
  return apiRequest("/api/resources", { method: "POST", body: payload });
}

function updateResource(id, payload) {
  return apiRequest(`/api/resources/${id}`, { method: "PUT", body: payload });
}

function createProject(payload) {
  return apiRequest("/api/projects", { method: "POST", body: payload });
}

function updateProject(id, payload) {
  return apiRequest(`/api/projects/${id}`, { method: "PUT", body: payload });
}

function createInitiative(payload) {
  return apiRequest("/api/initiatives", { method: "POST", body: payload });
}

function updateInitiative(id, payload) {
  return apiRequest(`/api/initiatives/${id}`, { method: "PUT", body: payload });
}

async function moveItem(collection, id, direction) {
  const items = sorted(config[collection]);
  const index = items.findIndex((item) => item.id === id);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= items.length) return;

  const current = items[index];
  const target = items[targetIndex];
  const currentPayload = itemPayloadForCollection(collection, { ...current, order: target.order });
  const targetPayload = itemPayloadForCollection(collection, { ...target, order: current.order });

  try {
    await apiRequest(`/api/${collection}/${current.id}`, { method: "PUT", body: currentPayload });
    await apiRequest(`/api/${collection}/${target.id}`, { method: "PUT", body: targetPayload });
    await loadConfig();
  } catch (error) {
    showToast(error.message);
  }
}

function itemPayloadForCollection(collection, item) {
  if (collection === "resources") {
    return {
      name: item.name,
      role: item.role || "",
      color: item.color,
      active: Boolean(item.active),
      order: item.order,
    };
  }
  if (collection === "projects") {
    return {
      name: item.name,
      client: item.client || "",
      status: item.status || "active",
      documentation_url: item.documentation_url || "",
      color: item.color,
      order: item.order,
    };
  }
  return {
    name: item.name,
    description: item.description || "",
    status: item.status || "active",
    color: item.color,
    order: item.order,
  };
}

function kanbanTaskPayload(task) {
  return {
    title: task.title,
    description: task.description || "",
    status: task.status || "todo",
    related_type: task.related_type || "",
    related_id: task.related_id || "",
    order: task.order,
  };
}

function kanbanStatusOptions(selected) {
  return KANBAN_STATUSES.map(
    (status) => `<option value="${status.id}" ${status.id === selected ? "selected" : ""}>${status.label}</option>`,
  ).join("");
}

function kanbanRelatedOptions(type, selectedId) {
  if (!type) return `<option value="">Sin relación</option>`;
  const items = type === "project" ? sorted(config.projects) : sorted(config.initiatives);
  if (!items.length) return `<option value="">No hay opciones</option>`;
  return items
    .map((item) => `<option value="${item.id}" ${item.id === selectedId ? "selected" : ""}>${escapeHtml(item.name)}</option>`)
    .join("");
}

function getKanbanRelation(task) {
  if (!task.related_type || !task.related_id) return null;
  const collection = task.related_type === "project" ? "projects" : "initiatives";
  const item = findById(collection, task.related_id);
  if (!item) return null;
  return {
    label: item.name,
    color: item.color || "#94a3b8",
  };
}

function nextKanbanOrder(status) {
  const tasks = (config.kanban_tasks || []).filter((task) => task.status === status);
  const orders = tasks.map((task) => Number(task.order || 0));
  return (orders.length ? Math.max(...orders) : 0) + 1;
}

function getCollectionLabels(collection) {
  const labels = {
    resources: { kicker: "Equipo", single: "recurso", secondary: "Rol / descripción" },
    projects: { kicker: "Proyectos", single: "proyecto", secondary: "Cliente" },
    initiatives: { kicker: "Iniciativas", single: "iniciativa", secondary: "Descripción" },
  };
  return labels[collection];
}

function getCellAllocations(type, itemId, month) {
  return config.allocations.filter(
    (allocation) => allocation.type === type && allocation.item_id === itemId && allocation.month === month,
  );
}

function resourceOptions(selectedId = "") {
  const resources = sorted(config.resources).filter((resource) => resource.active || resource.id === selectedId);
  if (!resources.length) {
    return `<option value="" disabled>No hay recursos activos</option>`;
  }
  return resources
    .map(
      (resource) =>
        `<option value="${resource.id}" ${resource.id === selectedId ? "selected" : ""}>${escapeHtml(resource.name)}</option>`,
    )
    .join("");
}

function percentageOptions(selected = 50) {
  return ALLOWED_PERCENTAGES.map(
    (percentage) => `<option value="${percentage}" ${Number(selected) === percentage ? "selected" : ""}>${percentage}%</option>`,
  ).join("");
}

function extensionOptions() {
  const labels = [
    "Solo este mes",
    "Este mes + 1 mes siguiente",
    "Este mes + 2 meses siguientes",
    "Este mes + 3 meses siguientes",
    "Este mes + 4 meses siguientes",
    "Este mes + 5 meses siguientes",
    "Este mes + 6 meses siguientes",
  ];
  return labels.map((label, value) => `<option value="${value}">${label}</option>`).join("");
}

function addMonthsToMonthId(monthId, offset) {
  const [year, month] = monthId.split("-").map(Number);
  const value = new Date(year, month - 1 + offset, 1);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}`;
}

function findMatchingAllocation(payload) {
  return config.allocations.find(
    (allocation) =>
      allocation.type === payload.type &&
      allocation.item_id === payload.item_id &&
      allocation.resource_id === payload.resource_id &&
      allocation.month === payload.month,
  );
}

function normalizeDocumentationUrl(value) {
  const url = String(value || "").trim();
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  return `https://${url}`;
}

function safeDocumentationUrl(value) {
  const url = normalizeDocumentationUrl(value);
  return /^https?:\/\//i.test(url) ? url : "";
}

function sorted(items) {
  return [...items].sort(
    (a, b) => Number(a.order || 9999) - Number(b.order || 9999) || sortLabel(a).localeCompare(sortLabel(b)),
  );
}

function sortLabel(item) {
  return item.name || item.title || "";
}

function nextLocalOrder(collection) {
  const orders = config[collection].map((item) => Number(item.order || 0));
  return (orders.length ? Math.max(...orders) : 0) + 1;
}

function findById(collection, id) {
  return config[collection].find((item) => item.id === id);
}

function openModal() {
  const backdrop = $("#modalBackdrop");
  backdrop.classList.remove("hidden");
  backdrop.setAttribute("aria-hidden", "false");
}

function closeModal() {
  const backdrop = $("#modalBackdrop");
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

window.openAllocationModal = openAllocationModal;
window.saveAllocation = saveAllocation;
window.updateAllocation = updateAllocation;
window.deleteAllocation = deleteAllocation;
window.openManagerModal = openManagerModal;
window.saveManagerItem = saveManagerItem;
window.deleteManagerItem = deleteManagerItem;
window.moveItem = moveItem;
window.createResource = createResource;
window.updateResource = updateResource;
window.createProject = createProject;
window.updateProject = updateProject;
window.createInitiative = createInitiative;
window.updateInitiative = updateInitiative;
window.openKanbanTaskModal = openKanbanTaskModal;
window.saveKanbanTask = saveKanbanTask;
window.deleteKanbanTask = deleteKanbanTask;
window.renderKanbanRelatedSelector = renderKanbanRelatedSelector;
