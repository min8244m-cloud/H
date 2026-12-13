# Zippy Cut Pro — Recap Video Studio

မြန်မာ recap video editor. Recovered web bundle from `Zippy_Cut_Pro_0.26.1.apk`,
now set up as a working, releasable web/PWA app.

## 🌐 Main studio — now working in the browser

`recap_bridge.js` implements the app's native bridge
(`window.RecapNative`, all 95 methods) with web technology, so the main
studio UI works on GitHub Pages / as a PWA — no pass key needed:

- **Video / music / voice / font picking** from the phone, stored in
  the browser (IndexedDB) and played back through the service worker
- **Recap render** (plan + legacy), **join parts**, **video-editor
  export**, **dhamma render** with spectrum — real-time canvas +
  MediaRecorder, MP4 where supported, otherwise WebM
- **Voice Studio recording** (microphone), line slicing, pause
  analysis, voice-file import, narration export
- **AI part** (sped-up timecode file + shot detection), motion/face
  analysis approximations, poster frames, gallery of finished videos
- Save = download, share = system share sheet

Full per-method status: `docs/FEATURE_MATRIX.md`
(72 fully working · 17 approximate · 6 not possible in a browser:
YouTube download, Movie Box backend, PDF rendering).

⚠️ One important limit: browser text-to-speech can be previewed and is
spoken during rendering, but **cannot be embedded** into the output
file. For narration inside the video, record your voice in Voice
Studio or import a voice file — both work fully.

## 🎬 Recap (Web) — simple recap flow

Open **`recap.html`** (or tap the gold **🎬 Recap (Web)** button in the app):

1. **Video ရွေးပါ** — pick a video from the phone, preview it.
2. **စာတန်း / narration script** — one line per row. Optional timing
   `[mm:ss-mm:ss] text`; untimed lines are spread evenly over the video.
   Font size, position and colours are adjustable with live preview.
3. **အသံ (optional)** — add your recorded/TTS narration file and/or
   background music; mute the original audio if you like.
4. **Export** — renders in the browser (canvas + MediaRecorder) and gives a
   downloadable video (MP4 where the browser supports it, otherwise WebM).
   A `.srt` subtitle file can also be downloaded.

Everything runs on-device in the browser. No uploads, no account.

## 📱 Install as an app (PWA)

The site is an installable PWA (`manifest.webmanifest` + `sw.js`):
open it in Android Chrome → ⋮ menu → **Install app / Add to Home screen**.
After the first load it also works offline.

## 🌐 Publish with GitHub Pages

One-time setup by the repo owner:

1. **Settings → Pages**
2. Source: **Deploy from a branch**
3. Branch: **`main`**, folder: **`/ (root)`** → Save

GitHub then publishes `https://min8244m-cloud.github.io/H/`
(app) and `https://min8244m-cloud.github.io/H/recap.html` (recap flow).

## 🧩 What's in the repo

- `index.html` — main studio UI (chat-style editor: recap / work / cartoon /
  audio book / story / dhamma / poster / video editor flows)
- `recap_bridge.js` — browser implementation of the native bridge
- `recap.html` + `recap_web.js` — simple browser recap pipeline (above)
- `docs/FEATURE_MATRIX.md` — per-method web status
- `*_core.js`, `video_editor.js`, `zippy_fx.js` — logic modules
- `*.webp` / `*.webm` — artwork, overlays and stickers
- `zf_*.ttf` — Myanmar fonts (OFL, see `OFL_*.txt`)
- `NARA_TTS_*.md` — Nara TTS bridge notes from the recovery
- `docs/AUDIT.md` — audit of the recovered bundle and fixes applied

## ⚠️ Honest limits

- This is the recovered **web UI** plus a browser bridge. The original
  APK's native engine — FFmpeg rendering, AI auto-cutting, YouTube
  downloading, on-device Nara TTS, license/payment backend — is **not**
  in this repo. The bridge recreates the behaviour with web technology
  where possible (see `docs/FEATURE_MATRIX.md`); YouTube downloading,
  the Movie Box backend and PDF rendering are not available on the web.
- Rendering is **real time** (a 10-minute video takes about 10 minutes,
  tab in foreground) and output is WebM on browsers without MP4
  recording. Generated TTS narration is not embedded in the output
  (record or import voice for that).
- No Android APK build is included yet. A WebView wrapper + GitHub
  Actions APK build (debug-signed first; release signing with your own
  keystore before Play Store) is the natural next step. The bridge
  automatically stands down if a real native bridge is present.
- Keep the original APK as a backup.
