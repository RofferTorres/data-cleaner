# Data Cleaner

Clean delimited CSV, TSV or TXT files in your browser. Drop a file or paste up to 10 MB of text. Inspect up to 100 sample records, check the encoding and separators, then select cleaning operations. The tool trims spaces, skips records, fills empty fields, changes letter case and removes duplicate cleaned rows. The download is UTF-8 CSV with a configurable delimiter and optional BOM.

This is a from-scratch rewrite of a 2024 Django prototype, as a static site. The interface keeps the prototype's layout and colours. The application runs on the device. It has no upload endpoint, telemetry, runtime packages or external fonts. To verify this, open the Network panel in developer tools, load the page, then process a file. Loading the tool requests local static assets. Processing and downloading the result require no outbound data request.

## Limits and browser support

Tested with Playwright in Chromium, WebKit (the Safari engine) and Firefox: a 2.2 GB file with 36 million rows, duplicate removal and a median fill gives byte-identical output in all three, in 70 to 100 seconds. The page must be served over HTTPS or loopback. The engine requires module workers, streaming Blob reads, TextDecoderStream and typed arrays. In a worker with synchronous Origin Private File System access, the input limit is 3 GB (decimal). Without it, the worker collects output chunks in Blobs and accepts inputs up to 1 GB. Storage restrictions, available quota and memory vary by browser and private browsing mode. The quota check reserves an estimated 110% of input size. Output expansion can still exhaust storage.

Only statistical fills need a separate analysis pass. Statistics use retained input records before duplicate removal, excluding the header and skipped rows. Empty or nonnumeric observations do not contribute to numeric statistics. Column type, decimal convention and precision come from the sample. Choose a decimal separator manually for ambiguous values. Ragged rows keep their original field count. Reported row totals include the header, and fill counts include fields filled before duplicate removal.

The estimated memory budget for growing structures is 1.5 GB. Duplicate removal stores pairs of 32-bit hashes in an open-addressed table. Assuming uniform independent hashes, the approximate collision probability for n distinct rows is n²/2⁶⁵ when that probability is small. A collision can discard a distinct row. Median stores one 64-bit float per numeric observation. Mode counts at most two million distinct strings per column and resolves ties by first occurrence. Memory estimates depend on sampled row length.

## Local development

Use Python 3.9+ and Node 22+. No package installation is needed.

```sh
make build
make serve
make test
```

Open the preview at http://127.0.0.1:8767/. English is at the root, with Italian at /it/ and Spanish at /es/. Stop the server with Ctrl+C.

```sh
mkdir -p fixtures
python3 tools/gen_fixture.py --rows 9000000 --out fixtures/9.csv
node tools/bench.mjs fixtures/9.csv
node tools/bench.mjs fixtures/9.csv --heavy
```

The benchmark reads the file as a disk-backed Blob, runs the same cleaning engine, encodes the output and counts its bytes. It reports wall time, input MB/s and peak process RSS in decimal MB. The heavy configuration enables deduplication and median fill for amount.

## Layout

- `src/` contains the page template, stylesheet, local Geist and Geist Mono fonts and native JavaScript modules. The worker handles file I/O and the engine is shared with Node.
- `i18n/` contains English, Italian and Spanish dictionaries keyed by Italian source text.
- `tools/` contains the build, preview server, fixture generator, benchmark and interface string identifiers.
- `test/` contains dependency-free Node tests.
- `deploy/` contains the container and homelab configuration.
- `dist/` contains generated static files.

Licensed under the [MIT License](LICENSE).

Within `src/assets/js/`, `app.mjs` manages the interface and worker lifecycle.
`worker.mjs` samples input, stores the result and reports progress.
`sample.mjs` detects encoding, delimiter and column types. Both sampling and
cleaning use the streaming CSV parser in `parser.mjs`. The cleaning passes and
statistics live in `engine.mjs`, which uses `hash.mjs` for duplicate detection.
