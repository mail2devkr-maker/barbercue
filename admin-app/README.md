# FastQue Admin (Android)

A private Android app for FastQue platform admins and co-founders. It opens the live admin
portal (https://fastque.com/dashboard/admin) inside the app, so every admin page, role check and
TOTP login is exactly the website's; nothing new on the backend.

What the app adds on top of the portal:

- **Phone lock:** fingerprint / screen lock when the app opens and after 60 s in the background.
- **fastque.com only:** any other link (phone, WhatsApp, Maps, other sites) opens outside the app.
- **Exports:** Excel / CSV / PDF downloads from the portal are saved and opened in the share sheet.
- **Back button, loading spinner and a "No connection" screen.**

Distribution: side-loaded APK only (not on Play). Package `com.dcw.fastque.admin`.

This folder is a standalone Expo project (not an npm workspace) with its own `package-lock.json`.

## Build the APK on Windows

```bash
cd admin-app
npm ci
npx expo prebuild --platform android --clean
cd android
# keystore.properties lives OUTSIDE the repo (storeFile, storePassword, keyAlias, keyPassword)
FASTQUE_ADMIN_KEYSTORE_PROPERTIES=D:/fastque-admin-signing/keystore.properties \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
# -> android/app/build/outputs/apk/release/app-release.apk
```

Every update must be signed with the same key, or Android refuses to install it over the old app.
Keep `D:\fastque-admin-signing\` backed up. Bump `android.versionCode` in `app.json` for each update.

## Tests

```bash
node --experimental-strip-types --test lib/admin-shell.test.mjs
npx tsc --noEmit
```
