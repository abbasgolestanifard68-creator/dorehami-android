# Dorehami — Six-Month Growth Feasibility & Launch Readiness Model

**Date:** 2026-11-30  
**Status:** Planning model; assumptions are placeholders until validated.  
**Owner objective:** 500,000 verified registered accounts in the first six months.  
**Related:** Marketing charter, agent allocation, Issue #25, map policy in Issue #18.  
**Branch:** `codex/30-day-growth-feasibility-2026-11-30`

## 1. Executive decision

Treat 500,000 verified registrations over the first six months as an owner-directed planning target, not a guaranteed forecast. Using a 180-day planning window, the average pace is approximately 2,778 verified registrations/day, 116/hour, or 1.93/minute. Actual monthly pacing should account for launch ramp-up and measured channel capacity. A credible go/no-go decision requires measured funnel conversion, channel supply, creator inventory, available budget, app distribution, registration and authentication throughput, support/moderation capacity and retention quality.

No public launch, Instagram account creation, publishing, influencer outreach, booking, contract, purchase or ad spend is authorized by this planning document. Each requires explicit owner approval.

## 2. Target mathematics

| Metric | Required pace |
|---|---:|
| Verified registrations over six months | 500,000 |
| Average per day | 2,778 |
| Average per hour | 116 |
| Average per minute | 1.93 |
| Average per second | 0.032 |

Daily pacing should be adjusted for ramp-up and channel delivery. Do not interpret the average as a requirement for perfectly uniform traffic.

## 3. Funnel sensitivity (illustrative, not market benchmarks)

A simple acquisition funnel is:

Qualified campaign impressions → landing/profile click → app install → account created and age-verified.

| Scenario | Impression-to-click | Click-to-install | Install-to-verified | Overall impression-to-verified | Impressions needed |
|---|---:|---:|---:|---:|---:|
| Conservative | 0.8% | 25% | 55% | 0.11% | ~45.5 million |
| Planning midpoint | 1.5% | 30% | 65% | 0.293% | ~17.1 million |
| Strong execution | 2.5% | 35% | 75% | 0.656% | ~7.6 million |

These are arithmetic scenarios only. They are not sourced Iranian channel benchmarks and must be replaced with observed pilot results. Click-to-install may differ materially by platform, device, store availability and deep-link behavior.

For any observed funnel:
- Required qualified clicks = target verified registrations ÷ (click-to-install × install-to-verified).
- Required impressions = required qualified clicks ÷ impression-to-click.
- If organic profile traffic is not directly comparable to paid impressions, report it separately rather than forcing it into one denominator.

## 4. Provisional channel allocation for planning

This is a scenario allocation to expose the scale of the problem, not a commitment or forecast. Rebalance after pilot data.

| Channel | Illustrative share | Verified registrations | Primary measurement |
|---|---:|---:|---|
| Official Instagram / owned organic | 10% | 50,000 | Reach, profile visits, link clicks, verified signups |
| Blogger / creator campaigns | 35% | 175,000 | Creator-level tracked clicks, verified signups, CAC, retention |
| Referral / ambassador loop | 20% | 100,000 | Invites, attributed verified signups, fraud, retained referrals |
| Communities / partnerships / PR | 15% | 75,000 | Partner-specific links/codes, verified signups |
| Paid digital campaigns | 20% | 100,000 | Spend, verified signups, CAC, quality and payback |
| **Total** | **100%** | **500,000** | |

The Instagram page is an owned-media foundation and trust surface; it should not be assumed to generate 50,000 registrations without evidence. Creator campaigns are the proposed largest external acquisition lever, but their capacity, rates, audience fit and actual conversion must be validated before any booking.

## 5. Budget sensitivity — paid-acquisition component only

If the illustrative paid share is 100,000 verified registrations, then paid-media cost is:

| Assumed cost per verified registration | Spend for 100,000 paid registrations |
|---:|---:|
| 20,000 toman | 2 billion toman |
| 50,000 toman | 5 billion toman |
| 100,000 toman | 10 billion toman |

These are sensitivity inputs, not claims about current Iranian CAC or recommended spend. Creator fees, production, taxes, agency fees, incentives, support and infrastructure are excluded. For any proposed spend, Finance must calculate total campaign cost divided by incremental verified registrations, deduplicate organic overlap and include retention quality.

Formula: **Paid acquisition spend = paid verified registrations × observed all-in CAC.**

No budget is approved by this model.

## 6. Instagram operating package

Before account creation or public posting, prepare and obtain owner approval for:
1. Handle shortlist and impersonation check.
2. Profile image and bio consistent with the approved white/emerald/navy identity.
3. Clear value proposition and accurate map-free-period wording.
4. Three pinned-post concepts: what Dorehami is, how safe onboarding works, and how the map works.
5. Highlights: معرفی، راهنما، حریم خصوصی، پرسش‌ها، نقشه، پشتیبانی.
6. Reels pillars: use cases, local discovery, friend/community stories, product walkthroughs, trust/safety explanations.
7. Story formats: polls, Q&A, feature explainers and launch countdown only after a date is approved.
8. Trackable link/deep link and a defined attribution window.
9. Content review checklist: factual accuracy, privacy, consent, no unsupported promises, accessibility and brand consistency.

Do not show real users, private messages, precise locations or personal information in promotional creative without explicit informed consent.

## 7. Blogger / creator selection scorecard

Score each candidate only after collecting evidence. Suggested weighted rubric:

| Criterion | Weight |
|---|---:|
| Audience geography and target-segment fit | 25% |
| Median views across recent comparable posts | 20% |
| Authentic engagement and comment quality | 15% |
| Historical conversion evidence / tracked link performance | 15% |
| Audience authenticity and fraud risk | 10% |
| Rate and expected cost per verified registration | 10% |
| Brand safety and content suitability | 5% |

Required creator record:
- Handle and public profile URL
- Audience geography/age evidence where available
- Median views from a defined sample of recent posts (not a single viral post)
- Engagement quality and suspicious-follower indicators
- Rate card, deliverables, usage rights and disclosure terms
- Unique UTM/deep link or creator code
- Expected verified-registration range with explicit assumptions
- Pilot result: clicks, installs, verified registrations, CAC, D7 retention and fraud flags

Do not contact, negotiate with, reserve, contract or pay any creator before owner approval. Do not rank creators by follower count alone.

## 8. Attribution and analytics requirements

Minimum event sequence:
- `campaign_impression` (aggregate where possible)
- `profile_visit`
- `landing_page_view`
- `app_store_click`
- `install_attributed` (where technically and legally available)
- `registration_started`
- `account_creation_succeeded`
- `age_verified_account_created`
- `profile_completed`
- `first_friend_action`
- `first_message_or_group_action`
- `retained_d1`, `retained_d7`, `retained_d30`

Required dimensions: campaign, channel, creator/referral code, creative, date cohort, platform, app version and coarse geography only where lawful and necessary. Avoid collecting unnecessary personal data. Never put phone numbers, authentication values, access tokens or raw device identifiers into analytics events.

Server-side account creation with age eligibility verified is the north-star conversion. Deduplicate attribution using a documented precedence rule and keep organic, paid, creator and referral attribution separately visible. Define an attribution window before the pilot.

## 9. Product and operations readiness gates

The target must not be pursued by driving users into a broken or unsafe onboarding flow. Before a scaled campaign, owners for each gate must provide evidence:

### App and distribution
- Stable release candidate and clear install path for the intended audience.
- Store / distribution policy compliance and tested download flow.
- Crash-free sessions, app startup and low-end Android performance baselines.
- Mandatory update behavior and support process.

### Account and device security
- Username uniqueness, Argon2id password hashing and server-side 18+ enforcement.
- Rate limits by account and source; abuse, enumeration and credential-stuffing protections.
- Device-bound biometric authentication using Android Keystore keys and server-verified challenges; password fallback and account recovery.
- Session lifecycle, refresh-token rotation, lockout and audit logging.
- Load test registration/login bursts and challenge verification; no SMS provider is required by the approved authentication design.

### Support and moderation
- Forecast tickets per 1,000 registrations and staffed response capacity.
- Incident escalation, abuse reports, appeals and moderation playbooks.
- User-facing FAQ and clear privacy/support contact path.
- Creator and campaign misinformation escalation process.

### Backend and infrastructure
- Capacity test for registration bursts, database writes, Redis, queues and WebSocket connections.
- Monitoring, alerting, backups and tested restore.
- Rate-limit and provider-cost ceilings.
- No production launch until security review and owner-approved operational readiness.

## 10. Map offer and claims guardrail

The map is free while the server-verified registered-account count is below 500,000. The threshold is based on registered accounts, not installs, followers, reach or sessions. The exact counting semantics for deleted, suspended and duplicate accounts must be decided by Product/Backend before enforcement.

Crossing 500,000 is a review trigger only. It does not automatically activate a paid subscription or charge users. Subscription remains hidden until management explicitly enables it. Do not promise lifetime-free map access or publish unapproved post-threshold prices, durations, grandfathering or effective dates.

Approved pre-threshold message direction: **«نقشه دورهمی تا رسیدن به ۵۰۰ هزار عضو رایگان است.»** Any public use still requires owner approval and should be accompanied by clear terms once counting rules are finalized.

## 11. Stop / go criteria for pilots

Do not scale a creator or paid channel merely because it generates views or installs. A pilot is eligible for scale only when:
- Attribution is functioning and verified registrations are measurable.
- Cost per verified registration is within an owner-approved ceiling.
- D7 retention and activation are not materially worse than the organic baseline.
- Fraud, spam, complaints and moderation load remain within agreed guardrails.
- Support, authentication and infrastructure capacity have headroom.
- Creative and claims pass brand, privacy and legal review.

Pause a channel if attribution fails, traffic quality is suspicious, authentication delivery degrades, support backlog breaches the agreed threshold, or actual CAC exceeds the approved ceiling. Exact numeric stop thresholds must be set after baseline measurement and budget approval.

## 12. First seven-day deliverables

| Day | Deliverable | Owner role(s) | Evidence of completion |
|---|---|---|---|
| 1 | Target segment hypotheses and research plan | 003, 091 | Sources, interview questions, confidence levels |
| 2 | Positioning and message hierarchy draft | 005, 009, 058 | Reviewed copy and brand guardrails |
| 3 | Instagram profile and content launch package | 058, 005, 009 | Bio, handle shortlist, pinned posts, 30-day calendar |
| 4 | Creator scorecard and candidate research template | 095, 098, 100 | Evidence-backed candidate sheet; no outreach |
| 5 | Funnel instrumentation specification | 096, 008, Backend/Data | Event schema, attribution rules, privacy review |
| 6 | Channel and CAC sensitivity model | 091, 096, 100 | Editable assumptions, low/base/high scenarios |
| 7 | Integrated feasibility and readiness review | 091 + cross-functional leads | Go / conditional go / no-go recommendation with blockers |

The above are assigned role responsibilities, not proof that the agents have run or completed these deliverables. Runtime execution must be evidenced by an actual Eve Agent Run.

## 13. Owner decisions required before public launch

1. Confirm campaign start date; the six-month campaign window is not assumed to have started.
2. Approve public Instagram account creation and handle.
3. Approve exact brand copy and map-offer terms.
4. Approve creator outreach and the pilot shortlist.
5. Approve total campaign budget and maximum CAC per verified registration.
6. Approve referral rewards, if any, and associated terms.
7. Approve release/launch readiness after authentication, app distribution, support, moderation, security and capacity gates pass.

## 14. Current status and limitations

- [x] 500,000 / six-month objective recorded as a planning target.
- [x] Instagram and blogger channels included in the marketing charter.
- [x] Map-free-period rule recorded.
- [x] This sensitivity model and launch-readiness checklist drafted.
- [ ] Validate market-specific conversion and creator-rate assumptions with current evidence.
- [ ] Complete market research and positioning.
- [ ] Implement and validate analytics instrumentation.
- [ ] Verify authentication, device-key challenge and load capacity.
- [ ] Complete support/moderation and infrastructure readiness.
- [ ] Observe a real preview Eve run; agent definitions alone do not prove execution.
- [ ] Obtain explicit owner approvals before any external/public or paid activity.

**Non-regression:** This document adds a growth planning layer. It does not remove or replace existing Dorehami product requirements, approved architecture, brand decisions, security controls or approval boundaries. It does not authorize merge to `main`, production deployment, external outreach or spending.
