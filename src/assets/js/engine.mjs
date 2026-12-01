import { Parser, csv } from './parser.mjs';
import { HashTable } from './hash.mjs';
import { number, MEMORY, MAX_FILE_BYTES } from './sample.mjs';

const modesLimit = 2000000;
function statistic(column, estimate) {
  let count = 0,
    value = 0;
  let values =
    column.fill === 'median' ? new Float64Array(Math.max(1, estimate)) : null;
  const counts = column.fill === 'mode' ? new Map() : null;
  return {
    add(text) {
      if (!text) return;
      if (counts) {
        counts.set(text, (counts.get(text) || 0) + 1);
        if (counts.size > modesLimit) throw Error('modeLimit|' + column.name);
        return;
      }
      const numericValue = number(text, column.decimal);
      if (!Number.isFinite(numericValue)) return;
      if (values) {
        if (count === values.length) {
          const larger = new Float64Array(count * 2);
          larger.set(values);
          values = larger;
        }
        values[count] = numericValue;
      } else if (column.fill === 'min')
        value = count ? Math.min(value, numericValue) : numericValue;
      else if (column.fill === 'max')
        value = count ? Math.max(value, numericValue) : numericValue;
      else value += numericValue;
      count++;
    },
    finish() {
      if (counts) {
        let best = '',
          high = 0;
        for (const [text, frequency] of counts)
          if (frequency > high) {
            high = frequency;
            best = text;
          }
        return best;
      }
      if (!count) return '';
      if (values) {
        values.subarray(0, count).sort();
        value = (values[(count - 1) >> 1] + values[count >> 1]) / 2;
        values = null;
      } else if (column.fill === 'mean') value /= count;
      return value.toFixed(column.digits).replace('.', column.decimal);
    },
  };
}

export async function clean(file, options, write, progress = () => {}) {
  if (file.size > MAX_FILE_BYTES) throw Error('tooLarge');
  // Budget the retained tail, hash slots and per-column statistics before streaming.
  const capacity =
    2 ** Math.ceil(Math.log2(Math.max(16, options.estimate / 0.7)));
  let bytes =
    Math.min(options.tail || 0, options.estimate) *
    (64 +
      options.columns.length * 40 +
      (2 * file.size) / Math.max(1, options.estimate));
  if (bytes > MEMORY) throw Error('memory|tail');
  bytes += options.dedupe ? capacity * 8 : 0;
  if (bytes > MEMORY) throw Error('memory|dedupe');
  for (const column of options.columns) {
    bytes +=
      column.fill === 'median'
        ? options.estimate * 8
        : column.fill === 'mode'
          ? Math.min(options.estimate, modesLimit) * 96
          : 0;
    if (bytes > MEMORY) throw Error('memory|' + column.fill);
  }
  const stats = options.columns.map((column) =>
    ['mean', 'median', 'mode', 'min', 'max'].includes(column.fill)
      ? statistic(column, options.estimate)
      : null,
  );
  const report = {
    read: 0,
    written: 0,
    skipped: 0,
    duplicates: 0,
    extra: 0,
    short: 0,
    filled: options.columns.map(() => 0),
  };
  const encoder = new TextEncoder();
  let batch = '',
    hash;
  const flush = () => {
    if (batch) write(encoder.encode(batch));
    batch = '';
  };
  const output = (text) => {
    batch += text + '\r\n';
    if (batch.length >= 2097152) flush();
    report.written++;
  };
  async function pass(analysis) {
    let count = 0,
      width,
      bytesRead = 0,
      tail = [],
      cursor = 0;
    const process = (row) => {
      if (options.trim)
        for (let i = 0; i < row.length; i++) row[i] = row[i].trim();
      if (options.skipEmpty && row.every((value) => !value)) {
        if (!analysis) report.skipped++;
        return;
      }
      if (width === undefined) {
        width = row.length;
        if (options.header) {
          if (!analysis) output(csv(row, options.output));
          return;
        }
      }
      if (!analysis && row.length !== width)
        report[row.length > width ? 'extra' : 'short']++;
      for (let i = 0; i < Math.min(row.length, options.columns.length); i++) {
        const column = options.columns[i];
        if (analysis) {
          stats[i]?.add(row[i]);
          continue;
        }
        if (!row[i] && column.value && column.fill && column.fill !== 'none') {
          row[i] = column.value;
          report.filled[i]++;
        }
        if (column.casing === 'upper') row[i] = row[i].toUpperCase();
        else if (column.casing === 'lower') row[i] = row[i].toLowerCase();
      }
      if (analysis) return;
      const line = csv(row, options.output);
      if (hash && !hash.unique(line)) report.duplicates++;
      else output(line);
    };
    const parser = new Parser(options.separator, (row) => {
      count++;
      if (count <= options.head) {
        if (!analysis) report.skipped++;
        return;
      }
      if (!options.tail) return process(row);
      if (tail.length < options.tail) {
        tail.push(row);
        return;
      }
      // Release the oldest row only when another row displaces it from the tail.
      const oldest = tail[cursor];
      tail[cursor] = row;
      cursor = (cursor + 1) % tail.length;
      process(oldest);
    });
    const stream = file
      .stream()
      .pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            bytesRead += chunk.byteLength;
            controller.enqueue(chunk);
          },
        }),
      )
      .pipeThrough(new TextDecoderStream(options.encoding));
    const reader = stream.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        parser.push(value);
        progress(analysis ? 'analysis' : 'cleaning', bytesRead, count);
      }
      parser.finish();
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    if (!analysis) {
      report.read = count;
      report.skipped += tail.length;
    }
  }
  if (stats.some(Boolean)) {
    await pass(true);
    options = {
      ...options,
      columns: options.columns.map((column, i) =>
        stats[i] ? { ...column, value: stats[i].finish() } : column,
      ),
    };
  }
  if (options.dedupe) hash = new HashTable(capacity);
  if (options.bom) batch = '\ufeff';
  await pass(false);
  flush();
  return report;
}
