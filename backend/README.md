# Dorehami Backend - NestJS modular-monolith foundation

این پوشه پایه Backend مصوب پروژه دورهمی است و از prototype قدیمی Fastify مستقل نگه داشته شده است.

## فناوری
- NestJS 12 و TypeScript
- PostgreSQL 16 و pg
- Swagger/OpenAPI
- DTO validation، Helmet، CORS allowlist و request ID
- Rate limit اولیه با Nest Throttler
- Migration runner مستقل

## راه‌اندازی محلی
1. Node.js 22.12+ (پیشنهاد: Node 24) و PostgreSQL 16 نصب کن.
2. در پوشه backend فایل .env.example را به .env کپی و DATABASE_URL را تنظیم کن.
3. npm ci
4. npm run migrate
5. npm run dev

## مسیرها
- GET /v1/health/live: liveness
- GET /v1/health/ready: بررسی اتصال PostgreSQL
- GET /v1/docs: Swagger UI
- GET /v1/app/version-policy?platform=android&version=0.7.0: سیاست نسخه اجباری
- POST /v1/auth/otp/request: قرارداد درخواست OTP
- POST /v1/auth/otp/verify: قرارداد تأیید OTP

## مرزهای عملیاتی
OTP request/verify عمداً تا زمان انتخاب و اتصال provider واقعی با 503 پاسخ می‌دهند. در حال حاضر کد OTP ارسال نمی‌شود، challenge در DB ایجاد نمی‌شود، حساب یا نشست ساخته نمی‌شود و هیچ توکنی صادر نمی‌شود. این رفتار مانع معرفی اشتباه stub به‌عنوان احراز هویت عملیاتی است.

مهاجرت دیتابیس به‌صورت خودکار هنگام startup اجرا نمی‌شود. Migration runner دارای جدول ثبت migration و اجرای transactional است. هرگز روی production بدون backup، review و تأیید مالک اجرا نکن.

## امنیت و محدودیت
- CORS فقط originهای صریح موجود در CORS_ORIGINS را می‌پذیرد؛ مقدار خالی یعنی هیچ browser origin مجاز نیست.
- خطاها در envelope استاندارد با requestId برمی‌گردند؛ خطاهای داخلی جزئیات را افشا نمی‌کنند.
- throttler فعلی در حافظه همان process است؛ برای چند replica باید storage مشترک Redis اضافه شود.
- TRUST_PROXY فقط وقتی true شود که سرویس پشت یک reverse proxy شناخته‌شده باشد؛ تنظیم فعلی یک hop را trusted می‌داند تا rate limit بر اساس IP کاربر محاسبه شود.
- IP سیگنال ریسک و audit است، نه شناسه ثابت کاربر.
- secrets در Git قرار نمی‌گیرند.
- unique verified phone و single active session در migration تعریف شده‌اند؛ هنوز سرویس runtime این قواعد را اجرا نمی‌کند.

## تست و build
npm ci
npm run migrate
npm test
npm run typecheck
npm run build

CI فایل package-lock.json را تولید می‌کند، با npm ci آن را راستی‌آزمایی می‌کند و فقط روی همین شاخه توسعه به مخزن commit می‌کند. این رفتار به main دسترسی یا تغییر نمی‌دهد.

## Finance domain foundation

- `src/modules/finance` contains integer-safe referral commission calculations and internal services that record sales only after server-confirmed payment, and record partial/full refunds as new negative ledger events after server-confirmed refund.
- The calculator uses the configured 50% manager share and 10% manager deduction defaults in basis points. It uses `bigint`; floating-point money values are rejected.
- Migrations `020`–`024` define the additive finance, role, payment-integrity and map-entitlement schema. The normal migration runner can apply them only when explicitly invoked; application startup does not run migrations.
- `POST /v1/map-subscriptions/checkout` creates a pending checkout using only an enabled server-side `map_subscription_plans` row and a required `Idempotency-Key`. Acquisition attribution is snapshotted when a valid active link code is supplied.
- `GET /v1/map-subscriptions/plans` returns only enabled, time-valid 3/6-month plans for the authenticated user. It does not disclose the manager commission base.
- `GET /v1/map-subscriptions/me` returns `hasMapAccess` for the authenticated user only. The query compares start/expiry to PostgreSQL `now()`; the client cannot supply a user ID or trusted clock.
- The Android map tab includes a Compose screen and repository that read plan/access data from these APIs, show prices as Toman at the UI boundary, and send a stable `Idempotency-Key` for checkout.
- `POST /v1/payments/webhooks/sandbox` verifies an HMAC signature over the exact raw request body, deduplicates provider event IDs, confirms payment/order amounts and currency, records the sale ledger and activates one entitlement per order.
- `npm run sandbox:payment-event` can send an explicitly confirmed `payment.succeeded` or `payment.failed` event to a localhost/private-network sandbox server. It requires `PAYMENTS_MODE=sandbox`, the webhook secret, a checkout's payment/order/amount details, and `SANDBOX_SIMULATOR_CONFIRMATION=SEND_NON_REAL_SANDBOX_EVENT`; it is blocked in Production.
- Payment mode defaults to `disabled`. The current adapter is test-only: it returns a `sandbox://` reference, cannot collect money and is rejected in Production. No real payment provider has been connected.
- Plan pricing is server-owned and versioned. VAT and `commission_base_amount_minor` are configured separately; the commission base is never assumed to be `price - VAT` and must be explicitly approved for each plan version.
- Canonical currency for the current Iran product is `IRR` and all integer `amount_minor` fields are **Rial**, not Toman. Example: 50,000 Toman is stored as 500,000 IRR. If the app displays Toman, convert only at the presentation boundary by dividing the Rial integer by 10; never use floating-point numbers for ledger calculations.
- Migration `026_money_units_and_paid_plan_terms.sql` records this currency-unit convention in PostgreSQL comments and enforces only the approved 3- and 6-month map subscription durations.
- Plans are disabled by default and none are seeded. The owner-only `GET/POST /v1/admin/finance/map-subscription-plans` endpoints list plans and create immutable price versions; `POST /v1/admin/finance/map-subscription-plans/:planId/disable` retires an active version. Every change requires a reason and audit record. A new enabled version retires the previous active version for that duration.
- The plan API supports paid 3- and 6-month durations. Free subscription mode, real production provider/webhook, refund gateway workflow, invoice PDF/Excel and settlement are not active yet.
- CI schema verification includes the finance/payment tables and repeats migrations for idempotency. Apply migrations only to disposable/test databases for validation; production remains blocked pending review, backup, restore verification and explicit owner approval.

## Role and capability foundation

- `src/common/security/CapabilityGuard` enforces all declared capabilities from the authenticated user's active role assignments on every request; authorization errors fail closed.
- Use `RequireCapabilities(...)` with `AccessTokenGuard` on protected controllers. The guard scopes its lookup to `request.auth.userId`, not a client-supplied user ID.
- Migration `021_role_capabilities_assignments.sql` seeds role definitions and explicit capability grants. It assigns only the ordinary `member` role to existing/future users; privileged roles require a future owner-authorized assignment flow.
- The finance manager role is read-only for finance reporting/control; acquisition manager capabilities are self-scoped. No payout or bank capability is granted.

## Owner bootstrap and managed-role administration

The first owner is not guessed or automatically assigned. After database migrations have been reviewed and applied to the intended environment, an operator with approved database access may run the one-time bootstrap command:

```sh
BOOTSTRAP_OWNER_USER_ID="<verified-user-uuid>" \
BOOTSTRAP_OWNER_CONFIRMATION="ASSIGN_INITIAL_OWNER_ROLE" \
npm run bootstrap:owner
```

For production, also set `BOOTSTRAP_OWNER_PRODUCTION_APPROVAL="I_APPROVE_PRODUCTION_OWNER_BOOTSTRAP"`. The script requires an active, eligible account, serializes concurrent attempts, refuses to add an owner when one already exists, writes an audit record, and is never invoked by app startup or CI. No database credentials or owner UUID are committed.

After the initial owner can authenticate, the owner-only endpoints are:
- `POST /v1/admin/access/role-assignments` — assign `finance_manager` or `acquisition_manager` to an active, eligible user with a mandatory reason.
- `POST /v1/admin/access/role-assignments/:assignmentId/revoke` — revoke a managed role with a mandatory reason and authenticated revocation actor.

These endpoints cannot grant or revoke the `owner` role. The finance manager remains report/control-only; the acquisition manager remains self-scoped. Role history is append-only except for one-way revocation, and both actor and reason are audited.


## Acquisition link ownership and first-touch attribution
- The owner-only `GET/POST /v1/admin/acquisition-links` endpoints list and create acquisition links; `POST /v1/admin/acquisition-links/:linkId/disable` disables a link without deleting its history. Each manager may have only one active link; the API returns a `dorehami://join?ref=CODE` share URI.
- A link can be created only for an active account with an active `acquisition_manager` role. Link ownership and code are immutable.
- Username registration accepts an optional `acquisitionLinkCode` captured from the signup deep link. A valid code is bound to the new account in the registration transaction.
- `user_acquisition_attribution` stores exactly one canonical first-touch assignment per user. Legacy clients may establish it at their first checkout; later link codes are ignored and cannot redirect commission.
- Migration `027_immutable_first_touch_attribution.sql` preserves prior attribution history and backfills the earliest recorded assignment.


### Finance report amount semantics
- `grossSalesAmountMinor`: successful order totals including VAT.
- `refundAmountMinor`: successful gross refund amounts.
- `netSalesAmountMinor`: gross sales less successful refunds.
- `vatAmountMinor`: VAT recorded on gross successful sales.
- `commissionBaseAmountMinor`: net eligible base used for the 50/50 share and the 10% manager deduction.
- Acquisition breakdown includes every link, including zero-sale links, and signup attribution counts. Manager reports remain scoped to the authenticated manager.
