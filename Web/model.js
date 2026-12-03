const KalpaAyana = (() => {
  const priorities = { high: 'High', medium: 'Medium', low: 'Low' };
  const statuses = { open: 'Open', active: 'In progress', blocked: 'Blocked', done: 'Completed' };
  const themes = {
    sage: { label: 'Sage', color: '#719d8c' },
    ocean: { label: 'Ocean', color: '#588ab4' },
    lavender: { label: 'Lavender', color: '#9a83c4' },
    amber: { label: 'Amber', color: '#c58c5d' }
  };
  const modes = { light: 'Light', dark: 'Dark', system: 'System' };
  const backgrounds = { ambient: 'Ambient', meadow: 'Meadow', solid: 'Solid', image: 'My image' };
  const maximumBlur = 36;
  const defaultAppearance = { background: 'ambient', image: '', imageName: '', theme: 'sage', accent: '#719d8c', blur: 0, mode: 'light' };
  const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const longDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const monthDate = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
  const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const blockKinds = { personal: 'Personal', work: 'Work', meeting: 'Meeting', learning: 'Learning',
    training: 'Training', projects: 'Project', rest: 'Rest' };
  const id = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now();
  const dateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  const parseDate = key => new Date(`${key}T12:00:00`);
  const addDays = (date, count) => {
    const next = new Date(date);
    next.setDate(next.getDate() + count);
    return next;
  };
  const daysUntil = (due, now = new Date()) => {
    if (!due) return Infinity;
    const ordinal = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    return ordinal(parseDate(due)) - ordinal(now);
  };
  const dueLabel = due => {
    if (!due) return 'No deadline';
    const days = daysUntil(due);
    if (days === 0) return 'Due today';
    if (days === 1) return 'Due tomorrow';
    if (days === -1) return 'Overdue by 1 day';
    if (days < 0) return `Overdue by ${-days} days`;
    return `Due ${shortDate.format(parseDate(due))}`;
  };
  const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const dayIndex = date => (date.getDay() + 6) % 7;
  const minutesOf = time => {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  };
  const elapsed = date => date.getHours() * 60 + date.getMinutes();
  const minuteTime = minute => [Math.floor(minute / 60), minute % 60].map(part => String(part).padStart(2, '0')).join(':');
  const timeLabel = time => {
    const date = new Date();
    const [hours, minutes] = time.split(':').map(Number);
    date.setHours(hours, minutes, 0, 0);
    return clock.format(date);
  };
  const deadlineMinute = task => task.due && validTime(task.dueTime) ? minutesOf(task.dueTime) : 1440;
  const deadlinePassed = (task, now = new Date()) => {
    const days = daysUntil(task.due, now);
    return days < 0 || (days === 0 && elapsed(now) >= deadlineMinute(task));
  };
  const deadlineDateLabel = task => {
    if (!task.due) return 'No deadline';
    const day = shortDate.format(parseDate(task.due));
    return validTime(task.dueTime) ? `${day} · ${timeLabel(task.dueTime)}` : task.dueMode === 'eod' ? `${day} · EOD` : day;
  };
  function taskDueLabel(task) {
    if (deadlinePassed(task)) return validTime(task.dueTime) ? `Overdue · ${deadlineDateLabel(task)}` : dueLabel(task.due);
    if (!task.due) return 'No deadline';
    const label = dueLabel(task.due);
    return validTime(task.dueTime) ? `${label} · ${timeLabel(task.dueTime)}` : task.dueMode === 'eod' ? `${label} · EOD` : label;
  }
  function rescheduleTask(task, deadline, now = new Date()) {
    const due = deadline.due || '';
    const dueTime = due && validTime(deadline.dueTime) ? deadline.dueTime : '';
    const dueMode = due && !dueTime && deadline.dueMode === 'eod' ? 'eod' : '';
    const missedDeadlines = [...(task?.missedDeadlines ?? [])];
    if (task?.status !== 'done' && task?.due && deadlinePassed(task, now)) {
      const previous = { due: task.due, dueTime: task.dueTime || '', dueMode: task.dueMode || '' };
      const same = (a, b) => a.due === b.due && a.dueTime === b.dueTime && a.dueMode === b.dueMode;
      if (!same(previous, { due, dueTime, dueMode }) && !missedDeadlines.some(item => same(item, previous)))
        missedDeadlines.push(previous);
    }
    return { due, dueTime, dueMode, missedDeadlines };
  }
  const blocksFor = (rows, index) => (rows ?? []).flatMap(({ start, end, entries }, rowIndex) => {
    const entry = entries[index];
    return entry?.title ? [{ ...entry, start, end, rowIndex }] : [];
  }).sort((a, b) => a.start.localeCompare(b.start));
  const overnight = block => Boolean(block.end && block.end < block.start);

  function upcomingBlocks(rows, now = new Date()) {
    const day = dayIndex(now);
    const minute = elapsed(now);
    const ongoing = blocksFor(rows, (day + 6) % 7)
      .filter(block => overnight(block) && minutesOf(block.end) > minute)
      .map(block => ({ ...block, active: true, carry: true }));
    const upcoming = blocksFor(rows, day)
      .filter(block => block.end ? overnight(block) || minutesOf(block.end) > minute : minutesOf(block.start) >= minute)
      .map(block => ({ ...block, active: Boolean(block.end && minutesOf(block.start) <= minute) }));
    return [...ongoing, ...upcoming];
  }

  function updateSchedule(rows, day, rowIndex, block) {
    const updated = (rows ?? []).flatMap((row, index) => {
      if (index !== rowIndex) return [row];
      const entries = [...row.entries];
      entries[day] = null;
      return entries.some(Boolean) ? [{ ...row, entries }] : [];
    });
    if (block) {
      const { title, kind, start, end } = block;
      const entries = Array(7).fill(null);
      entries[day] = { title, kind };
      updated.push({ start, end, entries });
    }
    return updated;
  }

  function historyLabel(history) {
    if (!history?.date) return '';
    const label = history.kind === 'lastDone' ? 'Last done' : 'Received';
    if (history.precision === 'month') return `${label} around ${monthDate.format(parseDate(`${history.date}-01`))}`;
    if (history.precision === 'before') return `${label} by ${monthDate.format(parseDate(history.date))}`;
    const days = daysUntil(history.date);
    return days === 0 ? `${label} today` : `${label} ${shortDate.format(parseDate(history.date))}`;
  }

  const duration = minutes => minutes >= 60
    ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`
    : `${minutes}m`;
  const makeStep = (text, minutes = 30, done = false) => ({ id: id(), text, minutes, done });
  const makePlan = (title, steps = [], trigger = '', outcome = '') => ({ title, steps, trigger, outcome });
  const defaultSettings = { model: '', hours: 3, notifications: true, animation: true };
  const blank = () => ({ tasks: [], goals: [], settings: { ...defaultSettings, appearance: readAppearance() } });
  const read = data => data && Array.isArray(data.tasks) && Array.isArray(data.goals)
    ? { ...data, settings: { ...defaultSettings, ...data.settings, appearance: readAppearance(data.settings?.appearance) } }
    : examples();

  function readAppearance(value = {}) {
    value ??= {};
    const image = /^[a-f0-9]{64}\.webp$/.test(value.image) ? value.image : '';
    const amount = Number(value.blur);
    return {
      background: Object.hasOwn(backgrounds, value.background) && (value.background !== 'image' || image)
        ? value.background : defaultAppearance.background,
      image,
      imageName: image && typeof value.imageName === 'string' ? value.imageName.slice(0, 120) : '',
      theme: value.theme === 'custom' || Object.hasOwn(themes, value.theme) ? value.theme : defaultAppearance.theme,
      accent: /^#[a-f0-9]{6}$/i.test(value.accent) ? value.accent.toLowerCase() : defaultAppearance.accent,
      blur: Number.isFinite(amount) ? Math.max(0, Math.min(maximumBlur, Math.round(amount))) : defaultAppearance.blur,
      mode: Object.hasOwn(modes, value.mode) ? value.mode : defaultAppearance.mode
    };
  }
  const makeTask = (data = {}) => ({
    id: id(), title: '', notes: '', due: '', dueTime: '', dueMode: '', missedDeadlines: [], priority: 'medium', status: 'open', goal: '',
    active: 'A', plans: { A: makePlan('Primary plan'), B: makePlan('Backup plan') }, ...data
  });
  const planOf = (task, plan = task.active) => task.plans[plan];
  const progress = task => {
    const steps = planOf(task).steps;
    const done = steps.filter(step => step.done).length;
    return { done, total: steps.length, percent: task.status === 'done' ? 100 : steps.length ? Math.round(done * 100 / steps.length) : 0 };
  };
  const priorityRank = { high: 0, medium: 1, low: 2 };
  const compareDeadlines = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || deadlineMinute(a) - deadlineMinute(b);
  const nextTasks = tasks => tasks.filter(task => task.status !== 'done').sort((a, b) =>
    compareDeadlines(a, b) || (priorityRank[a.priority] - priorityRank[b.priority]) || a.title.localeCompare(b.title));
  const goalProgress = (goal, tasks) => {
    const linked = tasks.filter(task => task.goal === goal.id);
    const done = linked.filter(task => task.status === 'done').length;
    return { done, total: linked.length, percent: linked.length ? Math.round(linked.reduce((sum, task) => sum + progress(task).percent, 0) / linked.length) : 0 };
  };
  const remaining = plan => plan.steps.reduce((sum, step) => step.done ? sum : sum + step.minutes, 0);

  function examples() {
    const data = blank();
    const due = offset => dateKey(addDays(new Date(), offset));
    data.goals = [
      { id: 'sample-portfolio', title: 'Refresh my portfolio', notes: 'Show recent work with two clear case studies.', due: due(14), color: 'mint', sample: true },
      { id: 'sample-cert', title: 'Build a learning rhythm', notes: 'Finish the fundamentals and practice each week.', due: due(26), color: 'purple', sample: true }
    ];
    const task = (title, offset, priority, goal, details = {}) => makeTask({
      title, due: due(offset), priority, goal, sample: true, ...details
    });
    data.tasks = [
      task('Publish portfolio refresh', 1, 'high', 'sample-portfolio', {
        id: 'sample-publish', status: 'active', notes: 'Ship the new homepage and feature the two strongest case studies.',
        plans: {
          A: makePlan('Full portfolio release', [makeStep('Choose the featured case studies', 30, true), makeStep('Write the case-study summaries', 75), makeStep('Update the homepage and navigation', 90), makeStep('Check mobile and publish', 45)], 'Both case studies are ready by the review date.', 'Publish the homepage and two updated case studies together.'),
          B: makePlan('Ship the essentials', [makeStep('Pick the most complete case study', 20), makeStep('Publish a smaller homepage update', 70), makeStep('Schedule the second case study', 20)], 'Switch if the second case study misses review.', 'Publish the homepage with one case study and schedule the rest.')
        }
      }),
      task('Send the project proposal', 3, 'high', '', { id: 'sample-proposal', notes: 'Include timeline, scope, and a clearly marked estimate.', plans: {
        A: makePlan('Send the full proposal', [makeStep('Confirm scope and assumptions', 40), makeStep('Write and send the proposal', 80)]),
        B: makePlan('Send a short scope note', [makeStep('Send a preliminary scope and estimate', 30), makeStep('Schedule a call to confirm the details', 15)])
      } }),
      task('Complete lesson 04', 5, 'medium', 'sample-cert', { id: 'sample-lesson', status: 'active', plans: {
        A: makePlan('Study and practice', [makeStep('Read the lesson', 35, true), makeStep('Try the practice exercise', 45)]),
        B: makePlan('Start with the exercise', [makeStep('Try an example', 20), makeStep('Review concepts that came up', 20)])
      } }),
      task('Collect homepage inspiration', -3, 'low', 'sample-portfolio', { id: 'sample-references', status: 'done' })
    ];
    return data;
  }

  function scheduledMinutes(rows, kind, offset, now, cutoff = 1440) {
    const date = addDays(now, offset);
    const day = dayIndex(date);
    const cut = offset === 0 ? elapsed(now) : 0;
    const current = blocksFor(rows, day).filter(block => block.kind === kind && block.end)
      .map(block => [minutesOf(block.start), overnight(block) ? 1440 : minutesOf(block.end)]);
    const carry = blocksFor(rows, (day + 6) % 7).filter(block => block.kind === kind && overnight(block))
      .map(block => [0, minutesOf(block.end)]);
    // Overlapping blocks share the same hours in the deadline estimate.
    let countedUntil = cut;
    return [...current, ...carry].sort(([a], [b]) => a - b).reduce((sum, [start, end]) => {
      const available = Math.max(0, Math.min(end, cutoff) - Math.max(start, countedUntil));
      countedUntil = Math.max(countedUntil, end);
      return sum + available;
    }, 0);
  }

  function estimate(task, data, planKey = task.active, now = new Date()) {
    const plan = planOf(task, planKey);
    const minutes = remaining(plan);
    const days = daysUntil(task.due, now);
    const budget = data.settings.hours * 60;
    const week = data.week?.current;
    const scheduled = Boolean(task.scheduleType && task.due && days >= 0 && days <= 60 && Array.isArray(week)
      && weekdays.some((_, day) => blocksFor(week, day).some(block => block.kind === task.scheduleType && block.end)));
    const earlier = data.tasks.filter(other => other.id !== task.id && other.status !== 'done'
      && other.due && task.due && compareDeadlines(other, task) <= 0 && (!scheduled || other.scheduleType === task.scheduleType));
    const competing = earlier.reduce((sum, other) => sum + remaining(planOf(other)), 0);
    const capacity = days < 0 ? 0 : scheduled
      ? Array.from({ length: days + 1 }, (_, offset) => scheduledMinutes(week, task.scheduleType, offset, now,
        offset === days ? deadlineMinute(task) : 1440)).reduce((sum, value) => sum + value, 0)
      : validTime(task.dueTime) ? Math.max(0, days) * budget + Math.min(budget, Math.max(0, deadlineMinute(task) - (days === 0 ? elapsed(now) : 0)))
        : (days + 1) * budget;
    const available = Math.max(0, capacity - competing);
    const risk = task.status === 'done' ? 'Low'
      : deadlinePassed(task, now) || (planKey === task.active && task.status === 'blocked') || minutes > available ? 'High'
      : !task.due || !plan.steps.length ? 'Unknown'
      : days < 1 || minutes > available * .75 ? 'Medium' : 'Low';
    let finishOffset = Math.max(0, Math.ceil((minutes + competing) / budget) - 1);
    if (scheduled && minutes > 0) {
      let unallocated = minutes + competing;
      finishOffset = 0;
      while (finishOffset < 67) {
        unallocated -= scheduledMinutes(week, task.scheduleType, finishOffset, now);
        if (unallocated <= 0) break;
        finishOffset += 1;
      }
    }
    const completion = plan.steps.length && minutes > 0 && (!scheduled || finishOffset < 67) ? dateKey(addDays(now, finishOffset)) : '';
    return { minutes, risk, completion, scheduled, available, next: plan.steps.find(step => !step.done)?.text };
  }

  function cleanAnalysis(result) {
    const content = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
    const cleanPlan = plan => makePlan(
      content(plan?.title, 80) || 'Suggested plan',
      (Array.isArray(plan?.steps) ? plan.steps : []).slice(0, 8)
        .filter(step => content(step?.text, 150))
        .map(step => makeStep(content(step.text, 150), Math.max(5, Math.min(1440, Math.round(Number(step.minutes)) || 30)))),
      content(plan?.trigger, 280), content(plan?.outcome, 280)
    );
    const summary = content(result?.summary, 800);
    const planA = cleanPlan(result?.planA);
    const planB = cleanPlan(result?.planB);
    if (!summary || !planA.steps.length || !planB.steps.length)
      throw new Error('The model returned an incomplete plan. Try again or choose another model.');
    return { summary, next: content(result.next, 140), risk: ['Low', 'Medium', 'High'].includes(result.risk) ? result.risk : 'Unknown', planA, planB };
  }

  return { priorities, statuses, themes, modes, backgrounds, maximumBlur, readAppearance, clock, shortDate, longDate, monthDate, weekdays, blockKinds, id, dateKey, parseDate, addDays, daysUntil,
    dueLabel, taskDueLabel, deadlinePassed, deadlineDateLabel, rescheduleTask, validTime, historyLabel, dayIndex, minutesOf, minuteTime, timeLabel, blocksFor, upcomingBlocks, updateSchedule, overnight, duration, blank, read,
    makeStep, makePlan, makeTask, planOf, progress, nextTasks, goalProgress, remaining, estimate, cleanAnalysis };
})();
