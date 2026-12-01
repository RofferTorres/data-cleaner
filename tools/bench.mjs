import { openAsBlob } from 'node:fs';
import { sample } from '../src/assets/js/sample.mjs';
import { clean } from '../src/assets/js/engine.mjs';
const file = await openAsBlob(process.argv[2]);
const options = await sample(file);
const heavy = process.argv.includes('--heavy');
if (heavy) options.columns[3].fill = 'median';
const start = performance.now();
let size = 0;
const result = await clean(
  file,
  {
    ...options,
    trim: true,
    skipEmpty: true,
    header: true,
    dedupe: heavy,
    output: ',',
  },
  (chunk) => (size += chunk.length),
);
const seconds = (performance.now() - start) / 1000;
console.log({
  read: result.read,
  written: result.written,
  duplicates: result.duplicates,
  input: file.size,
  output: size,
  seconds,
  MBps: file.size / 1e6 / seconds,
  peakRSS_MB: (process.resourceUsage().maxRSS * 1024) / 1e6,
});
