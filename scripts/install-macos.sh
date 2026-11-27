#!/bin/bash
set -euo pipefail

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  printf 'Usage: %s [applications-directory]\nDefault: /Applications\n' "$0"
  exit 0
fi

if [[ $# -gt 1 || "$(uname -s)" != "Darwin" ]]; then
  printf 'Run on macOS with at most one applications-directory argument.\n' >&2
  exit 1
fi

if ! command -v nsh >/dev/null 2>&1; then
  printf 'Install the nsh CLI first: https://nsh.dev/docs/installation/\n' >&2
  exit 1
fi

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
install_dir="${1:-/Applications}"
mkdir -p -- "$install_dir"
install_dir="$(cd -- "$install_dir" && pwd)"
if [[ ! -w "$install_dir" ]]; then
  printf 'Installation directory is not writable: %s\n' "$install_dir" >&2
  exit 1
fi

cd -- "$project_dir"
app_name="$(/usr/bin/plutil -extract name raw -o - nsh.json)"
case "$app_name" in
  ""|.|..|*/*) printf 'Invalid app name in nsh.json.\n' >&2; exit 1 ;;
esac
build_dir="$project_dir/.nsh/out/macos"
destination="$install_dir/$app_name.app"

printf 'Building %s…\n' "$app_name"
# Packaging includes a release build and local ad hoc signing.
nsh package . --target macos --out "$build_dir"
built_app="$build_dir/$app_name.app"
[[ -d "$built_app" ]] || { printf 'App bundle not found: %s\n' "$built_app" >&2; exit 1; }
/usr/bin/codesign --verify --deep --strict "$built_app"

staging_dir="$(mktemp -d "$install_dir/.bit-trade-install.XXXXXX")"
cleanup() {
  local status=$?
  if [[ -e "$staging_dir/previous.app" && ! -e "$destination" ]]; then
    if ! /bin/mv -- "$staging_dir/previous.app" "$destination"; then
      printf 'Restore the previous app from: %s/previous.app\n' "$staging_dir" >&2
      return 1
    fi
  fi
  /bin/rm -rf -- "$staging_dir"
  return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf 'Installing to %s…\n' "$destination"
/usr/bin/ditto "$built_app" "$staging_dir/new.app"
if [[ -e "$destination" || -L "$destination" ]]; then
  /bin/mv -- "$destination" "$staging_dir/previous.app"
fi
/bin/mv -- "$staging_dir/new.app" "$destination"
printf 'Installed: %s\n' "$destination"
