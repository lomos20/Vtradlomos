#!/usr/bin/env bash
set -euo pipefail

echo "=== LomsTrade AI — Android APK Build Script (Capacitor) ==="

if ! command -v java >/dev/null 2>&1; then
  echo "Error: Java JDK 17+ is required to compile Android APKs."
  exit 1
fi

npm run build

if [ ! -d "android" ]; then
  npm install @capacitor/core @capacitor/cli @capacitor/android
  npx cap add android
fi

npx cap sync android
cd android
./gradlew assembleDebug

echo "APK built at: android/app/build/outputs/apk/debug/app-debug.apk"
