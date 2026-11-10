/* TRX Panel — 04-views.js · render global, calendario, agenda, bindings, formularios Discord, main() */
/* ===================== Render all ===================== */
function renderAll(redraw = true) {
  if (typeof renderDayOverview === "function") renderDayOverview();
  renderStats();
  renderRecent();
  renderNotes();
  renderTagChips();
  renderTasksList();
  renderKanban();
  renderCalendar();
  renderAgenda();
  if (typeof renderSchedule === "function") renderSchedule();
  renderNotifs();
  if (redraw) redrawChartsIfVisible();
}


/* ===================== Calendario ===================== */
state.calOffset = 0;
state.agendaRange = "week"; // today | tomorrow | week | month | all

function monthLabel(year, monthIndex){
  const d = new Date(year, monthIndex, 1);
  return d.toLocaleDateString(undefined, { month:"long", year:"numeric" });
}

function tasksForDay(dayDate){
  // Solo mostramos "puntos": comienzo y fin (no todos los días del rango)
  const out = [];
  const day0 = new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate(), 0,0,0,0);

  for (const t of state.tasks){
    const s = parseISODate(t.startDate);
    const e = parseISODate(t.endDate);
    if (!s || !e) continue;

    const s0 = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 0,0,0,0);
    const e0 = new Date(e.getFullYear(), e.getMonth(), e.getDate(), 0,0,0,0);

    if (day0.getTime() === s0.getTime()){
      out.push({ task: t, point: "start" });
    }
    if (day0.getTime() === e0.getTime() && e0.getTime() !== s0.getTime()){
      out.push({ task: t, point: "end" });
    }
  }

  const pr = { high:0, med:1, low:2 };
  out.sort((a,b)=>
    (a.task.category==="event"?0:1)-(b.task.category==="event"?0:1) ||
    (pr[a.task.priority]??9)-(pr[b.task.priority]??9) ||
    (a.task.createdAt-b.task.createdAt) ||
    (a.point==="start"?0:1)-(b.point==="start"?0:1)
  );
  return out;
}


function renderCalendar(){
  const grid = $("#calendarGrid");
  const label = $("#calMonthLabel");
  if (!grid || !label) return;

  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth() + (state.calOffset||0), 1);
  const y = base.getFullYear();
  const m = base.getMonth();

  label.textContent = monthLabel(y,m);

  const firstDow = new Date(y,m,1).getDay(); // 0=Sun
  const mondayFirst = (firstDow + 6) % 7; // 0=Mon..6=Sun
  const daysInMonth = new Date(y,m+1,0).getDate();
  const prevDays = new Date(y,m,0).getDate();

  const totalCells = 42; // 6 semanas
  const cells = [];

  for (let i=0;i<totalCells;i++){
    const dayNum = i - mondayFirst + 1;
    let cellDate, dim=false;

    if (dayNum <= 0){
      cellDate = new Date(y, m-1, prevDays + dayNum);
      dim = true;
    } else if (dayNum > daysInMonth){
      cellDate = new Date(y, m+1, dayNum - daysInMonth);
      dim = true;
    } else {
      cellDate = new Date(y, m, dayNum);
    }

    const isToday = cellDate.getFullYear()===now.getFullYear() && cellDate.getMonth()===now.getMonth() && cellDate.getDate()===now.getDate();

    const all = tasksForDay(cellDate);

    const iso = toISODate(cellDate);
    const items = all.slice(0,4);
    const more = Math.max(0, all.length - items.length);

    const chips = items.map(({task:t, point})=>{
      const cls = `${t.status} ${t.category==="event"?"event":""} ${point}`;
      const typeTxt = t.category==="event" ? "Evento" : "Tarea";
      const style = t.color ? ` style="--task-border:${t.color}"` : ``;
      const extra = t.color ? " hasColor" : "";
      const badge = point==="start" ? "⏵" : "⏹";
      const when = point==="start"
        ? `${fmtISODate(t.startDate)}${t.startTime?` ${fmtTime(t.startTime)}`:""}`
        : `${fmtISODate(t.endDate)}${t.endTime?` ${fmtTime(t.endTime)}`:""}`;
      return `<div class="calChip ${cls}${extra}"${style} title="${escapeHtml(typeTxt)} · ${escapeHtml(t.title)} · ${escapeHtml(point==="start"?"Comienzo":"Fin")} ${escapeHtml(when)}">
        ${taskColorMarker(t.color)}
        <span class="t">${badge} ${escapeHtml(t.title)}</span>
      </div>`;
    }).join("");

    cells.push(`
      <div class="calCell ${dim?"dim":""} ${isToday?"today":""}" data-date="${iso}" role="button" tabindex="0" aria-label="${escapeHtml(cellDate.toLocaleDateString('es',{weekday:'long',day:'numeric',month:'long'}))}, ${all.length} tareas o eventos">
        <div class="day">${cellDate.getDate()}</div>
        <div class="calItems">
          ${chips}
          ${more>0 ? `<small>+${more} más</small>` : ""}
        </div>
      </div>
    `);
  }

  const dows = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"].map(d=>`<div class="calDow">${d}</div>`).join("");
  grid.innerHTML = `
    <div class="calRow">${dows}</div>
    <div class="calRow">${cells.slice(0,7).join("")}</div>
    <div class="calRow">${cells.slice(7,14).join("")}</div>
    <div class="calRow">${cells.slice(14,21).join("")}</div>
    <div class="calRow">${cells.slice(21,28).join("")}</div>
    <div class="calRow">${cells.slice(28,35).join("")}</div>
    <div class="calRow">${cells.slice(35,42).join("")}</div>
  `;
}


/* ===================== Agenda ===================== */
// Agenda entries live in state.agenda, apart from tasks, so they never show in
// the calendar, Kanban or task stats. In the cloud they share the tasks table
// and are told apart by kind: "agenda".
const AGENDA_RANGES = ["today", "tomorrow", "week", "month", "all"];

function normalizeAgendaItem(a) {
  const it = a && typeof a === "object" ? a : {};
  it.kind = "agenda";
  if (!it.id) it.id = uid();
  it.title = String(it.title || "").trim().slice(0, 120) || "Sin título";
  it.date = /^\d{4}-\d{2}-\d{2}$/.test(String(it.date || "")) ? it.date : "";
  it.time = /^\d{2}:\d{2}$/.test(String(it.time || "")) ? it.time : "";
  it.note = String(it.note || "").slice(0, 1000);
  it.done = Boolean(it.done);
  if (!it.createdAt) it.createdAt = Date.now();
  if (!it.updatedAt) it.updatedAt = it.createdAt;
  return it;
}

// [start, end) window of ISO dates for a range; null means no limit.
function agendaRangeWindow(range) {
  const today = new Date();
  const add = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return toISODate(d); };
  if (range === "today") return { from: add(0), to: add(1) };
  if (range === "tomorrow") return { from: add(1), to: add(2) };
  if (range === "month") return { from: add(0), to: add(30) };
  if (range === "all") return { from: null, to: null };
  return { from: add(0), to: add(7) }; // week
}

function agendaSort(a, b) {
  return (a.date || "9999").localeCompare(b.date || "9999") ||
    (a.time || "").localeCompare(b.time || "") ||
    (a.createdAt - b.createdAt);
}

function renderAgenda() {
  const host = $("#agendaList");
  if (!host) return;

  const range = AGENDA_RANGES.includes(state.agendaRange) ? state.agendaRange : "week";
  $$(".agendaRanges [data-range]").forEach((b) => {
    const on = b.dataset.range === range;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });

  const today = toISODate(new Date());
  const { from, to } = agendaRangeWindow(range);
  const items = (state.agenda || []).map(normalizeAgendaItem).sort(agendaSort);

  // Pending entries from earlier days stay visible until they are checked off.
  const overdue = from ? items.filter((a) => a.date && a.date < today && !a.done) : [];
  const inRange = items.filter((a) => a.date && (!from || (a.date >= from && a.date < to)));
  const undated = items.filter((a) => !a.date);

  const groups = new Map();
  for (const a of inRange) {
    if (!groups.has(a.date)) groups.set(a.date, []);
    groups.get(a.date).push(a);
  }

  const dayTitle = (iso) => {
    const label = readableDate(iso);
    const full = parseISODate(iso).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
    return label === "Hoy" || label === "Mañana" || label === "Ayer" ? `${label} · ${full}` : full;
  };
  const section = (title, list, cls = "") => `<section class="agendaDay ${cls}">
      <h3 class="agendaDayHead">${escapeHtml(title)}<span class="agendaDayCount">${list.length}</span></h3>
      <div class="agendaItems">${list.map(agendaItemHtml).join("")}</div>
    </section>`;

  const parts = [];
  if (overdue.length) parts.push(section("Pendiente de días anteriores", overdue, "overdue"));
  for (const [iso, list] of groups) parts.push(section(dayTitle(iso), list, iso === today ? "isToday" : ""));
  if (undated.length) parts.push(section("Sin fecha", undated));

  if (!parts.length) {
    const hasAny = (state.agenda || []).length > 0;
    host.innerHTML = `<div class="agendaEmpty">${trxIcon("calendar")}<h3>${hasAny ? "Nada en este rango" : "Tu agenda está libre"}</h3><p class="muted">${hasAny ? "Prueba con otro rango o añade una entrada nueva." : "Apunta citas, llamadas o recordatorios. No se mezclan con tus tareas ni con el calendario."}</p><button class="btn primary" type="button" data-agenda-new>${trxIcon("plus")}Nueva entrada</button></div>`;
    return;
  }
  host.innerHTML = parts.join("");
}

function agendaItemHtml(a) {
  const title = escapeHtml(a.title);
  return `<div class="agEntry${a.done ? " done" : ""}" data-agenda-id="${escapeHtml(a.id)}">
    <input type="checkbox" class="agCheck" ${a.done ? "checked" : ""} aria-label="Marcar ${title} como hecha" />
    <span class="agTime">${a.time ? escapeHtml(a.time) : "Todo el día"}</span>
    <button type="button" class="agMain" data-agenda-edit aria-label="Editar ${title}">
      <span class="agTitle">${title}</span>
      ${a.note ? `<span class="agNote">${escapeHtml(a.note)}</span>` : ""}
    </button>
    <span class="agActions">
      <button type="button" class="btn ghost sm" data-agenda-edit aria-label="Editar ${title}" title="Editar">${trxIcon("edit")}</button>
      <button type="button" class="btn danger sm" data-agenda-del aria-label="Eliminar ${title}" title="Eliminar">${trxIcon("trash")}</button>
    </span>
  </div>`;
}

let agendaEditId = null;

function openAgendaModal(id = null) {
  const item = id ? (state.agenda || []).find((a) => a.id === id) : null;
  if (!item && guestBlocked("añadir a la agenda")) return;
  agendaEditId = item ? item.id : null;

  // New entries start on the first day of the range being viewed.
  const range = state.agendaRange || "week";
  const defaultDate = range === "all" ? "" : agendaRangeWindow(range).from;
  $("#agendaModalTitle").textContent = item ? "Editar entrada" : "Nueva entrada";
  $("#agendaSave").textContent = item ? "Guardar" : "Añadir";
  $("#agendaDelete").hidden = !item;
  $("#agendaTitle").value = item ? item.title : "";
  $("#agendaDate").value = item ? item.date : defaultDate;
  $("#agendaTime").value = item ? item.time : "";
  $("#agendaNote").value = item ? item.note : "";

  const m = $("#agendaModal");
  m.classList.add("show");
  m.setAttribute("aria-hidden", "false");
  setTimeout(() => $("#agendaTitle")?.focus(), 30);
}

function closeAgendaModal() {
  agendaEditId = null;
  const m = $("#agendaModal");
  m.classList.remove("show");
  m.setAttribute("aria-hidden", "true");
}

function saveAgendaFromModal() {
  const fields = {
    title: $("#agendaTitle").value.trim(),
    date: $("#agendaDate").value || "",
    time: $("#agendaTime").value || "",
    note: $("#agendaNote").value.trim(),
  };
  if (!fields.title) { $("#agendaTitle").focus(); return; }

  if (agendaEditId) {
    if (guestBlocked("editar la agenda")) return;
    const item = (state.agenda || []).find((a) => a.id === agendaEditId);
    if (item) Object.assign(item, fields, { updatedAt: Date.now() });
    toast({ title: "Agenda", message: "Entrada actualizada", type: "ok", timeout: 1400 });
  } else {
    if (guestBlocked("añadir a la agenda")) return;
    state.agenda = [normalizeAgendaItem({ ...fields, id: uid(), done: false, createdAt: Date.now() }), ...(state.agenda || [])];
    toast({ title: "Agenda", message: fields.title, type: "ok", timeout: 1400 });
  }
  markActivity();
  save();
  closeAgendaModal();
  renderAgenda();
}

function toggleAgendaDone(id, done) {
  if (guestBlocked("editar la agenda")) { renderAgenda(); return; }
  const item = (state.agenda || []).find((a) => a.id === id);
  if (!item) return;
  item.done = done;
  item.updatedAt = Date.now();
  save();
  renderAgenda();
}

function deleteAgendaItem(id) {
  if (guestBlocked("eliminar de la agenda")) return;
  const idx = (state.agenda || []).findIndex((a) => a.id === id);
  if (idx === -1) return;
  const item = state.agenda[idx];
  state.agenda = state.agenda.filter((a) => a.id !== id);
  cloudMarkDeleted(CLOUD.delTasksKey, id);
  save();
  renderAgenda();
  offerUndo({
    title: "Entrada eliminada",
    message: item.title,
    onUndo: () => {
      state.agenda.splice(Math.min(idx, state.agenda.length), 0, item);
      cloudUnmarkDeleted(CLOUD.delTasksKey, id);
      save();
      renderAgenda();
    },
  });
}

function bindAgenda() {
  const setRange = (range) => {
    state.agendaRange = range;
    save({ sync: false });
    renderAgenda();
  };
  $$(".agendaRanges [data-range]").forEach((b) => b.addEventListener("click", () => setRange(b.dataset.range)));

  $("#btnAgendaNew")?.addEventListener("click", () => openAgendaModal());
  $("#agendaForm")?.addEventListener("submit", (e) => { e.preventDefault(); saveAgendaFromModal(); });
  $("#agendaCancel")?.addEventListener("click", closeAgendaModal);
  $("#agendaModalX")?.addEventListener("click", closeAgendaModal);
  $("#agendaModal")?.addEventListener("click", (e) => { if (e.target.closest("[data-close-agenda]")) closeAgendaModal(); });
  $("#agendaDelete")?.addEventListener("click", () => {
    const id = agendaEditId;
    closeAgendaModal();
    if (id) deleteAgendaItem(id);
  });
  $("#agendaNote")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveAgendaFromModal(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("#agendaModal")?.classList.contains("show")) closeAgendaModal();
  });

  const list = $("#agendaList");
  list?.addEventListener("click", (e) => {
    if (e.target.closest("[data-agenda-new]")) { openAgendaModal(); return; }
    const row = e.target.closest("[data-agenda-id]");
    if (!row) return;
    if (e.target.closest("[data-agenda-del]")) deleteAgendaItem(row.dataset.agendaId);
    else if (e.target.closest("[data-agenda-edit]")) openAgendaModal(row.dataset.agendaId);
  });
  list?.addEventListener("change", (e) => {
    const chk = e.target.closest(".agCheck");
    const row = e.target.closest("[data-agenda-id]");
    if (chk && row) toggleAgendaDone(row.dataset.agendaId, chk.checked);
  });
}


/* ===================== Bindings ===================== */
function bindModal() {
  $("#modalOk").addEventListener("click", () => closeModal(true));
  $("#modalCancel").addEventListener("click", () => closeModal(false));
  $("#modalX").addEventListener("click", () => closeModal(false));
  $$(".modalBackdrop").forEach((b) => b.addEventListener("click", () => closeModal(false)));
}

function bindEditModal() {
  $("#editX").addEventListener("click", closeEdit);
  $("#editCancel").addEventListener("click", closeEdit);
  document.querySelectorAll("[data-close-edit='1']").forEach(b => b.addEventListener("click", closeEdit));

  $("#editForm").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!editId) return;
    const title = $("#editText").value.trim();
    const priority = $("#editPriority").value;
    const status = $("#editStatus").value;
    const category = $("#editType").value || "task";
    const startDate = $("#editStart").value || null;
    const endDate = $("#editEnd").value || startDate || null;
    const startTime = ($("#editStartTime") && $("#editStartTime").value) ? $("#editStartTime").value : "";
    const endTime = ($("#editEndTime") && $("#editEndTime").value) ? $("#editEndTime").value : "";
    const tags = parseTags($("#editTags").value);

    const color = ($("#editColor") && $("#editColor").value) ? $("#editColor").value : null;
    updateTask(editId, { title, priority, status, category, startDate, endDate, startTime, endTime, tags, color });
    toast({ title:"Actualizada", message:title, type:"ok" });
    closeEdit();
  });
}

function bindCmdk() {
  $("#btnCmdk").addEventListener("click", openCmdk);
  $("#cmdkX").addEventListener("click", closeCmdk);
  document.querySelectorAll("[data-close-cmdk='1']").forEach(b => b.addEventListener("click", closeCmdk));

  $("#cmdkInput").addEventListener("input", (e) => {
    cmdkIndex = 0;
    renderCmdk(e.target.value);
  });

  $("#cmdkInput").addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); cmdkMove(1); }
    if (e.key === "ArrowUp") { e.preventDefault(); cmdkMove(-1); }
    if (e.key === "Enter") { e.preventDefault(); cmdkRun(); }
    if (e.key === "Escape") { e.preventDefault(); closeCmdk(); }
  });
}

// Atajos de teclado eliminados por petición del usuario.

function bindUx() {
  // password toggle
  $("#pwToggle").addEventListener("click", () => {
    const p = $("#loginPass");
    p.type = p.type === "password" ? "text" : "password";
  });

  // sidebar mobile
  $("#btnMenu").addEventListener("click", openSidebarMobile);
  $("#sbOverlay").addEventListener("click", closeSidebarMobile);

  // drawer
  $("#btnNotify").addEventListener("click", openDrawer);
  $("#btnNotifyClose").addEventListener("click", closeDrawer);
  $("#drawerOverlay").addEventListener("click", closeDrawer);
  $("#btnNotifyClear").addEventListener("click", () => {
    state.notifs = [];
    save();
    renderNotifs();
    toast({ title:"Notificaciones", message:"Historial limpiado", type:"info" });
  });

  // theme + density
  $("#btnTheme").addEventListener("click", () => {
    const light = document.body.classList.contains("light");
    setTheme(light ? "dark" : "light");
    toast({ title:"Tema", message: light ? "Oscuro" : "Claro", type:"info" });
  });

  $("#btnDensity").addEventListener("click", toggleDensity);

  // reset/logout
  $("#btnReset").addEventListener("click", resetAll);
  $("#btnLogout").addEventListener("click", logoutFlow);

  // tabs
  $$(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      switchTab(btn.dataset.tab);
    });
  });

  // tasks controls

  // Tareas: crear y filtrar como pop-up (en todos los tamaños)
  const tasksOverlay = $("#tasksOverlay");
  const taskCreatePanel = $("#taskCreatePanel");
  const taskControlsPanel = $("#taskControlsPanel");
  const taskMoreToggle = $("#taskMoreToggle");
  const taskMoreFields = $("#taskMoreFields");

  const closeTaskPanels = () => {
    if (taskCreatePanel) { taskCreatePanel.classList.remove("open"); taskCreatePanel.hidden = true; }
    if (taskControlsPanel) { taskControlsPanel.classList.remove("open"); taskControlsPanel.hidden = true; }
    if (tasksOverlay) tasksOverlay.hidden = true;
    document.body.classList.remove("popupOpen");
  };
  const openCreate = () => {
    if (guestBlocked("crear tareas")) return;
    closeTaskPanels();
    if (taskCreatePanel) { taskCreatePanel.hidden = false; taskCreatePanel.classList.add("open"); }
    if (tasksOverlay) tasksOverlay.hidden = false;
    document.body.classList.add("popupOpen");
    setTimeout(() => { try { $("#taskInput")?.focus(); } catch(_){} }, 60);
  };
  const openFilters = () => {
    closeTaskPanels();
    if (taskControlsPanel) { taskControlsPanel.hidden = false; taskControlsPanel.classList.add("open"); }
    if (tasksOverlay) tasksOverlay.hidden = false;
    document.body.classList.add("popupOpen");
    setTimeout(() => { try { $("#searchInput")?.focus(); } catch(_){} }, 60);
  };

  // Toggle "Más opciones"
  if (taskMoreToggle && taskMoreFields) {
    taskMoreToggle.addEventListener("click", () => {
      const open = taskMoreFields.hidden;
      taskMoreFields.hidden = !open;
      taskMoreToggle.setAttribute("aria-expanded", String(open));
      taskMoreToggle.classList.toggle("open", open);
    });
  }

  if ($("#btnTaskNew")) $("#btnTaskNew").addEventListener("click", openCreate);
  if ($("#btnTaskNewClose")) $("#btnTaskNewClose").addEventListener("click", closeTaskPanels);
  if ($("#taskFormCancel")) $("#taskFormCancel").addEventListener("click", closeTaskPanels);
  if ($("#btnTaskFilters")) $("#btnTaskFilters").addEventListener("click", openFilters);
  if ($("#btnTaskFiltersClose")) $("#btnTaskFiltersClose").addEventListener("click", closeTaskPanels);
  if (tasksOverlay) tasksOverlay.addEventListener("click", closeTaskPanels);

  window.addEventListener("keydown", (e)=>{ if(e.key==="Escape") closeTaskPanels(); });

  $("#taskForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const type = $("#taskType").value || "task";
    const start = $("#taskStart").value || null;
    const end = $("#taskEnd").value || start || null;
    const startTime = ($("#taskStartTime") && $("#taskStartTime").value) ? $("#taskStartTime").value : "";
    const endTime = ($("#taskEndTime") && $("#taskEndTime").value) ? $("#taskEndTime").value : "";
    const color = ($("#taskColor") && $("#taskColor").value) ? $("#taskColor").value : null;

    addTask(
      $("#taskInput").value,
      $("#taskPriority").value,
      parseTags($("#taskTags").value),
      start,
      end,
      startTime,
      endTime,
      type,
      color
    );

    $("#taskInput").value = "";
    $("#taskTags").value = "";
    $("#taskStart").value = "";
    $("#taskEnd").value = "";
    if ($("#taskStartTime")) $("#taskStartTime").value = "";
    if ($("#taskEndTime")) $("#taskEndTime").value = "";
    $("#taskType").value = "task";

    // cerramos el pop-up al crear y replegamos avanzadas
    if (taskMoreFields) { taskMoreFields.hidden = true; }
    if (taskMoreToggle) { taskMoreToggle.setAttribute("aria-expanded","false"); taskMoreToggle.classList.remove("open"); }
    closeTaskPanels();
  });

  // favorite colors
  if ($("#saveFavColor") && $("#taskColor")){
    $("#saveFavColor").addEventListener("click", ()=>{
      addFavColor($("#taskColor").value);
      toast({ title:"Color", message:"Guardado en favoritos", type:"ok", timeout: 1200 });
    });
  }
  if ($("#saveFavColorEdit") && $("#editColor")){
    $("#saveFavColorEdit").addEventListener("click", ()=>{
      addFavColor($("#editColor").value);
      toast({ title:"Color", message:"Guardado en favoritos", type:"ok", timeout: 1200 });
    });
  }
  if ($("#taskColor")) $("#taskColor").addEventListener("input", ()=> renderFavColors());
  if ($("#editColor")) $("#editColor").addEventListener("input", ()=> renderFavColors());

  $("#searchInput").addEventListener("input", () => renderAll(false));
  $("#filterSelect").addEventListener("change", () => renderAll(false));

  $("#viewSelect").addEventListener("change", (e) => {
    state.view = e.target.value;
    save();
    renderAll(false);
  });

  $("#btnClearTag").addEventListener("click", () => {
    state.tagFilter = null;
    renderAll(false);
  });


  // calendario
  const prev = $("#calPrev");
  const next = $("#calNext");
  const today = $("#calToday");
  if (prev && next && today) {
    prev.addEventListener("click", () => { state.calOffset = (state.calOffset||0) - 1; renderCalendar(); });
    next.addEventListener("click", () => { state.calOffset = (state.calOffset||0) + 1; renderCalendar(); });
    today.addEventListener("click", () => { state.calOffset = 0; renderCalendar(); });
  }

  // click en un día para ver sus tareas (móvil/desktop)
  const calGrid = $("#calendarGrid");
  if (calGrid && !calGrid.dataset.dayClickBound){
    calGrid.dataset.dayClickBound = "1";
    calGrid.addEventListener("click", (e)=>{
      const cell = e.target.closest(".calCell");
      if (!cell || !calGrid.contains(cell)) return;
      const iso = cell.dataset.date;
      if (iso) openDayModal(iso);
    });
  }

  // agenda
  bindAgenda();
  // temporizador
  bindTimer();



  // notes
  const wireNotesBar = (inputId, btnId) => {
    const inp = $(inputId);
    const btn = $(btnId);
    if (!inp || !btn) return;
    btn.addEventListener("click", ()=>{
      if (!inp.value.trim()) { inp.focus(); return; }
      addNote(inp.value);
      inp.value = "";
      toast({ title:"Nota", message:"Guardada", type:"ok", timeout: 1200 });
    });
    inp.addEventListener("keydown", (e)=>{
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing){
        e.preventDefault();
        btn.click();
      }
    });
  };

  wireNotesBar("#noteInput", "#addNoteBtn");
  wireNotesBar("#noteInputMini", "#addNoteBtnMini");
  renderNotes();

// stats
  $("#btnRecalc").addEventListener("click", () => redrawChartsIfVisible());
  $("#rangeSelect").addEventListener("change", () => redrawChartsIfVisible());
  window.addEventListener("resize", () => redrawChartsIfVisible());

  // auth (Supabase login / registro)
  setAuthMode("login");
  $("#authModeToggle")?.addEventListener("click", () => {
    setAuthMode(authUiMode === "login" ? "register" : "login");
  });

  $("#guestEnterBtn")?.addEventListener("click", () => {
    enterGuestMode();
  });

  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#loginErr").textContent = "";

    const btn = $("#loginBtn");
    btn.classList.add("loading");
    btn.disabled = true;

    await new Promise(r => setTimeout(r, 180));

    const email = $("#loginEmail").value;
    const pass = $("#loginPass").value;
    let res;
    if (authUiMode === "register") {
      res = await tryRegister($("#regName").value, email, pass);
    } else {
      res = await tryLogin(email, pass);
    }

    btn.classList.remove("loading");
    btn.disabled = false;

    if (!res?.ok) {
      $("#loginErr").textContent = res?.error || "No se pudo completar la operación";
      toast({ title:"Acceso", message: res?.error || "Error", type:"danger" });
      return;
    }

    if (res?.needsEmailConfirm) {
      $("#loginErr").textContent = "Cuenta creada. Revisa tu correo para confirmar el acceso.";
      toast({ title:"Cuenta creada", message:"Confirma tu email para entrar", type:"info" });
      setAuthMode("login");
    }

    $("#loginPass").value = "";
  });
}



/* ===================== Discord forms ===================== */
function discordFormChannelLabel(type){
  return DISCORD_CHANNEL_LABELS[type] || type || "Discord";
}

function openDiscordForm(type){
  const modal = document.getElementById("discordFormModal");
  if (!modal) return;
  const t = (type || "peticiones").toLowerCase();
  const lbl = discordFormChannelLabel(t);
  const who = state.session?.u ? `${state.session.u} (${state.session.role||"user"})` : "";

  const title = document.getElementById("discordFormTitle");
  const desc = document.getElementById("discordFormDesc");
  const hint = document.getElementById("discordFormHint");
  const typeEl = document.getElementById("discordFormType");
  const nameEl = document.getElementById("discordFormName");
  const contactEl = document.getElementById("discordFormContact");
  const subjEl = document.getElementById("discordFormSubject");
  const msgEl = document.getElementById("discordFormMessage");

  if (title) title.textContent = `${lbl} · Discord`;
  if (desc) desc.textContent = "Rellena el formulario y se enviará al canal correspondiente.";
  if (hint) hint.textContent = `Canal: #${t}`;
  if (typeEl) typeEl.value = t;
  if (nameEl && !nameEl.value) nameEl.value = who;
  if (contactEl && !contactEl.value) contactEl.value = "";
  if (subjEl) subjEl.value = "";
  if (msgEl) msgEl.value = "";

  modal.setAttribute("aria-hidden", "false");
  modal.classList.add("open");
  document.body.classList.add("noScroll");
  setTimeout(()=>subjEl?.focus(), 10);
}

function closeDiscordForm(){
  const modal = document.getElementById("discordFormModal");
  if (!modal) return;
  modal.setAttribute("aria-hidden", "true");
  modal.classList.remove("open");
  document.body.classList.remove("noScroll");
  const form = document.getElementById("discordForm");
  if (form) form.reset();
}

// Forms go through the "discord-form" Supabase function, which keeps the
// Discord webhooks secret, checks the session and limits how often people send.
const DISCORD_FORM_ERRORS = {
  login_required: "Inicia sesión con tu cuenta para enviar el formulario.",
  too_many_user: "Has enviado varios mensajes seguidos. Prueba de nuevo dentro de un rato.",
  too_many_global: "Ahora mismo hay muchos envíos. Prueba de nuevo dentro de un rato.",
  channel_not_configured: "Este canal todavía no está configurado.",
  missing_fields: "Asunto y mensaje son obligatorios.",
};

async function sendDiscordForm(e){
  e.preventDefault();
  if (guestBlocked("enviar formularios")) return;
  const sendBtn = document.getElementById("discordFormSend");
  const type = (document.getElementById("discordFormType")?.value || "").trim();

  const name = (document.getElementById("discordFormName")?.value || "").trim();
  const contact = (document.getElementById("discordFormContact")?.value || "").trim();
  const subject = (document.getElementById("discordFormSubject")?.value || "").trim();
  const message = (document.getElementById("discordFormMessage")?.value || "").trim();
  if (!subject || !message){
    toast({ title:"Formulario", message: DISCORD_FORM_ERRORS.missing_fields, type:"warn" });
    return;
  }

  const sb = await initSupabaseClient();
  const { data: sessionData } = sb ? await sb.auth.getSession() : { data: null };
  if (!sessionData?.session){
    toast({ title:"Formulario", message: DISCORD_FORM_ERRORS.login_required, type:"warn" });
    return;
  }

  try{
    if (sendBtn){ sendBtn.disabled = true; sendBtn.textContent = "Enviando..."; }
    const { error } = await sb.functions.invoke("discord-form", { body: { type, name, contact, subject, message } });
    if (error){
      let code = "", step = "";
      try { ({ error: code = "", step = "" } = (await error.context?.json()) || {}); } catch {}
      throw Object.assign(new Error(code || error.message), { code, step });
    }
    toast({ title:"Formulario", message:`Mensaje enviado a ${discordFormChannelLabel(type)}.`, type:"ok" });
    closeDiscordForm();
  }catch(err){
    console.warn("Discord form error", err);
    const fallback = `No se pudo enviar. Inténtalo de nuevo más tarde.${err.step ? ` (fallo en: ${err.step})` : ""}`;
    toast({ title:"Formulario", message: DISCORD_FORM_ERRORS[err.code] || fallback, type: err.code?.startsWith("too_many") ? "warn" : "danger" });
  }finally{
    if (sendBtn){ sendBtn.disabled = false; sendBtn.textContent = "Enviar"; }
  }
}

function bindDiscordForms(){
  const quickBar = document.getElementById("discordQuickBar");
  if (quickBar && !quickBar.dataset.bound){
    quickBar.dataset.bound = "1";
    quickBar.addEventListener("click", (e)=>{
      const btn = e.target.closest("[data-discord-form]");
      if (!btn) return;
      openDiscordForm(btn.dataset.discordForm);
    });
  }

  const modal = document.getElementById("discordFormModal");
  if (!modal || modal.dataset.bound) return;
  modal.dataset.bound = "1";

  document.getElementById("discordForm")?.addEventListener("submit", sendDiscordForm);
  document.getElementById("discordFormCancel")?.addEventListener("click", closeDiscordForm);
  document.getElementById("discordFormX")?.addEventListener("click", closeDiscordForm);
  modal.addEventListener("click", (e)=>{
    if (e.target?.closest("[data-close-discord='1']")) closeDiscordForm();
  });
  document.addEventListener("keydown", (e)=>{
    if (e.key === "Escape" && modal.classList.contains("open")) closeDiscordForm();
  });
}

/* ===================== Main ===================== */
/* ----- PWA Install UX (Mobile-first: FAB + smarter banner + iOS sheet) ----- */
let deferredInstallPrompt = null;

const INSTALL_STATE_KEY = "trx_install_ui_v1"; // { dismissedAt: ISO, installed: bool, installedAt?: ISO }

function isIOS(){
  return /iphone|ipad|ipod/i.test(navigator.userAgent || "") && !window.MSStream;
}

function isStandalone(){
  return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
}

function getInstallState(){
  try { return JSON.parse(localStorage.getItem(INSTALL_STATE_KEY) || "{}"); }
  catch { return {}; }
}

function setInstallState(patch){
  const cur = getInstallState();
  const next = { ...cur, ...patch };
  localStorage.setItem(INSTALL_STATE_KEY, JSON.stringify(next));
}

function canShowInstallUI(){
  if (isStandalone()) return false;
  const s = getInstallState();
  if (s.installed) return false;

  // Don't annoy: if dismissed today, hide until tomorrow
  if (s.dismissedAt){
    const d = new Date(s.dismissedAt);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return false;
  }
  return true;
}

function showInstallUI({ canInstall, showHelp }){
  // UI automática deshabilitada: ahora está en la sección APP
  return;
}


function hideInstallUI(){
  // UI automática deshabilitada: ahora está en la sección APP
  return;
}


function dismissInstallUI(){
  setInstallState({ dismissedAt: new Date().toISOString() });
  hideInstallUI();
  // Extra safety: close help sheet too if it was open
  const sheet = $("#installHelp");
  if (sheet) sheet.hidden = true;
}

function openInstallSheet(){
  const sheet = $("#installHelp");
  if (!sheet) return;
  sheet.hidden = false;

  const close = () => { sheet.hidden = true; };

  $("#btnSheetClose")?.addEventListener("click", close, { once:true });
  $("#btnSheetOk")?.addEventListener("click", close, { once:true });
  sheet.querySelector(".sheetBackdrop")?.addEventListener("click", close, { once:true });
}

async function triggerInstall(){
  if (isIOS()){
    openInstallSheet();
    return;
  }

  if (deferredInstallPrompt){
    deferredInstallPrompt.prompt();
    try {
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome !== "accepted"){
        // If they cancel, don't keep pushing today
        dismissInstallUI();
      }
    } catch {
      // ignore
    }
    deferredInstallPrompt = null;
    return;
  }

  // No native prompt available: show a quick hint
  toast({ title:"Instalar", message:"Abre el menú del navegador y busca “Instalar app” o “Añadir a pantalla de inicio”.", type:"info" });
}

function bindInstallButtons(){
  // Rebind safely (clone nodes to remove previous handlers)
  const rebind = (id, handler) => {
    const el = document.getElementById(id);
    if (!el || !el.parentNode) return;
    const clone = el.cloneNode(true);
    el.parentNode.replaceChild(clone, el);
    clone.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      handler(e);
    });
  };

  rebind("installFab", triggerInstall);
  rebind("btnInstallApp", triggerInstall);
  rebind("btnInstallHelp", () => openInstallSheet());
  rebind("btnInstallClose", () => dismissInstallUI());

  // Fallback delegated listener (por si algún render reemplaza nodos más adelante)
  if (!document.body.dataset.installDelegatedBound){
    document.body.dataset.installDelegatedBound = "1";
    document.body.addEventListener("click", (e) => {
      const closeBtn = e.target.closest("#btnInstallClose");
      if (closeBtn){
        e.preventDefault();
        e.stopPropagation();
        dismissInstallUI();
        return;
      }
    });
  }
}

function initInstallUX(){
  // Bind buttons once
  bindInstallButtons();

  // Global delegated handlers to ensure close works even if nodes are re-rendered
  if (!document.body.dataset.installCloseBound){
    document.body.dataset.installCloseBound = "1";
    document.addEventListener("click", (e) => {
      const t = e.target;
      if (t && t.closest){
        if (t.closest("#btnInstallClose")){
          e.preventDefault(); e.stopPropagation();
          dismissInstallUI();
          return;
        }
        if (t.closest("#btnSheetClose") || t.closest("#btnSheetOk") || t.closest("#installHelp .sheetBackdrop")){
          e.preventDefault(); e.stopPropagation();
          const sheet = document.getElementById("installHelp");
          if (sheet) sheet.hidden = true;
          return;
        }
      }
    }, true);

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape"){
        const sheet = document.getElementById("installHelp");
        if (sheet && !sheet.hidden){
          sheet.hidden = true;
          e.preventDefault();
        }
      }
    });
  }

  // If already installed, hide
  if (isStandalone()) { hideInstallUI(); return; }

  // IMPORTANT: do not show install UI on the login gate.
  // We'll show it after login (setSession) or when an existing session is restored.

  // Android/Chrome: capture native prompt
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  // Mark installed
  window.addEventListener("appinstalled", () => {
    setInstallState({ installed:true, installedAt: new Date().toISOString() });
    deferredInstallPrompt = null;
    hideInstallUI();
    toast({ title:"✅ Instalado", message:"TRX Panel ya está en tu móvil", type:"ok" });
  });
}

function scheduleInstallUIAfterLogin(){
  // UI automática deshabilitada: ahora está en la sección APP
  return;
}


async function main() {
  load();
  initTheme();
  initDensity();
  initClock();
  initTimerLoop();

  $("#viewSelect").value = state.view;

  bindModal();
  bindEditModal();
  bindDayModal();
  bindLists();
  bindCmdk();
  bindUx();
  bindDiscordForms();

  initInstallUX();

  // The current app has no offline shell; do not register the removed sw.js.

  // restore session (Supabase)
  let restored = false;
  try {
    const sb = await initSupabaseClient();
    if (sb) {
      const { data } = await sb.auth.getSession();
      if (data?.session?.user) {
        await applySupabaseSession(data.session.user);
        restored = true;
      }
    }
  } catch (e) {
    console.warn("Supabase session restore error", e);
  }

  if (!restored && state.session?.u && state.session?.role) {
    // compatibilidad con sesiones antiguas guardadas localmente
    $("#who").textContent = `${state.session.u} (${state.session.role})`;
    lockByRole(state.session.role);
    showGate(false);
    try { scheduleInstallUIAfterLogin(); } catch {}
  } else if (!restored) {
    showGate(true);
  }

  renderAll();
  if (typeof initExperience === "function") initExperience();
  // Avisos de vencimiento: al arrancar y cada hora (si la app está abierta)
  checkDueNotifications();
  setInterval(checkDueNotifications, 60 * 60 * 1000);
}

document.addEventListener("DOMContentLoaded", main);
