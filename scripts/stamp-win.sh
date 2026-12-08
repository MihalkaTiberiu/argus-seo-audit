#!/bin/bash
# electron-builder's default rcedit is the 32-bit exe, which Wine cannot run
# without 32-bit libraries. The 64-bit rcedit sets the icon and version info.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXE="$ROOT/release/win-unpacked/Argus.exe"
RCEDIT="${RCEDIT:-$HOME/.cache/electron-builder/winCodeSign/winCodeSign-2.6.0/rcedit-x64.exe}"
if [[ ! -f "$EXE" ]]; then
  echo "Missing $EXE. Run npm run pack:win first." >&2
  exit 1
fi
if [[ ! -f "$RCEDIT" ]]; then
  echo "rcedit-x64.exe not found. Run electron-builder once so it downloads winCodeSign." >&2
  exit 1
fi
WINEDEBUG=-all wine "$RCEDIT" "$EXE" \
  --set-icon "$ROOT/build/icon.ico" \
  --set-version-string FileDescription "Argus SEO and AI-search audit" \
  --set-version-string ProductName Argus \
  --set-version-string CompanyName Argus \
  --set-file-version 1.0.0 \
  --set-product-version 1.0.0.0 \
  --set-version-string InternalName Argus \
  --set-version-string OriginalFilename Argus.exe
echo "Stamped $EXE"
