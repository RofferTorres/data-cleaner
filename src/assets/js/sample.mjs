import { Parser } from './parser.mjs';
export const MAX_FILE_BYTES = 3e9;
export const MEMORY = 1.5e9;
export const FALLBACK = 1e9;
export const encodings = [
  'utf-8',
  'utf-16le',
  'utf-16be',
  'windows-1252',
  'iso-8859-1',
  'iso-8859-15',
  'windows-1250',
  'windows-1251',
  'shift_jis',
  'gbk',
  'big5',
  'euc-kr',
];
export const separators = [',', ';', '\t', '|'];
export function encoding(bytes, partial) {
  if (bytes[0] === 255 && bytes[1] === 254) return 'utf-16le';
  if (bytes[0] === 254 && bytes[1] === 255) return 'utf-16be';
  if (bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191) return 'utf-8';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, {
      stream: partial,
    });
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}
export function number(value, decimal) {
  if (!value.trim()) return NaN;
  const pattern =
    decimal === ','
      ? /^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/
      : /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
  if (!pattern.test(value.trim())) return NaN;
  return Number(
    value.replaceAll(decimal === ',' ? '.' : ',', '').replace(',', '.'),
  );
}
function column(values) {
  const full = values.map((value) => value.trim()).filter(Boolean);
  const score = (decimalMark) =>
    full.filter((value) => Number.isFinite(number(value, decimalMark))).length;
  const decimal = score(',') > score('.') ? ',' : '.';
  const counts = Array(101).fill(0);
  for (const value of full)
    counts[Math.min(100, value.split(decimal)[1]?.length || 0)]++;
  const type =
    full.length && score(decimal) === full.length
      ? 'numeric'
      : full.length && full.every((value) => /^\d{4}-\d\d-\d\d$/.test(value))
        ? 'date'
        : 'text';
  return {
    decimal,
    digits: counts.indexOf(Math.max(...counts)),
    type,
    empty: values.length - full.length,
  };
}
export async function sample(file, options = {}) {
  const bytes = new Uint8Array(await file.slice(0, 1048576).arrayBuffer());
  const partial = bytes.length < file.size;
  const enc = options.encoding || encoding(bytes, partial);
  const decoded = new TextDecoder(enc).decode(bytes, { stream: partial });
  function parse(delimiter) {
    let count = 0;
    const rows = [];
    const parser = new Parser(delimiter, (row) => {
      if (
        count++ >= (options.head || 0) &&
        rows.length < 101 &&
        !(
          options.skipEmpty &&
          row.every((value) => !(options.trim ? value.trim() : value))
        )
      )
        rows.push(row);
    });
    parser.push(decoded);
    if (!partial) parser.finish();
    return { rows, count };
  }
  let best = -1,
    result,
    separator;
  for (const delimiter of options.separator
    ? [options.separator]
    : separators) {
    let parsed;
    try {
      parsed = parse(delimiter);
    } catch {
      continue;
    }
    const freq = new Map();
    for (const row of parsed.rows)
      if (row.length > 1) freq.set(row.length, (freq.get(row.length) || 0) + 1);
    const score =
      Math.max(0, ...freq.values()) / Math.max(1, parsed.rows.length);
    if (score > best) {
      best = score;
      result = parsed;
      separator = delimiter;
    }
  }
  if (!result) throw Error('quotes');
  let rows = result.rows;
  if (partial && rows.length < 101) {
    // The first megabyte can end inside a record or before the requested header.
    rows = [];
    let seen = 0;
    const parser = new Parser(separator, (row) => {
      if (
        seen++ >= (options.head || 0) &&
        rows.length < 101 &&
        !(
          options.skipEmpty &&
          row.every((value) => !(options.trim ? value.trim() : value))
        )
      )
        rows.push(row);
    });
    const reader = file
      .stream()
      .pipeThrough(new TextDecoderStream(enc))
      .getReader();
    try {
      while (rows.length < 101) {
        const { done, value } = await reader.read();
        if (done) {
          parser.finish();
          break;
        }
        parser.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  }
  const width = Math.max(0, ...rows.map((row) => row.length));
  const data = rows.slice(
    options.header === false ? 0 : 1,
    options.header === false ? 100 : 101,
  );
  return {
    encoding: enc,
    separator,
    estimate: Math.ceil(
      (file.size * Math.max(1, result.count)) / Math.max(1, bytes.length),
    ),
    rows: data,
    names: Array.from(
      { length: width },
      (_, i) => (options.header !== false && rows[0]?.[i]) || '#' + (i + 1),
    ),
    columns: Array.from({ length: width }, (_, i) =>
      column(data.map((row) => row[i] ?? '')),
    ),
  };
}
