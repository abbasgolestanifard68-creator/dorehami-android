# Repository Secret Scanning

## Scope

Gitleaks scans the checked-out repository and full Git history for high-entropy credentials, API tokens, passwords, private keys, and other supported secret patterns.

## Triggers and controls

- Pull requests to `main`, pushes to `main`, weekly schedule, and manual dispatch.
- Full history is fetched with `fetch-depth: 0`; scanning only the latest commit would miss historical exposures.
- PR comments are disabled to avoid automatically echoing sensitive context into conversations.
- Gitleaks summary and its redacted report artifact are enabled.
- The workflow uses read-only repository contents permission.

## Licensing

This repository is owned by a personal GitHub account. The official Gitleaks Action states that a license key is not required for personal-account repositories; organization-owned repositories require a free license key.

## Response to a finding

- Treat any confirmed credential as compromised. Rotate/revoke it at the issuing provider before considering source cleanup.
- Remove the secret from current files and prevent recurrence, but do not assume deleting a line removes it from Git history.
- Review whether history rewriting is warranted only after assessing collaborators and downstream clones; rewriting history is disruptive and must be approved separately.
- Never paste unredacted scanner output or credentials into PR comments, chat, logs, or issue descriptions.

## Limitations

Gitleaks is pattern-based secret detection. It is not a dependency scanner, SAST engine, DAST, or a guarantee that every credential format will be detected. Findings require manual validation.
