# پایهٔ کنترل دسترسی مبتنی بر نقش و قابلیت (RBAC)

## وضعیت
این تغییر، زیرساخت server-side برای authorization را اضافه می‌کند؛ هنوز هیچ endpoint مدیریتی/مالی/پشتیبانی به آن متصل نشده و هیچ نقش privileged به کاربری اختصاص داده نشده است. تا زمان ادغام PR و اعمال migration در Staging، این policy عملیاتی محسوب نمی‌شود.

## اصول اجباری
- Deny by default؛ هیچ نقش یا capability از request body، header دلخواه، query string یا claims قابل‌تغییر کلاینت پذیرفته نمی‌شود.
- ابتدا `AccessTokenGuard` نشست را احراز می‌کند؛ سپس `CapabilitiesGuard` قابلیت‌های لازم را از DB می‌خواند.
- `@RequireCapabilities("a", "b")` به معنی نیاز به همهٔ capabilityهای فهرست‌شده است.
- در صورت unavailable بودن DB یا خطای خواندن authorization، پاسخ 503 داده می‌شود؛ خطا هرگز به allow تبدیل نمی‌شود.
- برای صف‌های پشتیبانی، داشتن role/capability به‌تنهایی کافی نیست؛ باید `staff_queue_assignments` فعال و منقضی‌نشده نیز وجود داشته باشد. مالک با capability اختصاصی `access.roles.manage` از کنترل انتساب صف عبور می‌کند.
- هر endpoint باید مالکیت resource را جداگانه بررسی کند؛ capability عمومی جایگزین کنترل ownerId/ticketId/managerId نیست.
- هیچ دسترسی پیش‌فرضی به متن پیام خصوصی، موقعیت مکانی، رمز/توکن، اطلاعات کامل بانکی یا secrets برای پشتیبانی/مدیر فنی وجود ندارد.

## نقش‌ها و مرز اختیارات

| نقش | قابلیت‌های اصلی | محدودیت |
| --- | --- | --- |
| owner | تمام قابلیت‌های seedشده، مدیریت نقش، audit کامل، اشتراک/قیمت، مالی، صف‌ها و moderation | عملیات حساس باید re-auth و audit داشته باشد |
| finance | خواندن دفتر مالی، تطبیق، گزارش اشتراک و مدیریت تیکت‌های صف مالی | تغییر قیمت، refund یا تغییر entitlement بدون capability جداگانه ممنوع |
| technical_admin | سلامت سرویس و audit فنی | دسترسی پیش‌فرض به اطلاعات مالی، محتوای خصوصی یا موقعیت کاربران ندارد |
| acquisition_manager | لینک و گزارش جذب خودش | هیچ دسترسی به داده مدیران دیگر یا جزئیات بانکی ندارد |
| user_support | صف کاربران، مدیریت/تخصیص تیکت کاربر، حداقل وضعیت اشتراک | بدون دسترسی به صف جذب، یادداشت داخلی صف دیگر، پیام خصوصی یا شبا |
| acquisition_support | صف پشتیبانی مدیران جذب و مدیریت/تخصیص تیکت‌های مجاز | بدون دسترسی به داده بانکی/مالی مگر capability جداگانه |
| moderator | گزارش‌ها، تصمیم moderation و اعتراض | بدون دسترسی مالی یا چت خصوصی |

## ساختار داده
Migration `022_authorization_rbac.sql` جدول‌های `access_roles`, `access_capabilities`, `access_role_capabilities`, `user_role_assignments`, `staff_queue_assignments` و `role_assignment_events` را اضافه می‌کند. نقش‌ها و capabilityهای سیستمی seed می‌شوند، اما هیچ user role assignment خودکار ایجاد نمی‌شود.

`user_role_assignments` و `staff_queue_assignments` دارای تاریخ انقضا، لغو، دلیل و actor هستند. تاریخچهٔ grant/revoke در `role_assignment_events` و تغییرات صف در `staff_queue_assignment_events` append-only ثبت می‌شود. در عملیات grant آینده، باید روی user/role یا user/queue قفل تراکنشی گرفته شود و assignment فعال/منقضی‌نشده قبل از درج بررسی شود؛ indexهای دائمی فقط duplicate assignment دائمی را مهار می‌کنند.

## استفاده در controller
نمونهٔ الگوی مجاز:

```ts
@UseGuards(AccessTokenGuard, CapabilitiesGuard)
@RequireCapabilities("finance.read")
@Get("finance/subscriptions")
readSubscriptionReport() {
  // Resource scope and row ownership must still be checked in the service.
}
```

برای صف، علاوه بر `hasAllCapabilities` باید `canAccessQueue(userId, queueKey, capability)` فراخوانی شود. هر تیکت باید با queue و owner/manager مرتبط در همان query محدود شود.

## bootstrap مالک
هیچ حسابی در migration به‌صورت خودکار owner نمی‌شود. پس از ساخت حساب مالک در محیط کنترل‌شده و شناسایی UUID آن، فقط اپراتور مجاز دیتابیس این bootstrap یک‌باره را اجرا کند. UUID واقعی را از DB همان محیط بردارید؛ هرگز آن را در Git یا چت ثبت نکنید:

```sql
-- Replace the psql variable with the verified UUID of the owner account.
\set owner_user_id '00000000-0000-4000-8000-000000000000'

BEGIN;
WITH granted AS (
  INSERT INTO user_role_assignments
    (user_id, role_id, assigned_by_user_id, reason)
  SELECT
    :'owner_user_id'::uuid,
    role.id,
    :'owner_user_id'::uuid,
    'One-time initial owner bootstrap'
  FROM access_roles role
  WHERE role.role_key = 'owner'
  ON CONFLICT (user_id, role_id)
    WHERE revoked_at IS NULL AND expires_at IS NULL
  DO NOTHING
  RETURNING id, user_id
)
INSERT INTO role_assignment_events
  (actor_user_id, subject_user_id, role_key, action, reason, assignment_id)
SELECT
  :'owner_user_id'::uuid,
  granted.user_id,
  'owner',
  'granted',
  'One-time initial owner bootstrap',
  granted.id
FROM granted;

COMMIT;
```

پس از bootstrap، حساب مالک باید MFA/Passkey داشته باشد؛ دسترسی مالک نباید از registration، user-editable profile یا API عمومی قابل اعطا باشد. اعطا/لغو نقش‌های دیگر فقط از مسیر owner-authorized، re-authenticated و audited انجام شود.

## آزمون‌های منفی لازم پیش از فعال‌سازی
- کاربر عادی نمی‌تواند با ارسال `role=owner` یا `capabilities=[...]` مجوز بگیرد.
- finance نمی‌تواند قیمت/استرداد/entitlement را تغییر دهد مگر capability جداگانه داشته باشد.
- technical_admin نمی‌تواند ledger، private chat یا location را بخواند.
- acquisition_manager A نمی‌تواند link/report/ticket مدیر B را بخواند.
- user_support بدون queue assignment به صف دسترسی ندارد؛ حتی اگر role به‌اشتباه grant شده باشد.
- acquisition_support نمی‌تواند صف user_support یا اطلاعات مالی را بخواند.
- role منقضی یا revoked فوراً از authorization query حذف می‌شود.
- DB outage یا migration ناقص باید fail-closed و 503 بدهد.
- owner queue bypass فقط با capability `access.roles.manage` ممکن است و این capability فقط به role owner seed شده است.

## Rollout
1. اجرای migration در دیتابیس آزمایشی و بررسی idempotency.
2. تست queryها و negative authorization cases.
3. bootstrap مالک در Staging با UUID تأییدشده و MFA.
4. اتصال guard به controllerهای اشتراک، مالی، پشتیبانی و moderation.
5. E2E تست دسترسی resource ownership و audit.
6. فقط پس از قبولی، migration و role assignment کنترل‌شده به محیط واقعی منتقل شود.
