#!/usr/bin/env bash
# Android SDK packages the native builds need on top of the runner image's:
# the compile SDK, build tools, the NDK version React Native pins, and the
# CMake that the libraries' native builds (react-native-screens, …) request
# (AGP otherwise installs it mid-build on every run).
#
# Usage: install-android-sdk.sh [package …]
#        install-android-sdk.sh --cache-paths
# Without arguments, installs the build packages above. With arguments, installs
# only those (android-e2e fetches the emulator and its system image this way).
# sdkmanager is not safe to run twice at once on the same SDK root, so callers
# run one install at a time.
#
# When every requested package is already in the SDK (restored from the Actions
# cache, or shipped by the image), sdkmanager is not started at all: its licence
# check and package-list download alone took ~13 s.
#
# --cache-paths prints the directories of the build packages the image does not
# ship (the NDK and CMake, ~20 s of the install), one per line, for the
# `android` job's actions/cache step. The versions stay in this one list.
set -euo pipefail

build_packages=(
  'platforms;android-37.0'
  'build-tools;37.0.0'
  'ndk;27.1.12297006'
  'cmake;3.22.1'
)

# sdkmanager installs package `a;b;c` into $ANDROID_HOME/a/b/c, with its package.xml.
package_dir() { printf '%s/%s\n' "${ANDROID_HOME}" "${1//;//}"; }

if [[ "${1:-}" == --cache-paths ]]; then
  for package in "${build_packages[@]}"; do
    case "${package}" in
      ndk\;* | cmake\;*) package_dir "${package}" ;;
    esac
  done
  exit 0
fi

packages=("$@")
if (( ${#packages[@]} == 0 )); then
  packages=("${build_packages[@]}")
fi

# A package without a version in its path (`emulator`) is always handed to
# sdkmanager, which updates it to the latest revision: the emulator step expects
# the latest emulator and would otherwise download it in the foreground.
missing=()
for package in "${packages[@]}"; do
  if [[ "${package}" != *\;* || ! -f "$(package_dir "${package}")/package.xml" ]]; then
    missing+=("${package}")
  fi
done
if (( ${#missing[@]} == 0 )); then
  echo "Android SDK packages already installed: ${packages[*]}"
  exit 0
fi

SDKMANAGER="${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "${SDKMANAGER}" ]]; then
  SDKMANAGER="$(command -v sdkmanager)"
fi

set +o pipefail
yes | "${SDKMANAGER}" --licenses >/dev/null
set -o pipefail
"${SDKMANAGER}" --install "${missing[@]}"
