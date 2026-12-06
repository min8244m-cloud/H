# Nara TTS integration (Android)

## Added / updated
- Android WebView bridge `ZippyTTS` uses the separately installed Nara engine (`com.nara.tts`).
- Detects installation/readiness, reports status after the WebView page is loaded, and lists voices/locales.
- Voice preview supports selected voice, rate, pitch, and stop.
- Native `synthesizeToFile(text, requestId)` generates a WAV in app cache. On completion, the bridge transfers WAV bytes to the WebView as base64 and calls `window.onNaraTtsFileReady(requestId, base64)`.
- Voice screen adds **Nara WAV ထုတ်ရန်**. It synthesizes the current project's narration text as one WAV and downloads it through the Android WebView.
- Android and web asset folders are synchronized.

## Boundaries
- This WAV export is a standalone voice track. It is not yet automatically inserted into the recovered app's video timeline or FFmpeg export pipeline because the original native media bridge / project renderer was not recovered.
- GitHub Pages cannot access an Android-installed Nara engine. Browser builds cannot use this native bridge.
- Nara TTS remains a separate install; available voices and offline use depend on voice packs downloaded in Nara.

## Verification
- All recovered JS modules and the inline script in `docs/index.html` pass `node --check`.
- Android manifest parses as XML.
- Android APK build, device playback, Nara WAV synthesis, and final video mux/export remain untested: Android SDK/Gradle wrapper and a connected Android device are unavailable in this environment.
