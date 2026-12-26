# Android Gradle Dependency Locking

## Scope

Enable Gradle dependency locking for all configurations in the Android app project. This records the resolved Android application dependencies in `app/gradle.lockfile` so future builds can reproduce the same dependency graph and OSV-Scanner can inspect it.

## Initial lockfile generation

The Android CI workflow runs `gradle :app:dependencies --write-locks --no-daemon` and uploads the generated `app/gradle.lockfile` as a short-lived artifact. The first artifact must be reviewed and committed to the repository. After it is committed, CI should verify that regenerating the lockfile produces no diff.

## Security scope and limitations

- The lockfile covers the Android app project's resolved dependency configurations.
- Plugin versions declared in the root build script remain explicitly pinned, but their plugin-resolution/buildscript transitive dependency graph is not fully covered by this app lockfile.
- OSV scanning should target `app/gradle.lockfile` after the generated file is committed.
- Locking does not replace dependency updates, compatibility tests, CodeQL, secret scanning, or runtime testing.

## Safety

This change affects build reproducibility only. It does not change application runtime behavior or release signing, and it does not update dependency versions intentionally. Review the generated lockfile diff before merging.
