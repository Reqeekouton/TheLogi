#!/usr/bin/env bash
#
# 把链检打成可安装的 APK。
# 不依赖 Gradle：javac → d8 → aapt2 → zipalign → apksigner，五步手工链。
# 界面改了只需要重跑本脚本，不用动 Java。
#
# 用法：android/build.sh [--deploy]
set -euo pipefail

SDK="${ANDROID_SDK_ROOT:-/root/Android/sdk}"
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/android/build"
OUT="$WORK/chaincheck.apk"

[ -x "$BT/aapt2" ] || { echo "找不到 build-tools：$BT" >&2; exit 1; }
[ -f "$JAR" ] || { echo "找不到 android.jar：$JAR" >&2; exit 1; }

# Google 的 aapt2 / zipalign 只有 x86_64 版。在 arm64 上（比如手机）用 qemu 用户态跑，
# 并把 x86_64 的 libc/libstdc++ 放在私有目录里，不动系统库。
QEMU=""
if ! "$BT/aapt2" version >/dev/null 2>&1; then
  if [ -x /opt/x86root/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2 ] && command -v qemu-x86_64-static >/dev/null; then
    QEMU="qemu-x86_64-static -L /opt/x86root"
    echo "架构不匹配，改用 qemu 模拟 x86_64"
  else
    echo "当前架构跑不了 aapt2，也没有可用的 qemu 环境" >&2
    exit 1
  fi
fi

echo "1/6 生成前端产物"
(cd "$ROOT" && npm run build:single --silent)
rm -rf "$WORK"
mkdir -p "$WORK/classes" "$WORK/assets" "$WORK/out"
cp "$ROOT/dist/chaincheck.html" "$WORK/assets/app.html"
echo "    资源：$(ls "$WORK/assets" | tr '\n' ' ')"

echo "2/6 编译 Java"
javac -source 8 -target 8 -Xlint:-options \
  -bootclasspath "$JAR" -classpath "$JAR" \
  -d "$WORK/classes" \
  "$ROOT/android/java/app/chaincheck/MainActivity.java"

echo "3/6 转 dex"
"$BT/d8" --lib "$JAR" --min-api 24 --output "$WORK/out" \
  $(find "$WORK/classes" -name '*.class')

echo "4/6 打包资源与清单"
$QEMU "$BT/aapt2" compile --dir "$ROOT/android/res" -o "$WORK/res.zip"
$QEMU "$BT/aapt2" link \
  -o "$WORK/unsigned.apk" \
  -I "$JAR" \
  --manifest "$ROOT/android/AndroidManifest.xml" \
  -A "$WORK/assets" \
  -R "$WORK/res.zip" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code 11 --version-name 1.0.1-alpha

python3 - "$WORK/unsigned.apk" "$WORK/out/classes.dex" <<'PY'
import shutil, sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
tmp = apk + '.tmp'
shutil.copyfile(apk, tmp)
with zipfile.ZipFile(tmp, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
shutil.move(tmp, apk)
PY

echo "5/6 对齐与签名"
KEYSTORE="$ROOT/android/debug.keystore"
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -alias chaincheck \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass android -keypass android \
    -dname "CN=ChainCheck Alpha, O=ChainCheck" >/dev/null 2>&1
fi

$QEMU "$BT/zipalign" -f -p 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias chaincheck \
  --ks-pass pass:android --key-pass pass:android \
  --out "$OUT" "$WORK/aligned.apk"

echo "6/6 校验"
"$BT/apksigner" verify --print-certs "$OUT" | head -4
python3 - "$OUT" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    names = z.namelist()
    need = ['AndroidManifest.xml', 'classes.dex', 'assets/app.html']
    for n in need:
        print(('  ✓ ' if n in names else '  ✗ ') + n)
    print('  条目 ' + str(len(names)) + ' 个')
PY
ls -lh "$OUT" | awk '{print "  体积 " $5}'

if [ "${1:-}" = "--deploy" ]; then
  VERSION="$(node -p "require('$ROOT/package.json').version" 2>/dev/null || true)"
  [ -n "$VERSION" ] || VERSION="0.0.0"
  cp "$OUT" "/sdcard/Download/DSH-Go/chaincheck-$VERSION.apk"
  echo "已复制到 /sdcard/Download/DSH-Go/chaincheck-$VERSION.apk"

  # 本地发版暂存：release/ 不入库，APK 走 GitHub Releases（tools/release-github.js 从这里取）
  mkdir -p "$ROOT/release"
  cp "$OUT" "$ROOT/release/chaincheck-$VERSION.apk"
  echo "已暂存 release/chaincheck-$VERSION.apk（不入库）"
  echo "发版：node tools/release-github.js --notes-file docs/RELEASE-$VERSION.md"
fi

echo "完成：$OUT"
