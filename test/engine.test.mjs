import test from 'node:test';
import assert from 'node:assert/strict';
import { Parser } from '../src/assets/js/parser.mjs';
import { HashTable } from '../src/assets/js/hash.mjs';
import { encoding, sample, number } from '../src/assets/js/sample.mjs';
import { clean } from '../src/assets/js/engine.mjs';

test('CSV boundaries including every two-chunk split and single characters', () => {
  const text = '\ufeffa,b\r\n"c,\n""d",e\rf\n,""\r\nz,,9';
  const expected = [
    ['a', 'b'],
    ['c,\n"d', 'e'],
    ['f'],
    ['', ''],
    ['z', '', '9'],
  ];
  for (const parts of [
    [...text],
    ...Array.from({ length: text.length + 1 }, (_, i) => [
      text.slice(0, i),
      text.slice(i),
    ]),
  ]) {
    const rows = [],
      parser = new Parser(',', (result) => rows.push(result));
    parts.forEach((sampleData) => parser.push(sampleData));
    parser.finish();
    assert.deepEqual(rows, expected);
  }
});
test('multibyte UTF-8 crossing byte chunks', async () => {
  const bytes = new TextEncoder().encode('a,€'),
    rows = [];
  const stream = new ReadableStream({
    start(chunk) {
      chunk.enqueue(bytes.slice(0, 3));
      chunk.enqueue(bytes.slice(3));
      chunk.close();
    },
  });
  const parser = new Parser(',', (result) => rows.push(result));
  for await (const sampleData of stream.pipeThrough(new TextDecoderStream()))
    parser.push(sampleData);
  parser.finish();
  assert.deepEqual(rows, [['a', '€']]);
});
test('encoding, delimiters and decimal inference', async () => {
  for (const [bytes, expected] of [
    [[255, 254], 'utf-16le'],
    [[254, 255], 'utf-16be'],
    [[233], 'windows-1252'],
    [[97], 'utf-8'],
  ])
    assert.equal(encoding(Uint8Array.from(bytes)), expected);
  for (const separator of [';', '\t', '|', ',']) {
    const sampleData = await sample(
      new Blob([
        'name' + separator + 'amount\nRoma' + separator + '"1.234,56"',
      ]),
    );
    assert.equal(sampleData.separator, separator);
    assert.equal(sampleData.columns[1].decimal, ',');
  }
  assert.equal(number('1.234,56', ','), 1234.56);
});
async function run(text, configure) {
  const blob = new Blob([text]),
    info = await sample(blob);
  const options = {
    ...info,
    output: info.separator,
    header: true,
    skipEmpty: true,
    trim: true,
    head: 0,
    tail: 0,
  };
  configure(options);
  const chunks = [];
  const report = await clean(blob, options, (chunk) => chunks.push(chunk));
  return { text: Buffer.concat(chunks).toString(), report };
}
test('statistics, all empty and first-seen mode tie', async () => {
  for (const [fill, want] of [
    ['mean', '4'],
    ['median', '3'],
    ['min', '1'],
    ['max', '9'],
    ['mode', '2'],
  ]) {
    const result = await run(
      'a,b,c\n2,,x\n1,,x\n4,,x\n9,,x\n,,x',
      (options) => {
        options.columns[0].fill = fill;
        options.columns[1].fill = fill;
      },
    );
    assert.ok(result.text.endsWith(want + ',,x\r\n'));
  }
  const odd = await run(
    'a,b\n1,x\n7,x\n4,x\n,x',
    (options) => (options.columns[0].fill = 'median'),
  );
  assert.ok(odd.text.endsWith('4,x\r\n'));
});
test('full pipeline, ring buffer, case, BOM, irregular rows and cleaned duplicates', async () => {
  const result = await run(
    'junk\na,b\n Foo ,HI\nfoo,hi\n,ok\n\nq\nr,s,t\nfoot\nend',
    (options) => {
      Object.assign(options, {
        head: 1,
        tail: 2,
        dedupe: true,
        bom: true,
        output: ';',
      });
      options.columns[0] = { casing: 'upper', fill: 'fixed', value: 'x' };
      options.columns[1] = { casing: 'lower' };
    },
  );
  assert.equal(result.text, '\ufeffa;b\r\nFOO;hi\r\nX;ok\r\nQ\r\nR;s;t\r\n');
  assert.deepEqual(result.report, {
    read: 10,
    written: 5,
    skipped: 4,
    duplicates: 1,
    extra: 1,
    short: 1,
    filled: [1, 0, 0],
  });
});
test('slow · hash table grows and retains ten million keys', () => {
  const table = new HashTable();
  for (let i = 0; i < 1e7; i++)
    if (!table.add(Math.imul(i, 2654435761) >>> 0, i))
      assert.fail('unexpected duplicate ' + i);
  for (let i = 0; i < 1e7; i++)
    if (table.add(Math.imul(i, 2654435761) >>> 0, i))
      assert.fail('missing key ' + i);
});
test('preflight identifies expensive options before reading', async () => {
  for (const [settings, key] of [
    [{ dedupe: true }, 'dedupe'],
    [{ columns: [{ fill: 'median' }] }, 'median'],
    [{ tail: 1e9 }, 'tail'],
  ]) {
    await assert.rejects(
      clean(
        new Blob(['x']),
        { estimate: 1e9, columns: [], ...settings },
        () => {},
      ),
      new RegExp(key),
    );
  }
});
test('numeric fills retain decimal comma and sampled precision', async () => {
  const result = await run(
    'a;b\n1,20;x\n3,60;x\n;x',
    (options) => (options.columns[0].fill = 'mean'),
  );
  assert.ok(result.text.endsWith('2,40;x\r\n'));
});
test('preview reads through long quoted records beyond the detection sample', async () => {
  const text = 'a;b\n"' + 'x'.repeat(1050000) + '";1\n"b";2\n';
  const info = await sample(new Blob([text]));
  assert.equal(info.rows.length, 2);
  assert.equal(info.rows[0][0].length, 1050000);
});
