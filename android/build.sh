#!/usr/bin/env bash
#
# 用标准 Capacitor + Gradle 工程打 APK。
#
# 用法：bash android/build.sh [--deploy]
# 产物：android/app/build/outputs/apk/release/app-release.apk
#
# 依赖：Node、JDK 21、Android SDK（platform 36 + build-tools 36）。
# 手机上（arm64）需要 qemu-x86_64-static 跑 x86_64 的 aapt2，脚本会自动走包装器。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

SDK="${ANDROID_SDK_ROOT:-/root/Android/sdk}"

# Capacitor 8 / AGP 8.13 用到 Java 21。
if [ -z "${JAVA_HOME:-}" ] || ! "$JAVA_HOME/bin/java" -version 2>&1 | grep -q 'version "21'; then
  for j in /usr/lib/jvm/java-21-openjdk-arm64 /usr/lib/jvm/java-21-openjdk-amd64 /usr/lib/jvm/java-21-openjdk; do
    if [ -x "$j/bin/java" ]; then
      export JAVA_HOME="$j"
      break
    fi
  done
fi
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "需要 JDK 21 来构建 Android 工程" >&2
  exit 1
fi
export PATH="$JAVA_HOME/bin:$PATH"

echo "1/4 生成多文件前端"
npm run build:web --silent
echo "2/4 同步到 Android（Capacitor）"
npx cap sync android >/dev/null

GRADLE_ARGS=(assembleRelease --no-daemon --console=plain)
if [ "$(uname -m)" != "x86_64" ]; then
  GRADLE_ARGS+=("-Pandroid.aapt2FromMavenOverride=$ROOT/tools/aapt2-override/aapt2")
fi
echo "3/4 Gradle 构建"
(cd "$ROOT/android" && bash ./gradlew "${GRADLE_ARGS[@]}")

APK="$ROOT/android/app/build/outputs/apk/release/app-release.apk"
[ -f "$APK" ] || { echo "找不到构建产物：$APK" >&2; exit 1; }

echo "4/4 校验签名"
"$SDK/build-tools/36.0.0/apksigner" verify --print-certs "$APK" | head -4
ls -lh "$APK" | awk '{print "  体积 " $5}'

if [ "${1:-}" = "--deploy" ]; then
  VERSION="$(node -p "require('$ROOT/package.json').version" 2>/dev/null || true)"
  [ -n "$VERSION" ] || VERSION="0.0.0"
  cp "$APK" "/sdcard/Download/DSH-Go/chaincheck-$VERSION.apk"
  echo "已复制到 /sdcard/Download/DSH-Go/chaincheck-$VERSION.apk"

  mkdir -p "$ROOT/release"
  cp "$APK" "$ROOT/release/chaincheck-$VERSION.apk"
  echo "已暂存 release/chaincheck-$VERSION.apk（不入库）"
  echo "发版：node tools/release-github.js --notes-file docs/RELEASE-$VERSION.md"
fi

echo "完成：$APK"
