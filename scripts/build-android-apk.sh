#!/usr/bin/env bash
set -euo pipefail

echo "=== LomsTrade AI — Android APK Build Script (Capacitor) ==="

if ! command -v java >/dev/null 2>&1; then
  echo "Error: Java JDK 17+ is required to compile Android APKs."
  exit 1
fi

npm run build

if [ ! -d "android" ]; then
  npm install @capacitor/core@^7 @capacitor/cli@^7 @capacitor/android@^7
  npx cap add android
fi

npx cap sync android

# Capacitor 7's Android Browser Helper pins androidx.browser 1.4.0,
# while the native Google Social Login plugin requests a newer AndroidX Browser version.
# Force one consistent AndroidX Browser version across compile/runtime
# classpaths to avoid Gradle's strict-version conflict.
cat >> android/build.gradle <<'GRADLE'

allprojects {
    configurations.configureEach {
        resolutionStrategy.force 'androidx.browser:browser:1.8.0'
    }
}
GRADLE

cd android
./gradlew assembleDebug

echo "APK built at: android/app/build/outputs/apk/debug/app-debug.apk"
