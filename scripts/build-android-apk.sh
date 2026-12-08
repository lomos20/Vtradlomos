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

# The Firebase Authentication plugin requires the Google provider dependency
# to be included in the generated Android project.
if [ -f "android/variables.gradle" ] && ! grep -q "rgcfaIncludeGoogle" android/variables.gradle; then
  if grep -q "ext {" android/variables.gradle; then
    sed -i '/ext {/a\\    rgcfaIncludeGoogle = true' android/variables.gradle
  else
    printf '\\next {\\n    rgcfaIncludeGoogle = true\\n}\\n' >> android/variables.gradle
  fi
fi

npx cap sync android
cd android
./gradlew assembleDebug

echo "APK built at: android/app/build/outputs/apk/debug/app-debug.apk"
