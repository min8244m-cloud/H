# Integration status

The recovered project now has a native Nara TTS bridge, engine status and voice enumeration, preview controls, and a standalone WAV export action for the current project's narration. The WebView receives synthesized audio bytes and downloads a WAV file.

This does not yet constitute a complete video voice-over pipeline: the recovered source does not contain the original Android media bridge that handled project file access and FFmpeg rendering, so the generated WAV is not automatically mixed into the final video. Android APK build and physical-device tests remain pending. GitHub Pages is not deployed and cannot directly access Android Nara TTS.

See `NARA_TTS_INTEGRATION.md` and `TEST_RESULTS.txt` for details.
