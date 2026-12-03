const D = KalpaAyana;
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const host = window.chrome?.webview;
const wallpaper = new URLSearchParams(location.search).has('wallpaper');
const windowsDarkMode = matchMedia('(prefers-color-scheme: dark)');
const wallpaperArt = '<div class="wallpaper-art"><div class="ambient-wash"></div></div><div class="wallpaper-scrim"></div>';
document.querySelector('.scenery').innerHTML = wallpaperArt;
const messages = new Map();
const navigation = [['overview', 'Today', 'grid'], ['tasks', 'Tasks', 'list'], ['goals', 'Goals', 'target'],
  ['calendar', 'Calendar', 'calendar'], ['ai', 'AI Planner', 'spark'], ['settings', 'Settings', 'settings']];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const e = escapeHtml;
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
let data = D.blank();
let page = 'overview';
let taskFilter = 'all';
let taskSearch = '';
let selectedTask = '';
let shownPlan = '';
let month = new Date();
let selectedDay = D.dateKey();
let scheduleDay = D.dayIndex(new Date());
let scheduleVersion = 'current';
let nativeStatus = host ? 'Starting live wallpaper…' : 'Browser preview';
let hasDesktopClick = false;
let aiKind = 'task';
let aiTask = '';
let aiGoal = '';
let question = '';
let analysis = null;
let busy = false;
let modelNames = [];
let modelStatus = '';
let toastTimer;
let previousDay = D.dateKey();
let lastScheduleMinute = '';
let overdueTimedTasks = '';
let renderedPage = '';
let frameMode = '';
let backgroundImport = 0;
let importingBackground = false;
const timelineHeight = { minimum: 384, initial: 576, maximum: 2400 };
const timelinePadding = 26;
let desktopPlacement = { focusX: 0, focusY: 0, timelineY: 0, timelineHeight: timelineHeight.initial };
let desktopDrag = null;
const timelineDayOffsets = [-2, -1, 0, 1, 2];
let timelineDayOffset = 0;
let timelineTransition = false;
let timelineDate = '';
let wallpaperStateLoaded = false;
let taskLinkFrame = 0;
let rulerPixelRatio = 0;

function request(type, details = {}) {
  if (!host) return Promise.reject(new Error('Open the Windows app to use this feature.'));
  return new Promise((resolve, reject) => {
    const id = D.id();
    messages.set(id, { resolve, reject });
    host.postMessage({ type, id, ...details });
  });
}

host?.addEventListener('message', ({ data: message }) => {
  if (message.type === 'state') {
    data = D.read(message.data);
    if (wallpaper && !wallpaperStateLoaded) {
      timelineDate = '';
      wallpaperStateLoaded = true;
    }
    if (wallpaper && message.placement)
      desktopPlacement = Object.fromEntries(Object.keys(desktopPlacement).map(key =>
        [key, Number.isFinite(message.placement[key]) ? message.placement[key] : desktopPlacement[key]]));
    if (!wallpaper && message.model && data.settings.model !== message.model) {
      data.settings.model = message.model;
      save();
    }
    render();
  } else if (message.type === 'appearance' && wallpaper) {
    data.settings.appearance = D.readAppearance(message.data);
    applyAppearance();
  } else if (message.type === 'desktop') {
    nativeStatus = message.status;
    hasDesktopClick = message.click;
    if (wallpaper || page === 'settings') render();
  } else if (message.type === 'desktop-drag' && wallpaper) {
    dragWallpaper(message);
  } else if (message.type === 'timeline-day' && wallpaper) {
    selectDesktopTimelineDay(message.offset);
  } else if (message.type === 'desktop-deadline' && !wallpaper) {
    void assignDesktopDeadline(message);
  } else if (message.type === 'openTask' && !wallpaper) {
    openTask(data.tasks.find(task => task.id === message.id));
  } else if (message.type === 'openWeek' && !wallpaper) {
    if (dialog.open) dialog.close();
    scheduleVersion = 'current';
    scheduleDay = D.dayIndex(D.addDays(new Date(), message.dayOffset ?? 0));
    navigate('week');
  } else if (message.type === 'reply') {
    const pending = messages.get(message.id);
    messages.delete(message.id);
    if (message.error) {
      if (pending) pending.reject(new Error(message.error));
      else notify(message.error, true);
    } else {
      pending?.resolve(message.data);
    }
  }
});

function save() {
  applyAppearance();
  return request('save', { data }).then(() => true, error => {
    notify(error.message, true);
    return false;
  });
}

async function chooseWorkspace() {
  try {
    const token = await request('choose-workspace');
    if (token) confirm('Import workspace?', 'This replaces the current workspace. KalpaAyana saves a backup first.',
      'confirm-import-workspace', token, 'Import workspace');
  } catch (error) {
    notify(error.message, true);
  }
}

async function transferWorkspace(action, token) {
  try {
    const transferred = await request(action, { data, token });
    if (!transferred) return;
    if (action === 'import-workspace') {
      cancelBackgroundImport();
      analysis = null;
    }
    notify(action === 'export-workspace' ? 'Workspace exported.' : 'Workspace imported. Your previous workspace was backed up.');
  } catch (error) {
    notify(error.message, true);
  }
}

function applyAppearance() {
  const appearance = data.settings.appearance;
  const mode = appearance.mode === 'system' ? (windowsDarkMode.matches ? 'dark' : 'light') : appearance.mode;
  const root = document.documentElement;
  root.dataset.mode = mode;
  root.dataset.background = appearance.background;
  root.style.setProperty('--theme-color', D.themes[appearance.theme]?.color ?? appearance.accent);
  root.style.setProperty('--wallpaper-blur', `${appearance.blur}px`);
  root.style.setProperty('--wallpaper-bleed', `${appearance.blur * 2}px`);
  root.style.setProperty('--preview-blur', `${appearance.blur * .32}px`);
  root.style.setProperty('--preview-bleed', `${appearance.blur * .64}px`);
  if (appearance.image)
    root.style.setProperty('--personal-background', `url("https://background.kalpaayana.example/${appearance.image}")`);
  else root.style.removeProperty('--personal-background');
  if (wallpaper) drawTimelineRuler();
  document.body.classList.toggle('still', !data.settings.animation);
  if (host && !wallpaper && frameMode !== mode) {
    frameMode = mode;
    host.postMessage({ type: 'planner-theme', dark: mode === 'dark' });
  }
}

windowsDarkMode.addEventListener('change', applyAppearance);

function previewAppearance(patch) {
  data.settings.appearance = D.readAppearance({ ...data.settings.appearance, ...patch });
  applyAppearance();
  host?.postMessage({ type: 'appearance-preview', appearance: data.settings.appearance });
}

function changeAppearance(patch) {
  data.settings.appearance = D.readAppearance({ ...data.settings.appearance, ...patch });
  const saved = save();
  render();
  return saved;
}

function cancelBackgroundImport() {
  backgroundImport += 1;
  importingBackground = false;
}

async function importBackground(file) {
  if (!file) return;
  if (file.size > 32 * 1024 * 1024) {
    notify('Choose an image smaller than 32 MB.', true);
    return;
  }
  const attempt = ++backgroundImport;
  importingBackground = true;
  render();
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    try {
      const scale = Math.min(1, 3840 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally { bitmap.close(); }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .92));
    if (blob?.type !== 'image/webp' || blob.size > 8 * 1024 * 1024)
      throw new Error('Choose a smaller PNG, JPEG, or WebP image.');
    if (attempt !== backgroundImport) return;
    const encoded = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    if (attempt !== backgroundImport) return;
    const image = await request('import-background', { encoded });
    if (attempt !== backgroundImport) return;
    importingBackground = false;
    if (await changeAppearance({ background: 'image', image, imageName: file.name }))
      notify('Background applied.');
  } catch (error) {
    if (attempt === backgroundImport) {
      importingBackground = false;
      if (page === 'settings') render();
      notify(error.message || 'KalpaAyana could not open that image.', true);
    }
  }
}

function notify(message, error = false) {
  toast.textContent = message;
  toast.className = `visible${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.className = '', 4100);
}

function button(label, glyph, action, { type = '', id = '', title = '' } = {}) {
  return `<button type="button" class="button ${type}" data-action="${action}" data-id="${e(id)}" ${title ? `title="${e(title)}" aria-label="${e(title)}"` : ''}>${glyph ? icon(glyph, 17) : ''}${e(label)}</button>`;
}

function textButton(label, action, id = '') {
  return `<button class="text-button" type="button" data-action="${action}" data-id="${e(id)}">${e(label)} ${icon('arrow', 16)}</button>`;
}

function tabbar() {
  return `<div class="dock"><nav class="tabbar" aria-label="Planner views">${navigation.map(navButton).join('')}</nav></div>`;
}

function navButton([key, label, glyph]) {
  const current = page === key || (page === 'task' && key === 'tasks') || (page === 'week' && key === 'calendar');
  return `<button class="nav-button${current ? ' selected' : ''}" data-action="nav" data-id="${key}" title="${label}" ${current ? 'aria-current="page"' : ''}>
    ${icon(glyph, 17)}<span>${label}</span></button>`;
}

function topbar() {
  return `<header class="topbar"><div class="brand">
    <span class="brand-mark">${icon('field', 17)}</span><strong>KalpaAyana</strong></div>
    <span class="top-date" data-date></span>
    ${button('', 'monitor', 'desktop', { type: 'bare desktop-button', title: 'Show desktop wallpaper' })}
  </header>`;
}

function heading(title, subtitle, action = '') {
  return `<div class="page-heading"><div><h1>${e(title)}</h1>${subtitle ? `<p>${e(subtitle)}</p>` : ''}</div>${action}</div>`;
}

function sectionTitle(title, glyph, action = '') {
  return `<div class="section-title"><h2>${icon(glyph, 19)}${e(title)}</h2>${action}</div>`;
}

function bar(percent, label = 'Progress') {
  return `<div class="progress-track" role="progressbar" aria-label="${e(label)}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><span style="--progress:${percent}%"></span></div>`;
}

function check(status, id, action, title) {
  return `<button class="check-button${status ? ' checked' : ''}" aria-pressed="${status}" aria-label="${e(title)}" data-action="${action}" data-id="${e(id)}">${status ? icon('check', 14) : ''}</button>`;
}

function dueBadge(task) {
  const days = D.daysUntil(task.due);
  const current = `<span class="due-badge${D.deadlinePassed(task) ? ' late' : days <= 1 ? ' soon' : ''}">${icon('clock', 14)}${e(D.taskDueLabel(task))}</span>`;
  return `<span class="deadline-badges">${current}${missedDeadlineNote(task, 'due-badge late')}</span>`;
}

function missedDeadlineNote(task, classes = 'missed-deadline') {
  const missed = task.missedDeadlines?.at(-1);
  return missed ? `<small class="${classes}">Overdue · ${e(D.deadlineDateLabel(missed))}</small>` : '';
}

function planLetter(key) {
  return `<span class="plan-letter plan-${key.toLowerCase()}">${key}</span>`;
}

function taskRow(task) {
  const goal = data.goals.find(goal => goal.id === task.goal);
  const sub = [goal?.title, D.historyLabel(task.history), task.status === 'blocked' ? 'Blocked' : task.status === 'done' ? 'Completed' : ''].filter(Boolean).join(' · ');
  return `<div class="task-row ${task.status === 'done' ? 'done-row' : ''}">
    ${check(task.status === 'done', task.id, 'complete', `${task.status === 'done' ? 'Reopen' : 'Complete'} ${task.title}`)}
    <button class="row-link" data-action="task" data-id="${e(task.id)}"><strong>${e(task.title)}</strong>${sub ? `<small>${e(sub)}</small>` : ''}${missedDeadlineNote(task)}</button>
    <span class="priority ${task.priority}"><i></i>${D.priorities[task.priority]}</span>
    <span class="row-date${D.deadlinePassed(task) && task.status !== 'done' ? ' late-text' : ''}">${task.due ? e(D.deadlineDateLabel(task)) : '—'}</span>
    ${button('', 'chevron', 'task', { type: 'bare arrow-button', id: task.id, title: `Open ${task.title}` })}
  </div>`;
}

function goalRow(goal) {
  const progress = D.goalProgress(goal, data.tasks);
  return `<button class="goal-row ${goal.color === 'purple' ? 'purple' : ''}" data-action="goal-detail" data-id="${e(goal.id)}">
    <span class="goal-icon">${icon('target', 19)}</span><span class="goal-body"><strong>${e(goal.title)}</strong>${bar(progress.percent, goal.title)}</span>
    <span class="goal-percent">${progress.percent}%</span></button>`;
}

function deadlineRow(task) {
  const date = D.parseDate(task.due);
  const overdue = D.deadlinePassed(task);
  return `<button class="deadline-row" data-action="task" data-id="${e(task.id)}">
    <span class="date-tile${overdue ? ' date-late' : ''}"><small>${date.toLocaleDateString(undefined, { month: 'short' })}</small><strong>${date.getDate()}</strong></span>
    <span class="deadline-name"><strong>${e(task.title)}</strong><small class="${overdue ? 'late-text' : ''}">${e(D.taskDueLabel(task))}</small>${missedDeadlineNote(task)}</span>
    ${icon('chevron', 17)}</button>`;
}

function empty(message, action = '') {
  return `<div class="empty"><p>${e(message)}</p>${action}</div>`;
}

function hasSchedule() {
  return Boolean(data.week?.current?.length);
}

function timeRange(block) {
  return block.end ? `${D.timeLabel(block.start)} – ${D.timeLabel(block.end)}${D.overnight(block) ? ' · next day' : ''}` : D.timeLabel(block.start);
}

function timeline(blocks, emptyText, editable = false) {
  return blocks.length ? `<ol class="timeline">${blocks.map(block => `<li class="timeline-item${block.active ? ' on-now' : ''}">
    <span class="time-dot" data-kind="${e(block.kind)}"></span>
    <div><div class="time-caption">${e(timeRange(block))}${block.active ? '<span class="now-tag">Now</span>' : ''}</div>
    <strong>${e(block.title)}</strong></div>
    ${editable ? button('', 'edit', 'edit-block', { type: 'bare', id: block.rowIndex, title: `Edit ${block.title}` }) : ''}
  </li>`).join('')}</ol>` : empty(emptyText);
}

function overview() {
  const pending = D.nextTasks(data.tasks);
  const deadlines = pending.filter(task => task.due);
  const today = deadlines.filter(task => D.daysUntil(task.due) === 0).length;
  const overdue = deadlines.filter(task => D.deadlinePassed(task)).length;
  const active = pending[0];
  const progress = active ? D.progress(active) : null;
  const linked = active && data.goals.find(goal => goal.id === active.goal);
  const overviewDetail = pending.length ? [`${pending.length} open`, today ? `${today} due today` : '', overdue ? `${overdue} overdue` : ''].filter(Boolean).join(' · ') : '';
  return `${heading('Today', overviewDetail, button('New task', 'plus', 'new-task', { type: 'primary' }))}
    <div class="dashboard-grid">
      <section class="panel focus">
        ${sectionTitle('In focus', 'flag', active ? textButton('Open task', 'task', active.id) : '')}
        ${active ? `<div class="focus-main"><div><h3>${e(active.title)}</h3>
          <p>${linked ? e(linked.title) : e(D.statuses[active.status])}</p></div>${dueBadge(active)}</div>
          <div class="progress-label"><span>${progress.done} of ${plural(progress.total, 'step')} complete</span><strong>${progress.percent}%</strong></div>
          ${bar(progress.percent)}
          <div class="plan-previews">${['A', 'B'].map(key => `<button class="plan-preview" data-action="task-plan" data-id="${e(active.id)}" data-plan="${key}">
            ${planLetter(key)}<span><small>Plan ${key}${active.plans[key].steps.length ? ` · ${D.duration(D.remaining(active.plans[key]))} left` : ''}</small><strong>${e(active.plans[key].title)}</strong></span>
            ${active.active === key ? '<i class="local-dot" title="Active plan"></i>' : icon('chevron', 14)}
          </button>`).join('')}</div>` : empty('Your next task will show here.', textButton('Create a task', 'new-task'))}
      </section>
      <section class="panel today-agenda">${hasSchedule() ? `${sectionTitle('Today’s schedule', 'calendar', textButton('Week', 'nav', 'week'))}
        <div id="today-timeline">${timeline(D.upcomingBlocks(data.week.current).slice(0, 3), 'Today’s schedule is complete.')}</div>`
        : `${sectionTitle('Deadlines', 'calendar', textButton('Calendar', 'nav', 'calendar'))}
        <div class="deadline-list">${deadlines.length ? deadlines.slice(0, 3).map(deadlineRow).join('') : empty('No upcoming deadlines.')}</div>`}
      </section>
    </div>
    ${hasSchedule() && pending.length > 1 ? `<section class="panel today-queue">${sectionTitle('Other open tasks', 'list', textButton('All tasks', 'nav', 'tasks'))}
      ${pending.slice(1, 4).map(taskRow).join('')}</section>` : ''}
    ${data.tasks.some(task => task.sample) || data.goals.some(goal => goal.sample) ? `<div class="sample-note"><button data-action="clear-demo">Remove sample items</button></div>` : ''}`;
}

function tasks() {
  return `${heading('Tasks', '', button('New task', 'plus', 'new-task', { type: 'primary' }))}
    <section class="panel listing">
      <div class="list-tools"><div class="segments" aria-label="Filter tasks">${[['all', 'All'], ['due', 'With deadline'], ['undated', 'No deadline'], ['active', 'In progress'], ['blocked', 'Blocked'], ['done', 'Completed']].map(([value, label]) =>
        `<button class="${taskFilter === value ? 'selected' : ''}" aria-pressed="${taskFilter === value}" data-action="filter" data-id="${value}">${label}</button>`).join('')}</div>
        <label class="search">${icon('search', 17)}<input type="search" id="task-search" placeholder="Search tasks" aria-label="Search tasks" value="${e(taskSearch)}"></label></div>
      <div id="task-results" class="task-list">${taskResults()}</div>
    </section>`;
}

function taskResults() {
  const search = taskSearch.trim().toLowerCase();
  const matchesFilter = task => taskFilter === 'all'
    || (taskFilter === 'due' && task.due && task.status !== 'done')
    || (taskFilter === 'undated' && !task.due && task.status !== 'done')
    || taskFilter === task.status;
  const list = [...D.nextTasks(data.tasks), ...data.tasks.filter(task => task.status === 'done')].filter(task =>
    matchesFilter(task) && (!search || `${task.title} ${task.notes} ${data.goals.find(goal => goal.id === task.goal)?.title ?? ''}`.toLowerCase().includes(search)));
  return list.length ? list.map(taskRow).join('') : empty('No tasks match this view.');
}

function taskDetails() {
  const task = data.tasks.find(item => item.id === selectedTask);
  if (!task) return tasks();
  const key = shownPlan || task.active;
  const plan = D.planOf(task, key);
  const forecast = D.estimate(task, data, key);
  const completed = plan.steps.filter(step => step.done).length;
  const goal = data.goals.find(item => item.id === task.goal);
  const blocked = task.status === 'blocked' && task.active !== 'B' && task.plans.B.steps.length;
  return `<button class="back-link" data-action="nav" data-id="tasks">${icon('left', 16)} All tasks</button>
    ${heading(task.title, goal?.title ?? '', button('Edit task', 'edit', 'edit-task', { type: 'secondary', id: task.id }))}
    <div class="detail-meta">${dueBadge(task)}<span class="priority ${task.priority}"><i></i>${D.priorities[task.priority]} priority</span>
      ${task.history ? `<span class="task-history">${e(D.historyLabel(task.history))}</span>` : ''}
      <label class="inline-label">Status <select id="task-status">${Object.entries(D.statuses).map(([value, label]) => `<option value="${value}" ${task.status === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div>
    ${task.missedDeadlines?.length > 1 ? `<details class="deadline-history">
      <summary>Missed deadlines</summary><ul>${task.missedDeadlines.map(old => `<li>${e(D.deadlineDateLabel(old))}</li>`).join('')}</ul>
    </details>` : ''}
    ${task.notes ? `<p class="task-notes">${e(task.notes)}</p>` : ''}
    ${blocked ? `<div class="notice">${icon('alert', 19)}<span>Plan A is blocked. Plan B is ready to review.</span>${textButton('Review Plan B', 'show-plan', 'B')}</div>` : ''}
    <div class="detail-grid">
      <section class="panel plan-detail">
        <div class="plan-tabs" aria-label="Task plans">${['A', 'B'].map(value => `<button class="${value === key ? 'selected' : ''}" aria-pressed="${value === key}" data-action="show-plan" data-id="${value}">
          ${planLetter(value)} <strong>Plan ${value}</strong> ${value === task.active ? '<span class="active-label">Active</span>' : ''}</button>`).join('')}</div>
        <div class="plan-heading"><div><h2>${e(plan.title)}</h2><p>${completed} of ${plural(plan.steps.length, 'step')} complete</p></div>${button('Edit plan', 'edit', 'edit-plan', { type: 'secondary', id: key })}</div>
        ${plan.trigger || plan.outcome ? `<div class="plan-outcomes">${plan.trigger ? `<div><strong>When to use</strong><p>${e(plan.trigger)}</p></div>` : ''}${plan.outcome ? `<div><strong>Expected outcome</strong><p>${e(plan.outcome)}</p></div>` : ''}</div>` : ''}
        <div class="steps">${plan.steps.length ? plan.steps.map((step, index) => `<div class="step-row">
          ${check(step.done, step.id, 'step', `${step.done ? 'Reopen' : 'Complete'} ${step.text}`)}
          <span class="step-text ${step.done ? 'complete-text' : ''}">${e(step.text)}</span><small>${D.duration(step.minutes)}</small>
          ${button('', 'edit', 'edit-step', { type: 'bare', id: step.id, title: `Edit step ${index + 1}` })}
        </div>`).join('') : empty('Add steps with time estimates to build this plan.')}</div>
        <div class="plan-actions">${button('Add step', 'plus', 'add-step', { type: 'secondary' })}
          ${task.active !== key ? button(`Activate Plan ${key}`, 'branch', 'activate', { type: 'primary', id: key }) : ''}</div>
      </section>
      <section class="panel forecast">
        ${sectionTitle('Deadline estimate', 'clock')}
        ${forecastDetails(forecast)}
        ${button('Analyze task', 'spark', 'analyze-task', { type: 'secondary accent', id: task.id })}
      </section>
    </div>`;
}

function forecastDetails(forecast) {
  return `<div class="forecast-details"><div><span>Deadline risk</span><strong class="risk ${forecast.risk.toLowerCase()}">${forecast.risk}</strong></div>
    <div><span>Remaining effort</span><strong>${D.duration(forecast.minutes)}</strong></div>
    <div><span>Estimated finish</span><strong>${forecast.completion ? e(D.shortDate.format(D.parseDate(forecast.completion))) : '—'}</strong></div></div>
    ${forecast.next ? `<div class="next-step"><small>Next step</small><p>${e(forecast.next)}</p></div>` : ''}
    <p class="muted estimate-note">${forecast.scheduled
      ? `${D.duration(forecast.available)} of scheduled work time before the deadline.`
      : `Uses ${data.settings.hours} planning hours per day and the effort on tasks due first.`}</p>`;
}

function goals() {
  return `${heading('Goals', '', button('New goal', 'plus', 'new-goal', { type: 'primary' }))}
    <div class="goal-grid">${data.goals.length ? data.goals.map(goal => {
      const progress = D.goalProgress(goal, data.tasks);
      return `<section class="panel goal-card ${goal.color === 'purple' ? 'purple' : ''}">
        <span class="goal-icon">${icon('target', 23)}</span><h2>${e(goal.title)}</h2>${goal.notes ? `<p>${e(goal.notes)}</p>` : ''}
        <div class="progress-label"><span>${progress.done} of ${plural(progress.total, 'task')} complete</span><strong>${progress.percent}%</strong></div>${bar(progress.percent)}
        <div class="goal-card-footer"><span>${e(D.dueLabel(goal.due))}</span>${textButton('Open goal', 'goal-detail', goal.id)}</div></section>`;
    }).join('') : `<section class="panel">${empty('Your goals will show here.', textButton('Create a goal', 'new-goal'))}</section>`}</div>`;
}

function calendarTabs(selected) {
  return `<div class="segments calendar-tabs" aria-label="Calendar views">
    ${[['calendar', 'Deadlines'], ['week', 'Weekly schedule']].map(([view, label]) => `<button data-action="nav" data-id="${view}"
      aria-pressed="${selected === view}" class="${selected === view ? 'selected' : ''}">${label}</button>`).join('')}</div>`;
}

function weeklySchedule() {
  const previous = scheduleVersion === 'previous';
  const now = new Date();
  const currentDay = D.dayIndex(now);
  const rows = data.week?.[scheduleVersion];
  const blocks = D.blocksFor(rows, scheduleDay);
  const activeRows = new Set(!previous && scheduleDay === currentDay
    ? D.upcomingBlocks(rows, now).filter(block => block.active && !block.carry).map(block => block.rowIndex) : []);
  blocks.forEach(block => { block.active = activeRows.has(block.rowIndex); });
  return `${heading('Weekly schedule', '', calendarTabs('week'))}
    <div class="week-days" aria-label="Day of the week">${D.weekdays.map((day, index) => `<button type="button" data-action="week-day" data-id="${index}"
      class="${scheduleDay === index ? 'selected' : ''}" aria-pressed="${scheduleDay === index}" aria-label="${day}${index === currentDay ? ', today' : ''}">
      <span>${day.slice(0, 3)}</span>${index === currentDay ? '<i aria-hidden="true"></i>' : ''}</button>`).join('')}</div>
    <section class="panel week-timeline${previous ? '' : ' editable'}"><div class="section-title week-heading"><h2>${D.weekdays[scheduleDay]}</h2>
      <div class="week-actions">
        ${data.week?.previous?.length ? `<div class="segments" aria-label="Schedule version">${[['current', 'Current'], ['previous', 'Previous']].map(([version, label]) =>
          `<button class="${scheduleVersion === version ? 'selected' : ''}" aria-pressed="${scheduleVersion === version}" data-action="week-version" data-id="${version}">${label}</button>`).join('')}</div>
        ` : ''}
        ${previous ? '' : button('Add block', 'plus', 'add-block', { type: 'primary' })}
      </div></div>
      ${timeline(blocks, 'No blocks for this day.', !previous)}
    </section>`;
}

function calendar() {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const startingDay = D.addDays(first, -(first.getDay() + 6) % 7);
  const today = D.dateKey();
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = D.addDays(startingDay, index);
    const key = D.dateKey(date);
    const due = data.tasks.filter(task => task.due === key);
    const dueGoals = data.goals.filter(goal => goal.due === key);
    return `<button class="calendar-day ${date.getMonth() !== month.getMonth() ? 'other' : ''} ${key === today ? 'today' : ''} ${selectedDay === key ? 'chosen' : ''}"
      data-action="day" data-id="${key}" aria-pressed="${selectedDay === key}" aria-label="${e(D.longDate.format(date))}, ${plural(due.length + dueGoals.length, 'deadline')}">
      <span>${date.getDate()}</span>${due.length + dueGoals.length ? `<i>${due.length + dueGoals.length}</i>` : ''}</button>`;
  });
  const due = data.tasks.filter(task => task.due === selectedDay);
  const dueGoals = data.goals.filter(goal => goal.due === selectedDay);
  return `${heading('Calendar', '', calendarTabs('calendar'))}
    <div class="detail-grid calendar-grid"><section class="panel calendar-panel">
      <div class="month-controls"><h2>${e(D.monthDate.format(month))}</h2><div>
        ${button('Today', '', 'today', { type: 'secondary' })}
        ${button('', 'left', 'month', { type: 'bare', id: '-1', title: 'Previous month' })}
        ${button('', 'chevron', 'month', { type: 'bare', id: '1', title: 'Next month' })}</div></div>
      <div class="calendar-cells">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => `<span class="weekday">${day}</span>`).join('')}${days.join('')}</div>
    </section><section class="panel day-agenda">${sectionTitle(D.longDate.format(D.parseDate(selectedDay)), 'calendar',
      button('', 'plus', 'new-task', { type: 'bare', id: selectedDay, title: 'New task for this date' }))}
      ${due.length || dueGoals.length ? due.map(deadlineRow).join('') + dueGoals.map(goalRow).join('') : empty('No deadlines on this day.')}
    </section></div>`;
}

function planner() {
  const isGoal = aiKind === 'goal';
  const options = isGoal ? data.goals : data.tasks;
  const target = options.find(item => item.id === (isGoal ? aiGoal : aiTask));
  const selected = analysis?.kind === aiKind && analysis?.target === target?.id ? analysis : null;
  const result = selected?.result;
  const forecast = target && (isGoal ? D.goalProgress(target, data.tasks) : D.estimate(target, data));
  return `${heading('AI Planner', '')}
    <div class="detail-grid ai-grid">
      <section class="panel ai-input">
        ${sectionTitle('Analysis setup', 'spark')}
        <form id="ai-form">
          <div class="form-grid"><label>Analyze <select id="ai-kind"><option value="task">Task</option><option value="goal" ${isGoal ? 'selected' : ''}>Goal</option></select></label>
          <label>${isGoal ? 'Goal' : 'Task'} <select id="ai-task" required><option value="">Choose a ${aiKind}</option>${options.map(item => `<option value="${e(item.id)}" ${item.id === target?.id ? 'selected' : ''}>${e(item.title)}</option>`).join('')}</select></label></div>
          <label>Question (optional) <textarea id="ai-question" rows="3" maxlength="500" placeholder="What can I cut if the deadline moves up?">${e(question)}</textarea></label>
          <div class="ai-controls">
            <button type="submit" class="button primary" ${busy || !target || !data.settings.model ? 'disabled' : ''}>${icon('spark', 17)}${busy ? 'Analyzing…' : 'Run AI analysis'}</button>
            ${data.settings.model ? `<small>${e(data.settings.model)}</small>` : textButton('Connect Ollama', 'nav', 'settings')}
          </div>
        </form>
      </section>
      <section class="panel forecast">
        ${sectionTitle(isGoal ? 'Goal progress' : 'Deadline estimate', isGoal ? 'target' : 'clock')}
        ${forecast ? (isGoal ? `<div class="progress-label"><span>${forecast.done} of ${plural(forecast.total, 'linked task')} complete</span><strong>${forecast.percent}%</strong></div>
          ${bar(forecast.percent)}<p class="muted estimate-note">${e(D.dueLabel(target.due))}</p>` : forecastDetails(forecast)) : empty(`Choose a ${aiKind} to see its current status.`)}
      </section>
    </div>
    ${busy ? '<div class="notice" role="status">Analyzing locally…</div>' : ''}
    ${selected?.error ? `<div class="notice error-panel" role="alert">${icon('alert', 19)}${e(selected.error)}</div>` : ''}
    ${result ? `<section class="panel ai-result">
      ${sectionTitle('AI analysis', 'spark')}<p class="analysis-summary">${e(result.summary)}</p>
      <div class="analysis-meta"><span class="risk ${result.risk.toLowerCase()}">${result.risk} risk</span>${result.next ? `<span>Next step · ${e(result.next)}</span>` : ''}</div>
      <div class="suggestion-grid">${['A', 'B'].map(key => suggestion(key, result[`plan${key}`], isGoal)).join('')}</div>
      ${isGoal ? `<div class="plan-actions">${button('Create linked task with both plans', 'plus', 'task-from-goal', { type: 'primary', id: target.id })}</div>` : ''}
    </section>` : ''}`;
}

function suggestion(key, plan, isGoal) {
  return `<div class="suggestion"><h3>${planLetter(key)}${e(plan.title)}</h3>
    <dl><dt>When to use</dt><dd>${e(plan.trigger || 'Review with your task context.')}</dd><dt>Expected outcome</dt><dd>${e(plan.outcome || 'Review with your task context.')}</dd></dl>
    <ol>${plan.steps.map(step => `<li>${e(step.text)} <small>${D.duration(step.minutes)}</small></li>`).join('')}</ol>
    ${isGoal ? '' : button(`Use as Plan ${key}`, 'branch', 'apply-plan', { type: 'secondary', id: key })}</div>`;
}

function appearancePanel() {
  const { mode, background, theme, accent, blur, image, imageName } = data.settings.appearance;
  return `<section class="panel appearance-panel">
    ${sectionTitle('Appearance', 'monitor', button('Reset appearance', '', 'reset-appearance', { type: 'accent appearance-reset' }))}
    <div class="appearance-layout">
      <div class="appearance-preview-column">
        <div class="wallpaper-frame appearance-preview" aria-hidden="true">
          ${wallpaperArt}
          <div class="preview-widgets">
            <div class="preview-clock" data-preview-time></div>
            <div class="preview-focus">${icon('flag', 12)} In focus<span></span><span></span></div>
          </div>
        </div>
        <label class="blur-setting" for="wallpaper-blur">
          <span>Background blur</span><output id="blur-value" for="wallpaper-blur">${blur} px</output>
          <input type="range" id="wallpaper-blur" min="0" max="${D.maximumBlur}" value="${blur}">
        </label>
        <fieldset class="mode-setting">
          <legend>Light and dark mode</legend>
          <div class="mode-options segments">
            ${Object.entries(D.modes).map(([key, label]) =>
              `<button type="button" data-action="appearance-mode" data-id="${key}" aria-pressed="${mode === key}"
                class="${mode === key ? 'selected' : ''}">${label}</button>`).join('')}
          </div>
        </fieldset>
      </div>
      <div class="appearance-controls">
        <fieldset>
          <legend>Background</legend>
          <div class="background-options">
            ${Object.entries(D.backgrounds).filter(([key]) => key !== 'image' || image).map(([key, label]) =>
              `<button type="button" data-action="appearance-background" data-id="${key}" aria-pressed="${background === key}"
                ${key === 'image' ? `title="${e(imageName)}"` : ''}><span class="background-sample ${key}"></span>${label}</button>`).join('')}
          </div>
          <div class="background-import">
            <button type="button" class="button secondary" data-action="choose-background" ${importingBackground ? 'disabled' : ''}>
              ${icon('plus', 16)}${importingBackground ? 'Importing…' : 'Choose image…'}
            </button>
            <span class="image-caption" title="${e(background === 'image' ? imageName : '')}">${background === 'image' && imageName ? e(imageName) : 'PNG, JPEG, or WebP'}</span>
            <input id="background-file" aria-label="Wallpaper image" type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" hidden>
          </div>
        </fieldset>
        <fieldset>
          <legend>Color theme</legend>
          <div class="theme-options">
            ${Object.entries(D.themes).map(([key, { label, color }]) =>
              `<button type="button" data-action="appearance-theme" data-id="${key}" aria-pressed="${theme === key}">
                <span class="theme-swatch" style="--swatch:${color}"></span>${label}
              </button>`).join('')}
            ${Pickers.color(accent, theme === 'custom')}
          </div>
        </fieldset>
      </div>
    </div>
  </section>`;
}

function settings() {
  const s = data.settings;
  return `${heading('Settings', '')}
    <div class="settings-grid">
      ${appearancePanel()}
      <section class="panel settings-panel">
        ${sectionTitle('Desktop', 'monitor')}
        <div class="setting-detail"><strong>Wallpaper status</strong><small>${e(nativeStatus)}</small></div>
        <div class="setting-detail"><strong>Open planner</strong><small>${hasDesktopClick ? 'Middle-click a card on the desktop or use the KalpaAyana tray icon.' : 'Use the KalpaAyana tray icon.'}</small></div>
        ${hasDesktopClick ? '<div class="setting-detail"><strong>Timeline gestures</strong><small>Middle-drag from the time scale to a task card to set its deadline. Ctrl+middle-drag down to stretch the scale or up to shrink it. Middle-drag the rest of the timeline to switch days or scroll.</small></div>' : ''}
        <label class="setting-toggle"><span><strong>Ambient motion</strong><small>Slow movement in the Ambient background</small></span><input id="toggle-animation" type="checkbox" role="switch" ${s.animation ? 'checked' : ''}></label>
        <label class="setting-toggle"><span><strong>Deadline reminders</strong><small>Notify tomorrow, today, and when overdue</small></span><input id="toggle-notifications" type="checkbox" role="switch" ${s.notifications ? 'checked' : ''}></label>
      </section>
      <section class="panel settings-panel">
        ${sectionTitle('Local AI · Ollama', 'spark')}
        <p class="muted">KalpaAyana gives your local Ollama model the selected task or goal, linked planning details, and workload totals when you run an analysis.</p>
        <form id="model-form">
          <label>Model name <input name="model" value="${e(s.model)}" maxlength="200" placeholder="Installed Ollama model" autocomplete="off"></label>
          ${modelNames.length ? `<label>Installed models <select id="installed-model"><option value="">Choose a model</option>
            ${modelNames.map(model => `<option value="${e(model)}">${e(model)}</option>`).join('')}
          </select></label>` : ''}
          <div class="form-buttons"><button type="submit" class="button primary">Save model</button>${button('Find models', 'refresh', 'models', { type: 'secondary' })}</div>
          ${modelStatus ? `<p class="muted" role="status">${e(modelStatus)}</p>` : ''}
        </form>
      </section>
      <section class="panel settings-panel">
        ${sectionTitle('Forecasts', 'clock')}
        <form id="hours-form"><label>Planning hours per day <input type="number" name="hours" min="0.5" max="16" step="0.5" required value="${s.hours}"></label>
        <button type="submit" class="button secondary">Save hours</button></form>
      </section>
      <section class="panel settings-panel">
        ${sectionTitle('Workspace transfer', 'list')}
        <p class="muted">Export your tasks, plans, weekly schedule, and appearance to a .kalpaayana file you can import on another PC.</p>
        <div class="form-buttons">
          ${button('Export workspace', 'arrowdown', 'export-workspace', { type: 'secondary' })}
          ${button('Import workspace', 'arrowup', 'import-workspace', { type: 'secondary' })}
        </div>
      </section>
      <section class="panel settings-panel">
        ${sectionTitle('Sample data', 'list')}
        <p class="muted">Remove the starter tasks and goals when you’re ready to use your own.</p>
        ${button('Remove samples', 'trash', 'clear-demo', { type: 'secondary' })}
      </section>
    </div>`;
}

function desktopTimeline(now = new Date()) {
  const relativeLabels = { '-1': 'Yesterday', 0: 'Today’s timeline', 1: 'Tomorrow' };
  const selectedIndex = timelineDayOffsets.indexOf(timelineDayOffset);
  const selectedDate = D.addDays(now, timelineDayOffset);
  return `<section class="wall-timeline" style="--timeline-position:${selectedIndex}" aria-label="Timeline for ${e(D.longDate.format(selectedDate))}">
    <div class="wall-timeline-days" role="group" aria-label="Timeline day" data-desktop-drag="timeline">
      <div class="wall-timeline-day-strip">
        ${timelineDayOffsets.map((offset, index) => {
          const date = D.addDays(now, offset);
          const label = relativeLabels[offset] ?? D.weekdays[D.dayIndex(date)];
          const selected = index === selectedIndex;
          return `<div class="wall-timeline-day" style="--timeline-page-index:${index}">
            <time datetime="${D.dateKey(date)}">${e(D.shortDate.format(date))}</time>
            <button type="button" data-day-offset="${offset}" data-desktop-view="${selected ? 'week' : 'timeline-day'}"
              data-desktop-action="" aria-pressed="${selected}">${offset === 0 ? '<span class="day-label-wide">Today’s timeline</span><span class="day-label-compact">Today</span>' : e(label)}</button>
          </div>`;
        }).join('')}
      </div>
    </div>
    ${desktopTimelineDay(now, timelineDayOffset)}
  </section>`;
}

function desktopTimelineDay(now, offset) {
  const day = D.addDays(now, offset);
  const date = D.dateKey(day);
  const today = offset === 0;
  const deadlines = (offset < 0 ? data.tasks : D.nextTasks(data.tasks)).filter(task => task.due === date);
  const schedule = data.week?.current;
  if (!today) day.setHours(0, 0, 0, 0);
  const upcoming = D.upcomingBlocks(schedule, day);
  const upcomingByRow = new Map(upcoming.filter(block => !block.carry).map(block => [block.rowIndex, block]));
  const blocks = D.blocksFor(schedule, D.dayIndex(day));
  const carry = D.blocksFor(schedule, D.dayIndex(D.addDays(day, -1)))
    .filter(block => D.validTime(block.end) && D.overnight(block) && block.end !== '00:00')
    .map(block => ({ ...block, carry: true }));
  const activeCarry = new Map(upcoming.filter(block => block.carry).map(block => [block.rowIndex, block]));
  const deadlineEntries = deadlines.map(task => ({
    title: task.title,
    time: D.validTime(task.dueTime) ? task.dueTime : '',
    label: D.validTime(task.dueTime) ? D.timeLabel(task.dueTime) : task.dueMode === 'eod' ? 'Due EOD' : 'Due',
    overdue: D.deadlinePassed(task, now) && task.status !== 'done',
    kind: 'deadline', task: task.id, glyph: 'flag'
  }));
  const missedEntries = data.tasks.flatMap(task => (task.missedDeadlines ?? [])
    .filter(old => old.due === date && !deadlineEntries.some(entry => entry.task === task.id && entry.time === (old.dueTime || '')))
    .map(old => ({
      title: task.title, time: D.validTime(old.dueTime) ? old.dueTime : '',
      label: D.validTime(old.dueTime) ? D.timeLabel(old.dueTime) : old.dueMode === 'eod' ? 'EOD' : 'Due',
      overdue: true, kind: 'missed', task: task.id, glyph: 'flag'
    })));
  const entries = [
    ...[...carry, ...blocks].map(block => ({
      title: block.title, time: block.carry ? '00:00' : block.start,
      label: block.carry ? 'From yesterday' : D.timeLabel(block.start), kind: block.kind,
      end: D.validTime(block.end) ? block.end : '',
      carry: block.carry, nextDay: !block.carry && D.overnight(block),
      current: today && (block.carry ? activeCarry.get(block.rowIndex) : upcomingByRow.get(block.rowIndex)),
      view: 'week', glyph: 'calendar'
    })),
    ...deadlineEntries, ...missedEntries
  ].sort((a, b) => (a.time || '24:00').localeCompare(b.time || '24:00'));
  return `<div class="wall-timeline-page" data-day-offset="${offset}">
    <div class="wall-timeline-scroll" data-desktop-drag="scroll">
      <div class="wall-timeline-plot" data-timeline-date="${date}" style="--timeline-padding:${timelinePadding}px">
      <div class="wall-timeline-ruler" data-desktop-drag="deadline" aria-hidden="true">
        <canvas class="wall-timeline-rail"></canvas>
        <svg class="wall-timeline-durations"></svg>
      </div>
      <ol class="wall-timeline-track">${entries.map(entry => `<li class="wall-timeline-entry" data-kind="${e(entry.kind)}"
        ${entry.time ? `data-start="${D.minutesOf(entry.time)}"` : ''}
        ${entry.end ? `data-end="${D.minutesOf(entry.end)}"` : ''}${entry.nextDay ? ' data-next-day' : ''}
        ${entry.current?.active ? 'data-now' : ''}${entry.view && (offset < 0 || (today && !entry.current)) ? ' data-past' : ''}${entry.overdue ? ' data-overdue' : ''}>
      ${desktopTimelineTime(entry)}
      <span class="wall-point-branch" aria-hidden="true"></span>
      <span class="wall-timeline-marker">${icon(entry.glyph, 12)}</span>
      <button type="button" class="wall-timeline-card" title="${e(entry.title)}"
        data-desktop-action="${e(entry.task || '')}" data-desktop-view="${entry.view || ''}" data-day-offset="${offset}">
        <strong>${e(entry.title)}</strong>${entry.overdue ? '<span class="now-tag missed-deadline">Overdue</span>' : entry.current?.active ? '<span class="now-tag">Now</span>' : ''}
        ${hasDesktopClick ? icon('chevron', 13) : ''}
      </button>
      </li>`).join('')}</ol>
      ${today ? '<div class="wall-timeline-now" hidden><span class="wall-now-label"><span>Now</span> <time aria-label="Current time"></time></span></div>' : ''}
      </div>
    </div>
  </div>`;
}

function desktopTimelineTime(entry) {
  if (!entry.time) return `<span class="wall-timeline-time">${e(entry.label)}</span>`;
  if (!entry.end) return `<time datetime="${e(entry.time)}" class="wall-timeline-time">${e(entry.label)}</time>`;

  return `<span class="wall-timeline-time wall-timeline-range">
    ${entry.carry ? `<span>${e(entry.label)}</span>` : `<time datetime="${e(entry.time)}">${e(entry.label)}</time>`}
    <span class="wall-timeline-range-end">${entry.carry ? 'Ends' : '–'} <time datetime="${e(entry.end)}">${e(D.timeLabel(entry.end))}</time></span>
    ${entry.nextDay ? '<small>next day</small>' : ''}
  </span>`;
}

function desktop() {
  const pending = D.nextTasks(data.tasks);
  const focus = pending[0];
  const viewedDate = D.dateKey(D.addDays(new Date(), timelineDayOffset));
  const queue = pending.slice(1);
  const additional = [...queue.filter(task => task.due === viewedDate), ...queue.filter(task => task.due !== viewedDate)].slice(0, 3);
  const goal = focus && data.goals.find(item => item.id === focus.goal);
  return `<svg class="desktop-task-links" aria-hidden="true"></svg><svg class="desktop-deadline-drag" aria-hidden="true"><path/></svg>
    <output class="desktop-deadline-time" hidden></output><div class="desktop-widgets" data-desktop-drag="focus">
    <p class="desktop-date" data-date></p>
    <div class="desktop-time" data-clock><span class="clock-hours"></span><span class="clock-period"></span></div>
    <section class="panel wall-focus"${focus ? ` data-linked-task="${e(focus.id)}"` : ''}>
      ${focus ? `<div class="wall-focus-content" data-desktop-action="${e(focus.id)}">
        <div class="wall-focus-header"><span>${icon('flag', 16)} In focus</span>${dueBadge(focus)}</div>
        <h2>${e(focus.title)}</h2>${goal ? `<p class="wall-goal">${e(goal.title)}</p>` : ''}
        <div class="wall-plan">
          ${planLetter(focus.active)}<div><small>Active plan</small><strong>${e(D.planOf(focus).title)}</strong></div>
          ${D.planOf(focus).steps.length ? `<span>${D.duration(D.remaining(D.planOf(focus)))} left</span>` : ''}
          ${hasDesktopClick ? icon('chevron', 16) : ''}
        </div>
        ${D.progress(focus).done ? bar(D.progress(focus).percent) : ''}
      </div>` : `${sectionTitle('In focus', 'flag')}${empty('No open tasks.') }`}
    </section>
    ${additional.length ? `<div class="wall-task-stack">${additional.map(task => `<button type="button" class="panel wall-task-card"
      data-desktop-action="${e(task.id)}" data-linked-task="${e(task.id)}">
      <span class="wall-task-card-icon">${icon(task.due ? 'flag' : 'list', 16)}</span>
      <span class="wall-task-card-text"><strong>${e(task.title)}</strong><small>${e(D.taskDueLabel(task))}</small>${missedDeadlineNote(task)}</span>
      ${hasDesktopClick ? icon('chevron', 14) : ''}
    </button>`).join('')}</div>` : ''}
  </div><div id="wall-timeline">${desktopTimeline()}</div>`;
}

function restoreTimelineScroll(top) {
  const list = document.querySelector('.wall-timeline-scroll');
  if (!list) return;
  layoutDesktopTimeline();
  if (top != null) list.scrollTop = top;
  updateTimelineNow(new Date(), top == null);
  updateTimelineScrollEdges(list);
  queueDesktopTaskLinks();
  timelineDate = D.dateKey();
}

function layoutDesktopTimeline() {
  const plot = document.querySelector('.wall-timeline-plot');
  if (!plot) return;
  const height = Math.max(timelineHeight.minimum, Math.min(timelineHeight.maximum, desktopPlacement.timelineHeight));
  plot.style.setProperty('--timeline-height', `${height}px`);
  const available = [0, 0];
  let nextRow = 0;
  let untimed = 0;
  [...plot.querySelectorAll('.wall-timeline-entry')].forEach((row, index) => {
    const point = row.dataset.start === undefined ? timelinePadding + height + 48 + 40 * untimed++
      : timelinePadding + height * Number(row.dataset.start) / 1440;
    const preferred = index % 2;
    const side = Math.max(point, available[preferred]) <= Math.max(point, available[1 - preferred]) ? preferred : 1 - preferred;
    const branch = Math.max(point, available[side], nextRow);
    available[side] = branch + 48;
    nextRow = branch + 35;
    const difference = point - branch;
    row.dataset.side = side === 0 ? 'right' : 'left';
    row.style.top = `${branch}px`;
    row.style.setProperty('--point-offset', `${difference}px`);
    row.style.setProperty('--branch-length', `${Math.hypot(20, difference)}px`);
    row.style.setProperty('--branch-angle', `${Math.atan2(-difference, side === 0 ? 20 : -20)}rad`);
    row.classList.toggle('offset-branch', Math.abs(difference) > 1);
  });
  plot.style.height = `${Math.max(timelinePadding * 2 + height, ...available)}px`;
  drawTimelineDurations(plot, height);
  drawTimelineRuler();
}

function drawTimelineDurations(plot, height) {
  const layer = plot.querySelector('.wall-timeline-durations');
  const center = layer.parentElement.clientWidth / 2;
  const scale = height / 1440;
  const lanes = [];

  layer.innerHTML = [...plot.querySelectorAll('.wall-timeline-entry[data-end]')].map(row => {
    const start = Number(row.dataset.start);
    const endTime = Number(row.dataset.end);
    const crossesMidnight = row.hasAttribute('data-next-day');
    const end = crossesMidnight ? 1440 : endTime;
    if (!(end > start)) return '';

    // Give overlapping blocks separate lanes, starting on the side of their card.
    let depth = 0;
    while (lanes[depth]?.every(occupiedUntil => occupiedUntil > start)) depth++;
    const occupiedUntil = lanes[depth] ??= [0, 0];
    const preferred = row.dataset.side === 'right' ? 1 : 0;
    const side = occupiedUntil[preferred] <= start ? preferred : 1 - preferred;
    occupiedUntil[side] = end;
    const x = center + (side === 1 ? 1 : -1) * (16 + depth * 5);
    const startY = start * scale;
    const endY = end * scale;
    const endsToday = !crossesMidnight || endTime === 0;
    return `<g class="wall-timeline-duration"${row.hasAttribute('data-now') ? ' data-now' : ''}>
      <path d="M ${center} ${startY} H ${x} V ${endY}"/>
      ${endsToday ? `<circle cx="${x}" cy="${endY}" r="2.25"/>` : ''}
    </g>`;
  }).join('');
}

function drawTimelineRuler() {
  const canvas = document.querySelector('.wall-timeline-rail');
  const ruler = canvas?.parentElement;
  if (!ruler?.offsetHeight) return;

  const resolution = window.devicePixelRatio || 1;
  rulerPixelRatio = resolution;
  const tail = Math.round(timelinePadding * resolution);
  const length = ruler.offsetHeight * resolution;
  const stroke = getComputedStyle(ruler).getPropertyValue('--wall-rail').trim();
  const width = Math.round(11 * resolution);
  const size = Math.round(length) + tail * 2 + 1;
  canvas.width = width;
  canvas.height = size;
  canvas.style.width = `${width / resolution}px`;
  canvas.style.height = `${size / resolution}px`;

  const context = canvas.getContext('2d');
  const gradient = context.createLinearGradient(0, 0, 0, size);
  gradient.addColorStop(0, 'transparent');
  gradient.addColorStop(tail / size, stroke);
  gradient.addColorStop(1 - tail / size, stroke);
  gradient.addColorStop(1, 'transparent');
  context.fillStyle = gradient;
  context.fillRect(Math.floor(width / 2), 0, 1, size);
  context.fillStyle = stroke;
  for (let tick = 0; tick <= 48; tick++) {
    const y = tail + Math.round(length * tick / 48);
    const tickWidth = tick % 2 === 0 ? width : Math.round(6 * resolution);
    context.clearRect(0, y, width, 1);
    context.fillRect(Math.floor((width - tickWidth) / 2), y, tickWidth, 1);
  }
  alignTimelineRuler(canvas);
}

function alignTimelineRuler(canvas) {
  if (!canvas) return;
  // Keep the one-pixel tick strokes on device pixels as the ruler scrolls.
  const resolution = window.devicePixelRatio || 1;
  const position = canvas.parentElement.getBoundingClientRect().top * resolution;
  const tail = Math.round(timelinePadding * resolution);
  canvas.style.top = `${(Math.round(position) - position - tail) / resolution}px`;
}

function updateTimelineScrollEdges(list) {
  if (!list) return;
  const limit = list.clientHeight * .28;
  const remaining = list.scrollHeight - list.clientHeight - list.scrollTop;
  list.style.setProperty('--timeline-fade-top', `${Math.min(limit, list.scrollTop > 1 ? 56 : 16)}px`);
  list.style.setProperty('--timeline-fade-bottom', `${Math.min(limit, remaining > 1 ? 56 : 16)}px`);
  alignTimelineRuler(list.querySelector('.wall-timeline-rail'));
}

async function selectDesktopTimelineDay(offset) {
  if (timelineTransition || !timelineDayOffsets.includes(offset)) return;
  const timeline = document.querySelector('.wall-timeline');
  if (!timeline) return;
  const current = timeline.querySelector('.wall-timeline-page');
  const changingDay = offset !== timelineDayOffset;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = Number(getComputedStyle(timeline).getPropertyValue('--timeline-position'));
  const to = timelineDayOffsets.indexOf(offset);
  timelineTransition = true;
  app.classList.add('timeline-moving');
  reportDesktopAreas();

  const outgoing = [];
  try {
    if (!reducedMotion && (changingDay || Math.abs(from - to) >= .001)) {
      outgoing.push(timeline.animate(
        [{ '--timeline-position': String(from) }, { '--timeline-position': String(to) }],
        { duration: 245, easing: 'cubic-bezier(.22,.75,.29,1)', fill: 'forwards' }
      ));
      outgoing.push(current.animate(
        [{ opacity: getComputedStyle(current).opacity }, { opacity: changingDay ? 0 : 1 }],
        { duration: changingDay ? 155 : 200, easing: 'ease-out', fill: 'forwards' }
      ));
      await Promise.allSettled(outgoing.map(animation => animation.finished));
    }
    if (changingDay) {
      timelineDayOffset = offset;
      timelineDate = '';
      render();
      if (!reducedMotion) {
        const incoming = document.querySelector('.wall-timeline-page');
        incoming.classList.add('revealing');
        await Promise.allSettled(incoming.getAnimations({ subtree: true }).map(animation => animation.finished));
        incoming.classList.remove('revealing');
      }
    }
  } finally {
    const settled = document.querySelector('.wall-timeline');
    settled.style.setProperty('--timeline-position', timelineDayOffsets.indexOf(timelineDayOffset));
    settled.style.removeProperty('--timeline-drag-opacity');
    outgoing.forEach(animation => animation.cancel());
    timelineTransition = false;
    app.classList.remove('timeline-moving');
    queueDesktopTaskLinks();
    reportDesktopAreas();
  }
}

function queueDesktopTaskLinks() {
  if (taskLinkFrame) return;
  taskLinkFrame = requestAnimationFrame(() => {
    taskLinkFrame = 0;
    const svg = document.querySelector('.desktop-task-links');
    const list = document.querySelector('.wall-timeline-scroll');
    if (!svg || !list) return;
    const viewport = list.getBoundingClientRect();
    const topFade = parseFloat(list.style.getPropertyValue('--timeline-fade-top')) || 16;
    const bottomFade = parseFloat(list.style.getPropertyValue('--timeline-fade-bottom')) || 16;
    const cards = new Map([...document.querySelectorAll('[data-linked-task]')].map(card => [card.dataset.linkedTask, card]));
    const links = [...list.querySelectorAll('.wall-timeline-entry[data-kind="deadline"]')].flatMap(row => {
      const entry = row.querySelector('.wall-timeline-card');
      const card = cards.get(entry.dataset.desktopAction);
      if (!card) return [];
      const point = row.querySelector('.wall-timeline-marker').getBoundingClientRect();
      const entryBounds = entry.getBoundingClientRect();
      const startY = entryBounds.top + entryBounds.height / 2;
      const destination = card.getBoundingClientRect();
      if (startY <= viewport.top || startY >= viewport.bottom || destination.top >= innerHeight || !destination.height) return [];

      const direction = destination.left + destination.width / 2 >= point.left + point.width / 2 ? 1 : -1;
      const contents = [point, entryBounds, row.querySelector('.wall-timeline-time').getBoundingClientRect()];
      const startX = direction === 1 ? Math.max(...contents.map(box => box.right)) + 7 : Math.min(...contents.map(box => box.left)) - 7;
      const endX = direction === 1 ? destination.left : destination.right;
      const distance = (endX - startX) * direction;
      if (distance < 14) return [];
      const endY = destination.top + destination.height / 2;
      const bend = distance * .55 * direction;
      const opacity = Math.min(1, (startY - viewport.top) / topFade, (viewport.bottom - startY) / bottomFade);
      return [`<path data-linked-deadline="${e(entry.dataset.desktopAction)}" opacity="${opacity}" d="M ${startX} ${startY} C ${startX + bend} ${startY} ${endX - bend} ${endY} ${endX} ${endY}"/>`];
    });
    svg.innerHTML = links.join('');
  });
}

function updateTimelineNow(now = new Date(), centerOnTime = false) {
  const dot = document.querySelector('.wall-timeline-now');
  if (!dot) return;
  const list = dot.closest('.wall-timeline-page').querySelector('.wall-timeline-scroll');
  const minute = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const y = timelinePadding + list.querySelector('.wall-timeline-ruler').offsetHeight * minute / 1440;

  if (centerOnTime) list.scrollTop = y - list.clientHeight / 2;
  dot.hidden = false;
  dot.style.top = `${y}px`;
  const nearby = [...list.querySelectorAll('.wall-timeline-entry')].find(row => Math.abs(row.offsetTop - y) < row.offsetHeight / 2 + 10);
  const stamp = nearby?.querySelector('.wall-timeline-time');
  dot.classList.toggle('label-right', stamp ? getComputedStyle(stamp).gridColumnStart === '3' : true);
  const overlapsStamp = stamp && Math.abs(nearby.offsetTop - y) < stamp.offsetHeight / 2 + 12;
  dot.style.setProperty('--now-label-offset', overlapsStamp ? `${stamp.offsetWidth + 28}px` : '17px');
  const label = dot.querySelector('time');
  const text = D.clock.format(now);
  if (label.textContent !== text) {
    label.textContent = text;
    label.setAttribute('aria-label', `Current time, ${text}`);
    label.dateTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
}

function updateClock() {
  const now = new Date();
  if (wallpaper && rulerPixelRatio !== window.devicePixelRatio) drawTimelineRuler();
  const time = D.clock.formatToParts(now);
  const hours = document.querySelector('.clock-hours');
  const period = document.querySelector('.clock-period');
  if (hours) hours.textContent = time.filter(part => part.type !== 'dayPeriod').map(part => part.value).join('').trim();
  if (period) period.textContent = time.find(part => part.type === 'dayPeriod')?.value ?? '';
  const previewTime = document.querySelector('[data-preview-time]');
  if (previewTime) previewTime.textContent = D.clock.format(now);
  document.querySelectorAll('[data-date]').forEach(node => node.textContent = D.longDate.format(now));
  const minute = `${D.dateKey(now)}-${now.getHours()}-${now.getMinutes()}`;
  if (lastScheduleMinute === minute || desktopDrag || timelineTransition) {
    if (wallpaper) updateTimelineNow(now);
    return;
  }
  lastScheduleMinute = minute;
  const overdue = data.tasks.filter(task => task.status !== 'done' && D.validTime(task.dueTime) && D.deadlinePassed(task, now))
    .map(task => task.id).join('|');
  if (overdue !== overdueTimedTasks) {
    overdueTimedTasks = overdue;
    render();
    return;
  }
  const agenda = document.querySelector('#today-timeline');
  if (agenda) agenda.innerHTML = timeline(D.upcomingBlocks(data.week.current, now).slice(0, 3), 'Today’s schedule is complete.');
  const desktopAgenda = document.querySelector('#wall-timeline');
  if (desktopAgenda) {
    const top = timelineDate === D.dateKey(now) ? desktopAgenda.querySelector('.wall-timeline-scroll')?.scrollTop : null;
    desktopAgenda.innerHTML = desktopTimeline(now);
    restoreTimelineScroll(top);
    if (hasDesktopClick) reportDesktopAreas();
  }
}

function render() {
  applyAppearance();
  document.body.classList.toggle('desktop-only', wallpaper);
  const focused = document.activeElement;
  if (!host) {
    app.innerHTML = `<main class="browser-welcome panel"><span class="brand-mark">${icon('field', 20)}</span>
      <h1>KalpaAyana for Windows</h1><p>Run <strong>KalpaAyana.exe</strong> or use the KalpaAyana icon in the Windows notification area.</p></main>`;
  } else if (wallpaper) {
    const top = timelineDate === D.dateKey() ? document.querySelector('.wall-timeline-scroll')?.scrollTop : null;
    app.innerHTML = desktop();
    applyDesktopPlacement();
    restoreTimelineScroll(top);
  } else {
    const views = { overview, tasks, task: taskDetails, goals, calendar, week: weeklySchedule, ai: planner, settings };
    const scroll = renderedPage === page ? document.querySelector('#main')?.scrollTop ?? 0 : 0;
    app.innerHTML = `<div class="workspace">${topbar()}<main id="main" class="view-${page}"><div class="view-content">${views[page]()}</div></main>${tabbar()}</div>`;
    document.querySelector('#main').scrollTop = scroll;
    renderedPage = page;
  }
  updateClock();
  if (wallpaper && hasDesktopClick) reportDesktopAreas();
  if (focused?.dataset.action && !dialog.open) {
    const match = [...app.querySelectorAll('[data-action]')].find(node =>
      node.dataset.action === focused.dataset.action && node.dataset.id === focused.dataset.id);
    match?.focus({ preventScroll: true });
  }
}

function reportDesktopAreas() {
  if (!innerWidth || !innerHeight) return;
  const areas = [...document.querySelectorAll('[data-desktop-action], [data-desktop-drag]')].flatMap(node => {
    if (timelineTransition && node.closest('#wall-timeline')) return [];
    const bounds = node.getBoundingClientRect();
    const viewport = node.closest('.wall-timeline-scroll, .wall-timeline-days')?.getBoundingClientRect();
    const x = Math.max(0, bounds.left, viewport?.left ?? 0);
    const y = Math.max(0, bounds.top, viewport?.top ?? 0);
    const width = Math.min(innerWidth, bounds.right, viewport?.right ?? innerWidth) - x;
    const height = Math.min(innerHeight, bounds.bottom, viewport?.bottom ?? innerHeight) - y;
    if (width < 1 || height < 1) return [];
    return [{ task: node.dataset.desktopAction || '', view: node.dataset.desktopView || '', dayOffset: Number(node.dataset.dayOffset || 0),
      click: node.hasAttribute('data-desktop-action'), drag: node.closest('[data-desktop-drag]').dataset.desktopDrag,
      x: x / innerWidth, y: y / innerHeight, w: width / innerWidth, h: height / innerHeight }];
  });
  host?.postMessage({ type: 'areas', data: areas });
}
function applyDesktopPlacement() {
  const focus = document.querySelector('.desktop-widgets');
  const timeline = document.querySelector('#wall-timeline');
  if (!focus || !timeline) return;
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  const focusBounds = focus.getBoundingClientRect();
  const oldX = Number(focus.dataset.offsetX || 0);
  const oldY = Number(focus.dataset.offsetY || 0);
  const x = clamp(desktopPlacement.focusX, oldX + 12 - focusBounds.left, oldX + innerWidth - 12 - focusBounds.right);
  const y = clamp(desktopPlacement.focusY, oldY + 12 - focusBounds.top, oldY + innerHeight - 48 - focusBounds.bottom);
  focus.style.translate = `${x}px ${y}px`;
  focus.dataset.offsetX = x;
  focus.dataset.offsetY = y;

  const top = timeline.getBoundingClientRect().top - Number(timeline.dataset.offsetY || 0);
  const timelineY = clamp(desktopPlacement.timelineY, 12 - top, innerHeight - 150 - top);
  timeline.style.setProperty('--timeline-y', `${timelineY}px`);
  timeline.dataset.offsetY = timelineY;
  updateTimelineScrollEdges(timeline.querySelector('.wall-timeline-scroll'));
  queueDesktopTaskLinks();
}

function dragWallpaper({ target, phase, dx, dy, x, y, overDesktop }) {
  const focus = document.querySelector('.desktop-widgets');
  const timeline = document.querySelector('#wall-timeline');
  const list = timeline?.querySelector('.wall-timeline-scroll');
  if (!focus || !list) return;
  if (target !== 'focus' && timelineTransition) return;
  if (phase === 'start') desktopDrag = {
    x: Number(focus.dataset.offsetX), y: Number(focus.dataset.offsetY),
    timelineY: Number(timeline.dataset.offsetY), scroll: list.scrollTop,
    height: desktopPlacement.timelineHeight,
    horizontal: ['timeline', 'scroll'].includes(target) && Math.abs(dx * innerWidth) > Math.abs(dy * innerHeight) * 1.15
  };
  if (!desktopDrag) return;
  if (target === 'deadline') {
    dragDesktopDeadline(phase, x * innerWidth, y * innerHeight, (y - dy) * innerHeight, overDesktop);
    return;
  }
  if (desktopDrag.horizontal) {
    const section = timeline.querySelector('.wall-timeline');
    const width = target === 'timeline' ? section.querySelector('.wall-timeline-day').getBoundingClientRect().width
      : list.clientWidth;
    const distance = dx * innerWidth;
    const current = timelineDayOffsets.indexOf(timelineDayOffset);
    const requested = current - distance / width;
    const last = timelineDayOffsets.length - 1;
    const bounded = Math.max(0, Math.min(last, requested));
    const position = bounded + Math.max(-.25, Math.min(.25, (requested - bounded) * .22));
    app.classList.add('timeline-moving');
    section.style.setProperty('--timeline-position', position);
    section.style.setProperty('--timeline-drag-opacity', 1 - Math.min(Math.abs(bounded - current) * .55, .55));
    if (phase === 'end') {
      desktopDrag = null;
      let snapped = Math.round(bounded);
      if (snapped === current && Math.abs(distance) >= Math.min(110, width * .33))
        snapped = Math.max(0, Math.min(last, current - Math.sign(distance)));
      selectDesktopTimelineDay(timelineDayOffsets[snapped]);
    }
    return;
  }
  if (target === 'scale-timeline') {
    desktopPlacement.timelineHeight = Math.round(Math.max(timelineHeight.minimum,
      Math.min(timelineHeight.maximum, desktopDrag.height + dy * innerHeight * 3)));
    layoutDesktopTimeline();
    list.scrollTop = desktopDrag.scroll * desktopPlacement.timelineHeight / desktopDrag.height;
    updateTimelineNow();
    updateTimelineScrollEdges(list);
    queueDesktopTaskLinks();
  } else if (target === 'scroll') {
    list.scrollTop = desktopDrag.scroll - dy * innerHeight;
  } else {
    if (target === 'focus') {
      desktopPlacement.focusX = desktopDrag.x + dx * innerWidth;
      desktopPlacement.focusY = desktopDrag.y + dy * innerHeight;
    } else if (target === 'timeline') desktopPlacement.timelineY = desktopDrag.timelineY + dy * innerHeight;
    applyDesktopPlacement();
  }
  if (phase !== 'end') return;
  desktopDrag = null;
  if (target !== 'scroll') {
    Object.assign(desktopPlacement, { focusX: Number(focus.dataset.offsetX),
      focusY: Number(focus.dataset.offsetY), timelineY: Number(timeline.dataset.offsetY) });
    host.postMessage({ type: 'desktop-placement', data: desktopPlacement });
  }
  reportDesktopAreas();
}

function dragDesktopDeadline(phase, x, y, startY, overDesktop) {
  const ruler = document.querySelector('.wall-timeline-ruler').getBoundingClientRect();
  const line = document.querySelector('.desktop-deadline-drag path');
  const label = document.querySelector('.desktop-deadline-time');
  if (phase === 'start') desktopDrag.tick = Math.max(0, Math.min(48, Math.round((startY - ruler.top) * 48 / ruler.height)));
  const tick = desktopDrag.tick;
  const time = D.minuteTime(tick === 48 ? 0 : tick * 30);
  const axisX = ruler.left + ruler.width / 2;
  const tickY = ruler.top + ruler.height * tick / 48;
  const cards = [...document.querySelectorAll('[data-linked-task]')];
  const destination = cards.find(card => {
    const r = card.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  });
  for (const card of cards) card.toggleAttribute('data-deadline-target', phase !== 'end' && card === destination);
  if (phase === 'end') {
    desktopDrag = null;
    label.hidden = true;
    line.removeAttribute('d');
    if (destination && overDesktop) {
      const date = D.parseDate(document.querySelector('.wall-timeline-plot').dataset.timelineDate);
      const due = D.dateKey(D.addDays(date, tick === 48 ? 1 : 0));
      void request('assign-deadline', { task: destination.dataset.linkedTask, due, dueTime: time })
        .then(() => notify(`Deadline set for ${D.shortDate.format(D.parseDate(due))} · ${D.timeLabel(time)}`),
          error => notify(error.message, true));
    }
    return;
  }
  const bend = (x - axisX) * .5;
  line.setAttribute('d', `M ${axisX} ${tickY} C ${axisX + bend} ${tickY} ${x - bend} ${y} ${x} ${y}`);
  label.textContent = D.timeLabel(time) + (tick === 48 ? ' · Next day' : '');
  label.style.left = `${axisX}px`;
  label.style.top = `${tickY}px`;
  label.hidden = false;
}
if (wallpaper) {
  window.addEventListener('resize', () => { applyDesktopPlacement(); drawTimelineRuler(); updateTimelineNow(); reportDesktopAreas(); });
  window.addEventListener('wheel', event => event.preventDefault(), { passive: false });
  document.addEventListener('scroll', event => {
    if (event.target.classList?.contains('wall-timeline-scroll')) {
      updateTimelineNow();
      updateTimelineScrollEdges(event.target);
      queueDesktopTaskLinks();
    }
  }, true);
  document.addEventListener('scrollend', event => {
    if (event.target.classList?.contains('wall-timeline-scroll')) reportDesktopAreas();
  }, true);
}

function showDialog(title, contents) {
  dialog.innerHTML = `<div class="dialog-inner"><header><h2 id="dialog-title">${e(title)}</h2>
    ${button('', 'close', 'close-dialog', { type: 'bare', title: 'Close dialog' })}</header>${contents}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input:not([type="hidden"]), textarea, select, .dialog-actions button')?.focus();
}

function formDialog(title, kind, fields, id = '', removeAction = '') {
  showDialog(title, `<form data-form="${kind}" data-id="${e(id)}">${fields}<p class="form-error" role="alert" hidden></p><div class="dialog-actions">
    ${removeAction ? button('Delete', 'trash', removeAction, { type: 'danger', id }) : '<span></span>'}
    <div>${button('Cancel', '', 'close-dialog', { type: 'secondary' })}<button type="submit" class="button primary">Save</button></div></div></form>`);
}

function taskDialog(task, due = '', goal = '', draftTitle = '') {
  const current = task ?? D.makeTask({ due, goal, title: draftTitle });
  formDialog(task ? 'Edit task' : draftTitle ? 'New task from goal analysis' : 'New task', 'task', `
    <label>Task name <input name="title" required maxlength="100" value="${e(current.title)}" placeholder="e.g. Send the project proposal"></label>
    <div class="form-grid">${Pickers.field('date', 'due', 'Deadline date', current.due)}
      ${Pickers.field('time', 'dueTime', 'Time (optional)', current.dueTime)}</div>
    <label class="eod-field"><input type="checkbox" name="dueMode" value="eod" ${current.dueMode === 'eod' ? 'checked' : ''}> End-of-day deadline</label>
    ${missedDeadlineNote(current)}
    <label>Priority <select name="priority">${Object.entries(D.priorities).map(([key, label]) => `<option value="${key}" ${key === current.priority ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
    <label>Goal <select name="goal"><option value="">No goal</option>${data.goals.map(item => `<option value="${e(item.id)}" ${item.id === current.goal ? 'selected' : ''}>${e(item.title)}</option>`).join('')}</select></label>
    <label>Notes <textarea rows="3" name="notes" maxlength="1500" placeholder="What needs to happen?">${e(current.notes)}</textarea></label>`,
    task?.id, task ? 'delete-task' : '');
  if (draftTitle) dialog.querySelector('form').dataset.draftGoal = goal;
}

async function assignDesktopDeadline(message) {
  const task = data.tasks.find(item => item.id === message.task && item.status !== 'done');
  if (!task) {
    host.postMessage({ type: 'deadline-result', id: message.id, error: 'That task is no longer open.' });
    return;
  }
  const prior = { due: task.due, dueTime: task.dueTime, dueMode: task.dueMode, missedDeadlines: task.missedDeadlines, sample: task.sample };
  const next = D.rescheduleTask(task, message);
  Object.assign(task, next, { sample: false });
  const saved = await save();
  if (!saved && task.missedDeadlines === next.missedDeadlines) Object.assign(task, prior);
  if (saved) {
    const form = dialog.querySelector('form[data-form="task"]');
    if (dialog.open && form?.dataset.id === task.id) {
      Pickers.set(form.elements.due, task.due);
      Pickers.set(form.elements.dueTime, task.dueTime);
      form.elements.dueMode.checked = false;
    }
  }
  render();
  host.postMessage({ type: 'deadline-result', id: message.id, error: saved ? null : 'The deadline could not be saved.' });
}

function scheduleDialog(block) {
  formDialog(block ? 'Edit schedule block' : `Add block · ${D.weekdays[scheduleDay]}`, 'schedule-block', `
    <label>Block name <input name="title" required maxlength="100" value="${e(block?.title)}"></label>
    <div class="form-grid">
      ${Pickers.field('time', 'start', 'Start time', block?.start || '09:00', true)}
      ${Pickers.field('time', 'end', 'End time (optional)', block?.end)}
    </div>
    <label>Category <select name="kind">${Object.entries(D.blockKinds).map(([key, label]) =>
      `<option value="${key}" ${key === block?.kind ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`,
    block?.rowIndex ?? '', block ? 'delete-block' : '');
  dialog.querySelector('form').dataset.day = scheduleDay;
}

function saveSchedule(day, row, block) {
  data.week = { ...data.week, current: D.updateSchedule(data.week?.current, day, row, block) };
  dialog.close();
  changed(block ? 'Schedule block saved.' : 'Schedule block deleted.');
}

function goalDialog(goal) {
  const current = goal ?? { title: '', notes: '', due: '', color: data.goals.length % 2 ? 'purple' : 'mint' };
  formDialog(goal ? 'Edit goal' : 'New goal', 'goal', `
    <label>Goal name <input name="title" required maxlength="100" value="${e(current.title)}" placeholder="e.g. Refresh my portfolio"></label>
    <div class="form-grid">${Pickers.field('date', 'due', 'Target date', current.due)}
      <label>Color <select name="color"><option value="mint">Mint</option><option value="purple" ${current.color === 'purple' ? 'selected' : ''}>Lavender</option></select></label></div>
    <label>What would success look like? <textarea name="notes" rows="3" maxlength="900">${e(current.notes)}</textarea></label>`,
    goal?.id, goal ? 'delete-goal' : '');
}

function goalDetails(goal) {
  const linked = data.tasks.filter(task => task.goal === goal.id);
  const progress = D.goalProgress(goal, data.tasks);
  showDialog(goal.title, `<div class="goal-detail-content">${goal.notes ? `<p>${e(goal.notes)}</p>` : ''}<p class="muted">${e(D.dueLabel(goal.due))}</p>
    <div class="progress-label"><span>${progress.done} of ${plural(progress.total, 'task')} complete</span><strong>${progress.percent}%</strong></div>${bar(progress.percent)}
    <div class="goal-linked">${linked.length ? linked.map(task => `<button data-action="task" data-id="${e(task.id)}">${e(task.title)} ${icon('chevron', 16)}</button>`).join('') : empty('No linked tasks yet.')}</div>
    <div class="form-buttons">${button('New linked task', 'plus', 'linked-task', { type: 'primary', id: goal.id })}
      ${button('Edit goal', 'edit', 'edit-goal', { type: 'secondary', id: goal.id })}${button('Analyze goal', 'spark', 'analyze-goal', { type: 'secondary', id: goal.id })}</div></div>`);
}

function planDialog(task, key) {
  const plan = D.planOf(task, key);
  formDialog(`Edit Plan ${key}`, 'plan', `<label>Plan name <input name="title" required maxlength="80" value="${e(plan.title)}"></label>
    <label>When to use <textarea name="trigger" maxlength="280" rows="2">${e(plan.trigger)}</textarea></label>
    <label>Expected outcome <textarea name="outcome" maxlength="280" rows="2">${e(plan.outcome)}</textarea></label>`, key);
}

function stepDialog(step, index, length) {
  formDialog(step ? 'Edit step' : 'Add step', 'step', `<label>Step <input name="text" required maxlength="150" value="${e(step?.text)}" placeholder="e.g. Draft the summary"></label>
    <label>Estimated minutes <input name="minutes" type="number" min="5" max="1440" step="1" required value="${step?.minutes ?? 30}"></label>
    ${step && length > 1 ? `<label>Position <select name="position">${Array.from({ length }, (_, n) => `<option value="${n}" ${n === index ? 'selected' : ''}>${n + 1} of ${length}</option>`).join('')}</select></label>` : ''}`,
    step?.id, step ? 'delete-step' : '');
}

function confirm(title, message, action, id = '', label = 'Delete') {
  showDialog(title, `<p class="confirm-message">${e(message)}</p><div class="dialog-actions"><span></span><div>
    ${button('Cancel', '', 'close-dialog', { type: 'secondary' })}${button(label, '', action, { type: label === 'Delete' ? 'danger filled' : 'primary', id })}</div></div>`);
}

function openTask(task, plan = '') {
  if (!task) return;
  if (dialog.open) dialog.close();
  selectedTask = task.id;
  shownPlan = plan || task.active;
  navigate('task');
}

function navigate(view) {
  page = view;
  render();
}

function changed(message) {
  save();
  render();
  if (message) notify(message);
}

async function runAnalysis() {
  const kind = aiKind;
  const task = kind === 'task' ? data.tasks.find(item => item.id === aiTask) : null;
  const goal = data.goals.find(item => item.id === (kind === 'goal' ? aiGoal : task?.goal));
  const target = kind === 'goal' ? goal : task;
  if (!target || busy || !data.settings.model) return;
  busy = true;
  analysis = null;
  render();
  try {
    const linked = kind === 'goal' ? D.nextTasks(data.tasks).filter(item => item.goal === goal.id).slice(0, 12) : [];
    const forecast = task && D.estimate(task, data);
    const summarize = item => ({ due: item.due, estimatedMinutes: D.remaining(D.planOf(item)) });
    const planContext = plan => ({
      title: plan.title, trigger: plan.trigger, outcome: plan.outcome,
      totalSteps: plan.steps.length, completedSteps: plan.steps.filter(step => step.done).length,
      remainingMinutes: D.remaining(plan),
      nextSteps: plan.steps.filter(step => !step.done).slice(0, 12).map(({ text, minutes }) => ({ text, minutes }))
    });
    const result = await request('analyze', { model: data.settings.model, context: {
      kind, today: D.dateKey(), planningHoursPerDay: data.settings.hours, question: question.trim(),
      task: task ? {
        title: task.title, notes: task.notes, due: task.due, dueTime: task.dueTime || null, endOfDay: task.dueMode === 'eod',
        scheduledMinutesBeforeDeadline: forecast.scheduled ? forecast.available : null, priority: task.priority, status: task.status,
        active: task.active, plans: { A: planContext(task.plans.A), B: planContext(task.plans.B) }
      } : null,
      goal: goal ? { title: goal.title, notes: goal.notes, due: goal.due } : null,
      linkedTasks: linked.map(item => ({ ...summarize(item), title: item.title, status: item.status, progress: D.progress(item).percent })),
      workload: D.nextTasks(data.tasks).filter(item => item.id !== task?.id && item.due && !linked.includes(item)).slice(0, 30).map(summarize)
    } });
    analysis = { kind, target: target.id, result: D.cleanAnalysis(result) };
  } catch (error) {
    analysis = { kind, target: target.id, error: error.message };
  } finally {
    busy = false;
    if (page === 'ai') render();
  }
}

async function findModels() {
  modelStatus = 'Checking the local Ollama app…';
  render();
  try {
    modelNames = await request('models');
    modelStatus = modelNames.length ? `Found ${plural(modelNames.length, 'model')}. Choose one in Model name.` : 'Ollama is running. Download a model first.';
    if (modelNames.length === 1 && !data.settings.model) {
      data.settings.model = modelNames[0];
      save();
      modelStatus = `Connected to ${modelNames[0]}.`;
    }
  } catch (error) { modelStatus = error.message; }
  if (page === 'settings') render();
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger || wallpaper) return;
  const { action, id, plan: intendedPlan } = trigger.dataset;
  const readTask = key => data.tasks.find(task => task.id === key);
  const readGoal = key => data.goals.find(goal => goal.id === key);
  const focused = readTask(selectedTask);
  const plan = focused && D.planOf(focused, shownPlan || focused.active);
  switch (action) {
    case 'nav': navigate(id); break;
    case 'week-day': scheduleDay = Number(id); render(); break;
    case 'week-version': scheduleVersion = id; render(); break;
    case 'add-block': scheduleDialog(); break;
    case 'edit-block': {
      const block = D.blocksFor(data.week?.current, scheduleDay).find(item => item.rowIndex === Number(id));
      if (block) scheduleDialog(block);
      break;
    }
    case 'delete-block': confirm('Delete schedule block?', 'This removes the block from the selected day.', 'confirm-delete-block', id); break;
    case 'confirm-delete-block': saveSchedule(scheduleDay, Number(id)); break;
    case 'desktop': host?.postMessage({ type: 'desktop' }); break;
    case 'close-dialog': dialog.close(); break;
    case 'new-task': taskDialog(null, id); break;
    case 'linked-task': taskDialog(null, '', id); break;
    case 'edit-task': taskDialog(readTask(id)); break;
    case 'task': openTask(readTask(id)); break;
    case 'task-plan': openTask(readTask(id), intendedPlan); break;
    case 'delete-task': confirm('Delete task?', 'This also removes its plans and steps.', 'confirm-delete-task', id); break;
    case 'confirm-delete-task':
      data.tasks = data.tasks.filter(task => task.id !== id);
      if (aiTask === id) aiTask = '';
      dialog.close();
      navigate('tasks');
      changed('Task deleted.');
      break;
    case 'complete': {
      const item = readTask(id);
      if (!item) break;
      item.status = item.status === 'done' ? (D.progress({ ...item, status: 'open' }).done ? 'active' : 'open') : 'done';
      changed(item.status === 'done' ? 'Task completed.' : 'Task reopened.');
      break;
    }
    case 'filter': taskFilter = id; render(); break;
    case 'show-plan': shownPlan = id; render(); break;
    case 'activate':
      if (!focused || !['A', 'B'].includes(id)) break;
      focused.active = id;
      if (focused.status !== 'done') focused.status = 'active';
      changed(`Plan ${id} is active.`);
      break;
    case 'edit-plan': if (focused) planDialog(focused, id); break;
    case 'add-step': if (plan) stepDialog(); break;
    case 'edit-step': {
      const index = plan?.steps.findIndex(step => step.id === id);
      if (index >= 0) stepDialog(plan.steps[index], index, plan.steps.length);
      break;
    }
    case 'step': {
      const step = plan?.steps.find(item => item.id === id);
      if (!step) break;
      step.done = !step.done;
      if (focused.status === 'open' && focused.active === (shownPlan || focused.active) && step.done) focused.status = 'active';
      changed();
      break;
    }
    case 'delete-step': confirm('Delete step?', 'The step will be removed from this plan.', 'confirm-delete-step', id); break;
    case 'confirm-delete-step':
      if (plan) plan.steps = plan.steps.filter(step => step.id !== id);
      dialog.close();
      changed('Step deleted.');
      break;
    case 'new-goal': goalDialog(); break;
    case 'edit-goal': goalDialog(readGoal(id)); break;
    case 'goal-detail': if (readGoal(id)) goalDetails(readGoal(id)); break;
    case 'delete-goal': confirm('Delete goal?', 'Linked tasks will stay in your workspace.', 'confirm-delete-goal', id); break;
    case 'confirm-delete-goal':
      data.goals = data.goals.filter(goal => goal.id !== id);
      data.tasks.forEach(task => { if (task.goal === id) task.goal = ''; });
      dialog.close();
      changed('Goal deleted.');
      break;
    case 'day':
      selectedDay = id;
      month = D.parseDate(id);
      render();
      break;
    case 'today':
      selectedDay = D.dateKey();
      month = new Date();
      render();
      break;
    case 'month':
      month = new Date(month.getFullYear(), month.getMonth() + Number(id), 1);
      selectedDay = D.dateKey(month);
      render();
      break;
    case 'analyze-task':
      if (aiTask !== id || aiKind !== 'task') question = '';
      aiKind = 'task';
      aiTask = id;
      navigate('ai');
      break;
    case 'analyze-goal':
      if (aiGoal !== id || aiKind !== 'goal') question = '';
      aiKind = 'goal';
      aiGoal = id;
      if (dialog.open) dialog.close();
      navigate('ai');
      break;
    case 'task-from-goal': {
      const goal = readGoal(id);
      if (!goal || analysis?.kind !== 'goal' || analysis.target !== id || !analysis.result) break;
      taskDialog(null, goal.due, id, analysis.result.planA.title);
      break;
    }
    case 'models': void findModels(); break;
    case 'import-workspace': void chooseWorkspace(); break;
    case 'export-workspace': void transferWorkspace(action); break;
    case 'confirm-import-workspace':
      dialog.close();
      void transferWorkspace('import-workspace', id);
      break;
    case 'appearance-mode': changeAppearance({ mode: id }); break;
    case 'appearance-theme': changeAppearance({ theme: id }); break;
    case 'appearance-background': changeAppearance({ background: id }); break;
    case 'choose-background': document.querySelector('#background-file')?.click(); break;
    case 'reset-appearance':
      cancelBackgroundImport();
      changeAppearance(D.readAppearance());
      break;
    case 'apply-plan': {
      const task = readTask(aiTask);
      if (!task || analysis?.kind !== 'task' || analysis.target !== aiTask || !analysis.result) break;
      if (task.plans[id].steps.length)
        confirm(`Replace Plan ${id}?`, 'This replaces the current steps with the suggested ones. Matching steps keep their completion status.', 'confirm-apply', id, 'Replace plan');
      else applyPlan(task, id);
      break;
    }
    case 'confirm-apply': if (readTask(aiTask)) applyPlan(readTask(aiTask), id); break;
    case 'clear-demo': confirm('Remove sample data?', 'Remove starter tasks and goals from this workspace.', 'confirm-clear', '', 'Remove samples'); break;
    case 'confirm-clear': {
      const ids = new Set(data.goals.filter(goal => goal.sample).map(goal => goal.id));
      data.tasks = data.tasks.filter(task => !task.sample);
      data.goals = data.goals.filter(goal => !goal.sample);
      data.tasks.forEach(task => { if (ids.has(task.goal)) task.goal = ''; });
      dialog.close();
      changed('Sample data removed.');
      break;
    }
  }
});

function applyPlan(task, key) {
  if (analysis?.kind !== 'task' || analysis.target !== task.id || !analysis.result) return;
  const proposed = analysis.result[`plan${key}`];
  const completed = new Set(task.plans[key].steps.filter(step => step.done).map(step => step.text.trim().toLowerCase()));
  task.plans[key] = { ...proposed, steps: proposed.steps.map(step => ({ ...step, done: completed.has(step.text.trim().toLowerCase()) })) };
  if (dialog.open) dialog.close();
  changed(`AI suggestion saved as Plan ${key}.`);
}

function formError(field, message) {
  const notice = field.form?.querySelector('.form-error');
  if (notice) {
    notice.textContent = message;
    notice.hidden = false;
  } else {
    notify(message, true);
  }
  Pickers.focus(field);
}

let invalidField;
document.addEventListener('invalid', event => {
  event.preventDefault();
  if (invalidField) return;
  invalidField = event.target;
  formError(invalidField, invalidField.validationMessage);
  queueMicrotask(() => { invalidField = undefined; });
}, true);

document.addEventListener('input', event => {
  const field = event.target;
  if (field.id === 'task-search') {
    taskSearch = field.value;
    document.querySelector('#task-results').innerHTML = taskResults();
  }
  if (field.id === 'ai-question') question = field.value;
  const notice = field.form?.querySelector('.form-error');
  if (notice) notice.hidden = true;
  if (field.form?.dataset.form === 'task') {
    if (field.name === 'dueTime' && field.value) field.form.elements.dueMode.checked = false;
    if (field.name === 'dueMode' && field.checked) Pickers.set(field.form.elements.dueTime, '');
  }
  if (field.id === 'wallpaper-blur') {
    previewAppearance({ blur: field.value });
    document.querySelector('#blur-value').value = `${data.settings.appearance.blur} px`;
  }
});

document.addEventListener('change', event => {
  const field = event.target;
  switch (field.id) {
    case 'wallpaper-blur':
      previewAppearance({ blur: field.value });
      document.querySelector('#blur-value').value = `${data.settings.appearance.blur} px`;
      save();
      break;
    case 'theme-accent-value':
      changeAppearance({ theme: 'custom', accent: field.value });
      document.querySelector('#theme-accent')?.focus({ preventScroll: true });
      break;
    case 'installed-model':
      if (field.value) field.form.elements.model.value = field.value;
      break;
    case 'background-file': void importBackground(field.files[0]); break;
    case 'ai-kind': aiKind = field.value; question = ''; render(); document.querySelector('#ai-kind')?.focus(); break;
    case 'ai-task':
      if (aiKind === 'goal') aiGoal = field.value;
      else aiTask = field.value;
      render();
      document.querySelector('#ai-task')?.focus();
      break;
    case 'task-status': {
      const task = data.tasks.find(item => item.id === selectedTask);
      if (task) {
        task.status = field.value;
        changed(`Task marked ${D.statuses[task.status].toLowerCase()}.`);
        document.querySelector('#task-status')?.focus();
      }
      break;
    }
    case 'toggle-animation': data.settings.animation = field.checked; save(); break;
    case 'toggle-notifications': data.settings.notifications = field.checked; save(); break;
  }
});

document.addEventListener('submit', event => {
  const form = event.target;
  event.preventDefault();
  const values = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, value.trim()]));
  const id = form.dataset.id;
  const focused = data.tasks.find(item => item.id === selectedTask);
  const required = form.querySelector('input[name="title"],input[name="text"]');
  if (required && !required.value.trim()) {
    formError(required, 'Enter a name.');
    return;
  }
  switch (form.id || form.dataset.form) {
    case 'schedule-block':
      if (!D.validTime(values.start)) {
        formError(form.elements.start, 'Choose a start time.');
        break;
      }
      if (values.end && values.end === values.start) {
        formError(form.elements.end, 'Choose an end time different from the start time.');
        break;
      }
      saveSchedule(Number(form.dataset.day), id === '' ? -1 : Number(id), values);
      break;
    case 'task': {
      if (values.dueTime && !values.due) {
        formError(form.elements.due, 'Select the date for this deadline.');
        break;
      }
      let item = data.tasks.find(task => task.id === id);
      const deadline = D.rescheduleTask(item, values);
      if (item) Object.assign(item, values, deadline, { sample: false });
      else {
        item = D.makeTask({ ...values, ...deadline });
        if (form.dataset.draftGoal && analysis?.target === form.dataset.draftGoal && analysis.result) {
          item.plans = structuredClone({ A: analysis.result.planA, B: analysis.result.planB });
        }
        data.tasks.push(item);
      }
      openTask(item);
      changed('Task saved.');
      break;
    }
    case 'goal': {
      let goal = data.goals.find(item => item.id === id);
      if (goal) Object.assign(goal, values, { sample: false });
      else {
        goal = { ...values, id: D.id() };
        data.goals.push(goal);
      }
      dialog.close();
      navigate('goals');
      changed('Goal saved.');
      break;
    }
    case 'plan':
      if (!focused) break;
      Object.assign(D.planOf(focused, id), values);
      focused.sample = false;
      dialog.close();
      changed('Plan saved.');
      break;
    case 'step': {
      if (!focused) break;
      const plan = D.planOf(focused, shownPlan || focused.active);
      const index = plan.steps.findIndex(step => step.id === id);
      if (index >= 0) {
        const [step] = plan.steps.splice(index, 1);
        plan.steps.splice(values.position === undefined ? index : Number(values.position), 0, { ...step, text: values.text, minutes: Number(values.minutes) });
      } else plan.steps.push(D.makeStep(values.text, Number(values.minutes)));
      focused.sample = false;
      dialog.close();
      changed('Step saved.');
      break;
    }
    case 'model-form':
      data.settings.model = values.model;
      modelStatus = '';
      changed(values.model ? 'Model saved.' : 'Model disconnected.');
      break;
    case 'hours-form':
      data.settings.hours = Number(values.hours);
      changed('Daily planning hours saved.');
      break;
    case 'ai-form':
      void runAnalysis();
      break;
  }
});

render();
if (host) {
  host.postMessage({ type: 'ready' });
  window.addEventListener('keydown', event => {
    if (!wallpaper && !dialog.open && !event.defaultPrevented && event.key === 'Escape')
      host.postMessage({ type: 'hide' });
  });
  setInterval(() => {
    const now = D.dateKey();
    if (now !== previousDay) {
      if (scheduleDay === D.dayIndex(D.parseDate(previousDay))) scheduleDay = D.dayIndex(new Date());
      previousDay = now;
      render();
    } else updateClock();
  }, wallpaper ? 1000 : 15000);
}
