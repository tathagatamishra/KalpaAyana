const icons = {
  field: '<path d="M3 17c4.7-3.1 11.7-3.1 18 0M3 21c4.7-3.1 11.7-3.1 18 0"/><path d="M7 13a5 5 0 0 1 10 0M12 3v2M4.3 7.1 5.7 8.5m12.6 0 1.4-1.4"/>',
  grid: '<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.3"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.3"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.3"/><rect x="14" y="14" width="6.5" height="6.5" rx="1.3"/>',
  list: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m7 10 1 1 2-2m2.5 1.5H17M7 15h3m2.5 0H17"/>',
  target: '<circle cx="12" cy="12" r="8.7"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3"/>',
  calendar: '<rect x="3.5" y="5.5" width="17" height="15.5" rx="2"/><path d="M7.5 3v5m9-5v5m-13 3h17m-13 4h2m3 0h2m2.5 0h1"/>',
  spark: '<path d="M12 2.9 14.2 9.8 21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 2.9ZM19.3 3v4m-2-2h4M4 17v4m-2-2h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.7l.1.1-2.7 2.7-.1-.1a1.6 1.6 0 0 0-1.7-.3 1.6 1.6 0 0 0-1 1.5v.2h-3.9v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.7.3l-.1.1-2.7-2.7.1-.1a1.6 1.6 0 0 0 .3-1.7 1.6 1.6 0 0 0-1.5-1h-.2v-3.9h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.7l-.1-.1 2.7-2.7.1.1a1.6 1.6 0 0 0 1.7.3 1.6 1.6 0 0 0 1-1.5v-.2h3.9v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.7-.3l.1-.1 2.7 2.7-.1.1a1.6 1.6 0 0 0-.3 1.7 1.6 1.6 0 0 0 1.5 1h.2v3.9H21a1.6 1.6 0 0 0-1.6 1Z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M9 20.5h6m-3-4v4M6.5 13l3.5-3 2.2 2.2 2.8-3 2.5 3.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  diagonal: '<path d="M6 18 18 6M8 6h10v10"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 1.5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  branch: '<circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="6" r="2"/><path d="M7 7v10M17 8c0 4-4 5-10 5"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  trash: '<path d="M4 6h16M9 6V3.5h6V6m3 0-.8 13a1.5 1.5 0 0 1-1.5 1.5H8.3A1.5 1.5 0 0 1 6.8 19L6 6m4 4v6m4-6v6"/>',
  edit: '<path d="m14.5 5.5 4 4M5 19l4.5-1 10-10a2.8 2.8 0 0 0-4-4l-10 10L5 19Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.75"/><path d="m15 15 4.5 4.5"/>',
  alert: '<path d="m10.2 5.3-6.7 12a1.8 1.8 0 0 0 1.6 2.7h13.8a1.8 1.8 0 0 0 1.6-2.7l-6.7-12a2 2 0 0 0-3.6 0Z"/><path d="M12 9.5v3.8m0 3.4h.02"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5m0-8h.02"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-5L4 8m0-5v5h5m-5 5a8 8 0 0 0 14 5l2-2m0 5v-5h-5"/>',
  flag: '<path d="M5 21V4m0 1c5-4 9 4 14 0v10c-5 4-9-4-14 0"/>',
  arrowdown: '<path d="M12 5v14m-5-5 5 5 5-5"/>',
  arrowup: '<path d="M12 19V5m-5 5 5-5 5 5"/>'
};

function icon(name, size = 20) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] ?? ''}</svg>`;
}
