import test from 'node:test';
import assert from 'node:assert/strict';
import { sample, FALLBACK, MAX_FILE_BYTES } from '../src/assets/js/sample.mjs';

globalThis.self = globalThis;
await import('../src/assets/js/worker.mjs');
const file = new Blob(['a,b\nx,1\n']);
const options = { ...(await sample(file)), header: true, output: ',' };
async function run(storage, input = file) {
  Object.defineProperty(navigator, 'storage', {
    value: storage,
    configurable: true,
  });
  const messages = [];
  globalThis.postMessage = (message) => messages.push(message);
  await self.onmessage({
    data: { kind: 'clean', file: input, name: 'test.csv', options },
  });
  return messages.at(-1);
}
test('fallback download is encoded locally', async () => {
  const result = await run({});
  assert.equal(result.kind, 'done');
  assert.equal(await result.blob.text(), 'a,b\r\nx,1\r\n');
});
test('sync storage writes through partial writes and closes before completion', async () => {
  let closed = false;
  const bytes = [];
  const handle = {
    write(chunk, { at }) {
      assert.equal(at, bytes.length);
      bytes.push(chunk[0]);
      return 1;
    },
    getSize() {
      return bytes.length;
    },
    flush() {},
    close() {
      closed = true;
    },
  };
  const result = await run({
    getDirectory: async () => ({
      getFileHandle: async () => ({
        createSyncAccessHandle: async () => handle,
      }),
    }),
  });
  assert.equal(result.kind, 'done');
  assert.ok(closed);
  assert.equal(result.blob, undefined);
  assert.equal(Buffer.from(bytes).toString(), 'a,b\r\nx,1\r\n');
});
test('size, fallback and free space fail before the stream is opened', async () => {
  assert.equal((await run({}, { size: MAX_FILE_BYTES + 1 })).error, 'tooLarge');
  assert.equal((await run({}, { size: FALLBACK + 1 })).error, 'fallback');
  assert.equal(
    (await run({ estimate: async () => ({ quota: 5, usage: 0 }) })).error,
    'space',
  );
});

test('rejects acknowledged bytes missing from OPFS', async () => {
  let removed;
  let stored = 0,
    closed = false;
  const handle = {
    write(chunk) {
      stored += chunk.length - 1;
      return chunk.length;
    },
    getSize() {
      return stored;
    },
    flush() {},
    close() {
      closed = true;
    },
  };
  const result = await run({
    getDirectory: async () => ({
      removeEntry: async (name) => {
        assert.ok(closed);
        removed = name;
      },
      getFileHandle: async () => ({
        createSyncAccessHandle: async () => handle,
      }),
    }),
  });
  assert.deepEqual(result, { kind: 'error', error: 'space' });
  assert.equal(removed, 'test.csv');
});
