# Repository Secret Scanning

## Scope

Two Gitleaks scans are configured:
- The official Gitleaks Action scans the pull-request commit range and reports newly introduced exposures.
- A pinned Gitleaks CLI container scans all commits reachable from all fetched refs using Gitleaks' default full-history Git mode (`git log --full-history --all`). This catches secrets that may have been committed and later removed.

## Triggers and controls

- Pull requests to `main`, pushes to `main`, weekly schedule, and manual dispatch.
- Both jobs fetch full Git history with `fetch-depth: 0`.
- Full-history scan pins the official Gitleaks v8.30.1 container by the verified linux/amd64 image digest.
- Full-history scan uses `--redact=100` and uploads a SARIF artifact; do not expose unredacted scanner output.
- PR comments are disabled on the official action.
- The workflow uses read-only repository contents permission.

## Narrow false-positive exception

The first full-history run identified one historical match in `auth-service/.env.example` at commit `3ad285c6d93f2bbd0303b3bb1a5eac03a84155a0`. Manual inspection confirmed it is an empty secret placeholder followed by a numeric OTP setting; the database URL in that example also uses a non-secret development placeholder. The file is absent from current `main`. A single fingerprint is allowlisted in `.gitleaksignore`; no rule-wide suppression was added. If the fingerprint does not match the scanner's generated fingerprint, the finding will remain visible and must be reviewed again.

## Licensing

This repository is owned by a personal GitHub account. The official Gitleaks Action states that a license key is not required for personal-account repositories; organization-owned repositories require a free license key.

## Response to a finding

- Treat any confirmed credential as compromised. Rotate/revoke it at the issuing provider before considering source cleanup.
- Remove the secret from current files and prevent recurrence, but do not assume deleting a line removes it from Git history.
- Review whether history rewriting is warranted only after assessing collaborators and downstream clones; rewriting history is disruptive and must be approved separately.
- Never paste unredacted scanner output or credentials into PR comments, chat, logs, or issue descriptions.

## Validation status

The initial PR Action run scanned two commits in the PR range and reported no leaks in that range. The first full-history run scanned 2,093 commits and found one historical false positive, which is narrowly allowlisted. The next full-history run must pass before the repository history can be described as clean.

## Limitations

Gitleaks is pattern-based secret detection. It is not a dependency scanner, SAST engine, DAST, or a guarantee that every credential format will be detected. Findings require manual validation.
