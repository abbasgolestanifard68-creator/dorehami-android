# تصمیم جاری نقشه — جایگزین بخش تاریخی آستانه

> به‌روزرسانی مالک در ۲۶ دسامبر ۲۰۲۶: متن قدیمی بخش ۸ دربارهٔ آستانهٔ ۵۰۰٬۰۰۰ و «صرفاً trigger بازبینی» برای سیاست درآمدزایی نقشه دیگر معتبر نیست و فقط برای سابقه نگه داشته شده است. تصمیم جاری محصول: آستانه دقیقاً ۲۰۰٬۰۰۰ حساب واجدشرایط است و گزینه خرید اشتراک ۷ روز تقویمی پس از ثبت عبور از آستانه فعال می‌شود. معیار دقیق حساب واجدشرایط هنوز باید نسخه‌بندی و تصویب شود؛ تا آن زمان scheduler نباید threshold را ثبت کند. اهداف ۵۰۰٬۰۰۰ ثبت‌نام در برنامه‌های رشد، هدف جذب کاربر هستند و نباید با آستانه درآمدزایی نقشه اشتباه شوند.

---

# Dorehami Marketing & Growth Unit — Allocation from the Existing 100 Agents

**Status:** Organizational allocation recorded; agent definitions reused, not duplicated.  
**Branch:** `codex/dorehami-agent-organization-2026-11-30`  
**Parent agent platform PR:** [PR #21](https://github.com/abbasgolestanifard68-creator/dorehami-android/pull/21)  
**Related business workstream:** [Issue #19](https://github.com/abbasgolestanifard68-creator/dorehami-android/issues/19)

## 1. Decision

Create a dedicated **Marketing & Growth Unit** as a cross-functional virtual department under the central Dorehami coordinator. It is not a new eleventh team and does not increase the approved count of 100 specialist agents. Existing agents are assigned additional marketing responsibilities alongside their original domain ownership; no previous responsibilities are removed.

The existing Team 10 lead (agent 091) acts as Marketing & Growth Director / acting CMO for coordination. This is an assigned responsibility, not a claim that a separate always-on agent or employee has been created.

## 2. Role allocation

| Marketing responsibility | Assigned existing agent(s) | Scope and outputs |
|---|---|---|
| Marketing Director / acting CMO | 091 — Team 10 Growth, Revenue, Analytics & Support Lead | Marketing strategy, quarterly priorities, budget proposals (not spending), coordination, KPI review and escalation to central coordinator |
| Market research & competitor intelligence | 003 — Requirements Analyst | User segments, jobs-to-be-done, competitor feature/pricing/positioning research, interview plan, evidence-based market hypotheses |
| Brand strategy & brand governance | 005 — UI / Design System Specialist, with 009 — ADR & Documentation Specialist | Preserve approved Dorehami identity and palette; brand voice, visual consistency, brand guidelines and decision log. Any brand redesign remains owner-approval gated |
| Instagram channel strategy and content | 058 — Stories / Content Specialist, supported by 005 + 009 | Official page launch package, bio, profile identity, pinned posts, highlights, Reels/Stories calendar, Persian copy and creative QA; no account creation or publishing without approval |
| Blogger / influencer advertising | 095 — Ad Campaign Specialist, with 098 + 096 + 100 | Creator shortlist, audience authenticity/geography, median views, engagement quality, rate comparisons, campaign briefs, unique tracking links/codes, pilot design, verified-registration CAC and financial analysis; no outreach, booking or payment without approval |
| Paid acquisition & campaign operations | 095 — Ad Campaign Specialist | Campaign structure, channel tests, creative briefs, audience hypotheses, UTM conventions, budget scenarios and post-campaign analysis. No ad spend or publishing without owner approval |
| Growth strategy, funnel and experimentation | 096 — Growth Analytics Specialist, supported by 008 — Product Funnel & Behavior Analyst | Acquisition-to-retention funnel, activation, cohort retention, experiment design, north-star and guardrail metrics |
| Referral, ambassador and organic loops | 092 — Referrals Specialist | Referral mechanics, attribution integrity, invite-loop hypotheses, anti-fraud and ambassador program design |
| SEO, discoverability and content distribution | 009 — ADR & Documentation Specialist, supported by 003 | Search-intent research, information architecture, landing-page/content briefs, metadata and measurement plan. Technical SEO implementation must be coordinated with engineering |
| Partnerships, PR and launch communications | 098 — Acquisition Support Specialist, with 091 oversight | Partnership prospecting criteria, outreach briefs, launch PR plan, community partnerships and partner support workflow |
| Marketing measurement and reporting | 096 + 008, with 100 — Finance & Risk Reporting Specialist | Campaign attribution, CAC/payback model, LTV assumptions, revenue-quality reporting and privacy-safe dashboards |
| Creative quality and visual production review | 005, supported by 058 | Creative consistency, design review, accessibility and adaptation of assets to approved brand system |

**No new agent IDs are created.** The above is a responsibility overlay across the existing hierarchy. Agents 003, 005, 008, 009 and 058 remain owned by their original teams and are called by the central coordinator / Team 10 lead when marketing tasks require them.

## 3. Initial activation backlog (on-demand work packages)

1. **Market definition:** identify primary Iranian launch segments, user problems, substitutes/competitors, trust barriers and differentiated positioning. Deliver evidence, confidence and assumptions.
2. **Brand & messaging:** produce a concise positioning statement, value proposition, brand voice, message hierarchy and approved-brand guardrails.
3. **Instagram launch package:** prepare the official page's positioning, handle options, bio, profile/visual direction, pinned-post plan, highlights, 30-day Reels/Stories calendar and trackable profile link; do not create or publish the account without owner approval.
4. **Blogger advertising plan:** prepare a scored shortlist and rate comparison; audit audience geography, authenticity, median views, engagement quality, audience overlap and brand safety; propose a limited test with unique UTM/deep links or creator codes and report verified registrations/CAC. No external contact, booking or payment without owner approval.
5. **Rapid launch content system:** create channel-specific content and creative batches for a 30-day acquisition sprint, with Persian social copy/reel/story briefs; no publishing.
6. **30-day acquisition model:** calculate required daily verified registrations (~16,667/day), channel-level reach/conversion, CAC and budget scenarios across organic, referral, creator/community partnerships and paid channels; no spend commitment.
7. **Growth measurement:** define daily pacing and event taxonomy for visit/install/register/verify/profile-complete/first-friend/first-message/7-day-retained; specify privacy-safe analytics and quality guardrails.
8. **Referral plan:** propose referral journey, attribution rules, abuse controls and reward economics; no payouts or payment integration.
9. **SEO/discoverability:** prepare landing-page structure and content clusters; implementation waits for approved domain/site.
10. **Launch communications:** prepare a PR/partnership target profile and outreach templates; no external outreach without owner approval.

## 4. North-star and guardrail metrics

The owner-directed target is **500,000 registered accounts within 30 days (one month)**, replacing the former six-month target. This is a stretch target, not a forecast or guarantee. Required average pace is approximately 16,667 verified registrations/day. The team must produce a bottom-up feasibility model and surface budget, conversion, product-readiness and operational constraints before claiming feasibility. Report separately:
- Qualified reach and landing-page conversion
- Installs and install-to-registration conversion
- OTP verification and profile-completion conversion
- Cost per acquired registered user (paid channels only)
- Activation: first meaningful social action
- D1/D7/D30 retention and cohort trends
- Referral share and verified referral conversion
- CAC, payback period and contribution margin when reliable revenue/cost data exists
- Fraud, spam, complaints, opt-outs and moderation burden as guardrails

Do not optimize for raw installs or registrations at the expense of verified, retained, safe users. Do not invent baseline values; instrument and measure first.

## 5. Operating model and permissions

- Team 10 lead coordinates; central coordinator resolves cross-team priorities.
- Work is dispatched on-demand; these are not 24/7 workers or continuously running processes.
- Agents may research, draft, analyze and propose. They may not publish posts, contact creators/partners, launch ads, spend money, promise rewards, collect user personal data, or change account/security settings.
- Owner approval is required before external communication, publishing, ad spend, contracts, incentives, purchases or sensitive access.
- Use aggregate and privacy-minimized analytics; no sale or unnecessary collection of personal data.
- Preserve all existing product, brand and business requirements. Proposed changes are additive and must be reviewed.
- Each work package must return: objective, evidence, assumptions, deliverables, KPIs, risks, dependencies, tests/review status and approval gates.

## 6. Activation truth and platform limitation

This allocation is now recorded in the repository as an organizational and dispatch plan. It does **not** prove that Eve agents have been invoked. The current agent platform has no verified live agent run or confirmed AI Gateway authentication in the available project evidence. The 100 agents are configured as on-demand definitions with no external tools; the platform must be deployed/configured and a real run observed before we describe them as runtime-active.

The next safe technical step is to wire the marketing workstream into the Team 10 leader's delegation instructions, then validate preview-only agent invocation after AI Gateway authentication is available. Do not enable production deployment or spending as part of this work.

## 7. Definition of done

- [x] Reuse roles from the existing 100-agent roster without creating duplicates.
- [x] Assign explicit marketing responsibilities and ownership.
- [x] Define the first eight on-demand work packages and KPIs.
- [x] Preserve owner approval gates and existing brand/product decisions.
- [ ] Update and test Team 10 delegation wiring for cross-team marketing specialists.
- [ ] Authenticate AI Gateway and verify a preview-only Eve run.
- [ ] Produce the first evidence-backed market and launch strategy package.


## 8. Map free-period rule for growth campaigns
- Owner direction: map access is free while registered-account count is below 500,000.
- Use server-verified registered accounts as the threshold metric, not installs, followers or ad impressions; Product/Backend must specify treatment of deleted, suspended and duplicate accounts before enforcement.
- The threshold is a review trigger, not automatic monetization. Existing product decision remains that map subscription is hidden until management enables it. Post-threshold pricing, grandfathering, announcement and effective date require a separate owner decision.
- Instagram and blogger campaign messaging may promote free map access during the pre-threshold period, but must not promise lifetime-free access or assert unapproved post-threshold terms.
