# CI and GitHub Actions supply chain

The workflows of this repository, the action-pinning rules and the cache rules. Carried over from
upstream `docs/agents/ci.md` (stefanf81/taskflow-enterprise) for the jobs that moved here; `§n`
references are upstream `docs/BENCHMARKS.md`.

## Workflows

| Workflow | When | What |
| --- | --- | --- |
| `react-native-ci.yml` | push to `main`, every PR, nightly, dispatch | `Mobile JavaScript` (tsc, Jest + coverage, component map, dependency tree, script tests); Android lint + debug build and iOS simulator build behind the `android-gate`/`ios-gate` aggregators (required contexts "Android build and test", "iOS simulator build"); native fingerprint diff (PRs; decides which native builds run); nightly and dispatched Detox E2E on both platforms, asserted by the non-required "Mobile E2E" context (`e2e-gate`) |
| `upstream-sync.yml` | push, every PR (`Upstream contract`); weekly + dispatch (`Upstream drift`) | `npm run upstream:check`: vendored copies byte-identical to upstream at the pinned commit, mapped web paths exist upstream, no symlink, submodule or force-added file in a vendored path, the E2E image's digest carries the recorded revision label and serves the pinned `api/openapi.json`. The weekly job runs `upstream:status --fail-on-drift` and writes the drift to the job summary |
| `workflow-lint.yml` | every PR (unfiltered; lints only when `.github/`, `scripts/`, `upstream.json` or the manifests changed), pushes to `main` that change them, weekly | actionlint, zizmor, Renovate config validation (on pull requests only when the config or its image pin changed), every `node:test` suite of `scripts/` and `.github/scripts/` |
| `expo-maintenance.yml` | weekly | `align` (no secrets): `expo install --fix/--check`, `expo-doctor`, tests, and a patch of `package.json`, `package-lock.json` and `app.json`; `publish` (holds `RENOVATE_TOKEN`, installs and runs nothing from the project): checks the patch edits only those files, applies it and opens or updates the PR on `maintenance/expo-sdk` |
| `security.yml` | nightly | CodeQL (JS/TS, actions; `shared/` excluded: upstream scans it), Trivy on `package-lock.json` (devDependencies included, report-only) |
| `dependency-health-audit.yml` | after Renovate on Mondays | knip (unused dependencies), `npm audit` (known vulnerabilities, dependencies and devDependencies; packages patched in `vendor/` are reported as patched) and the Renovate abandonment report into one tracking issue. The report is read only from a "Dependency Dashboard" issue opened by `RENOVATE_ACCOUNT` (repository variable, default the repository owner, whose token Renovate runs with), so a look-alike issue cannot hide abandoned packages |
| `gitleaks.yml`, `renovate.yml`, `cleanup-pr-caches.yml`, `delete-old-caches.yml` | as upstream | secret scan, Renovate, cache hygiene |

Required checks in this repository's branch ruleset (*Protect main and require CI*): `Mobile JavaScript`,
`Android build and test`, `iOS simulator build`, `Upstream contract`. They run unfiltered on every
pull request and decide internally whether to do work, so they never stay "Expected". `Workflow Lint`
works the same way so that its zizmor and actionlint audits can be required too (the ruleset change
is made in the repository settings). `Mobile E2E` is deliberately not required (see below).

## Rules

- **GitHub Actions supply chain**: every action, GitHub-owned `actions/*` and `github/*` included,
  is pinned to a full commit SHA with a `# vX.Y.Z` version comment (in March 2026, 76 of 77
  `aquasecurity/trivy-action` tags were force-pushed to malicious commits). zizmor's
  `unpinned-uses` audit in `workflow-lint.yml` fails on a tag ref, and
  `.github/scripts/workflow-policy.test.cjs` checks it offline. Renovate's `pinDigests` rule pins a
  new action and keeps each digest current from the version comment. A justified single-line
  zizmor exception is an inline `# zizmor: ignore[<audit>]` comment (on the `run:` line for a
  finding inside a `run: |` block). Tool images are pinned as `tag@sha256:<index digest>` below a
  `# <name>-image: tracked by the dedicated regex manager` marker (`ACTIONLINT_IMAGE`,
  `ZIZMOR_IMAGE`, `RENOVATEBOT_VERSION`, the last one in both `workflow-lint.yml` and
  `renovate.yml`); `TRIVY_VERSION` carries a `# renovate:` comment instead, and the Trivy tarball is
  verified against the SHA-256 pinned in `.github/actions/install-trivy/action.yml`. Non-automerged
  groups: the Renovate image, a digest-only change of a pinned action (its tag was moved), and the
  actions that verify the E2E backend image, move it between jobs or run Renovate.
- **Secrets never share a job with unreviewed code**: a step reaches every later step of its job
  (`$GITHUB_ENV`, `$GITHUB_PATH`, git hooks and config), so a job that installs or runs packages
  nobody has reviewed yet (`expo install --fix`) holds no secret. It hands its result to a separate
  job as an artifact, which that job checks before using it with the token (`expo-maintenance.yml`).
- **Job conditions**: a job that must still run when one of its `needs` was skipped starts its
  `if:` with `!cancelled()`, never `always()` (GitHub keeps an `always()` job running after the run
  was cancelled, §61). The policy test fails on any job-level `always()`. Step-level `always()` is
  kept for teardown.
- **The E2E backend is upstream's, never built here**: `e2e-backend` reads `backendImage` from
  `upstream.json`, verifies the image with `cosign verify` against upstream's
  `pushdockerimage.yml@refs/heads/main` identity, checks that its
  `org.opencontainers.image.revision` label is the pinned `revision`, and copies `/app`
  (`application.jar` + `lib/`, without the JVM-specific AOT cache) into an artifact. The Android and
  iOS jobs run it with JDK 25 through `start-backend`/`wait-backend` (default profile: in-memory H2
  with demo data, `admin`/`admin-password`). The job has `packages: read`: if the upstream package
  becomes private, grant this repository read access in the package settings. The policy test
  checks the order (verify before use) and that no job builds a backend.
- **Caches**: every `setup-node` sets `package-manager-cache: false` and none uses `cache: npm`
  (policy test). `~/.npm` is cached per lockfile by the `react-native-ci.yml` jobs; pull requests
  fall back to the newest `main` snapshot and never save. The `android` job caches the NDK and
  CMake (the SDK packages the image lacks, listed in `.github/scripts/install-android-sdk.sh`,
  which skips `sdkmanager` when they are present), saved from `main` only. `android-e2e` keeps its own Gradle entry
  (written on `main`) with the build cache on: restoring the `android` job's entry (Debug)
  gave its Release build no task hits. Both Android builds use JDK 21 (`JAVA_VERSION`). The Detox APKs/app are cached per Expo native
  fingerprint and a hit is repacked with the commit's JavaScript (`repack-*-e2e.sh`), which is
  verified byte for byte against a native build before it is cached. `delete-old-caches.yml` drops
  caches idle for 3 days.
- **`react-native-ci.yml` manual runs and gating**: `workflow_dispatch` takes `target`
  (`all`/`native`/`e2e`) and `native_scope` (`fast`/`full`). Native builds run on the nightly, on
  dispatch, and on same-repo pull requests that touch app inputs (everything but `*.md`, `docs/`,
  `.claude/`, `.opencode/`) and either change that platform's Expo native fingerprint (the
  `native-fingerprint` job compares base and head: app config, config plugins, native
  dependencies, autolinking) or change the native jobs' own CI files (the `native-ci` filter of
  `changes`: this workflow and the scripts and actions the native jobs run; the policy test fails
  when a native job uses one the filter does not list). A fingerprint that could not be computed
  builds, and a failed fingerprint job turns both gates red. This replaced a branch rule that
  built every `renovate/*` and `maintenance/expo-sdk` pull request, JavaScript-only ones
  included, and no other: in December 2026 it skipped two pull requests that changed the
  fingerprint (an `overrides` change and a config-plugin change) and built four Renovate
  updates that did not. Both E2E jobs end with `.github/scripts/mobile-e2e-summary.sh`
  (Spring's startup time, slowest backend requests, connection leaks, iOS runner load) and stop the
  backend; a bounded authentication preflight (`mobile-e2e-backend.cjs preflight`) runs before
  Detox. The E2E results have their own context, "Mobile E2E" (`e2e-gate`; `require-job-results`:
  `skipped` passes, `failure` and `cancelled` fail). Do not make it a required check, and do not add
  the Detox jobs to the android/ios gates: contexts attach to the commit, so a manual E2E run on a
  pull request's branch would then block that PR. A red nightly run shows as a red "Mobile E2E". `changes` runs
  paths-filter on pull requests only; every other event forces the jobs by event name. There are
  no native Android unit tests (`android/` is generated by prebuild), so the Android job runs lint
  and the debug build only.
- **iOS `pod install` goes through `.github/scripts/pod-install.sh`**: React Native checks for its
  prebuilt ReactNativeDependencies, ReactNativeCore and Hermes artifacts with one unretried `curl`
  to repo.reactnative.dev, and a failed request silently switches the build to compiling them from
  source, which fails on the runner. The script runs `pod install` again after such a fallback and
  fails with the reason if it happens twice (`POD_INSTALL_ALLOW_SOURCE_BUILD=1` accepts it).
- **Security scans are report-only**: Trivy on the lockfile uploads SARIF with `exit-code: 0`;
  dependency fixes are driven by Renovate's vulnerability alerts, `npm audit` and the vendored
  patches (`vendor/README.md`), not by failing the nightly.
