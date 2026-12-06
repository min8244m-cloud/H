# Zippy Cut Pro — recovered project

This project was recovered from the supplied `Zippy_Cut_Pro_0.26.1.apk`.
It contains the original bundled web UI, JavaScript modules, Myanmar fonts, artwork, and effect assets.

## GitHub Pages

1. Create a new GitHub repository and upload the contents of this folder.
2. In **Settings → Pages**, choose **Deploy from a branch**.
3. Select branch `main` and folder `/docs`, then save.
4. GitHub will publish a `https://YOUR-USER.github.io/YOUR-REPO/` address.

The browser build automatically skips the native-app license gate because the Android `RecapNative` bridge is not present in a browser. Browser mode is a preview: phone-native video picking, FFmpeg rendering, background jobs, AI cutting, and native voice generation are not implemented by this recovered web bundle and may show preview behavior or be unavailable.

## Android Studio wrapper

The `android/` folder is a basic WebView shell that packages the recovered web files locally. It is a starting point, not a replacement for the original Android native engine. It does not implement the original `RecapNative` bridge, FFmpeg integration, native file selection, background rendering, or license/payment backend.

Open `android/` in Android Studio and build the app. For a fully working APK, the original native Android source/bridge or a deliberate reimplementation of those native functions is still required.

## Important

- Keep the original APK as a backup.
- This is a recovery package, not a verified, fully working replacement APK.
- The source package includes all files found under `assets/recap/` in the supplied APK.
