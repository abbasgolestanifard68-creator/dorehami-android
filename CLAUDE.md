# Dorehami — project guide for the agent team

This file is read first by every agent. The owner speaks Persian: **reply to the owner in Persian**; keep code, identifiers, commit messages and PR titles in English unless they are user-facing text.

## Product

Dorehami (دورهمی) is the owner's Android/iOS social and meetup app. The approved scope includes private chats, groups, channels, stories, consent-based nearby map, voice/video calls, subscriptions, acquisition/referral wallet, support and owner/finance controls. Do not reduce the product to a plain messenger or replace previously approved features. Preserve existing decisions; propose scope changes separately and obtain owner approval before applying them.

## Stack and layout (this repo: `dorehami-android`)

- Android: Kotlin, Jetpack Compose, Material3. minSdk 26, targetSdk 35. Package `ir.dorehami.app` (debug build: `ir.dorehami.app.debug`).
- Backend: NestJS + TypeScript under `backend/`, PostgreSQL migrations under `backend/database/migrations/`, Redis-backed rate limiting is supported by configuration.
- Android app sources: `app/src/main/kotlin/ir/dorehami/app/`; chat models/repositories under `chat/`, session and token protection under `data/`, network client under `net/Api.kt`, feature flags in `Config.kt`.
- Android API root is `https://api.dorehami405.ir`; `Api.kt` appends `/v1` and endpoint paths. This is a configured address, **not evidence that a Staging or Production service is provisioned or reachable**.
- The backend code and API foundations exist in the repository. No operational, owner-approved Staging or Production environment is currently confirmed. API contracts and client integration still require isolated HTTPS Staging and E2E verification.
- iOS: SwiftUI foundation exists on separate development branches; do not claim it is built or device-tested without current CI/device evidence.
- Map provider integration and credentials must remain unprovisioned until the owner approves the provider and required account/cost.

## Product rules already decided

- Registration includes profile details and server-side age eligibility (18+). Do not invent an alternate public signup or claim phone/OTP verification is operational; SMS delivery is currently paused and no replacement verification channel is approved.
- Current account authentication is username/password with server-side validation and optional device biometrics. Follow the current backend/API contract rather than historical OTP notes.
- Passwords and tokens must never be logged. Tokens remain in protected device storage; never commit secrets.
- Internal Dorehami links are allowed in private chats, groups and channels for profiles, invitations, groups and channels. External links remain prohibited. Previews and navigation must re-check access permissions. See `docs/INTERNAL_LINKS_CONTRACT.md`; do not treat this documentation-only contract as an implemented feature.
- Map location sharing is opt-in and foreground-only. Never expose another user's exact coordinates; honor invisible mode, blocking, expiry and deletion.
- Stories, calls, real-time messaging, media, map provider integration, subscriptions and operational owner controls must be described as incomplete unless current code and tests prove otherwise.

## Working rules (all agents)

1. **Never commit to `main`.** Use a topic branch and open a pull request.
2. **No secrets in the repo:** no API keys, passwords, tokens, release keystores, `.env`, or license files not explicitly supplied. Debug-only signing material, if present, must never be used for release signing.
3. **Be precise about verification.** Distinguish *compiled in CI*, *unit tests passed*, *backend integration tests passed*, *tested on a physical device*, and *written but not built*. A successful build does not prove a device-specific issue is fixed.
4. Ask before anything paid, irreversible, public, or operational: purchases, payment, server provisioning, domains, production deployment, store publishing, public marketing, data deletion, or changes to account/security access.
5. Respect the owner's approval boundary: design and documentation may be prepared independently; application code changes require explicit owner approval unless the owner has explicitly approved that exact implementation scope.
6. Privacy first: never send exact coordinates of other users to a client; location sharing is opt-in; foreground location only; support invisible mode and fast deletion.
7. No dark patterns (fake urgency, shaming, hidden opt-outs, manipulative notification spam).
8. Keep changes small and reviewable; update docs when a decision or contract changes. Do not delete or silently replace previously approved features.
9. Prefer free tools and tests. The owner prefers browser-based workflows and does not want terminal-dependent instructions where GitHub UI/Actions can do the job.
10. CI evidence applies only to the exact commit SHA tested. Re-run checks after changes; never transfer a green result to a different SHA.
11. No Staging/Production activation, live migrations, payment-provider actions or real user-data operations without explicit approval and a safe isolated plan.

## How the team works

The main assistant is the team lead: it breaks approved work into tasks, uses specialist reviews where available, collects evidence and reports to the owner in Persian with what changed, what is verified, what remains blocked and the next step. Security/QA review should be independent of the author whenever possible.
