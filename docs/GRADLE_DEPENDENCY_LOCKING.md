# Android Gradle Dependency Locking

## Scope

Enable dependency locking for the Android app's primary runtime and unit-test configurations:
- `debugRuntimeClasspath`
- `releaseRuntimeClasspath`
- `debugUnitTestRuntimeClasspath`
- `releaseUnitTestRuntimeClasspath`

The project activates locking on these configurations through Gradle's `ResolutionStrategy.activateDependencyLocking()` API. This captures the app's resolved compile/runtime dependency graph and unit-test dependencies without locking every internal Android Gradle Plugin configuration.

## Initial lockfile generation

Android CI runs `gradle :app:dependencies --configuration <configuration> --write-locks` for each listed configuration and uploads `app/gradle.lockfile` as a short-lived artifact. The generated artifact must be reviewed and committed. After committing it, CI should verify that regenerating the lockfile produces no diff.

## Security scope and limitations

- The lockfile covers the listed Android app runtime and unit-test dependency configurations.
- Android instrumentation-test configurations are not included until those tests are introduced.
- Plugin versions declared in the root build script remain explicitly pinned, but their plugin-resolution/buildscript transitive dependency graph is not fully covered by this app lockfile.
- OSV scanning should target `app/gradle.lockfile` after the generated file is committed.
- Locking does not replace dependency updates, compatibility tests, CodeQL, secret scanning, or runtime testing.

## Safety

This change affects build reproducibility only. It does not change application runtime behavior or release signing, and it does not intentionally update dependency versions. Review the generated lockfile diff before merging.
