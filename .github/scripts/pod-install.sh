#!/usr/bin/env bash
# `pod install --no-repo-update` for the iOS jobs, run from ios/, retried once
# when React Native falls back to building from source.
#
# React Native decides whether to use its prebuilt ReactNativeDependencies,
# ReactNativeCore and Hermes artifacts by sending one `curl -I` to
# repo.reactnative.dev per artifact, with no retry (scripts/cocoapods/utils.rb,
# `artifact_exists?`). When that request fails, `pod install` still succeeds but
# switches all three to building from source, and Xcode then compiles Hermes
# itself, which fails on the runner ("conflicting deployment targets"; PR #8,
# run 46484700598). The same run passed on a re-run.
#
# A fallback shows in the log as "[ReactNativeDependencies] Building from source:
# true", "[ReactNativeCore] Building from source: true" or "[Hermes] Using the
# latest commit from …". After a fallback this waits and runs `pod install`
# again (a new process probes again); if the second run falls back too, it fails
# here with that reason instead of in a long source build.
#
# Set POD_INSTALL_ALLOW_SOURCE_BUILD=1 to accept a source build on purpose.
# POD_INSTALL_RETRY_DELAY (seconds, default 30) is for the tests.
set -euo pipefail

delay="${POD_INSTALL_RETRY_DELAY:-30}"
log="$(mktemp)"
trap 'rm -f "${log}"' EXIT

source_build_lines() {
  # Pod::UI colours the tags; match on the plain text.
  sed $'s/\x1b\\[[0-9;]*m//g' "${log}" \
    | grep -E '\[(ReactNativeDependencies|ReactNativeCore)\] Building from source: true|\[Hermes\] Using the latest commit from' \
    || true
}

for attempt in 1 2; do
  pod install --no-repo-update 2>&1 | tee "${log}"

  fallback="$(source_build_lines)"
  if [[ -z "${fallback}" || "${POD_INSTALL_ALLOW_SOURCE_BUILD:-}" == 1 ]]; then
    exit 0
  fi

  if (( attempt == 1 )); then
    echo "::warning::pod install fell back to building React Native from source (its prebuilt-artifact check against repo.reactnative.dev failed); retrying in ${delay} s."
    printf '%s\n' "${fallback}"
    sleep "${delay}"
  fi
done

echo "::error::pod install fell back to building React Native from source twice: the prebuilt artifacts on repo.reactnative.dev could not be reached, or do not exist for this React Native version. Set POD_INSTALL_ALLOW_SOURCE_BUILD=1 to build from source on purpose."
printf '%s\n' "${fallback}"
exit 1
