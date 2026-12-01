import { sample, MAX_FILE_BYTES, FALLBACK } from './sample.mjs';
import { clean } from './engine.mjs';
self.onmessage = async ({ data: { kind, file, options, name } }) => {
  let handle;
  let directory;
  try {
    if (file.size > MAX_FILE_BYTES) throw Error('tooLarge');
    if (kind === 'sample') {
      postMessage({ kind, info: await sample(file, options) });
      return;
    }
    const storage = navigator.storage;
    const estimate = await storage?.estimate?.();
    if (estimate && estimate.quota - estimate.usage < file.size * 1.1)
      throw Error('space');
    let entry;
    try {
      directory = await storage.getDirectory();
      entry = await directory.getFileHandle(name, { create: true });
      handle = await entry.createSyncAccessHandle();
    } catch (event) {
      if (
        ![
          'TypeError',
          'NotSupportedError',
          'SecurityError',
          'InvalidStateError',
          'NotAllowedError',
        ].includes(event.name)
      )
        throw event;
    }
    if (!handle && file.size > FALLBACK) throw Error('fallback');
    const chunks = [];
    let last = -Infinity,
      previous,
      start = performance.now(),
      size = 0;
    // Some private storage implementations acknowledge bytes they never retain.
    let checkedSize = 0;
    function verifySize() {
      if (handle && handle.getSize() !== size) throw Error('space');
      checkedSize = size;
    }
    const report = await clean(
      file,
      options,
      (chunk) => {
        if (handle) {
          let offset = 0;
          while (offset < chunk.length) {
            const bytesWritten = handle.write(chunk.subarray(offset), {
              at: size + offset,
            });
            if (!bytesWritten) throw Error('space');
            offset += bytesWritten;
          }
        } else chunks.push(new Blob([chunk]));
        size += chunk.length;
        if (handle && size - checkedSize >= 256 * 1024 * 1024) verifySize();
      },
      (phase, bytes, rows) => {
        const now = performance.now();
        if (previous !== phase) {
          previous = phase;
          start = now;
        }
        if (now - last < 250) return;
        last = now;
        postMessage({
          kind: 'progress',
          phase,
          rows,
          percent: Math.floor((100 * bytes) / file.size),
          eta:
            now - start >= 2000 && bytes
              ? Math.ceil(((now - start) / 1000) * (file.size / bytes - 1))
              : null,
        });
      },
    );
    const stored = Boolean(handle);
    handle?.flush();
    verifySize();
    handle?.close();
    handle = null;
    postMessage({
      kind: 'done',
      report,
      size,
      blob: stored ? undefined : new Blob(chunks),
    });
  } catch (event) {
    if (handle) {
      try {
        handle.close();
        handle = null;
        await directory.removeEntry(name);
      } catch {
        // The interface retries cleanup after terminating this worker.
      }
    }
    postMessage({
      kind: 'error',
      error:
        event instanceof RangeError
          ? 'allocation'
          : event.name === 'QuotaExceededError'
            ? 'space'
            : event.message,
    });
  } finally {
    handle?.close();
  }
};
