# Android Gradle Dependency Locking

## Scope

Enable dependency locking for the Android app's primary runtime and unit-test configurations:
- `debugRuntimeClasspath`
- `releaseRuntimeClasspath`
- `debugUnitTestRuntimeClasspath`
- `releaseUnitTestRuntimeClasspath`

The project activates locking on these configurations through Gradle's `ResolutionStrategy.activateDependencyLocking()` API. This captures the app's resolved compile/runtime dependency graph and unit-test dependencies without locking every internal Android Gradle Plugin configuration.

## Committed lockfile

The generated `app/gradle.lockfile` was produced by Android CI using Gradle 8.10.2 and the four configurations above. It records the resolved AndroidX, Compose, Kotlin, coroutines, OkHttp, and unit-test dependency graph. CI regenerates the same four configurations and runs `git diff --exit-code -- app/gradle.lockfile` to detect unexpected resolution changes.

## Vulnerability scanning

Android CI calls the official OSV-Scanner reusable workflow against `app/gradle.lockfile`, uploads SARIF to GitHub Code Scanning, and fails when OSV reports a vulnerability. Findings must be triaged and remediated through a reviewed dependency-update PR.

## Security scope and limitations

- The lockfile covers the listed Android app runtime and unit-test dependency configurations.
- Android instrumentation-test configurations are not included until those tests are introduced.
- Plugin versions declared in the root build script remain explicitly pinned, but their plugin-resolution/buildscript transitive dependency graph is not fully covered by this app lockfile.
- Locking does not replace dependency updates, compatibility tests, CodeQL, secret scanning, or runtime testing.

## Safety

This change affects build reproducibility only. It does not change application runtime behavior or release signing, and it does not intentionally update dependency versions. Review the generated lockfile diff before merging.
