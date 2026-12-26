# CodeQL Static Analysis

## Purpose

This workflow adds scheduled and change-triggered static application security testing (SAST) for the repository's backend TypeScript and Android Kotlin source code.

## Coverage

- GitHub CodeQL language packs: Java/Kotlin and JavaScript/TypeScript.
- Triggers: pull requests and pushes to `main` when relevant application/build files change, a weekly scheduled scan, and manual dispatch.
- Results are uploaded to GitHub code scanning when repository plan and security configuration permit it.
- The workflow uses read-only repository contents permission plus the narrowly scoped `security-events: write` permission needed to publish analysis results.

## Important limits

- This is static analysis, not a penetration test, DAST, dependency audit, secret scan, or production runtime assessment.
- Kotlin/Java analysis uses CodeQL's `none` build mode; verify extraction quality from the first successful run.
- Findings must be triaged; a CodeQL alert is not automatically proof of an exploitable vulnerability.
- GitHub code scanning availability and alert visibility depend on repository eligibility and settings.
- The workflow does not change application behavior, dependencies, secrets, branch protection, or deployment configuration.

## Review policy

Keep this workflow under review like other CI code. Do not auto-merge changes based only on a green scan; inspect alerts and the workflow run summary.
