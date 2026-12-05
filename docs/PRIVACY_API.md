# تنظیمات حریم خصوصی دورهمی

این سند قرارداد تنظیمات حریم خصوصی اضافه‌شده در شاخه توسعه پیام‌رسانی/ایمنی را توضیح می‌دهد. مقدار پیش‌فرض تمام visibilityها برای حساب‌های موجود و جدید `everyone` است، مگر اینکه تصمیم محصول دیگری ثبت شود.

## API

همه مسیرها زیر prefix نسخه‌دار `/v1` هستند و به Access Token معتبر نیاز دارند.

### درخواست دوستی

- `GET /friends/privacy`
- `PATCH /friends/privacy`

مقدار `friendRequestVisibility`: `everyone`، `friends_of_friends` یا `nobody`.

### پیام خصوصی و تماس

- `GET /users/privacy/messaging`
- `PATCH /users/privacy/messaging`

فیلدهای اجباری در PATCH:
- `directMessageVisibility`
- `callVisibility`

مقادیر هر دو: `everyone`، `friends_only` یا `nobody`.

**Enforcement:** شروع گفت‌وگوی مستقیم و هر ارسال پیام مستقیم، تنظیم گیرنده را در سمت سرور بررسی می‌کند. در حالت `friends_only` باید رابطه دوستی پذیرفته‌شده و فعال وجود داشته باشد. هر block در هر یک از دو جهت، پیام مستقیم را رد می‌کند. بررسی‌ها در تراکنش و با advisory lock مشترک با عملیات block/دوستی انجام می‌شود تا race ایجاد نشود.

تنظیم تماس ذخیره می‌شود، اما تا پیاده‌سازی ماژول تماس، enforcement عملیاتی ندارد.

### وضعیت آنلاین، آیدی اینستاگرام و فهرست بینندگان استوری

- `GET /users/privacy/profile`
- `PATCH /users/privacy/profile`

فیلدهای اجباری:
- `onlineStatusVisibility`
- `instagramVisibility`
- `storyViewerListVisibility`

مقادیر هرکدام: `everyone`، `friends_only` یا `nobody`.

این تنظیمات در PostgreSQL ذخیره می‌شوند؛ enforcement در endpointهای نمایش وضعیت آنلاین، پروفایل و Stories باید هم‌زمان با پیاده‌سازی آن ماژول‌ها اضافه شود. در حال حاضر backend Stories و سرویس آنلاین وجود ندارد.

## مرزهای محصول

- نمایش آیدی اینستاگرام اختیاری است؛ یکتایی آن case-insensitive است، اما مالکیت حساب اینستاگرام تأیید نمی‌شود.
- Stories طبق تصمیم محصول فقط برای دوستان متقابل/مخاطبان مجاز قابل مشاهده است و ۲۴ ساعت پس از انتشار موفق منقضی می‌شود؛ ماژول Stories هنوز عملیاتی نیست.
- تنظیمات visibility جایگزین block نیستند؛ block در هر دو جهت برای پیام خصوصی اولویت دارد.
- هیچ‌یک از تنظیمات به معنی جمع‌آوری یا بارگذاری دفترچه تلفن نیست.
