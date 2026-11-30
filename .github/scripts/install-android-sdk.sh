#!/usr/bin/env bash
# Android SDK packages the native builds need on top of the runner image's:
# the compile SDK, build tools, the NDK version React Native pins, and the
# CMake that the libraries' native builds (react-native-screens, …) request
# (AGP otherwise installs it mid-build on every run).
#
# Usage: install-android-sdk.sh [package …]
# Without arguments, installs the build packages above. With arguments, installs
# only those (android-e2e fetches the emulator and its system image this way).
# sdkmanager is not safe to run twice at once on the same SDK root, so callers
# run one install at a time.
set -euo pipefail
SDKMANAGER="${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "${SDKMANAGER}" ]]; then
  SDKMANAGER="$(command -v sdkmanager)"
fi

packages=("$@")
if (( ${#packages[@]} == 0 )); then
  packages=(
    'platforms;android-37.0'
    'build-tools;37.0.0'
    'ndk;27.1.12297006'
    'cmake;3.22.1'
  )
fi

set +o pipefail
yes | "${SDKMANAGER}" --licenses >/dev/null
set -o pipefail
"${SDKMANAGER}" --install "${packages[@]}"
