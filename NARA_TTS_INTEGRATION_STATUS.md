# Zippy Cut Pro — Nara TTS integration v3

## Implemented in source
- Android bridge initializes the `com.nara.tts` engine explicitly.
- The Web UI reads the installed engine voice list and exposes voice preview/settings.
- WAV synthesis accepts selected Nara voice, rate and pitch.
- Long scripts are split into bounded text chunks to avoid engine input limits.
- WAV chunks are concatenated only when their PCM format headers match; malformed or mismatched WAV files fail with an explicit error.
- Native Android save writes the final WAV to `Downloads/Zippy Cut Pro` on Android 10+ (API 29+). On older Android releases it writes to the app-specific Music directory.
- Generated temporary WAV files are deleted after transfer.
- The Android asset copy of `index.html` is synchronized with `docs/index.html`.
- GitHub Actions workflow added to build a debug APK in a configured CI environment.

## Automated checks completed locally
- All recovered `docs/*.js` files pass `node --check`.
- Main inline application script passes `node --check`.
- Nara text chunking and PCM WAV concatenation regression test passes.
- ZIP packaging and source asset parity checked.

## Not verified / remaining work
- No Android SDK, Gradle installation/wrapper, or connected Android device is available in this environment; APK compilation and real-device execution were not performed.
- The actual Nara engine service, installed Myanmar voices, and voice output must be verified on the target phone.
- Nara WAV export currently creates a standalone narration WAV. It is **not yet mixed into the video timeline or FFmpeg final render**. The recovered project does not include a working `RecapNative` FFmpeg/media bridge; this must be implemented and tested before claiming integrated video voice-over.
- AI provider/backend services and GitHub Pages deployment remain separate tasks and are not claimed as complete.

## Device test checklist
1. Install Nara TTS APK.
2. Open Android Text-to-Speech settings and confirm Nara TTS is available.
3. Install the Zippy Cut Pro debug APK built by CI.
4. Open a project with Burmese narration and choose a Nara voice.
5. Preview the voice, then export WAV.
6. Confirm `Downloads/Zippy Cut Pro/<project>.wav` exists and plays.
7. Compare the first and last narration lines to verify no missing chunk.
