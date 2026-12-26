# Backend Dependency Audit

## Scope

This workflow runs the npm advisory audit against the exact dependency tree recorded in `backend/package-lock.json`. It covers production and development dependencies in the backend lockfile.

## Triggers and threshold

- Pull requests and pushes to `main` when the backend manifest, lockfile, or this workflow changes.
- Weekly scheduled execution and manual dispatch.
- The job fails when npm reports vulnerabilities at high or critical severity.

## Safety and limitations

- The workflow does not update package versions or rewrite the lockfile.
- Installation uses `--ignore-scripts`; no package lifecycle scripts are executed.
- npm audit requires access to the npm advisory registry. Registry outages can fail the job and should be distinguished from actual vulnerability findings.
- This is dependency advisory checking, not SAST, secret scanning, malware analysis, DAST, or a penetration test.
- Android Gradle dependencies are not covered by this workflow; Dependabot configuration and a separate Gradle audit strategy remain necessary.
- Findings must be triaged and remediated through reviewed dependency-update pull requests. No auto-merge is configured.
