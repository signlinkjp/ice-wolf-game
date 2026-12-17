#!/usr/bin/env bash
#
# ICE WOLF — build a signed iOS archive and (optionally) upload it to TestFlight.
#
# This is the reproducible local/CI entry point for the iOS shell:
#
#   1. npm ci && npm run build && assemble       (src/ + assets -> www3d/,
#      2d export -> build2d/, launcher + both -> www/)
#      (skipped with --skip-export when www/ was produced elsewhere)
#   2. npx cap sync ios                          (www/ -> ios/App/App/public)
#   3. static verification of the iOS shell      (scripts/ios/verify-ios-project.py)
#   5. xcodebuild archive                        (automatic signing via the API key)
#   6. xcodebuild -exportArchive                 (re-signed for App Store distribution)
#   7. IPA verification                          (bundle id, versions, codesign, profile)
#   8. optional: read-only App Store Connect duplicate check + altool upload to TestFlight
#
# Signing uses the App Store Connect API key triplet that is already used by
# signlinkjp/bridge-sign-chat and signlinkjp/eleven-game-fresh:
#
#   APPLE_KEY_ID      -> secret ASC_ADMIN_AB_KEY_ID
#   APPLE_ISSUER_ID   -> secret ASC_ADMIN_AB_ISSUER_ID
#   APPLE_P8_BASE64   -> secret ASC_ADMIN_AB_KEY_P8_BASE64   (or APPLE_P8_PATH to an existing .p8)
#
# No .p12 and no .mobileprovision are needed: xcodebuild -allowProvisioningUpdates
# asks Apple for the distribution certificate and the App Store profile itself.
#
# Usage:
#   APPLE_KEY_ID=... APPLE_ISSUER_ID=... APPLE_P8_PATH=~/AuthKey_XXX.p8 \
#     bash scripts/ios/build-and-upload-testflight.sh --build-number 1
#
#   ... --upload            # after the build passed, upload this exact IPA
#   ... --skip-export       # reuse an existing www/ folder
#
# Build 46 needs the 2D export before it assembles: run the GDevelop HTML5
# export (2d/game.json -> build2d/, exactly what the CI web-2d job does) first,
# or hand in a www/ made by `node scripts/assemble.mjs` with --skip-export.
#
# Environment switches:
#   ICEWOLF_UPLOAD_CONFIRM=1   required together with --upload
#   MARKETING_VERSION / BUILD_NUMBER  override the Xcode project values
#   BUNDLE_ID / TEAM_ID               override the defaults below
#   ICEWOLF_SUPABASE_URL / ICEWOLF_SUPABASE_ANON_KEY
#                              override the online project written into the web
#                              layer (default: the games-realtime project)
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

DEFAULT_BUNDLE_ID="jp.signlink.IceWolf"
DEFAULT_TEAM_ID="TGBNH8WJV6"
XCODE_PROJECT="ios/App/App.xcodeproj"
SCHEME="App"

BUNDLE_ID="${BUNDLE_ID:-$DEFAULT_BUNDLE_ID}"
TEAM_ID="${TEAM_ID:-$DEFAULT_TEAM_ID}"
MARKETING_VERSION="${MARKETING_VERSION:-}"
BUILD_NUMBER="${BUILD_NUMBER:-}"

DO_UPLOAD="no"
SKIP_EXPORT="no"
ARTIFACT_DIR=""

usage() {
  sed -n '2,45p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --upload) DO_UPLOAD="yes" ;;
    --skip-export) SKIP_EXPORT="yes" ;;
    --build-number) BUILD_NUMBER="${2:?--build-number needs a value}"; shift ;;
    --marketing-version) MARKETING_VERSION="${2:?--marketing-version needs a value}"; shift ;;
    --artifacts-dir) ARTIFACT_DIR="${2:?--artifacts-dir needs a value}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown argument: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

STEP_NO=0
step() {
  STEP_NO=$((STEP_NO + 1))
  printf '\n===== [%d] %s =====\n' "$STEP_NO" "$1"
}
info() { printf '  %s\n' "$*"; }
die() {
  printf '\nSTOP: %s\n' "$*" >&2
  exit 1
}

cd "$REPO_ROOT"

# --------------------------------------------------------------------------
# 0. Preflight
# --------------------------------------------------------------------------
step "preflight (macOS, Xcode, Node)"
[ "$(uname -s)" = "Darwin" ] || die "this script signs and archives iOS apps and must run on macOS"
command -v xcodebuild >/dev/null 2>&1 || die "xcodebuild not found — install Xcode"
command -v npm >/dev/null 2>&1 || die "npm not found — install Node 20 or newer"
command -v python3 >/dev/null 2>&1 || die "python3 not found"
[ -f "$REPO_ROOT/package.json" ] || die "package.json not found — run this from the ICE WOLF repository"
[ -f "$REPO_ROOT/src/main.js" ] || die "src/main.js not found — this is not the Three.js ICE WOLF checkout"
[ -d "$REPO_ROOT/$XCODE_PROJECT" ] || die "$XCODE_PROJECT not found"

GIT_SHA="$(git -C "$REPO_ROOT" rev-parse HEAD 2>/dev/null || echo unknown)"
if [ -n "$(git -C "$REPO_ROOT" status --porcelain 2>/dev/null || true)" ]; then
  info "note: working tree has uncommitted changes; the IPA is built from the files on disk (git $GIT_SHA)"
fi
info "repository: $REPO_ROOT (git $GIT_SHA)"
info "Xcode: $(xcodebuild -version | tr '\n' ' ')"
info "Node: $(node --version) / npm: $(npm --version)"

# Version defaults come from the project file, so the app version lives in one place.
if [ -z "$MARKETING_VERSION" ]; then
  MARKETING_VERSION="$(sed -n 's/.*MARKETING_VERSION = \(.*\);/\1/p' "$REPO_ROOT/$XCODE_PROJECT/project.pbxproj" | head -n 1)"
fi
if [ -z "$BUILD_NUMBER" ]; then
  BUILD_NUMBER="$(sed -n 's/.*CURRENT_PROJECT_VERSION = \(.*\);/\1/p' "$REPO_ROOT/$XCODE_PROJECT/project.pbxproj" | head -n 1)"
fi
[ -n "$MARKETING_VERSION" ] || die "could not read MARKETING_VERSION from the Xcode project"
[ -n "$BUILD_NUMBER" ] || die "could not read CURRENT_PROJECT_VERSION from the Xcode project"
case "$BUILD_NUMBER" in
  ''|*[!0-9]*) die "build number must be a positive integer, got '$BUILD_NUMBER'" ;;
esac
[ "$BUILD_NUMBER" -ge 1 ] || die "build number must be 1 or higher"

if [ -z "$ARTIFACT_DIR" ]; then
  ARTIFACT_DIR="$REPO_ROOT/artifacts/ios/${MARKETING_VERSION}-${BUILD_NUMBER}"
fi
mkdir -p "$ARTIFACT_DIR"
ARTIFACT_DIR="$(cd "$ARTIFACT_DIR" && pwd)"
LOG_FILE="$ARTIFACT_DIR/build.log"
: > "$LOG_FILE"
info "marketing version $MARKETING_VERSION, build $BUILD_NUMBER, bundle id $BUNDLE_ID, team $TEAM_ID"
info "artifacts: $ARTIFACT_DIR"
info "log: $LOG_FILE"

SECRET_DIR=""
cleanup() {
  if [ -n "$SECRET_DIR" ] && [ -d "$SECRET_DIR" ]; then
    rm -rf "$SECRET_DIR"
  fi
}
trap cleanup EXIT

# --------------------------------------------------------------------------
# 1. Web build (Three.js -> www3d/, then launcher + 2d + 3d -> www/)
# --------------------------------------------------------------------------
step "web build (npm run build -> www3d/ ; assemble -> www/)"
if [ "$SKIP_EXPORT" = "yes" ]; then
  [ -f "$REPO_ROOT/www/index.html" ] || die "--skip-export was given but www/index.html does not exist"
  info "using the existing www/ folder"
else
  if [ -f "$REPO_ROOT/package-lock.json" ]; then
    npm ci --no-audit --no-fund --prefix "$REPO_ROOT" >>"$LOG_FILE" 2>&1 \
      || { tail -n 30 "$LOG_FILE" >&2; die "npm ci failed"; }
  else
    npm install --no-audit --no-fund --prefix "$REPO_ROOT" >>"$LOG_FILE" 2>&1 \
      || { tail -n 30 "$LOG_FILE" >&2; die "npm install failed"; }
  fi
  ( cd "$REPO_ROOT" && npm run build >>"$LOG_FILE" 2>&1 ) \
    || { tail -n 40 "$LOG_FILE" >&2; die "npm run build failed"; }
  [ -d "$REPO_ROOT/build2d" ] || die "build2d/ is missing: export 2d/game.json with GDevelop (EXPORT_HTML5_EXTERNAL) into build2d/ first"
  ( cd "$REPO_ROOT" && node scripts/assemble.mjs --three www3d --two build2d --out www >>"$LOG_FILE" 2>&1 ) \
    || { tail -n 40 "$LOG_FILE" >&2; die "scripts/assemble.mjs failed"; }
  info "assembled $(du -sh "$REPO_ROOT/www" | cut -f1) into www/"
fi
[ -f "$REPO_ROOT/www/index.html" ] || die "www/index.html is missing after the build"
[ -f "$REPO_ROOT/www/launcher.js" ] || die "www/launcher.js is missing after the build"
[ -f "$REPO_ROOT/www/2d/index.html" ] || die "www/2d/index.html is missing after the build"
[ -f "$REPO_ROOT/www/3d/src/main.js" ] || die "www/3d/src/main.js is missing after the build"

# --------------------------------------------------------------------------
# 2. Capacitor CLI present
# --------------------------------------------------------------------------
step "capacitor dependencies"
[ -x "$REPO_ROOT/node_modules/.bin/cap" ] || die "the Capacitor CLI is not installed (node_modules/.bin/cap missing)"
info "installed $(node -e "console.log('@capacitor/ios ' + require('$REPO_ROOT/node_modules/@capacitor/ios/package.json').version)" 2>/dev/null || echo '@capacitor/ios')"

# --------------------------------------------------------------------------
# 3. Sync the export into the native project
# --------------------------------------------------------------------------
step "npx cap sync ios (www/ -> ios/App/App/public)"
CAP_BIN="$REPO_ROOT/node_modules/.bin/cap"
[ -x "$CAP_BIN" ] || die "the Capacitor CLI is not installed (node_modules/.bin/cap missing)"
( cd "$REPO_ROOT" && "$CAP_BIN" sync ios >>"$LOG_FILE" 2>&1 ) \
  || { tail -n 40 "$LOG_FILE" >&2; die "cap sync ios failed"; }
[ -f "$REPO_ROOT/ios/App/App/public/index.html" ] || die "ios/App/App/public/index.html is missing after cap sync"
[ -f "$REPO_ROOT/ios/App/App/public/3d/index.html" ] || die "ios/App/App/public/3d/index.html is missing after cap sync"
info "public/ contains $(find "$REPO_ROOT/ios/App/App/public" -type f | wc -l | tr -d ' ') files"

# --------------------------------------------------------------------------
# 3b. Online config — the Supabase project the game reads first
# --------------------------------------------------------------------------
# The game reads `window.ICE_WOLF_ONLINE_CONFIG` before localStorage
# (src/online.js readOnlineConfig), so the shipped web layer carries the project
# and the TestFlight build has online rooms with nothing to set up. The values
# are not in the repository: the build writes them into the copied index.html.
step "online config (Supabase Realtime -> window.ICE_WOLF_ONLINE_CONFIG)"
python3 "$REPO_ROOT/scripts/ios/inject-online-config.py" \
  --file "$REPO_ROOT/ios/App/App/public/3d/index.html" \
  || die "could not write the online config into ios/App/App/public/3d/index.html"

# --------------------------------------------------------------------------
# 4. Static verification of the shell
# --------------------------------------------------------------------------
step "verify the iOS shell (landscape lock, full screen, icon, versions)"
python3 "$REPO_ROOT/scripts/ios/verify-ios-project.py" \
  --bundle-id "$BUNDLE_ID" \
  --team-id "$TEAM_ID" \
  --marketing-version "$MARKETING_VERSION" \
  --build-number "$BUILD_NUMBER" \
  --build-dir "$REPO_ROOT/www" \
  --require-online-config || die "iOS shell verification failed"

# --------------------------------------------------------------------------
# 5. App Store Connect API key
# --------------------------------------------------------------------------
step "prepare the App Store Connect API key"
APPLE_KEY_ID="${APPLE_KEY_ID:-}"
APPLE_ISSUER_ID="${APPLE_ISSUER_ID:-}"
[ -n "$APPLE_KEY_ID" ] || die "APPLE_KEY_ID is not set (GitHub secret ASC_ADMIN_AB_KEY_ID)"
[ -n "$APPLE_ISSUER_ID" ] || die "APPLE_ISSUER_ID is not set (GitHub secret ASC_ADMIN_AB_ISSUER_ID)"

if [ -n "${APPLE_P8_PATH:-}" ]; then
  [ -f "$APPLE_P8_PATH" ] || die "APPLE_P8_PATH does not exist"
  KEY_PATH="$APPLE_P8_PATH"
  info "using the existing .p8 at $APPLE_P8_PATH"
else
  [ -n "${APPLE_P8_BASE64:-}" ] || die "set APPLE_P8_BASE64 (GitHub secret ASC_ADMIN_AB_KEY_P8_BASE64) or APPLE_P8_PATH"
  umask 077
  SECRET_DIR="$(mktemp -d "${TMPDIR:-/tmp}/icewolf-asc-XXXXXX")"
  KEY_PATH="$SECRET_DIR/AuthKey_${APPLE_KEY_ID}.p8"
  printf '%s' "$APPLE_P8_BASE64" \
    | python3 -c 'import base64,sys; sys.stdout.buffer.write(base64.b64decode(b"".join(sys.stdin.buffer.read().split()),validate=True))' > "$KEY_PATH"
  chmod 600 "$KEY_PATH"
  info "decoded the API key into a private temporary file (deleted on exit)"
fi
grep -q -- '-----BEGIN PRIVATE KEY-----' "$KEY_PATH" || die "the API key is not a valid .p8 private key"

# --------------------------------------------------------------------------
# 6. Archive
# --------------------------------------------------------------------------
step "xcodebuild archive (Release, automatic signing)"
ARCHIVE_PATH="$ARTIFACT_DIR/ICE WOLF.xcarchive"
EXPORT_PATH="$ARTIFACT_DIR/export"
rm -rf "$ARCHIVE_PATH" "$EXPORT_PATH"

# Same archive shape as signlinkjp/bridge-sign-chat (Capacitor 8.6.2 + SPM): the
# archive signs automatically with the API key, and -exportArchive re-signs for
# App Store distribution.
if ! xcodebuild archive \
      -project "$REPO_ROOT/$XCODE_PROJECT" \
      -scheme "$SCHEME" \
      -configuration Release \
      -destination 'generic/platform=iOS' \
      -archivePath "$ARCHIVE_PATH" \
      -allowProvisioningUpdates \
      -authenticationKeyPath "$KEY_PATH" \
      -authenticationKeyID "$APPLE_KEY_ID" \
      -authenticationKeyIssuerID "$APPLE_ISSUER_ID" \
      DEVELOPMENT_TEAM="$TEAM_ID" \
      CODE_SIGN_STYLE=Automatic \
      CODE_SIGN_IDENTITY="" \
      CODE_SIGNING_REQUIRED=NO \
      CODE_SIGNING_ALLOWED=NO \
      CURRENT_PROJECT_VERSION="$BUILD_NUMBER" \
      MARKETING_VERSION="$MARKETING_VERSION" >>"$LOG_FILE" 2>&1; then
  grep -E "error:|Error Domain" "$LOG_FILE" | tail -n 30 >&2 || true
  die "xcodebuild archive failed — if this is the first build, confirm the App Store Connect app record and the bundle id exist for team $TEAM_ID (full log: $LOG_FILE)"
fi
APP_IN_ARCHIVE="$ARCHIVE_PATH/Products/Applications/App.app"
[ -d "$APP_IN_ARCHIVE" ] || die "App.app is missing from the archive"
ARCHIVED_BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP_IN_ARCHIVE/Info.plist")"
[ "$ARCHIVED_BUILD" = "$BUILD_NUMBER" ] || die "archive build number is $ARCHIVED_BUILD, expected $BUILD_NUMBER"
info "archived App.app (build $ARCHIVED_BUILD)"

# --------------------------------------------------------------------------
# 7. Export a signed IPA (automatic signing via the API key)
# --------------------------------------------------------------------------
step "xcodebuild -exportArchive (App Store distribution signing)"
mkdir -p "$EXPORT_PATH"
EXPORT_OPTIONS="$ARTIFACT_DIR/ExportOptions.plist"
python3 - "$EXPORT_OPTIONS" "$TEAM_ID" <<'PY'
import plistlib, sys
with open(sys.argv[1], "wb") as handle:
    plistlib.dump(
        {
            "method": "app-store-connect",
            "destination": "export",
            "signingStyle": "automatic",
            "teamID": sys.argv[2],
            "manageAppVersionAndBuildNumber": False,
            "uploadSymbols": True,
            "stripSwiftSymbols": True,
        },
        handle,
    )
PY

if ! xcodebuild -exportArchive \
      -archivePath "$ARCHIVE_PATH" \
      -exportPath "$EXPORT_PATH" \
      -exportOptionsPlist "$EXPORT_OPTIONS" \
      -allowProvisioningUpdates \
      -authenticationKeyPath "$KEY_PATH" \
      -authenticationKeyID "$APPLE_KEY_ID" \
      -authenticationKeyIssuerID "$APPLE_ISSUER_ID" >>"$LOG_FILE" 2>&1; then
  grep -E "error:|Error Domain" "$LOG_FILE" | tail -n 30 >&2 || true
  die "exportArchive failed — if this is the first upload, confirm the App Store Connect app record and the bundle id exist for team $TEAM_ID (full log: $LOG_FILE)"
fi
IPA_PATH="$(find "$EXPORT_PATH" -maxdepth 1 -type f -name '*.ipa' -print -quit)"
[ -n "$IPA_PATH" ] || die "no .ipa was produced"
[ "$(find "$EXPORT_PATH" -maxdepth 1 -type f -name '*.ipa' | wc -l | tr -d ' ')" = "1" ] || die "more than one .ipa was produced"
info "IPA: $IPA_PATH"

# --------------------------------------------------------------------------
# 8. Verify the signed IPA
# --------------------------------------------------------------------------
step "verify the signed IPA"
INSPECT_DIR="$ARTIFACT_DIR/inspect"
rm -rf "$INSPECT_DIR"
mkdir -p "$INSPECT_DIR"
unzip -q "$IPA_PATH" 'Payload/*' -d "$INSPECT_DIR"
APP_PATH="$INSPECT_DIR/Payload/App.app"
[ -f "$APP_PATH/Info.plist" ] || die "Payload/App.app/Info.plist is missing"

IPA_BUNDLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP_PATH/Info.plist")"
IPA_SHORT_VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP_PATH/Info.plist")"
IPA_BUILD="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP_PATH/Info.plist")"
[ "$IPA_BUNDLE" = "$BUNDLE_ID" ] || die "IPA bundle id is $IPA_BUNDLE, expected $BUNDLE_ID"
[ "$IPA_SHORT_VERSION" = "$MARKETING_VERSION" ] || die "IPA marketing version is $IPA_SHORT_VERSION, expected $MARKETING_VERSION"
[ "$IPA_BUILD" = "$BUILD_NUMBER" ] || die "IPA build number is $IPA_BUILD, expected $BUILD_NUMBER"
info "bundle id $IPA_BUNDLE, version $IPA_SHORT_VERSION ($IPA_BUILD)"

codesign --verify --deep --strict "$APP_PATH" || die "codesign verification failed"
codesign -dv --verbose=4 "$APP_PATH" 2>&1 | grep -Fx "TeamIdentifier=$TEAM_ID" >/dev/null \
  || die "the IPA is not signed by team $TEAM_ID"
info "code signature valid, TeamIdentifier $TEAM_ID"

[ -s "$APP_PATH/embedded.mobileprovision" ] || die "embedded.mobileprovision is missing"
security cms -D -i "$APP_PATH/embedded.mobileprovision" > "$INSPECT_DIR/profile.plist"
python3 - "$INSPECT_DIR/profile.plist" "$TEAM_ID" "$BUNDLE_ID" <<'PY'
import datetime, plistlib, sys
with open(sys.argv[1], "rb") as handle:
    profile = plistlib.load(handle)
team, bundle = sys.argv[2], sys.argv[3]
assert team in profile.get("TeamIdentifier", []), "provisioning profile is for another team"
entitlements = profile["Entitlements"]
assert entitlements.get("application-identifier") == f"{team}.{bundle}", "profile application-identifier mismatch"
assert entitlements.get("get-task-allow") is False, "profile is a development profile, not App Store distribution"
expiry = profile["ExpirationDate"]
if expiry.tzinfo is None:
    expiry = expiry.replace(tzinfo=datetime.timezone.utc)
assert expiry > datetime.datetime.now(datetime.timezone.utc), "provisioning profile has expired"
print(f"  PASS  App Store distribution profile for {bundle} (expires {expiry:%Y-%m-%d})")
PY

IPA_SHA256="$(shasum -a 256 "$IPA_PATH" | awk '{print $1}')"
IPA_SIZE="$(stat -f%z "$IPA_PATH")"
info "sha256 $IPA_SHA256 ($IPA_SIZE bytes)"

# --------------------------------------------------------------------------
# 9. Optional TestFlight upload
# --------------------------------------------------------------------------
UPLOAD_RESULT="not requested"
if [ "$DO_UPLOAD" = "yes" ]; then
  step "read-only App Store Connect check, then TestFlight upload"
  [ "${ICEWOLF_UPLOAD_CONFIRM:-}" = "1" ] \
    || die "refusing to upload: set ICEWOLF_UPLOAD_CONFIRM=1 to confirm the TestFlight upload of build $BUILD_NUMBER"
  APPLE_KEY_ID="$APPLE_KEY_ID" APPLE_ISSUER_ID="$APPLE_ISSUER_ID" APPLE_P8_PATH="$KEY_PATH" \
    python3 "$REPO_ROOT/scripts/ios/asc-readonly-preflight.py" --build "$BUILD_NUMBER" --bundle-id "$BUNDLE_ID" \
    || die "the App Store Connect preflight stopped the upload (see the HOLD reason above)"

  [ "$(shasum -a 256 "$IPA_PATH" | awk '{print $1}')" = "$IPA_SHA256" ] || die "the IPA changed before upload"
  if ! xcrun altool --upload-app \
        --file "$IPA_PATH" \
        --type ios \
        --apiKey "$APPLE_KEY_ID" \
        --apiIssuer "$APPLE_ISSUER_ID" \
        --p8-file-path "$KEY_PATH" >>"$LOG_FILE" 2>&1; then
    grep -E "ERROR|Error|error" "$LOG_FILE" | tail -n 20 >&2 || true
    die "altool upload failed — check App Store Connect before retrying (full log: $LOG_FILE)"
  fi
  [ "$(shasum -a 256 "$IPA_PATH" | awk '{print $1}')" = "$IPA_SHA256" ] || die "the IPA changed during upload"
  UPLOAD_RESULT="submitted to TestFlight (Apple processing continues asynchronously)"
  info "$UPLOAD_RESULT"
else
  step "TestFlight upload skipped (no --upload)"
  info "re-run with --upload ICEWOLF_UPLOAD_CONFIRM=1 to send this build to TestFlight"
fi

# --------------------------------------------------------------------------
# 10. Provenance manifest
# --------------------------------------------------------------------------
step "write provenance manifest"
WEB_BUILD_SHA256="$(cd "$REPO_ROOT/www" && find . -type f -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | awk '{print $1}')"
python3 - "$ARTIFACT_DIR/manifest.json" <<PY
import json, datetime, os
manifest = {
    "app": "ICE WOLF",
    "bundle_id": "$BUNDLE_ID",
    "team_id": "$TEAM_ID",
    "marketing_version": "$MARKETING_VERSION",
    "build_number": "$BUILD_NUMBER",
    "git_sha": "$GIT_SHA",
    "web_build_sha256": "$WEB_BUILD_SHA256",
    "ipa_sha256": "$IPA_SHA256",
    "ipa_size_bytes": int("$IPA_SIZE"),
    "capacitor_ios": "$(node -e "console.log(require('$REPO_ROOT/node_modules/@capacitor/ios/package.json').version)")",
    "xcode": " ".join(os.popen("xcodebuild -version").read().split()),
    "signed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    "testflight_upload": "$UPLOAD_RESULT",
}
with open("$ARTIFACT_DIR/manifest.json", "w", encoding="utf-8") as handle:
    json.dump(manifest, handle, ensure_ascii=False, indent=2)
    handle.write("\n")
print(json.dumps(manifest, ensure_ascii=False, indent=2))
PY

printf '\n===== RESULT =====\n'
printf 'IPA_PATH=%s\n' "$IPA_PATH"
printf 'IPA_SHA256=%s\n' "$IPA_SHA256"
printf 'BUNDLE_ID=%s\n' "$BUNDLE_ID"
printf 'VERSION=%s (%s)\n' "$MARKETING_VERSION" "$BUILD_NUMBER"
printf 'ARCHIVE=%s\n' "$ARCHIVE_PATH"
printf 'MANIFEST=%s\n' "$ARTIFACT_DIR/manifest.json"
printf 'UPLOAD=%s\n' "$UPLOAD_RESULT"
printf '\nNext: App Store Connect > TestFlight > ICE WOLF > Build %s (processing usually takes 5-30 min).\n' "$BUILD_NUMBER"
