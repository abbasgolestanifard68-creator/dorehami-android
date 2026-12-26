# OSV Full Dependency Scan

## Purpose

Use Google's OSV-Scanner reusable GitHub workflow to scan supported dependency lockfiles against the Open Source Vulnerabilities database. OSV includes advisories from upstream sources such as the GitHub Advisory Database, which provides a useful independent cross-check when npm's advisory endpoint lags.

## Coverage and triggers

- Recursive repository scan for supported lockfiles, including the backend npm lockfile and any supported Gradle lockfiles present.
- Pull requests and pushes to `main` when application/dependency files change.
- Weekly scheduled full scan and manual dispatch.
- Vulnerability results are uploaded to GitHub code scanning (subject to repository feature availability).
- The workflow fails when OSV-Scanner finds a vulnerability.

## Permissions

The reusable workflow receives only `actions: read`, `contents: read`, and `security-events: write` for SARIF upload.

## Interpretation and limitations

- A failing scan may identify pre-existing vulnerabilities in the current baseline, not only vulnerabilities introduced by the PR. Findings must be triaged and remediated before treating the baseline as clean.
- Scanner coverage is limited to package ecosystems and lockfile formats supported by OSV-Scanner. A Gradle build without a dependency lockfile may not expose the fully resolved dependency graph to this scan.
- OSV-Scanner is dependency vulnerability analysis, not SAST, secret scanning, malware analysis, DAST, or penetration testing.
- No dependency versions are changed by this workflow; remediation must occur in a separate reviewed PR.
