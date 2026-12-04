# Brief T09 — Image pipeline

Plan row T09. Sources: [ADR 001 §3.6](../ADR/001-llm-and-chat.md), PRD AC-07, AC-12, TAC-001-02, `assets/example-images/README.md` (read it). sharp docs via Context7 (`/lovell/sharp`) — check `metadata()`, `rotate()` (EXIF auto-orient), `resize({ fit: 'inside', withoutEnlargement: true })`, `jpeg({ quality })`; metadata is stripped by default unless `keepMetadata/withMetadata` is used.

## Goal
`processUpload(buf: Buffer, opts?: { maxBytes?: number })` → `{ ok: true, jpeg: Buffer, width, height, sourceFormat: 'jpeg'|'png'|'webp' } | { ok: false, code: 'file_too_large' | 'unsupported_image', messagePl }`, and `saveUpload(dataDir, caseId, jpeg)` / `deleteUpload(dataDir, caseId)` writing `uploads/<caseId>.jpg`.

## Editable files
`app/src/server/images/**`, `app/tests/unit/images/**`.

## Rules (ADR 001 §3.6)
1. Size check on the raw buffer **before** decoding: > 10 MB (10 × 1024 × 1024 bytes) → `file_too_large`, "Plik przekracza limit 10 MB".
2. Detect the real format by content with sharp metadata (not extension/MIME). Only jpeg, png, webp accepted; anything else or undecodable → `unsupported_image`, "Dozwolone formaty: JPG, PNG, WebP".
3. Shortest side < 64 px → `unsupported_image`, "Zdjęcie jest zbyt małe".
4. Pipeline: EXIF orientation applied, metadata stripped, longest side ≤ 1568 px (no upscaling), JPEG quality 80.
5. `import 'server-only'` in server modules.

## TDD — red first (project `unit`, no network)
- Use the 5 files in `assets/example-images/` **unchanged** (read via path relative to the repo: `path.resolve(__dirname, '../../../../assets/example-images/…')` or `process.cwd()`-based from `app/`). Never assert what a photo shows.
- `laptop-1.png` is JPEG content → accepted, `sourceFormat: 'jpeg'`.
- each output: JPEG magic bytes, max(width,height) ≤ 1568, `sharp(out).metadata()` has no `exif`.
- a 10.5 MB buffer assembled at test time (e.g. one real photo padded with random bytes, or `Buffer.alloc`) → `file_too_large` without calling sharp (assert by timing or by a pure-function split — keep the size check a separate exported function `checkSize`).
- a text file buffer renamed/claimed as `.jpg` (just a text Buffer) → `unsupported_image`.
- a tiny 32×32 PNG generated in the test with sharp (creating a synthetic *non-photo* buffer for a size check is allowed; never generate fake device photos) → "Zdjęcie jest zbyt małe".
- save/delete round trip in a temp dir.

## Verification
From `app/`: `npx vitest run --project unit`, `npm run typecheck`, `npm run lint`. Report exit codes.

## Concurrent tasks (G1)
T05, T06, T07, T08, R1 — disjoint files.

## Escalation
If you cannot make it pass, report; the orchestrator escalates to Sonnet.

## Forbidden
git add/commit/stash/branch switch; editing other files; modifying or renaming any file in `assets/`.

## Report
Files, red excerpt, green counts, output dimensions per example image, exit codes.
