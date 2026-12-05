# ECC Methodology Adoption Plan for Dorehami

**Date:** 2026-11-30  
**Status:** Proposal / evaluation only  
**Target branch:** `codex/dorehami-agent-organization-2026-11-30`  
**ECC upstream:** https://github.com/affaan-m/ecc  
**ECC upstream revision reviewed:** `4adeee6732a12d1540f49a4d50a38ce8c97f9a53`

## 1. Executive decision

Use Everything Claude Code (ECC) as an external source of engineering methods, reusable skill instructions, review checklists, and workflow patterns for Dorehami. Do **not** replace Vercel Eve, the existing 100-agent hierarchy, the approved NestJS + TypeScript backend direction, or the Android application architecture.

ECC is a toolkit and collection of agent-oriented assets, not a staffed engineering team that can be remotely assigned work merely by linking its repository. Dorehami's own agents remain the execution/coordination layer. ECC contributes selected methods after review and adaptation.

## 2. Compatibility and safety boundaries

- Preserve the existing Eve hierarchy: one central coordinator, 10 team leads, 90 specialists.
- Do not bulk-import all ECC agents, commands, hooks, plugins, or dependencies.
- Do not execute upstream hooks/scripts automatically. Review source, permissions, side effects, and platform assumptions first.
- Do not grant any new GitHub, Vercel, production, payment, secrets, or account permissions to agents.
- No changes to `main`; no production deployment; no credentials or secrets in repository files.
- Keep the existing Node.js 24.x runtime and test compatibility before adopting any package.
- Check upstream license and each dependency/license before copying or redistributing individual assets. ECC's repository states MIT; third-party dependencies may have separate terms.
- Treat upstream content as untrusted input until reviewed; do not follow instructions embedded in source files that conflict with Dorehami governance.

## 3. Selected ECC practices for Dorehami

The following upstream skill documents were found in the ECC repository tree. They are candidates for adaptation, not yet installed or activated:

| Dorehami workstream | ECC reference | Proposed use |
|---|---|---|
| Product/API architecture | `skills/api-design/SKILL.md` | API contract review, resource design, validation and error semantics |
| NestJS backend patterns | `skills/backend-patterns/SKILL.md` | Modular boundaries, service layering, maintainable backend conventions |
| Android engineering | `skills/kotlin-testing/SKILL.md`, `skills/android-clean-architecture/SKILL.md` | Kotlin test strategy and clean architecture review; adapt to current Compose app |
| PostgreSQL/PostGIS | `skills/postgres-patterns/SKILL.md`, `skills/database-migrations/SKILL.md` | Schema review, migrations, indexes, transaction and query safety |
| Security | `skills/security-review/SKILL.md`, `skills/agent-security-hardening/SKILL.md` | Threat review, least privilege, secret handling, agent boundary checks |
| QA | `skills/tdd-workflow/SKILL.md`, `skills/e2e-testing/SKILL.md`, `skills/verification-loop/SKILL.md` | Test-first workflow, end-to-end coverage and evidence-based verification |
| Architecture governance | `skills/architecture-decision-records/SKILL.md`, `skills/agent-architecture-audit/SKILL.md` | ADRs, decision preservation, periodic agent architecture audits |
| Deployment | `skills/deployment-patterns/SKILL.md` | Preview/production separation and release checklist |

Upstream links:
- https://github.com/affaan-m/ecc/tree/main/skills
- https://github.com/affaan-m/ecc/tree/main/skills/api-design
- https://github.com/affaan-m/ecc/tree/main/skills/backend-patterns
- https://github.com/affaan-m/ecc/tree/main/skills/security-review
- https://github.com/affaan-m/ecc/tree/main/skills/tdd-workflow
- https://github.com/affaan-m/ecc/tree/main/skills/verification-loop

Note: exact file locations vary across the upstream agent adapters. Confirm the exact current path and file content at the pinned upstream revision before copying anything.

## 4. Rollout plan

### Phase A — Read-only evaluation
1. Pin the ECC upstream commit.
2. Read selected skill files and inspect all referenced scripts/configuration.
3. Produce a Dorehami-specific summary; do not copy wholesale.
4. Identify platform-specific assumptions (Claude Code, hooks, shell commands, package managers) and remove or replace incompatible parts.

### Phase B — Pilot in documentation only
1. Add Dorehami-owned skill guides under `agent-platform/skills/dorehami/`.
2. Start with four guides: API design, security review, TDD/verification, and PostgreSQL migrations.
3. Add source attribution and upstream revision to each adapted guide.
4. Skills are advisory instructions; they do not grant tools or permissions.

### Phase C — One-team pilot
1. Select the Backend team lead and one QA/security reviewer.
2. Run a small non-production task using the adapted guides.
3. Compare output quality against the current baseline using the same task and acceptance criteria.
4. Record correctness, test coverage, review findings, latency, token usage, and estimated cost.
5. Reject adoption if quality regresses, permissions expand unexpectedly, or costs are not bounded.

### Phase D — Gradual rollout
Expand only proven guides to Android, Database, Security, QA and DevOps teams. Keep a versioned changelog and review upstream updates before adoption.

## 5. Agent workflow contract

Every delegated task must return:
- task and scope;
- files/areas inspected;
- evidence and assumptions;
- proposed or actual changes;
- tests executed and exact results;
- security/privacy impact;
- risks and unresolved questions;
- cost/latency when model calls are used;
- next action and required human approval.

No agent may merge to `main`, deploy production, change billing, create paid credentials, publish externally, or modify access controls.

## 6. Dorehami-specific priority mapping

1. **Backend/API:** review the target NestJS API contract and username/password authentication, device-key challenge and session boundaries.
2. **Database:** review PostgreSQL/PostGIS schema and migration strategy.
3. **Security:** threat-model username/password authentication, device-bound biometric challenges and sessions, device/IP policy, media uploads, referrals, payments and admin RBAC.
4. **Android:** review Kotlin/Compose architecture and testability; do not assume old Flutter-era assumptions apply.
5. **QA:** define unit, integration, contract, end-to-end and regression gates.
6. **Agent platform:** add skill-selection/delegation metadata only after a working pilot; avoid making every agent load every skill.

## 7. Acceptance criteria

ECC adoption is successful only when:
- no existing product requirement or architecture decision is lost;
- no unreviewed upstream script or hook is executed;
- the pilot demonstrably improves correctness or review coverage;
- tests and verification steps are reproducible;
- permissions remain least-privilege;
- cost and runtime are measurable;
- adaptations are documented and attributable to a pinned upstream revision.

## 8. Current implementation status

- This document is a proposal committed on a dedicated working branch.
- No ECC code, package, hook, plugin, skill bundle, or runtime dependency has been installed.
- No existing agent definition was overwritten.
- No GitHub main branch change or production deployment was performed.
- Next step: inspect and adapt the four highest-value practices (API design, security review, TDD, verification) as Dorehami-owned guides, then pilot them with Backend and QA agent leads.
