const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COLORS = [
  ['none', 'None'],
  ['red', 'Red'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['blue', 'Blue'],
];
const REPEATS = [
  ['none', 'None'],
  ['daily', 'Daily'],
  ['weekdays', 'Weekdays'],
  ['weekly', 'Weekly'],
];

let session = null;
let errorText = '';
let editor = null;
let draftTitle = '';
let codeSent = false;
let emailDraft = '';
let renderToken = 0;

const root = document.querySelector('#app');

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null) continue;
    if (key === 'class') node.className = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children) node.append(child);
  return node;
}

function text(value) {
  return document.createTextNode(value);
}

function weekdayIndex(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (date.getUTCDay() + 6) % 7;
}

function addDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function shiftMonth(iso, delta) {
  const [year, month] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return date.toISOString().slice(0, 10);
}

function monthLabel(iso) {
  const [year, month] = iso.split('-').map(Number);
  const name = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en', { month: 'long', timeZone: 'UTC' });
  return `${name} ${year}`;
}

function parseRoute() {
  const [screen = 'week', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  if (screen === 'day' || screen === 'month' || screen === 'settings') return { screen, arg };
  return { screen: 'week', arg };
}

function message(error) {
  if (error.offline) return 'Not saved. You are offline.';
  if (error.code === 'invalid-email') return 'Enter a valid email address.';
  if (error.code === 'too-soon') return 'Wait a minute before requesting another code.';
  if (error.code === 'invalid-code') return "That code didn't work.";
  if (error.code === 'empty-title') return 'A line needs a title.';
  return 'Not saved.';
}

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: options.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'same-origin',
    });
  } catch {
    const error = new Error('offline');
    error.offline = true;
    throw error;
  }
  const raw = await response.text();
  const body = raw ? JSON.parse(raw) : null;
  if (response.status === 401) session = null;
  if (!response.ok) {
    const error = new Error(body?.error || 'failed');
    error.code = body?.error;
    error.status = response.status;
    throw error;
  }
  return body;
}

function banner() {
  return el('p', { class: 'status', role: 'status' }, [text(errorText)]);
}

function nav(current) {
  const link = (screen, label) => {
    const node = el('a', { href: `#/${screen}` }, [text(label)]);
    if (screen === current) node.setAttribute('aria-current', 'page');
    return node;
  };
  return el('nav', { class: 'nav' }, [link('week', 'Week'), link('month', 'Month'), link('settings', 'Settings')]);
}

function pager(previousLabel, nextLabel, onPrevious, onNext) {
  const previous = el('button', { type: 'button' }, [text(previousLabel)]);
  const next = el('button', { type: 'button' }, [text(nextLabel)]);
  previous.addEventListener('click', onPrevious);
  next.addEventListener('click', onNext);
  return el('div', { class: 'pager' }, [previous, next]);
}

function paint(nodes) {
  root.replaceChildren(...nodes);
}

function lineNode(line, placement, { large = false } = {}) {
  const row = el('div', {
    class: `line${line.done ? ' is-done' : ''}`,
    'data-id': line.id,
    'data-open': line.done ? 'false' : 'true',
  });
  const box = el('input', { type: 'checkbox', 'aria-label': `Done ${line.title}` });
  box.checked = line.done;
  box.addEventListener('change', () => toggleDone(line, placement, box));
  const title = el('button', { type: 'button', class: `title ink-${line.color}` }, [text(line.title)]);
  if (large) title.style.fontSize = '16px';
  if (!line.done) bindDrag(title, line, placement, row);
  else title.addEventListener('click', () => openEditor(line, placement));
  row.append(box, title);
  return row;
}

function bindDrag(title, line, placement, row) {
  title.addEventListener('pointerdown', (event) => {
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    const move = (pointer) => {
      if (!dragging && Math.hypot(pointer.clientX - startX, pointer.clientY - startY) > 8) {
        dragging = true;
        row.classList.add('drop');
      }
    };
    const up = async (pointer) => {
      title.removeEventListener('pointermove', move);
      title.removeEventListener('pointerup', up);
      row.classList.remove('drop');
      if (!dragging) {
        openEditor(line, placement);
        return;
      }
      const target = document.elementFromPoint(pointer.clientX, pointer.clientY)?.closest('[data-drop]');
      if (!target) return;
      try {
        await dropLine(line, placement, target, pointer.clientY);
        errorText = '';
        await render();
      } catch (error) {
        errorText = message(error);
        await render();
      }
    };
    title.setPointerCapture(event.pointerId);
    title.addEventListener('pointermove', move);
    title.addEventListener('pointerup', up);
  });
}

async function dropLine(line, placement, target, y) {
  const dest = target.dataset.drop;
  if (dest === placement) {
    const ids = orderAt(target, line.id, y);
    const current = [...target.querySelectorAll('.line[data-open="true"]')].map((row) => row.dataset.id);
    if (ids.join() === current.join()) return;
    const path = placement === 'someday' ? '/api/someday/order' : `/api/days/${placement}/order`;
    await api(path, { body: { ids } });
    return;
  }
  const body = { to: dest };
  if (placement !== 'someday') body.on = placement;
  await api(`/api/lines/${line.id}/move`, { body });
}

function orderAt(container, lineId, y) {
  const rows = [...container.querySelectorAll('.line[data-open="true"]')].filter((row) => row.dataset.id !== lineId);
  let index = rows.length;
  for (let i = 0; i < rows.length; i += 1) {
    const box = rows[i].getBoundingClientRect();
    if (y < box.top + box.height / 2) {
      index = i;
      break;
    }
  }
  const ids = rows.map((row) => row.dataset.id);
  ids.splice(index, 0, lineId);
  return ids;
}

async function toggleDone(line, placement, box) {
  const body = { done: box.checked };
  if (line.repeat !== 'none') body.on = placement;
  try {
    await api(`/api/lines/${line.id}`, { method: 'PATCH', body });
    errorText = '';
    await render();
  } catch (error) {
    box.checked = line.done;
    errorText = message(error);
    const existing = root.querySelector('.status');
    if (existing) existing.textContent = errorText;
    else root.prepend(banner());
  }
}

function openEditor(line, placement) {
  editor = {
    line,
    placement,
    title: line.title,
    color: line.color,
    repeat: line.repeat,
    ask: false,
    confirmDelete: false,
  };
  render();
}

function addForm(placeholder, onSubmit) {
  const input = el('input', { type: 'text', 'aria-label': placeholder, placeholder });
  input.value = draftTitle;
  input.addEventListener('input', () => {
    draftTitle = input.value;
  });
  const form = el('form', { class: 'add-line' }, [input]);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    draftTitle = input.value;
    try {
      await onSubmit(draftTitle);
      draftTitle = '';
      errorText = '';
      await render();
    } catch (error) {
      errorText = message(error);
      await render();
    }
  });
  return form;
}

async function render() {
  const token = ++renderToken;
  if (!session) {
    if (token !== renderToken) return;
    paint([signInScreen()]);
    return;
  }
  const route = parseRoute();
  try {
    const screen = editor ? editorScreen() : await screenFor(route);
    if (token !== renderToken) return;
    const nodes = [nav(route.screen)];
    if (errorText) nodes.push(banner());
    nodes.push(screen);
    paint(nodes);
  } catch (error) {
    if (token !== renderToken) return;
    if (!session) {
      paint([signInScreen()]);
      return;
    }
    if (!errorText) errorText = error.offline ? "Can't load the calendar." : 'Not saved.';
    if (root.querySelector('.week, .screen, .settings, .editor')) {
      const status = root.querySelector('.status');
      if (status) status.textContent = errorText;
      else root.querySelector('.nav')?.after(banner());
      return;
    }
    paint([nav(route.screen), banner()]);
  }
}

function signInScreen() {
  const email = el('input', { type: 'email', autocomplete: 'email', 'aria-label': 'Email' });
  email.value = emailDraft;
  email.addEventListener('input', () => {
    emailDraft = email.value;
  });
  const requestButton = el('button', { type: 'submit' }, [text('Email me a code')]);
  const form = el('form', {}, [email, requestButton]);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    emailDraft = email.value;
    try {
      await api('/api/sign-in/request', { body: { email: emailDraft } });
      codeSent = true;
      errorText = '';
      await render();
    } catch (error) {
      errorText = message(error);
      await render();
    }
  });
  const nodes = [el('h1', {}, [text('Week')]), form];
  if (errorText) nodes.push(banner());
  if (codeSent) {
    const code = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', 'aria-label': 'Code', maxlength: '6' });
    const verify = el('button', { type: 'button' }, [text('Sign in')]);
    verify.addEventListener('click', async () => {
      try {
        const result = await api('/api/sign-in/verify', { body: { email: emailDraft, code: code.value.trim() } });
        session = result.email;
        codeSent = false;
        errorText = '';
        location.hash = '#/week';
        await render();
      } catch (error) {
        errorText = message(error);
        await render();
      }
    });
    nodes.push(code, verify);
  }
  return el('section', { class: 'sign-in' }, nodes);
}

async function screenFor(route) {
  if (route.screen === 'settings') return settingsScreen();
  if (route.screen === 'day') return dayScreen(route.arg);
  if (route.screen === 'month') return monthScreen(route.arg);
  return weekScreen(route.arg);
}

async function weekScreen(arg) {
  const week = await api(arg ? `/api/week?date=${arg}` : '/api/week');
  const columns = week.days.map((day) => {
    const column = el('section', { class: `day-col${day.date === week.today ? ' is-today' : ''}`, 'data-drop': day.date });
    const label = el('a', { class: 'day-link', href: `#/day/${day.date}` }, [
      text(WEEKDAYS[weekdayIndex(day.date)]),
      el('br'),
      text(day.date.slice(8)),
    ]);
    column.append(label);
    for (const line of day.lines) column.append(lineNode(line, day.date));
    return column;
  });
  const someday = el('section', { class: 'someday', 'data-drop': 'someday' }, [
    el('h2', {}, [text('Someday')]),
    ...week.someday.map((line) => lineNode(line, 'someday')),
    addForm('Add a line', (title) => api('/api/someday/lines', { body: { title } })),
  ]);
  return el('div', {}, [
    pager(
      'Previous week',
      'Next week',
      () => { location.hash = `#/week/${addDays(week.start, -7)}`; },
      () => { location.hash = `#/week/${addDays(week.start, 7)}`; },
    ),
    el('div', { class: 'week' }, columns),
    someday,
  ]);
}

async function dayScreen(arg) {
  if (!arg) {
    const week = await api('/api/week');
    location.hash = `#/day/${week.today}`;
    return el('div');
  }
  const day = await api(`/api/day?date=${arg}`);
  const list = el('div', { class: 'day-list', 'data-drop': arg });
  for (const line of day.lines) list.append(lineNode(line, arg, { large: true }));
  list.append(addForm('Add a line', (title) => api(`/api/days/${arg}/lines`, { body: { title } })));
  return el('section', { class: 'screen' }, [
    pager(
      'Previous day',
      'Next day',
      () => { location.hash = `#/day/${addDays(arg, -1)}`; },
      () => { location.hash = `#/day/${addDays(arg, 1)}`; },
    ),
    el('h1', {}, [text(`${WEEKDAYS[weekdayIndex(arg)]} ${arg.slice(8)}`)]),
    list,
  ]);
}

async function monthScreen(arg) {
  const anchor = arg ? `${arg}-01` : (await api('/api/week')).today;
  const month = await api(`/api/month?date=${anchor}`);
  const grid = el('div', { class: 'month' });
  for (const name of WEEKDAYS) grid.append(el('div', { class: 'month-name' }, [text(name.slice(0, 1))]));
  for (let i = 0; i < weekdayIndex(month.days[0].date); i += 1) grid.append(el('div'));
  for (const day of month.days) {
    const dots = el('span', { class: 'dots' });
    for (const color of day.dots) dots.append(el('span', { class: `dot dot-${color}` }));
    const cell = el('button', { type: 'button', class: `cell${day.date === month.today ? ' is-today' : ''}` }, [
      text(String(Number(day.date.slice(8)))),
      dots,
    ]);
    cell.addEventListener('click', () => { location.hash = `#/day/${day.date}`; });
    grid.append(cell);
  }
  const label = month.days[0].date;
  return el('section', { class: 'screen' }, [
    pager(
      'Previous month',
      'Next month',
      () => { location.hash = `#/month/${shiftMonth(label, -1).slice(0, 7)}`; },
      () => { location.hash = `#/month/${shiftMonth(label, 1).slice(0, 7)}`; },
    ),
    el('h1', {}, [text(monthLabel(label))]),
    grid,
  ]);
}

async function settingsScreen() {
  const settings = await api('/api/settings');
  const modes = [
    ['leave', 'Leave them put'],
    ['next-day', 'Next day'],
    ['someday', 'Someday'],
  ];
  const field = el('fieldset', {}, [el('legend', {}, [text('Carry')])]);
  for (const [value, label] of modes) {
    const input = el('input', { type: 'radio', name: 'carry', value });
    input.checked = settings.carry === value;
    input.addEventListener('change', async () => {
      try {
        await api('/api/settings', { method: 'PATCH', body: { carry: value } });
        errorText = '';
      } catch (error) {
        errorText = message(error);
      }
      await render();
    });
    field.append(el('label', {}, [input, text(` ${label}`)]));
  }
  const signOut = el('button', { type: 'button', class: 'text-button' }, [text('Sign out')]);
  signOut.addEventListener('click', async () => {
    try {
      await api('/api/sign-out', { method: 'POST' });
      session = null;
      editor = null;
      errorText = '';
      location.hash = '#/week';
      await render();
    } catch (error) {
      errorText = message(error);
      await render();
    }
  });
  return el('section', { class: 'settings' }, [field, signOut]);
}

function editorScreen() {
  const current = editor;
  const title = el('input', { type: 'text', 'aria-label': 'Title' });
  title.value = current.title;
  title.addEventListener('input', () => { current.title = title.value; });
  const colors = el('div', { class: 'choices' });
  for (const [value, label] of COLORS) {
    const button = el('button', { type: 'button', 'aria-pressed': String(current.color === value) }, [text(label)]);
    button.addEventListener('click', () => { current.color = value; current.ask = false; render(); });
    colors.append(button);
  }
  const nodes = [el('h1', {}, [text('Line')]), title, colors];
  if (current.placement !== 'someday') {
    const repeats = el('div', { class: 'choices' });
    for (const [value, label] of REPEATS) {
      const button = el('button', { type: 'button', 'aria-pressed': String(current.repeat === value) }, [text(label)]);
      button.addEventListener('click', () => { current.repeat = value; current.ask = false; render(); });
      repeats.append(button);
    }
    nodes.push(repeats);
    for (const [to, label] of [['tomorrow', 'Tomorrow'], ['next-week', 'Next week'], ['someday', 'Someday']]) {
      const button = el('button', { type: 'button', class: 'text-button' }, [text(label)]);
      button.addEventListener('click', () => moveEditor(to));
      nodes.push(button);
    }
  }
  if (current.ask) {
    nodes.push(el('p', {}, [text('Save for this day, or for this day and the future.')]));
    const today = el('button', { type: 'button' }, [text('This day')]);
    const future = el('button', { type: 'button' }, [text('This day and the future')]);
    today.addEventListener('click', () => saveEditor('day'));
    future.addEventListener('click', () => saveEditor('future'));
    nodes.push(el('div', { class: 'choices' }, [today, future]));
  } else {
    const save = el('button', { type: 'button' }, [text('Save')]);
    save.addEventListener('click', () => saveEditor(null));
    nodes.push(save);
  }
  const remove = el('button', { type: 'button' }, [text(current.confirmDelete ? 'Delete this line' : 'Delete')]);
  remove.addEventListener('click', () => {
    if (!current.confirmDelete) {
      current.confirmDelete = true;
      render();
      return;
    }
    deleteEditor();
  });
  const back = el('button', { type: 'button' }, [text('Back')]);
  back.addEventListener('click', () => { editor = null; render(); });
  nodes.push(remove, back);
  return el('section', { class: 'editor' }, nodes);
}

function changedFields() {
  const current = editor;
  const field = root.querySelector('.editor input[aria-label="Title"]');
  if (field) current.title = field.value;
  const body = {};
  if (current.title.trim() !== current.line.title) body.title = current.title;
  if (current.color !== current.line.color) body.color = current.color;
  if (current.placement !== 'someday' && current.repeat !== current.line.repeat) body.repeat = current.repeat;
  return body;
}

async function saveEditor(scope) {
  const body = changedFields();
  if (Object.keys(body).length === 0) {
    editor = null;
    await render();
    return;
  }
  const repeating = editor.line.repeat !== 'none';
  if (repeating && !scope) {
    editor.ask = true;
    await render();
    return;
  }
  if (scope) body.scope = scope;
  if (editor.placement !== 'someday') body.on = editor.placement;
  try {
    await api(`/api/lines/${editor.line.id}`, { method: 'PATCH', body });
    editor = null;
    errorText = '';
    await render();
  } catch (error) {
    errorText = message(error);
    await render();
  }
}

async function moveEditor(to) {
  const body = { to };
  if (editor.placement !== 'someday') body.on = editor.placement;
  try {
    await api(`/api/lines/${editor.line.id}/move`, { body });
    editor = null;
    errorText = '';
    await render();
  } catch (error) {
    errorText = message(error);
    await render();
  }
}

async function deleteEditor() {
  const path = editor.line.repeat === 'none' || editor.placement === 'someday'
    ? `/api/lines/${editor.line.id}`
    : `/api/lines/${editor.line.id}?on=${editor.placement}`;
  try {
    await api(path, { method: 'DELETE' });
    editor = null;
    errorText = '';
    await render();
  } catch (error) {
    errorText = message(error);
    await render();
  }
}

window.addEventListener('hashchange', () => {
  editor = null;
  errorText = '';
  render();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

const me = await api('/api/me').catch(() => null);
session = me?.email ?? null;
if (!location.hash) location.hash = '#/week';
render();
