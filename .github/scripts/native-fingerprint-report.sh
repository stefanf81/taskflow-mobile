#!/usr/bin/env bash
# Decides, per platform, whether a pull request changes the inputs of the native
# builds (docs/agents/ci.md), and writes the comparison to the job summary.
#
# Expo's native fingerprint is the hash the Detox jobs already key their app
# caches on: the config, config plugins, native dependencies and autolinking,
# not the JavaScript. Comparing the base's hash with the head's therefore answers
# "does this pull request change the native build" directly.
#
# Writes `android=` and `ios=` to $GITHUB_OUTPUT: `changed`, `unchanged`, or
# `unknown` when a fingerprint is missing (the gate builds unless `unchanged`).
#
# Usage: native-fingerprint-report.sh <base-dir> <head-dir>
# Each directory holds <platform>.json from `fingerprint fingerprint:generate`.
set -uo pipefail

base_dir="${1:?usage: native-fingerprint-report.sh <base-dir> <head-dir>}"
head_dir="${2:?usage: native-fingerprint-report.sh <base-dir> <head-dir>}"
out="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
outputs="${GITHUB_OUTPUT:-/dev/null}"
diff_cli="${FINGERPRINT_CLI:-node_modules/.bin/fingerprint}"

hash_of() {
  [[ -s "$1" ]] || return 1
  node -e 'const f=require("fs");process.stdout.write(JSON.parse(f.readFileSync(process.argv[1],"utf8")).hash)' "$1"
}

changed=false
unknown=false
rows=""
details=""

for platform in android ios; do
  base_file="${base_dir}/${platform}.json"
  head_file="${head_dir}/${platform}.json"
  base_hash="$(hash_of "$base_file")" || base_hash=""
  head_hash="$(hash_of "$head_file")" || head_hash=""

  if [[ -z "$base_hash" || -z "$head_hash" ]]; then
    unknown=true
    echo "${platform}=unknown" >> "$outputs"
    rows+="| ${platform} | ${base_hash:0:12}${base_hash:+…} | ${head_hash:0:12}${head_hash:+…} | not computed, builds |"$'\n'
    continue
  fi

  if [[ "$base_hash" == "$head_hash" ]]; then
    echo "${platform}=unchanged" >> "$outputs"
    rows+="| ${platform} | \`${base_hash:0:12}\` | \`${head_hash:0:12}\` | unchanged |"$'\n'
    continue
  fi

  changed=true
  echo "${platform}=changed" >> "$outputs"
  rows+="| ${platform} | \`${base_hash:0:12}\` | \`${head_hash:0:12}\` | **changed** |"$'\n'

  # Which sources moved; the file paths are relative to the repository root.
  sources="$("$diff_cli" fingerprint:diff "$base_file" "$head_file" 2>/dev/null \
    | node -e '
        let raw = "";
        process.stdin.on("data", (chunk) => { raw += chunk; });
        process.stdin.on("end", () => {
          let entries = [];
          try { entries = JSON.parse(raw); } catch { return; }
          const label = (entry) => {
            const source = entry.afterSource ?? entry.beforeSource ?? entry.source ?? {};
            return source.filePath ?? source.id ?? source.packageName ?? source.type ?? "?";
          };
          for (const entry of entries.slice(0, 10)) {
            console.log(`${entry.op ?? "changed"} ${label(entry)}`);
          }
          if (entries.length > 10) console.log(`… and ${entries.length - 10} more`);
        });
      ')"
  if [[ -n "$sources" ]]; then
    details+="<details><summary>${platform}: changed fingerprint sources</summary>"$'\n\n```\n'
    details+="${sources}"$'\n```\n\n</details>\n\n'
  fi
done

if [[ "$changed" == true ]]; then
  verdict="the native build inputs **changed**"
elif [[ "$unknown" == true ]]; then
  verdict="**not determined** (a fingerprint is missing)"
else
  verdict="the native build inputs are **unchanged**"
fi

{
  echo "### Native fingerprint: base vs head"
  echo
  echo "| Platform | Base | Head | |"
  echo "| :--- | :--- | :--- | :--- |"
  printf '%s' "$rows"
  echo
  echo "Expo's fingerprint says ${verdict}."
  echo
  printf '%s' "$details"
  echo "A platform whose fingerprint is unchanged skips its native build unless the native jobs'"
  echo "CI files changed (docs/agents/ci.md)."
} >> "$out"
