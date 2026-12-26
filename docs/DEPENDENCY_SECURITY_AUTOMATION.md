# Dependency Security Automation

## Scope

This repository uses Dependabot version updates for the backend npm lockfile, Android Gradle dependencies, and GitHub Actions references. The configuration is intentionally conservative: weekly pull requests, a small open-PR limit, and no automatic merge.

## What this provides

- Weekly dependency update proposals for `backend/package-lock.json`.
- Weekly Gradle dependency and wrapper update proposals from the root Gradle build.
- Weekly GitHub Actions reference update proposals.
- Security-related dependency updates can be surfaced through Dependabot when GitHub dependency graph and Dependabot security updates are enabled for the repository.

## Repository settings still required

The repository owner should verify in GitHub Settings → Security:
1. Dependency graph is enabled.
2. Dependabot alerts are enabled.
3. Dependabot security updates are enabled.
4. Private vulnerability reporting is enabled if desired and available for this repository.

These are repository settings and are not changed by this pull request.

## Review policy

- Dependabot pull requests are proposals, not approved releases.
- Review release notes, compatibility, lockfile diffs, and CI before merging.
- Never auto-merge dependency updates.
- Prioritize critical/high security advisories, but test each update against the supported Node.js, PostgreSQL/PostGIS, Android Gradle, Kotlin, and JDK baselines.
- Do not commit credentials, signing keys, or production secrets.

## Limitations

This configuration does not itself run SAST, CodeQL, secret scanning, container scanning, or dynamic application security tests. Those remain separate security work items. A dedicated CodeQL workflow requires repository workflow-file write permission and a separate review of its CI permissions and query scope.
