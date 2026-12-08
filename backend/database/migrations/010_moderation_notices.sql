-- Reusable, reviewed warning templates and immutable in-app notices.
CREATE TABLE IF NOT EXISTS moderation_notice_templates (
  code varchar(40) PRIMARY KEY,
  title varchar(120) NOT NULL,
  body text NOT NULL CHECK (char_length(body) BETWEEN 10 AND 3000),
  severity varchar(16) NOT NULL CHECK (severity IN ('reminder','warning','final_warning')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO moderation_notice_templates(code,title,body,severity) VALUES
('community_reminder','یادآوری قوانین دورهمی','سلام. به شما یادآوری می‌کنیم که رعایت احترام متقابل و قوانین دورهمی برای حفظ فضای امن و دوستانه ضروری است. لطفاً در ادامه گفتگوها این موارد را رعایت کنید.','reminder'),
('respectful_conduct','تذکر درباره رفتار نامناسب','سلام. گزارشی درباره رفتاری از حساب شما بررسی شده است. از شما درخواست می‌کنیم از توهین، مزاحمت و رفتار آزاردهنده خودداری کنید و در گفتگوها احترام دیگران را رعایت کنید.','warning'),
('harassment_warning','اخطار درباره مزاحمت یا آزار','سلام. پس از بررسی گزارش ثبت‌شده، رفتار منتسب به حساب شما مغایر با قواعد منع مزاحمت و آزار تشخیص داده شده است. تکرار این رفتار می‌تواند به اقدامات محدودکننده مطابق قوانین دورهمی منجر شود.','warning'),
('threats_impersonation_warning','اخطار درباره تهدید یا جعل هویت','سلام. رفتار بررسی‌شده در این پرونده از نظر امنیت کاربران جدی است. تهدید، ارعاب یا جعل هویت در دورهمی مجاز نیست. لطفاً فوراً این رفتار را متوقف کنید.','final_warning'),
('final_policy_warning','آخرین تذکر پیش از اقدام محدودکننده','سلام. این پیام آخرین تذکر درباره رعایت قوانین دورهمی است. در صورت تکرار تخلف تأییدشده، ممکن است مطابق مقررات برنامه محدودیت‌هایی برای حساب شما اعمال شود. امکان ثبت اعتراض از مسیر پشتیبانی و امنیت برنامه وجود دارد.','final_warning')
ON CONFLICT (code) DO UPDATE SET title=EXCLUDED.title,body=EXCLUDED.body,severity=EXCLUDED.severity,active=true,updated_at=now();

CREATE TABLE IF NOT EXISTS moderation_user_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  report_id uuid NOT NULL REFERENCES user_reports(id) ON DELETE RESTRICT,
  template_code varchar(40) NOT NULL REFERENCES moderation_notice_templates(code) ON DELETE RESTRICT,
  title_snapshot varchar(120) NOT NULL,
  body_snapshot text NOT NULL CHECK (char_length(body_snapshot) BETWEEN 10 AND 3000),
  sent_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sent_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_moderation_notices_user_sent ON moderation_user_notices(user_id,sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_moderation_notices_report ON moderation_user_notices(report_id,sent_at DESC);
COMMENT ON TABLE moderation_user_notices IS 'Immutable in-app moderation notices; sending a notice is not itself a new confirmed violation or restriction.';
