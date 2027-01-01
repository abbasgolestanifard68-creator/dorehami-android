#!/usr/bin/env bash
set -euo pipefail

config="ios/Dorehami/Config.swift"
project="ios/project.yml"
source_dir="ios/Dorehami"

grep -Fq 'static let apiBase = ""' "$config" || {
  echo "Unsafe rollout: iOS API base must remain empty until owner-approved HTTPS Staging." >&2
  exit 1
}
grep -Fq 'static let useFakeChat = true' "$config" || {
  echo "Unsafe rollout: fake chat must remain enabled until Staging E2E passes." >&2
  exit 1
}
grep -Fq 'NSLocationWhenInUseUsageDescription:' "$project" || {
  echo "Missing foreground-only location permission description." >&2
  exit 1
}
if grep -REn 'NSLocationAlways|UIBackgroundModes|allowsBackgroundLocationUpdates|requestAlwaysAuthorization' "$source_dir" "$project"; then
  echo "Unsafe rollout: background/Always location access is not approved." >&2
  exit 1
fi

echo "iOS rollout safety checks passed: empty API base, fake chat, foreground-only location."
