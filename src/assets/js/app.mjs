import { encodings, separators, MAX_FILE_BYTES, number } from './sample.mjs';
const { default: strings } = await import(
  './' + document.documentElement.lang + '.mjs'
);
const element = (id) => document.getElementById(id);
const locale = document.documentElement.lang;
const integers = new Intl.NumberFormat(locale, { useGrouping: 'always' });
const decimals = new Intl.NumberFormat(locale, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const percent = new Intl.NumberFormat(locale, { style: 'percent' });
function sizeLabel(bytes) {
  const [unit, scale] =
    bytes >= 1e9 ? ['GB', 1e9] : bytes >= 1e6 ? ['MB', 1e6] : ['KB', 1e3];
  return decimals.format(bytes / scale) + ' ' + unit;
}
function duration(seconds) {
  const total = Math.round(seconds);
  return (
    (total >= 60 ? integers.format(Math.floor(total / 60)) + ' min ' : '') +
    integers.format(total % 60) +
    ' s'
  );
}
const title = document.title;
let file,
  worker,
  info,
  url,
  name,
  start,
  reveal = false,
  autorun = false,
  version = 0;
const root = () => navigator.storage.getDirectory();
async function remove(entryName) {
  if (!entryName || !navigator.storage?.getDirectory) return;
  for (let attempt = 0; ; attempt++) {
    try {
      await (await root()).removeEntry(entryName);
      return;
    } catch (event) {
      if (
        [
          'NotFoundError',
          'SecurityError',
          'NotSupportedError',
          'NotAllowedError',
        ].includes(event.name)
      )
        return;
      if (
        attempt === 5 ||
        !['InvalidStateError', 'NoModificationAllowedError'].includes(
          event.name,
        )
      )
        throw event;
      await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}
// Hold a per-tab lock so cleanup can identify abandoned results without touching live downloads.
const owner = crypto.randomUUID();
const lock = (entryName) => 'dc-output-' + entryName;
navigator.locks?.request(lock(owner), () => new Promise(() => {}));
async function sweep() {
  if (!navigator.storage?.getDirectory || !navigator.locks) return;
  const dir = await root();
  for await (const entryName of dir.keys())
    if (/^dc-[\da-f-]{36}-\d+\.csv$/.test(entryName))
      await navigator.locks.request(
        lock(entryName.slice(3, 39)),
        { ifAvailable: true },
        async (held) => {
          if (held) await remove(entryName);
        },
      );
}
const initial = sweep().catch(() => {});
const option = (select, value, label) => select.add(new Option(label, value));
encodings.forEach((value) => option(element('encoding'), value, value));
for (const id of ['separator', 'output'])
  separators.forEach((value) =>
    option(element(id), value, value === '\t' ? strings.tab : value),
  );
function stop() {
  version++;
  worker?.terminate();
  worker = null;
  document.title = title;
  if (url) URL.revokeObjectURL(url);
  url = null;
  element('toast').hidden = true;
  element('settings').disabled = false;
  const old = name;
  name = null;
  return remove(old);
}
function error(msg) {
  autorun = false;
  stop().catch(() => {});
  const [key, ...detail] = String(msg).split('|');
  const known = Object.hasOwn(strings, key);
  element('status').textContent =
    (known ? strings[key] : strings.fail) +
    (known && detail.length
      ? ' ' + (key === 'memory' ? strings[detail[0]] : detail.join('|'))
      : '');
  element('toast').className = 'error';
  element('toast').hidden = false;
  element('headline').textContent = '';
  for (const id of ['details', 'progress', 'download', 'cancel', 'notify'])
    element(id).hidden = true;
  element('close').hidden = false;
  element('close').focus();
}
function readOptions() {
  return Object.fromEntries([
    ...['header', 'trim', 'skipEmpty', 'bom', 'dedupe'].map((key) => [
      key,
      element(key).checked,
    ]),
    ...['head', 'tail'].map((key) => [
      key,
      Math.max(0, Math.floor(+element(key).value || 0)),
    ]),
  ]);
}
function cell(parent, tag, text) {
  const elementNode = document.createElement(tag);
  elementNode.textContent = text;
  parent.append(elementNode);
  return elementNode;
}
function render() {
  element('settings').hidden = false;
  element('encoding').value = info.encoding;
  element('separator').value = info.separator;
  const table = element('preview');
  table.replaceChildren();
  const headingRow = table.createTHead().insertRow();
  info.names.forEach((value) => cell(headingRow, 'th', value));
  const body = table.createTBody();
  info.rows.forEach((row) => {
    const previewRow = body.insertRow();
    row.forEach((value) => cell(previewRow, 'td', value));
  });
  const settingsBody = element('columns').tBodies[0];
  settingsBody.replaceChildren();
  info.columns.forEach((column, index) =>
    renderColumn(settingsBody, column, index),
  );
}
function renderColumn(settingsBody, column, i) {
  column.name = info.names[i];
  const row = settingsBody.insertRow();
  cell(row, 'th', column.name);
  const typeCell = cell(row, 'td', '');
  const emptyCell = cell(row, 'td', integers.format(column.empty));
  emptyCell.dataset.label = strings.empty;
  function select(key, values, labels) {
    const area = cell(row, 'td', '');
    const label = cell(area, 'label', '');
    cell(label, 'span', strings[key]);
    const selectControl = cell(label, 'select', '');
    values.forEach((value, j) =>
      option(selectControl, value, labels ? labels[j] : strings[value]),
    );
    selectControl.value = column[key] || values[0];
    column[key] = selectControl.value;
    selectControl.onchange = () => {
      column[key] = selectControl.value;
      update();
    };
    return selectControl;
  }
  select('decimal', ['.', ','], ['.', ',']);
  const fill = select('fill', [
    'none',
    'fixed',
    'mean',
    'median',
    'mode',
    'min',
    'max',
  ]);
  const fixed = cell(fill.parentElement.parentElement, 'label', strings.fixed),
    input = cell(fixed, 'input', '');
  input.value = column.value ?? '';
  input.oninput = () => {
    column.value = input.value;
  };
  select('casing', ['none', 'upper', 'lower']);
  function update() {
    const vals = info.rows.map((row) => row[i]?.trim()).filter(Boolean);
    const numeric =
      vals.length &&
      vals.every((value) => Number.isFinite(number(value, column.decimal)));
    const counts = new Map();
    for (const value of vals) {
      const digits = Math.min(100, value.split(column.decimal)[1]?.length || 0);
      counts.set(digits, (counts.get(digits) || 0) + 1);
    }
    column.digits =
      [...counts].sort((first, second) => second[1] - first[1])[0]?.[0] || 0;
    for (const opt of fill.options)
      opt.disabled =
        !numeric && ['mean', 'median', 'min', 'max'].includes(opt.value);
    if (fill.selectedOptions[0]?.disabled) fill.value = column.fill = 'none';
    fixed.hidden = column.fill !== 'fixed';
    typeCell.textContent =
      strings[numeric ? 'numeric' : column.type === 'date' ? 'date' : 'text'];
  }
  update();
}
function showSample(sample) {
  // Match repeated headers by occurrence so each column keeps its own choices.
  const previous = new Map();
  for (const column of info?.columns ?? []) {
    if (!previous.has(column.name)) previous.set(column.name, []);
    previous.get(column.name).push(column);
  }
  info = sample;
  info.columns.forEach((column, index) => {
    const saved = previous.get(info.names[index])?.shift();
    if (saved) {
      for (const key of ['decimal', 'fill', 'value', 'casing'])
        column[key] = saved[key];
    }
  });
  render();
  worker.terminate();
  worker = null;
  element('settings').disabled = false;
  element('toast').hidden = true;
  document.title = title;
  // After a new file, bring the options into view; option changes keep the scroll position.
  if (autorun) {
    autorun = false;
    reveal = false;
    queueMicrotask(() => element('run').click());
  } else if (reveal) {
    reveal = false;
    element('settings').scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}
function showProgress(message) {
  const percentage = percent.format(message.percent / 100);
  element('progress').value = message.percent;
  document.title = percentage + ' · Data Cleaner';
  element('status').textContent =
    strings[message.phase] +
    ' ' +
    percentage +
    ' · ' +
    strings.read +
    ' ' +
    integers.format(message.rows) +
    (message.eta === null
      ? ''
      : ' · ' + strings.eta + ' ' + duration(message.eta));
}
async function showResult(message, requestVersion) {
  const blob =
    message.blob ||
    (await (await (await root()).getFileHandle(name)).getFile());
  if (requestVersion !== version) return;
  worker.terminate();
  worker = null;
  document.title = title;
  url = URL.createObjectURL(blob);
  const downloadLink = element('download');
  downloadLink.href = url;
  downloadLink.download =
    (file.name || 'data').replace(/\.[^.]*$/, '') + '-clean.csv';
  downloadLink.hidden = false;
  element('close').hidden = false;
  element('cancel').hidden = true;
  element('notify').hidden = true;
  element('settings').disabled = false;
  const report = message.report;
  element('progress').hidden = true;
  element('headline').textContent = strings.done;
  element('status').textContent = [
    strings.written + ' ' + integers.format(report.written),
    strings.duplicates + ' ' + integers.format(report.duplicates),
    strings.size + ' ' + sizeLabel(message.size),
    strings.time + ' ' + duration((performance.now() - start) / 1000),
  ].join('\n');
  const list = element('details').querySelector('ul');
  list.replaceChildren();
  for (const key of ['skipped', 'extra', 'short'])
    if (report[key])
      cell(list, 'li', strings[key] + ' ' + integers.format(report[key]));
  report.filled.forEach((count, index) => {
    if (count)
      cell(
        list,
        'li',
        info.names[index] +
          ' · ' +
          strings.filled +
          ' ' +
          integers.format(count),
      );
  });
  element('details').open = false;
  element('details').hidden = !list.children.length;
  if (document.hidden && globalThis.Notification?.permission === 'granted')
    try {
      new Notification(strings.done).onclick = () => window.focus();
    } catch {}
}
async function launch(kind, options) {
  const cleanUp = stop(),
    requestVersion = version;
  try {
    await Promise.all([initial, cleanUp]);
    if (requestVersion !== version) return;
    if (!file || file.size > MAX_FILE_BYTES) return error('tooLarge');
    worker = new Worker(new URL('./worker.mjs', import.meta.url), {
      type: 'module',
    });
    worker.onerror = () => {
      if (version === requestVersion) error('fail');
    };
    worker.onmessage = async ({ data: message }) => {
      if (requestVersion !== version) return;
      try {
        if (message.kind === 'error') return error(message.error);
        if (message.kind === 'sample') return showSample(message.info);
        if (message.kind === 'progress') return showProgress(message);
        await showResult(message, requestVersion);
      } catch {
        error('fail');
      }
    };
    if (kind === 'clean') name = 'dc-' + owner + '-' + requestVersion + '.csv';
    element('toast').className = '';
    element('headline').textContent = '';
    element('details').hidden = true;
    element('progress').hidden = false;
    element('progress').value = 0;
    element('settings').disabled = true;
    element('toast').hidden = false;
    element('cancel').hidden = false;
    element('close').hidden = true;
    element('download').hidden = true;
    element('notify').hidden =
      kind !== 'clean' ||
      !globalThis.Notification ||
      Notification.permission === 'denied';
    element('status').textContent = strings.analysis;
    start = performance.now();
    document.title = percent.format(0) + ' · Data Cleaner';
    worker.postMessage({ kind, file, options, name });
  } catch {
    if (requestVersion === version) error('fail');
  }
}
function choose(inputFile, pasted = false) {
  if (!inputFile) return;
  element('settings').hidden = true;
  if (!pasted && !/\.(csv|tsv|txt)$/i.test(inputFile.name))
    return error('format');
  info = null;
  file = inputFile;
  reveal = true;
  element('selected').textContent = inputFile.name || '';
  element('selected').title = inputFile.name || '';
  element('fileSize').textContent = sizeLabel(inputFile.size);
  element('output').value = '';
  launch('sample', readOptions());
}
element('file').onchange = (event) => choose(event.target.files[0]);
// The strings load with a top-level await, so a file picked before this point has no handler yet.
if (element('file').files[0]) choose(element('file').files[0]);
element('drop').ondragover = (event) => {
  event.preventDefault();
  element('drop').classList.add('dragging');
};
element('drop').ondragleave = () =>
  element('drop').classList.remove('dragging');
element('drop').ondrop = (event) => {
  event.preventDefault();
  element('drop').classList.remove('dragging');
  choose(event.dataTransfer.files[0]);
};
// Preview: the pasted text if there is any, otherwise the chosen file, otherwise open the file picker.
element('use').onclick = () => {
  const text = element('paste').value;
  if (text.trim()) {
    const inputFile = new Blob([text]);
    if (inputFile.size > 1e7) error('pasteLimit');
    else choose(inputFile, true);
  } else if (file) choose(file);
  else element('file').click();
};
// Process: clean straight away when the preview is ready, otherwise preview first and clean after it.
element('process').onclick = () => {
  if (info && !worker && !element('settings').disabled) element('run').click();
  else {
    autorun = true;
    element('use').click();
  }
};
element('browse').onkeydown = (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    element('file').click();
  }
};
for (const key of [
  'encoding',
  'separator',
  'header',
  'head',
  'skipEmpty',
  'trim',
])
  element(key).onchange = () =>
    file &&
    launch('sample', {
      ...readOptions(),
      encoding: element('encoding').value,
      separator: element('separator').value,
    });
element('run').onclick = () =>
  launch('clean', {
    ...readOptions(),
    encoding: info.encoding,
    separator: info.separator,
    estimate: info.estimate,
    columns: info.columns,
    output: element('output').value || info.separator,
  });
element('cancel').onclick = element('close').onclick = () =>
  stop().catch(() => error('fail'));
element('notify').onclick = async () => {
  element('notify').hidden = true;
  await Notification.requestPermission();
};
