# مرکز پشتیبانی دورهمی

## وضعیت این پیاده‌سازی
Backend اولیهٔ ticketing و گفت‌وگوی پشتیبانی پایدار اضافه شده است. این ماژول کاملاً مستقل از چت خصوصی/گروهی کاربران است. پیام‌ها در PostgreSQL ذخیره می‌شوند و با cursor/sequence قابل بازیابی‌اند. نسخهٔ فعلی از HTTP polling استفاده می‌کند؛ WebSocket/SSE push، اعلان موبایل، حضور آنلاین اپراتور و SLA worker هنوز اضافه نشده‌اند. بنابراین session با وضعیت `waiting_for_staff` ساخته می‌شود و ادعای اتصال لحظه‌ای push در این نسخه نداریم.

پیوست‌ها فقط schema دارند؛ آپلود تا زمان انتخاب storage امن، اسکن malware، بررسی MIME واقعی، محدودیت حجم و لینک کوتاه‌عمر فعال نیست. SLA نیز تا تصویب ساعات کاری و زمان پاسخ از طرف مالک غیرفعال است.

## جداسازی صف‌ها
- حساب عادی: فقط `user_support`.
- مدیر جذب: به‌صورت server-side از capability `acquisition.link.read_own` تشخیص داده می‌شود و فقط `acquisition_support` را می‌بیند.
- درخواست `finance_settlement` مدیر جذب: فقط به صف `finance` می‌رود.
- کاربر نمی‌تواند queue، requester kind، owner یا assignee را در body تعیین کند.
- پشتیبانی کاربر به صف جذب/مالی دسترسی ندارد؛ پشتیبانی جذب به صف کاربر یا داده مالی دسترسی ندارد؛ finance فقط صف مالی را با capability و queue assignment صریح می‌بیند.
- owner با capability اختصاصی خود می‌تواند همه صف‌ها را ببیند؛ سایر اپراتورها علاوه بر capability باید assignment فعال و منقضی‌نشده در همان صف داشته باشند.

## API درخواست‌دهنده
| Method | Path | رفتار |
| --- | --- | --- |
| POST | `/v1/support/tickets` | ایجاد تیکت و پیام اولیه؛ route صف در سرور تعیین می‌شود |
| GET | `/v1/support/tickets` | فقط تیکت‌های خود درخواست‌دهنده |
| GET | `/v1/support/tickets/:ticketId` | جزئیات و پیام‌های مشتری‌نما؛ بدون internal notes |
| POST | `/v1/support/tickets/:ticketId/messages` | پاسخ به تیکت با clientMessageId یکتا |
| POST | `/v1/support/chat/sessions` | ایجاد تیکت + session گفت‌وگو با وضعیت waiting_for_staff |
| GET | `/v1/support/chat/sessions/:sessionId/messages?after=0` | بازیابی پیام‌های بعد از sequence |
| POST | `/v1/support/chat/sessions/:sessionId/messages` | پیام پایدار و idempotent |
| POST | `/v1/support/chat/sessions/:sessionId/convert-to-ticket` | تبدیل session به ادامهٔ تیکت |

## API اپراتور
| Method | Path | مجوز |
| --- | --- | --- |
| GET | `/v1/staff/support/queues` | فقط صف‌هایی که اپراتور مجوز و assignment فعال دارد |
| GET | `/v1/staff/support/queues/:queueKey/tickets` | capability + assignment همان صف |
| GET | `/v1/staff/support/tickets/:ticketId` | دسترسی صف؛ internal notes فقط در این پاسخ |
| POST | `/v1/staff/support/tickets/:ticketId/assign` | support.ticket.assign + queue membership برای اپراتور مقصد |
| PATCH | `/v1/staff/support/tickets/:ticketId/status` | capability مدیریت همان صف و transition معتبر |
| POST | `/v1/staff/support/tickets/:ticketId/internal-notes` | capability یادداشت داخلی همان صف |
| POST | `/v1/staff/support/tickets/:ticketId/messages` | اپراتور assigned یا owner |
| GET/POST | `/v1/staff/support/chat/sessions/:sessionId/messages` | صف مجاز؛ ارسال فقط برای assignee یا owner |
| POST | `/v1/staff/support/chat/sessions/:sessionId/convert-to-ticket` | capability مدیریت همان صف |

## چرخه وضعیت
`open → assigned → waiting_for_user / waiting_for_staff → resolved → closed`.
انتقال به `assigned` فقط از endpoint تخصیص انجام می‌شود تا ticket بدون assignee به‌اشتباه assigned نشود. تیکت resolved با پیام جدید درخواست‌دهنده به waiting_for_staff برمی‌گردد؛ closed terminal است.

## دوام و idempotency
- ایجاد ticket با clientMessageId به‌عنوان request ID idempotent است؛ تکرار همان ID با payload متفاوت conflict می‌دهد.
- هر پیام ticket/chat یک clientMessageId و sequence دارد؛ retry همان پیام را دوباره ایجاد نمی‌کند.
- ACK فقط پس از commit پیام در DB برمی‌گردد.
- reconnect/poll با `after=sequence` پیام‌های ازدست‌رفته را بازیابی می‌کند.
- پیام‌ها، یادداشت‌های داخلی و audit events append-only هستند.
- internal notes در جدول جدا ذخیره می‌شوند و هیچ‌گاه در serializer مشتری قرار نمی‌گیرند.
- فایل‌های پیوست از این API قابل آپلود/دریافت نیستند تا storage و scanning امن اضافه شود.

## کنترل‌های امنیتی و تست‌های منفی
- هر query مشتری با requester_user_id همان نشست محدود می‌شود.
- هر query اپراتور با queue_key و capability/assignment همان صف محدود می‌شود.
- کاربر A نمی‌تواند ticket کاربر B را بخواند یا پاسخ دهد.
- مدیر جذب A نمی‌تواند ticket یا گزارش مدیر B را ببیند.
- اپراتور صف کاربران نمی‌تواند صف acquisition/finance را بخواند.
- internal notes برای مشتری غیرقابل‌دسترسی است.
- اپراتور قبل از پاسخ باید ticket به او تخصیص یافته باشد؛ owner با capability ویژه می‌تواند override کند.
- وضعیت assigned بدون ثبت assignment ممکن نیست.
- تغییر وضعیت با row lock و transition validation انجام می‌شود.
- write endpoints دارای rate limit مستقل هستند.
- تمام ایجاد/تغییرهای مهم support audit event ثبت می‌کنند.

## پیش‌نیازهای rollout
1. اعمال migration در Staging و اجرای دوبارهٔ migrationها.
2. اختصاص role و staff_queue_assignment به اپراتورها از مسیر کنترل‌شدهٔ owner؛ هیچ اپراتوری خودکار ایجاد نمی‌شود.
3. انتخاب و پیکربندی storage و malware scanner پیش از فعال‌سازی پیوست.
4. انتخاب transport push و notification provider برای تجربهٔ realtime؛ تا آن زمان polling تنها مسیر است.
5. تصویب ساعات کاری و SLA؛ تا آن زمان هیچ زمان پاسخ وعده داده نمی‌شود.
6. اجرای E2E تست دسترسی، concurrency، reconnect، duplicate message و تست >1000 کاربر مجازی در Staging.
