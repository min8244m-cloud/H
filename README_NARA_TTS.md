# Zippy Cut Pro — recovered project with Nara TTS integration

This is a recovered source project, not a verified production APK.

## Nara TTS
- Install the separate Nara TTS Android app (`com.nara.tts`) on the device.
- Install/build Zippy Cut Pro and open a project with Burmese narration.
- In the Voice screen, choose an available Nara voice and preview it.
- Use **Nara WAV ထုတ်ရန်** to synthesize the narration.
- Android 10+ saves the final WAV under `Downloads/Zippy Cut Pro/`.
- The synthesis is chunked to avoid long-text engine limits; WAV chunks are joined only when their WAV format headers match.

## Build
A GitHub Actions workflow is included at `.github/workflows/android-build.yml`. Push the project to a GitHub repository and run the **Android debug APK** workflow to build `app-debug.apk` in CI.

Local build requires JDK 17, Gradle 8.7, Android SDK platform 35 and build tools.

## Important limitations
The recovered native media/FFmpeg bridge is not complete. Nara WAV export is implemented, but automatically inserting that WAV into the editor timeline and mixing it into the final MP4 is not yet implemented or verified. AI services and GitHub Pages deployment are also not configured.
See `NARA_TTS_INTEGRATION_STATUS.md` and `NARA_TTS_TEST_RESULTS.txt`.
