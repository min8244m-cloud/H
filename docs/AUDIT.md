# Zippy Cut Pro — repo audit (2026-12-13)

Repo: `min8244m-cloud/H`, branch `main`, head `7c46c19c3bea4c678efa0e486c5c0f748f43995a`.
Audit by reading only; no repo code was executed locally.

## What the app is

A Burmese video-studio / recap editor ("Zippy Cut Pro — Modern Video Studio"),
recovered web bundle from `Zippy_Cut_Pro_0.26.1.apk`. Chat-style UI
(`index.html`, 5,850 lines) with flows: recap, work, cartoon, audio book,
story, dhamma, poster, video editor. Pure-logic cores loaded as scripts:
`recap_core.js` (timecodes, narration-length estimate ~310 Myanmar
syllables/min, AI reply parsing "[HH:MM:SS-HH:MM:SS] narration"),
`plan_core.js`, `zippy_fx.js`, `story_core.js`, `poster_core.js`,
`dhamma_core.js`, `dhamma_spec.js` (spectrum styles + FFmpeg filter graphs),
`book_core.js`, `ve_core.js`, `video_editor.js`. Assets flat at root:
92 `.webp`, 53 `.webm` overlays/stickers, `zf_*.ttf` Myanmar fonts.

## Native bridge gating

All native calls go through `call(fn, ...)` → `window.RecapNative[fn]`
(index.html:1013-1016), ~90 methods: pickVideo/pickMusic/pickVoiceFile,
build/buildPlan/cancelBuild (FFmpeg render), ytDownload, findFaces/findMotion
(AI cut), voices/previewVoice/voExport (TTS), dhammaRender, gallery*,
downloads/dl*, license*. `window.ZippyTTS` is the Nara TTS bridge
(synthesizeToFile with onNaraTtsFileReady callback, WAV export).

In a browser (no bridge): UI, project state (localStorage fallback),
script/planning logic, poster/story/dhamma previews work; video picking is
blocked with a toast ("pick_video" → "phone app only"), rendering, YouTube
download, AI cutting and native voice generation do not work. License gate:
`licGate()` returns early when `licenseState()` is null/unconfigured, so the
browser build is ungated.

## Problems found

1. README references `docs/` and `android/` folders that do not exist;
   everything is flat at repo root. GitHub Pages from `/docs` impossible.
2. Broken thumbnails: index.html lines 2042-2043, 2219, 2230 reference
   `dhamma/th/st_<key>.webp` and `dhamma/th/<key>.webp`. The files exist at
   root as `st_<key>.webp` and `<key>.webp` (all 9 sticker keys and all 44
   overlay keys verified present). Fix = strip the `dhamma/th/` prefix.
3. No PWA manifest / service worker → not installable, no offline use.
4. No GitHub Actions workflow → no APK build, no Pages deploy automation.
5. Junk files: `tmp_inline.js` (0 bytes), `tmp_inline_8.js` and
   `check_inline_8.js` (identical md5, extracted inline script copies),
   `Docs` (1 byte).
6. `dhamma_core.js` FONTS paths `fonts/zf_*.ttf` — fonts are at root;
   paths appear consumed by the native renderer, left as-is.

## Fixes applied in this change

- index.html: dhamma thumbnail paths fixed; PWA manifest + service worker
  registration + apple touch meta added; floating "🎬 Recap (Web)" entry
  button linking to the new browser recap page.
- `recap.html` + `recap_web.js`: working browser recap pipeline
  (pick video → timed narration/subtitle lines → optional voice/music →
  canvas + MediaRecorder export, SRT download). No CDN dependencies.
- `manifest.webmanifest` + `sw.js`: installable PWA, offline cache.
- README rewritten with honest limits.
- Junk files removed.

## Not done / remaining limits

- Android wrapper + APK build workflow: not included in this change.
  The original APK's native engine (FFmpeg render, AI cut, Nara TTS,
  license backend) is not in this repo and is not recreated here; the
  browser recap page covers pick → subtitles → export in WebM/MP4.
- GitHub Pages must be enabled once by the owner
  (Settings → Pages → deploy from branch `main`, root) unless a Pages
  workflow is added later.
