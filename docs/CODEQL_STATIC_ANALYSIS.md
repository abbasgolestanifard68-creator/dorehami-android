# CodeQL Static Analysis

## Purpose

This workflow adds scheduled and change-triggered CodeQL SAST for backend TypeScript and Android Kotlin source code.

## Coverage

- Android Kotlin is analyzed in a dedicated job using JDK 17, Android SDK, Gradle 8.10.2, and a manual `:app:assembleDebug` build before CodeQL analysis.
- Backend TypeScript is analyzed in a separate job using CodeQL's no-build mode.
- Triggers: pull requests and pushes to `main` when relevant application/build files change, weekly scheduled scan, and manual dispatch.
- Results are uploaded to GitHub code scanning when repository eligibility and settings permit it.

## Initial run and correction

The first run (`52001744571`) failed during Java/Kotlin database finalization with CodeQL reporting that it could not process Java/Kotlin source. The repository tree contains Kotlin sources under `app/src/main/kotlin`; the original `build-mode: none` did not capture them. This workflow now separates the languages and explicitly builds the Android app in manual mode before Kotlin analysis. The corrected run must succeed before Kotlin SAST is considered operational.

## Permissions

- `contents: read` for source checkout.
- `security-events: write` for publishing SARIF findings.
- `packages: read` for CodeQL action operation.

## Limits

- CodeQL is static analysis, not a penetration test, DAST, dependency audit, secret scan, or production runtime assessment.
- Findings must be triaged; a CodeQL alert is not automatically proof of an exploitable vulnerability.
- The workflow does not change application behavior, dependencies, secrets, branch protection, or deployment configuration.
