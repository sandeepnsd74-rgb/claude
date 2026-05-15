'use strict';

// ============================================================
// CONSTANTS
// ============================================================
const STORAGE_KEY = 'teamflow_v1';

const PALETTE = [
  '#7c6ff7', '#4d9cff', '#ff5fa0', '#00ccaa',
  '#f5a623', '#ff6b52', '#a78bfa', '#34d399',
  '#fb7185', '#38bdf8'
];

const COLUMNS = [
  { id: 'todo',       label: 'To Do' },
  { id: 'inprogress', label: 'In Progress' },
  { id: 'done',       label: 'Done' }
];

// ============================================================
// STATE
// ============================================================
let state = {
  projects: [],
  tasks: [],
  activeProjectId: null
};

// Transient UI state
let ui = {
  editingTaskId:    null,
  deletingProjId:   null,
  selectedColor:    PALETTE[0],
  draggedTaskId:    null,
  dragDidMove:      false,
};

// ============================================================
// PERSISTENCE
// ============================================================
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      state.projects       = Array.isArray(saved.projects)  ? saved.projects : [];
      state.tasks          = Array.isArray(saved.tasks)     ? saved.tasks    : [];
      state.activeProjectId = saved.activeProjectId ?? null;
    }
  } catch (_) { /* start fresh */ }
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    projects:        state.projects,
    tasks:           state.tasks,
    activeProjectId: state.activeProjectId
  }));
}

// ============================================================
// UTILITIES
// ============================================================
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function esc(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

function avatarColor(name) {
  const COLORS = ['#7c6ff7','#4d9cff','#ff5fa0','#00ccaa','#f5a623','#ff6b52','#a78bfa','#34d399'];
  if (!name) return COLORS[0];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return COLORS[Math.abs(h) % COLORS.length];
}

function parseDue(dateStr) {
  if (!dateStr) return null;
  const due   = new Date(dateStr + 'T00:00:00');
  const now   = new Date(); now.setHours(0,0,0,0);
  const diff  = Math.round((due - now) / 86400000);

  if (diff < 0)   return { label: diff === -1 ? 'Yesterday' : `${-diff}d ago`, cls: 'overdue' };
  if (diff === 0) return { label: 'Today',    cls: 'today' };
  if (diff === 1) return { label: 'Tomorrow', cls: 'soon' };
  return {
    label: due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    cls: ''
  };
}

let _toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ============================================================
// RENDER – PROJECTS SIDEBAR
// ============================================================
function renderSidebar() {
  const list = document.getElementById('projectList');

  if (!state.projects.length) {
    list.innerHTML = '<li class="no-projects">No projects yet</li>';
    return;
  }

  list.innerHTML = state.projects.map(p => {
    const count  = state.tasks.filter(t => t.projectId === p.id).length;
    const active = p.id === state.activeProjectId ? 'active' : '';
    return `
      <li class="proj-item ${active}" data-proj="${esc(p.id)}">
        <span class="proj-dot" style="background:${p.color}"></span>
        <span class="proj-name">${esc(p.name)}</span>
        <span class="proj-count">${count}</span>
        <button class="proj-del icon-btn" data-del-proj="${esc(p.id)}" title="Delete project">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
            <path d="M10 11v6M14 11v6"/>
          </svg>
        </button>
      </li>`;
  }).join('');
}

// ============================================================
// RENDER – TOPBAR
// ============================================================
function renderTopbar() {
  const proj = state.projects.find(p => p.id === state.activeProjectId);
  const btn  = document.getElementById('addTaskBtn');

  if (!proj) {
    document.getElementById('topbarTitle').textContent = 'Select a project';
    document.getElementById('topbarSub').textContent   = '';
    btn.disabled = true;
    return;
  }

  const tasks = state.tasks.filter(t => t.projectId === proj.id);
  const done  = tasks.filter(t => t.status === 'done').length;

  document.getElementById('topbarTitle').textContent = proj.name;
  document.getElementById('topbarSub').textContent   =
    tasks.length ? `${done} / ${tasks.length} tasks completed` : '';
  btn.disabled = false;
}

// ============================================================
// RENDER – FOOTER STATS
// ============================================================
function renderStats() {
  const all     = state.activeProjectId
    ? state.tasks.filter(t => t.projectId === state.activeProjectId)
    : state.tasks;

  const today   = new Date(); today.setHours(0,0,0,0);
  const overdue = all.filter(t => {
    if (!t.dueDate || t.status === 'done') return false;
    return new Date(t.dueDate + 'T00:00:00') < today;
  }).length;

  document.getElementById('statTotal').textContent   = all.length;
  document.getElementById('statDone').textContent    = all.filter(t => t.status === 'done').length;
  document.getElementById('statOverdue').textContent = overdue;
}

// ============================================================
// RENDER – BOARD
// ============================================================
function renderBoard() {
  const page = document.getElementById('pageBody');

  if (!state.activeProjectId) {
    page.innerHTML = emptyStateHTML();
    return;
  }

  const projectTasks = state.tasks.filter(t => t.projectId === state.activeProjectId);

  page.innerHTML = `<div class="board" id="board">${
    COLUMNS.map(col => renderColumn(col, projectTasks.filter(t => t.status === col.id))).join('')
  }</div>`;

  // Attach drag-and-drop listeners to column bodies
  document.querySelectorAll('.col-body').forEach(body => {
    body.addEventListener('dragover',  onDragOver);
    body.addEventListener('dragleave', onDragLeave);
    body.addEventListener('drop',      onDrop);
  });

  // Attach drag listeners to task cards
  document.querySelectorAll('.task-card').forEach(card => {
    card.addEventListener('dragstart', onDragStart);
    card.addEventListener('dragend',   onDragEnd);
    card.addEventListener('click',     onCardClick);
  });

  // Column "Add task" buttons
  document.querySelectorAll('.col-add-btn').forEach(btn => {
    btn.addEventListener('click', () => openTaskModal(null, btn.dataset.colAdd));
  });
}

function emptyStateHTML() {
  return `
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3">
          <rect x="2" y="3" width="20" height="14" rx="2"/>
          <line x1="8" y1="21" x2="16" y2="21"/>
          <line x1="12" y1="17" x2="12" y2="21"/>
        </svg>
      </div>
      <h2>No project selected</h2>
      <p>Create a new project or pick one from the sidebar to see the board.</p>
      <button class="btn-primary" onclick="openProjectModal()">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8"><path d="M12 5v14M5 12h14"/></svg>
        New Project
      </button>
    </div>`;
}

function renderColumn(col, tasks) {
  return `
    <div class="column" data-col="${col.id}">
      <div class="col-header">
        <span class="col-dot"></span>
        <span class="col-title">${col.label}</span>
        <span class="col-badge">${tasks.length}</span>
      </div>
      <div class="col-body" data-col-body="${col.id}">
        ${tasks.map(renderCard).join('')}
      </div>
      <div class="col-footer">
        <button class="col-add-btn" data-col-add="${col.id}">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8">
            <path d="M12 5v14M5 12h14"/>
          </svg>
          <span>Add task</span>
        </button>
      </div>
    </div>`;
}

function renderCard(task) {
  const due  = parseDue(task.dueDate);
  const init = initials(task.assignee);
  const avc  = avatarColor(task.assignee);

  const calendarIcon = `<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
    <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/>
    <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
  </svg>`;

  return `
    <div class="task-card"
         data-task-id="${esc(task.id)}"
         data-priority="${task.priority}"
         draggable="true">
      <div class="card-title">${esc(task.title)}</div>
      ${task.description
        ? `<div class="card-desc">${esc(task.description)}</div>`
        : ''}
      <div class="card-meta">
        ${task.assignee
          ? `<div class="card-assignee">
               <div class="avatar" style="background:${avc}">${esc(init)}</div>
               <span class="assignee-txt">${esc(task.assignee)}</span>
             </div>`
          : '<div></div>'}
        <div class="card-badges">
          ${due
            ? `<span class="badge badge-due ${due.cls}">${calendarIcon}${esc(due.label)}</span>`
            : ''}
          <span class="badge badge-${task.priority.slice(0,2)}">${task.priority}</span>
        </div>
      </div>
    </div>`;
}

// ============================================================
// FULL RE-RENDER
// ============================================================
function render() {
  renderSidebar();
  renderTopbar();
  renderStats();
  renderBoard();
}

// ============================================================
// DRAG & DROP
// ============================================================
function onDragStart(e) {
  ui.draggedTaskId = e.currentTarget.dataset.taskId;
  ui.dragDidMove   = false;
  e.currentTarget.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', ui.draggedTaskId);
  // Mark drag happened so click doesn't fire edit modal
  setTimeout(() => { ui.dragDidMove = true; }, 80);
}

function onDragEnd(e) {
  e.currentTarget.classList.remove('dragging');
  document.querySelectorAll('.col-body.drag-over').forEach(el => el.classList.remove('drag-over'));
  // Reset after click handler has had a chance to check
  setTimeout(() => {
    ui.draggedTaskId = null;
    ui.dragDidMove   = false;
  }, 50);
}

function onDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  e.currentTarget.classList.add('drag-over');
}

function onDragLeave(e) {
  if (!e.currentTarget.contains(e.relatedTarget)) {
    e.currentTarget.classList.remove('drag-over');
  }
}

function onDrop(e) {
  e.preventDefault();
  const body      = e.currentTarget;
  const newStatus = body.dataset.colBody;
  body.classList.remove('drag-over');

  const taskId = ui.draggedTaskId || e.dataTransfer.getData('text/plain');
  if (!taskId || !newStatus) return;

  const task = state.tasks.find(t => t.id === taskId);
  if (!task || task.status === newStatus) return;

  task.status = newStatus;
  persist();
  render();
}

function onCardClick(e) {
  if (ui.dragDidMove) return;
  const taskId = e.currentTarget.dataset.taskId;
  if (taskId) openTaskModal(taskId);
}

// ============================================================
// PROJECT MODAL
// ============================================================
function openProjectModal() {
  ui.selectedColor = PALETTE[0];
  document.getElementById('projName').value = '';
  document.getElementById('projName').classList.remove('error');
  renderSwatches();
  openOverlay('projectOverlay');
  requestAnimationFrame(() => document.getElementById('projName').focus());
}

function renderSwatches() {
  document.getElementById('colorSwatches').innerHTML = PALETTE.map(c => `
    <div class="swatch ${c === ui.selectedColor ? 'selected' : ''}"
         style="background:${c}"
         data-color="${c}">
    </div>`).join('');
}

function saveProject() {
  const name = document.getElementById('projName').value.trim();
  if (!name) {
    document.getElementById('projName').classList.add('error');
    document.getElementById('projName').focus();
    return;
  }

  const proj = { id: uid(), name, color: ui.selectedColor, createdAt: Date.now() };
  state.projects.push(proj);
  state.activeProjectId = proj.id;
  persist();
  closeOverlay('projectOverlay');
  render();
  toast(`Project "${name}" created`);
}

// ============================================================
// TASK MODAL
// ============================================================
function openTaskModal(taskId, defaultStatus = 'todo') {
  ui.editingTaskId = taskId;

  const task        = taskId ? state.tasks.find(t => t.id === taskId) : null;
  const isNew       = !task;
  const heading     = document.getElementById('taskModalHeading');
  const saveBtn     = document.getElementById('saveTaskBtn');
  const deleteBtn   = document.getElementById('deleteTaskBtn');

  heading.textContent  = isNew ? 'New Task' : 'Edit Task';
  saveBtn.textContent  = isNew ? 'Create Task' : 'Save Changes';
  deleteBtn.style.display = isNew ? 'none' : 'inline-flex';

  // Populate fields
  document.getElementById('taskTitle').value    = task?.title       ?? '';
  document.getElementById('taskDesc').value     = task?.description ?? '';
  document.getElementById('taskAssignee').value = task?.assignee    ?? '';
  document.getElementById('taskDue').value      = task?.dueDate     ?? '';
  document.getElementById('taskPriority').value = task?.priority    ?? 'medium';
  document.getElementById('taskStatus').value   = task?.status      ?? defaultStatus;

  document.getElementById('taskTitle').classList.remove('error');
  openOverlay('taskOverlay');
  requestAnimationFrame(() => document.getElementById('taskTitle').focus());
}

function saveTask() {
  const title = document.getElementById('taskTitle').value.trim();
  if (!title) {
    document.getElementById('taskTitle').classList.add('error');
    document.getElementById('taskTitle').focus();
    return;
  }

  const data = {
    title,
    description: document.getElementById('taskDesc').value.trim(),
    assignee:    document.getElementById('taskAssignee').value.trim(),
    dueDate:     document.getElementById('taskDue').value,
    priority:    document.getElementById('taskPriority').value,
    status:      document.getElementById('taskStatus').value,
  };

  if (ui.editingTaskId) {
    const task = state.tasks.find(t => t.id === ui.editingTaskId);
    if (task) Object.assign(task, data);
    toast('Task updated');
  } else {
    state.tasks.push({ id: uid(), projectId: state.activeProjectId, createdAt: Date.now(), ...data });
    toast('Task created');
  }

  persist();
  closeOverlay('taskOverlay');
  render();
}

function deleteTask() {
  if (!ui.editingTaskId) return;
  state.tasks = state.tasks.filter(t => t.id !== ui.editingTaskId);
  persist();
  closeOverlay('taskOverlay');
  render();
  toast('Task deleted');
}

// ============================================================
// DELETE PROJECT
// ============================================================
function promptDeleteProject(projId) {
  const proj = state.projects.find(p => p.id === projId);
  if (!proj) return;
  ui.deletingProjId = projId;
  document.getElementById('confirmProjName').textContent = proj.name;
  openOverlay('confirmOverlay');
}

function confirmDeleteProject() {
  const projId = ui.deletingProjId;
  const proj   = state.projects.find(p => p.id === projId);
  const name   = proj?.name ?? 'project';

  state.projects = state.projects.filter(p => p.id !== projId);
  state.tasks    = state.tasks.filter(t => t.projectId !== projId);

  if (state.activeProjectId === projId) {
    state.activeProjectId = state.projects[0]?.id ?? null;
  }

  persist();
  closeOverlay('confirmOverlay');
  render();
  toast(`"${name}" deleted`);
}

// ============================================================
// OVERLAY HELPERS
// ============================================================
function openOverlay(id)  { document.getElementById(id).classList.add('open'); }
function closeOverlay(id) { document.getElementById(id).classList.remove('open'); }

// ============================================================
// EVENT WIRING
// ============================================================
function wireEvents() {
  // ── Sidebar ──────────────────────────────────────────────
  document.getElementById('newProjectBtn').addEventListener('click', openProjectModal);

  document.getElementById('projectList').addEventListener('click', e => {
    const delBtn  = e.target.closest('[data-del-proj]');
    const projItem = e.target.closest('[data-proj]');

    if (delBtn) {
      e.stopPropagation();
      promptDeleteProject(delBtn.dataset.delProj);
      return;
    }
    if (projItem) {
      state.activeProjectId = projItem.dataset.proj;
      persist();
      render();
      closeSidebar();
    }
  });

  // ── Mobile menu ──────────────────────────────────────────
  document.getElementById('menuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
    document.getElementById('sidebarVeil').classList.toggle('show');
  });

  document.getElementById('sidebarVeil').addEventListener('click', closeSidebar);

  // ── Add Task (topbar) ────────────────────────────────────
  document.getElementById('addTaskBtn').addEventListener('click', () => openTaskModal(null));

  // ── Project modal ────────────────────────────────────────
  document.getElementById('saveProjectBtn').addEventListener('click', saveProject);

  document.getElementById('projName').addEventListener('keydown', e => {
    if (e.key === 'Enter') saveProject();
  });

  document.getElementById('projName').addEventListener('input', () => {
    document.getElementById('projName').classList.remove('error');
  });

  document.getElementById('colorSwatches').addEventListener('click', e => {
    const swatch = e.target.closest('[data-color]');
    if (!swatch) return;
    ui.selectedColor = swatch.dataset.color;
    renderSwatches();
  });

  // ── Task modal ────────────────────────────────────────────
  document.getElementById('saveTaskBtn').addEventListener('click', saveTask);
  document.getElementById('deleteTaskBtn').addEventListener('click', deleteTask);

  document.getElementById('taskTitle').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) saveTask();
  });

  document.getElementById('taskTitle').addEventListener('input', () => {
    document.getElementById('taskTitle').classList.remove('error');
  });

  // ── Confirm delete project ────────────────────────────────
  document.getElementById('confirmDeleteBtn').addEventListener('click', confirmDeleteProject);

  // ── Generic: close buttons & backdrop clicks ─────────────
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeOverlay(btn.dataset.close));
  });

  document.querySelectorAll('.overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeOverlay(overlay.id);
    });
  });

  // ── Escape key ────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.overlay.open').forEach(o => closeOverlay(o.id));
  });
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarVeil').classList.remove('show');
}

// ============================================================
// BOOT
// ============================================================
function init() {
  loadState();
  wireEvents();
  render();
}

init();
