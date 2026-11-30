# OTP Pilot — Specialist Workstream Map

**Status:** Planned work allocation; remote Eve delegation is pending deployment.

This document maps the approved Dorehami team structure and selected ECC practices to the OTP pilot. It is not a claim that all agents are currently running.

| Team | Pilot responsibility | ECC method | Deliverable |
|---|---|---|---|
| 01 Product / Architecture / UX | Resolve sign-in vs sign-up behavior, onboarding states, API contract | API Design, Architecture Decision Records | Approved state machine and contract |
| 02 Android | Review OTP UI, E.164 normalization, error states, secure token handling, API base configuration | TDD concepts, Verification Loop | Android integration and regression tests |
| 03 Backend | Implement NestJS OTP, provider abstraction, onboarding token, session lifecycle | Backend Patterns, API Design, TDD | NestJS vertical slice and tests |
| 04 Database | Challenge, verified identity, session and refresh-token schema; constraints and transaction semantics | PostgreSQL Patterns | Migration, indexes, integration tests |
| 07 Security | Threat model, OTP lifecycle, rate limits, enumeration, token/session abuse, secret hygiene | Security Review, Agent Security Hardening concepts | Security checklist and findings |
| 08 QA | Test matrix, negative cases, concurrency, contract and end-to-end testing | TDD Workflow, Verification Loop | Reproducible test evidence |
| 09 DevOps | Node 24 CI, PostgreSQL service, environment validation, preview-only deployment boundaries | Deployment Patterns, Verification Loop | CI gates; no production deployment |

## Delegation sequence

1. Product/Architecture defines the state machine and API contract.
2. Backend and Database implement the OTP challenge and session model against that contract.
3. Security reviews the design before integration.
4. Android integrates only against a running test/staging API.
5. QA runs contract, integration, concurrency and regression tests.
6. DevOps enforces CI gates and keeps preview/production isolated.

## Required specialist outputs

Each workstream must provide:
- exact files/areas reviewed;
- findings with evidence;
- acceptance criteria;
- test cases and actual results;
- security/privacy impact;
- unresolved assumptions;
- dependencies and next action.

## Activation status

- Team map and responsibilities: documented.
- ECC skill references: selected and reviewed at a high level.
- Live Eve subagent execution: blocked until the Vercel project/GitHub integration and AI Gateway runtime are configured and verified.
- No external OTP delivery provider is connected.
- No production credentials, paid services, or production deployment are authorized by this pilot.
