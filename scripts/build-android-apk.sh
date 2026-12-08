#!/usr/bin/env bash
set -euo pipefail

echo "=== LomsTrade AI — Android APK Build Script (Capacitor) ==="

if ! command -v java >/dev/null 2>&1; then
  echo "Error: Java JDK 17+ is required to compile Android APKs."
  exit 1
fi

# Run tests first to ensure validation
echo "Running test suite..."
npm test -- --run

npm run build

if [ ! -d "android" ]; then
  npm install @capacitor/core @capacitor/cli @capacitor/android
  npx cap add android
fi

npx cap sync android

# Patch gradle to force androidx.browser:browser to stable version 1.8.0 (fixing 1.9.0 resolution error)
if [ -f "android/build.gradle" ]; then
  echo "Applying Gradle resolution strategy for androidx.browser..."
  if ! grep -q "androidx.browser" android/build.gradle; then
    cat << 'EOF' >> android/build.gradle

allprojects {
    configurations.all {
        resolutionStrategy.eachDependency { details ->
            if (details.requested.group == 'androidx.browser' && details.requested.name == 'browser') {
                details.useVersion '1.8.0'
                details.because 'Avoid unreleased 1.9.0 resolution failure'
            }
        }
    }
}
EOF
  fi
fi

cd android
./gradlew assembleDebug

echo "APK built at: android/app/build/outputs/apk/debug/app-debug.apk"
