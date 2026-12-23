#!/usr/bin/env bash
# Build the selected web UI first. See docs/MOBILE.md for toolchain and signing.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
case "${1:-}" in
  "") project="$repo" ;;
  --classic) project="$repo/classic" ;;
  *) echo "Usage: $0 [--classic]" >&2; exit 2 ;;
esac
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
bt="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
if [[ ! -x "$bt/aapt2" || ! -f "$platform" ]]; then
  echo "Set ANDROID_HOME to an Android SDK with platform 35 and Build Tools 35.0.0" >&2
  exit 1
fi
if [[ ! -f "$project/dist/index.html" || ! -f "$project/dist/version.json" ]]; then
  echo "Run pnpm build in $project first." >&2
  exit 1
fi
cd "$project"
node -e 'const p=require("./package.json"), v=require("./dist/version.json")
  if (p.version !== v.version || p.releaseCode !== v.versionCode ||
      !Number.isSafeInteger(p.releaseCode) || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(p.version))
    throw Error("Invalid or stale version metadata. Check package.json and rebuild the web UI.")'
version="$(node -p 'require("./package.json").version')"
code="$(node -p 'require("./package.json").releaseCode')"
cd android-apk
mkdir -p build
work="$(mktemp -d "$PWD/build/work.XXXXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{assets/www,classes,dex}
cp -R ../dist/. "$work/assets/www/"
rm -f "$work/assets/www/yejian.apk"

# Keep the WebView CSP free of unsafe-inline scripts, including its boot guard.
node - "$work/assets/www" <<'JS'
const fs = require('node:fs')
const dir = process.argv[2]
const html = fs.readFileSync(dir + '/index.html', 'utf8')
let n = 0
const bundled = html.replace(/<script>([\s\S]*?)<\/script>/gi, (_, code) => {
  const path = 'boot-' + (++n) + '.js'
  fs.writeFileSync(dir + '/' + path, code, {flag: 'wx'})
  return '<script src="./' + path + '"></script>'
})
fs.writeFileSync(dir + '/index.html', bundled)
JS

"$bt/aapt2" compile --dir res -o "$work/res.zip"
"$bt/aapt2" link -o "$work/unsigned.apk" -I "$platform" --manifest AndroidManifest.xml \
  -R "$work/res.zip" -A "$work/assets" --auto-add-overlay --min-sdk-version 24 \
  --target-sdk-version 34 --version-code "$code" --version-name "$version"
javac -encoding UTF-8 -source 17 -target 17 -classpath "$platform" \
  -d "$work/classes" java/com/yejian/app/MainActivity.java
jar cf "$work/classes.jar" -C "$work/classes" .
"$bt/d8" --lib "$platform" --min-api 24 --output "$work/dex" "$work/classes.jar"
zip -qj "$work/unsigned.apk" "$work/dex/classes.dex"
"$bt/zipalign" -f -p 4 "$work/unsigned.apk" "$work/aligned.apk"

if [[ -n "${YEJIAN_KEYSTORE:-}" ]]; then
  : "${YEJIAN_KEY_ALIAS:?Set YEJIAN_KEY_ALIAS}" "${YEJIAN_STORE_PASSWORD:?Set YEJIAN_STORE_PASSWORD}"
  export YEJIAN_KEY_PASSWORD="${YEJIAN_KEY_PASSWORD:-$YEJIAN_STORE_PASSWORD}"
  key="$YEJIAN_KEYSTORE"
  alias_name="$YEJIAN_KEY_ALIAS"
  pass_args=(--ks-pass env:YEJIAN_STORE_PASSWORD --key-pass env:YEJIAN_KEY_PASSWORD)
  variant=signed
else
  # A machine-local test key, never bundled with the source or the application.
  debug_dir="${YEJIAN_DEBUG_DIR:-$HOME/.android/yejian-open}"
  key="$debug_dir/debug.p12"
  password_file="$debug_dir/debug.pass"
  alias_name=yejian-debug
  if [[ ! -f "$key" ]]; then
    (
      umask 077
      mkdir -p "$debug_dir"
      if [[ ! -f "$password_file" ]]; then
        node -p 'require("node:crypto").randomBytes(24).toString("hex")' > "$password_file"
      fi
      keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:file "$password_file" \
        -alias "$alias_name" -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=YeJian Local Debug"
    )
  fi
  pass_args=(--ks-pass "file:$password_file")
  variant=debug
fi
out="$PWD/build/yejian-$version-$variant.apk"
"$bt/apksigner" sign --ks "$key" --ks-key-alias "$alias_name" "${pass_args[@]}" \
  --v4-signing-enabled false --out "$work/signed.apk" "$work/aligned.apk"
"$bt/apksigner" verify "$work/signed.apk"
mv "$work/signed.apk" "$out"
echo "$out"
