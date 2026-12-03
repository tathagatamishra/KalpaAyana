const Pickers = (() => {
  const dateLabel = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const fullDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const pad = value => String(value).padStart(2, '0');
  let nextId = 0;
  let active;

  function display(kind, value) {
    if (kind === 'date') return value ? dateLabel.format(D.parseDate(value)) : 'Choose date';
    return D.validTime(value) ? D.timeLabel(value) : 'Choose time';
  }

  function popover(id, label) {
    return `<div class="picker-panel" popover="auto" role="dialog" aria-label="${e(label)}" id="${id}" tabindex="-1"></div>`;
  }

  function field(kind, name, label, value = '', required = false) {
    const id = `picker-${++nextId}`;
    value ??= '';
    return `<div class="picker-field" data-picker="${kind}"${required ? ' data-required' : ''}>
      <span class="picker-caption" id="${id}-label">${e(label)}</span>
      <button type="button" class="picker-trigger" aria-labelledby="${id}-label ${id}-value"
        aria-haspopup="dialog" aria-expanded="false" aria-controls="${id}">
        <span id="${id}-value" data-picker-value${value ? '' : ' class="muted"'}>${e(display(kind, value))}</span>
        ${icon(kind === 'time' ? 'clock' : 'calendar', 16)}
      </button>
      <input type="hidden" name="${e(name)}" value="${e(value)}">${popover(id, label)}
    </div>`;
  }

  function color(value, selected) {
    return `<div class="picker-color" data-picker="color">
      <button type="button" class="custom-theme picker-trigger${selected ? ' selected' : ''}" id="theme-accent"
        aria-label="Custom theme color" aria-haspopup="dialog" aria-expanded="false" aria-controls="theme-color-picker">
        <span class="theme-swatch" style="--swatch:${e(value)}"></span>Custom
      </button>
      <input type="hidden" id="theme-accent-value" value="${e(value)}">
      ${popover('theme-color-picker', 'Custom theme color')}
    </div>`;
  }

  function set(input, value) {
    input.value = value;
    const field = input.closest('[data-picker]');
    const label = field.querySelector('[data-picker-value]');
    if (label) {
      label.textContent = display(field.dataset.picker, value);
      label.classList.toggle('muted', !value);
    }
  }

  function focus(input) {
    (input.closest('[data-picker]')?.querySelector('.picker-trigger') ?? input).focus();
  }

  function button(label, action, value, pressed) {
    return `<button type="button" data-pick="${action}" data-value="${value}"
      aria-pressed="${pressed}">${label}</button>`;
  }

  function footer(canClear, extra = '') {
    return `<div class="picker-footer">
      ${canClear ? '<button type="button" class="button bare" data-pick="clear">Clear</button>' : '<span></span>'}
      ${extra}<button type="button" class="button primary" data-pick="done">Done</button>
    </div><p class="picker-error" role="alert" hidden></p>`;
  }

  function timePanel(value, required) {
    const [hour, minute] = (D.validTime(value) ? value : '09:00').split(':').map(Number);
    return `<div class="picker-caption">Hour</div>
      <div class="picker-hours" role="group" aria-label="Hour">${Array.from({ length: 12 }, (_, i) =>
        button(i + 1, 'hour', i + 1, i + 1 === (hour % 12 || 12))).join('')}</div>
      <div class="picker-time-options">
        <label>Minutes <input data-minute type="text" inputmode="numeric" maxlength="2" value="${pad(minute)}"></label>
        <div class="picker-period" role="group" aria-label="AM or PM">${button('AM', 'period', 'AM', hour < 12)}${button('PM', 'period', 'PM', hour >= 12)}</div>
      </div>
      <div class="picker-minutes" role="group" aria-label="Quick minutes">${[0, 15, 30, 45].map(n =>
        button(pad(n), 'minute', pad(n), n === minute)).join('')}</div>
      ${footer(!required)}`;
  }

  function datePanel(value) {
    const typed = `<input data-date type="text" aria-label="Date as year, month, and day" placeholder="YYYY-MM-DD" maxlength="10" value="${e(value)}">`;
    return `<div class="picker-date-header">
      <button type="button" data-pick="month" data-value="-1" aria-label="Previous month">${icon('left', 16)}</button>
      <strong data-picker-month aria-live="polite"></strong>
      <button type="button" data-pick="month" data-value="1" aria-label="Next month">${icon('chevron', 16)}</button>
    </div>
    <div class="picker-calendar" data-calendar></div>
    <button type="button" class="button bare picker-today" data-pick="today">Today</button>
    ${footer(true, typed)}`;
  }

  function drawCalendar() {
    const { panel, month, input } = active;
    const offset = D.dayIndex(month);
    const end = new Date(month);
    end.setMonth(end.getMonth() + 1, 0);
    const today = D.dateKey();
    const days = Array.from({ length: offset + end.getDate() }, (_, index) => {
      if (index < offset) return '<span></span>';
      const day = D.addDays(month, index - offset);
      const key = D.dateKey(day);
      return `<button type="button" data-pick="day" data-value="${key}" aria-label="${e(fullDate.format(day))}"
        aria-pressed="${key === input.value}"${key === today ? ' aria-current="date"' : ''}>${day.getDate()}</button>`;
    });
    panel.querySelector('[data-picker-month]').textContent = D.monthDate.format(month);
    panel.querySelector('[data-calendar]').innerHTML = D.weekdays.map(day => `<abbr title="${day}">${day.slice(0, 2)}</abbr>`).join('') + days.join('');
  }

  const rgb = hex => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
  const hexColor = value => /^#?[0-9a-f]{6}$/i.test(value) ? '#' + value.replace('#', '').toLowerCase() : '';

  function colorPanel(value) {
    const channels = rgb(value);
    return `<div class="picker-color-preview">
      <span class="theme-swatch" data-preview style="--swatch:${e(value)}"></span>
      <label>Hex color <input data-hex type="text" maxlength="7" spellcheck="false" value="${e(value)}"></label>
    </div>
    <div class="picker-channels">${['Red', 'Green', 'Blue'].map((channel, index) => `<label>${channel}
      <input type="range" min="0" max="255" data-channel value="${channels[index]}"><output>${channels[index]}</output>
    </label>`).join('')}</div>${footer(false)}`;
  }

  function position() {
    if (!active?.panel.matches(':popover-open')) return;
    const { panel, trigger } = active;
    const box = trigger.getBoundingClientRect();
    const above = box.top - panel.offsetHeight - 6;
    const below = box.bottom + 6;
    const preferred = below + panel.offsetHeight > innerHeight - 10 && above >= 10 ? above : below;
    panel.style.top = `${Math.max(10, Math.min(preferred, innerHeight - panel.offsetHeight - 10))}px`;
    panel.style.left = `${Math.max(10, Math.min(box.left, innerWidth - panel.offsetWidth - 10))}px`;
  }

  function open(trigger) {
    const field = trigger.closest('[data-picker]');
    const panel = field.querySelector('[popover]');
    if (panel.matches(':popover-open')) { panel.hidePopover(); return; }
    if (active?.panel.matches(':popover-open')) active.panel.hidePopover();
    const input = field.querySelector('input');
    const kind = field.dataset.picker;
    active = { panel, input, trigger, kind };
    if (kind === 'time') panel.innerHTML = timePanel(input.value, field.hasAttribute('data-required'));
    if (kind === 'date') {
      active.month = input.value ? D.parseDate(input.value) : new Date();
      active.month.setDate(1);
      panel.innerHTML = datePanel(input.value);
      drawCalendar();
    }
    if (kind === 'color') panel.innerHTML = colorPanel(input.value);
    panel.showPopover();
    trigger.setAttribute('aria-expanded', 'true');
    position();
    panel.focus({ preventScroll: true });
  }

  function commit(value) {
    const { input, panel, trigger } = active;
    panel.hidePopover();
    set(input, value);
    trigger.focus({ preventScroll: true });
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function error(message, control) {
    const notice = active.panel.querySelector('.picker-error');
    notice.textContent = message;
    notice.hidden = !message;
    control?.focus();
    position();
  }

  function choose() {
    const { panel, kind } = active;
    if (kind === 'time') {
      const minute = panel.querySelector('[data-minute]');
      if (!/^\d{1,2}$/.test(minute.value) || Number(minute.value) > 59) {
        error('Enter minutes from 00 to 59.', minute);
        return;
      }
      const hour = Number(panel.querySelector('[data-pick="hour"][aria-pressed="true"]').dataset.value);
      const pm = panel.querySelector('[data-pick="period"][aria-pressed="true"]').dataset.value === 'PM';
      commit(`${pad(hour % 12 + (pm ? 12 : 0))}:${pad(Number(minute.value))}`);
    } else if (kind === 'date') {
      const field = panel.querySelector('[data-date]');
      const value = field.value.trim();
      const date = D.parseDate(value);
      if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(date.getTime()) && D.dateKey(date) === value) commit(value);
      else error('Choose a day or enter a date as YYYY-MM-DD.', field);
    } else {
      const field = panel.querySelector('[data-hex]');
      const value = hexColor(field.value);
      if (value) commit(value);
      else error('Enter a six-digit hex color.', field);
    }
  }

  function mark(panel, action, value) {
    panel.querySelectorAll(`[data-pick="${action}"]`).forEach(item =>
      item.setAttribute('aria-pressed', String(item.dataset.value === value)));
  }

  document.addEventListener('click', event => {
    const trigger = event.target.closest('.picker-trigger');
    if (trigger) { open(trigger); return; }
    const item = event.target.closest('[data-pick]');
    if (!item || !active?.panel.contains(item)) return;
    const { panel, month } = active;
    const { pick, value } = item.dataset;
    switch (pick) {
      case 'hour':
      case 'period': mark(panel, pick, value); break;
      case 'minute':
        panel.querySelector('[data-minute]').value = value;
        mark(panel, pick, value);
        error('');
        break;
      case 'month':
        month.setMonth(month.getMonth() + Number(value));
        drawCalendar();
        position();
        break;
      case 'day': commit(value); break;
      case 'today': commit(D.dateKey()); break;
      case 'clear': commit(''); break;
      case 'done': choose(); break;
    }
  });

  document.addEventListener('input', event => {
    const field = event.target;
    if (!active?.panel.contains(field)) return;
    const { panel } = active;
    error('');
    if (field.matches('[data-minute]')) mark(panel, 'minute', field.value ? pad(Number(field.value)) : '');
    if (active.kind !== 'color') return;
    const channels = [...panel.querySelectorAll('[data-channel]')];
    const hex = panel.querySelector('[data-hex]');
    if (field !== hex) hex.value = '#' + channels.map(slider => Number(slider.value).toString(16).padStart(2, '0')).join('');
    const value = hexColor(hex.value);
    if (!value) return;
    const amounts = rgb(value);
    channels.forEach((slider, index) => {
      slider.value = amounts[index];
      slider.nextElementSibling.value = amounts[index];
    });
    panel.querySelector('[data-preview]').style.setProperty('--swatch', value);
  });

  document.addEventListener('toggle', event => {
    if (!event.target.matches('.picker-panel') || event.newState !== 'closed') return;
    event.target.closest('[data-picker]')?.querySelector('.picker-trigger')?.setAttribute('aria-expanded', 'false');
    if (active?.panel === event.target) active = undefined;
  }, true);
  document.addEventListener('keydown', event => {
    if (!active?.panel.matches(':popover-open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      active.panel.hidePopover();
      active.trigger.focus();
    } else if (event.key === 'Enter' && event.target.matches('.picker-panel input:not([type="range"])')) {
      event.preventDefault();
      choose();
    }
  });
  window.addEventListener('resize', position);
  document.addEventListener('scroll', position, true);
  return { field, color, set, focus };
})();
