# Zippy Cut Pro — feature matrix (web bridge)

The studio UI (`index.html`) calls 95 native-bridge methods through
`call('name', ...)` → `window.RecapNative`. `recap_bridge.js` implements
**all 95** for the browser; this matrix classifies how completely.

- **A — fully in browser** (72)
- **B — partial / approximate** (17): works, with the noted difference
  from the Android native engine
- **C — not possible in browser** (6): graceful stub + Burmese toast
  "Web version မှာ မရသေးပါ", never a hang or silent failure

Media picked/rendered in the browser is stored in IndexedDB and served
back to the page by `sw.js` (`./file?p=…`, `./movie?k=…`, Range support).
Rendering is real-time canvas + `MediaRecorder` (MP4 where the browser
supports it, otherwise WebM): a 10-minute recap takes ~10 minutes and
the tab must stay in the foreground.

## A — fully implementable in browser

| Method | Web implementation |
|---|---|
| loadState / saveState | localStorage |
| mediaBase | `.` + service-worker media URLs |
| copyText / pasteText | Clipboard API (paste may need a permission tap) |
| openUrl / openWeb / openGemini / openDhammaSite | new browser tab |
| pickVideo / useVideo / videoInfo | file picker → IndexedDB, metadata probe |
| pickMusic / pickVoiceFile / pickDhammaAudio / pickDhammaClips / pickFont | file picker → IndexedDB (+ silence-pause analysis for voice files) |
| vePick / veMusic | file picker (multi) → IndexedDB |
| previewLine | in-page player overlay, seek + stop at end |
| playPlan | overlay player sequencing segs + voice files, `onPlan` callbacks |
| useOutput / openOutput / saveOutput / shareOutput / deleteOutput / outInfo | IndexedDB outputs; save = download, share = Web Share API |
| galleryList / galleryThumb / galleryOpen / galleryDelete | rendered outputs in IndexedDB, canvas thumbnails |
| downloads / dlOpen / dlShare / dlUse / dlUsed / dlRemove / dlCancel | local file list over IndexedDB |
| saveOverlayImage / clearOverlayImages | PNG data URLs stored, path returned synchronously |
| savePosterFrames / sharePoster | frame capture from source movie → image downloads |
| dhammaThumb | frame + title composite → JPEG download |
| dhammaAck / dhammaState / aiState / isBuilding / takeOpen | state reporting |
| deviceInfo / cacheInfo / clearCache / clearAi / appVersion / batteryFree / askBattery / reportError | browser-derived values |
| analyzeVoices | WebAudio decode + RMS silence detection |
| vosStart / vosStop / vosPause / vosPos | getUserMedia + MediaRecorder take |
| vosPreview / vosBuild | WebAudio slice/tempo-fit → WAV line files + pauses |
| voExport | WebAudio concat with gaps → WAV download |
| stopPreview / stopVoices / cancelBuild / veCancel / dhammaCancel / ytCancel | cancellation wired into jobs |
| licenseState / licenseLogout | reports unconfigured → login skipped (no key needed on web) |

## B — partial / approximate

| Method | Difference from native |
|---|---|
| buildPlan | Real-time canvas render: segs, zoom/crop, captions, overlay, music, voice files all honoured. Transitions (`trans`), blur regions and colour matrix from `finish` are approximated/ignored. Original movie audio muted except narration/music. |
| build (legacy) | Clips + burned subtitles + original audio at `bg` volume. Narration is spoken live via speechSynthesis but **not embedded** in the file (browsers cannot capture speechSynthesis). |
| joinParts | Re-encodes parts in real time instead of stream-copy. |
| veExport | Clips/overlays/text/audios, filters, fades honoured approximately; xfade transitions become cuts; rotation/flip approximated. |
| dhammaRender | Looping clips/images, title, stickers, overlays, music, live spectrum bars. FFmpeg spectrum styles (`spec` filtergraphs) approximated with a bar spectrum. Real-time. |
| makeAiPart | Sped-up timecode-burned part rendered in real time; shot cuts + still candidates from frame-diff (less accurate than native analysis). |
| saveAiPart | Downloads the part file + copies prompt (no fixed folder). |
| findMotion | Frame-diff bounding boxes sampled ~1 fps. |
| findFaces | Uses `FaceDetector` where available (Chrome Android); elsewhere reports no face. |
| voices | Nilar/Thiha listed + device speechSynthesis voices; actual voice depends on device. |
| previewVoice / previewVoiceTone | speechSynthesis; Burmese voice availability varies by device. |
| prepVoices | Creates correctly-timed line tracks and speaks lines live during render, but TTS audio **cannot be embedded** in the output. For embedded narration: record in Voice Studio or import a voice file (both fully work). |
| deviceBench | Reports a nominal browser value, not a real encode benchmark. |
| dlRetry | No download backend to retry against; local files only. |
| licenseCheck / licenseApi | No license server on web; buy/plan flow reports unavailable. App itself is ungated. |

## C — not possible in browser (graceful stub + toast)

| Method | Why |
|---|---|
| ytDownload / ytEngine | YouTube downloading needs yt-dlp/native networking; CORS + ToS block browser equivalents. Pick the video file instead. |
| fetchVideos / videosCache | Movie Box backend endpoint not in repo; cache read still works. |
| pdfOpen / pdfPage | No PDF renderer bundled (would need PDF.js); book flow via audio/script still works. |

## Android wrapper column

Not included in this change. The web bridge above is the current
deliverable; an Android WebView wrapper + GitHub Actions APK build is
the next step if the web version works well. In the wrapper, the same
`window.RecapNative` surface would be provided natively (file picking,
MediaStore save, Android TTS), and `recap_bridge.js` automatically
stands down when a real native bridge is present.
