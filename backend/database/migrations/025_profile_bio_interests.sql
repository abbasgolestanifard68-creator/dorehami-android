-- Optional registration bio and normalized, selectable interest taxonomy.
-- Catalog entries are seeded once; later administrative edits are preserved.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS bio varchar(300);

CREATE TABLE IF NOT EXISTS interest_catalog (
  interest_code varchar(32) PRIMARY KEY,
  label_fa varchar(64) NOT NULL,
  icon varchar(16) NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (interest_code ~ '^[a-z][a-z0-9_]{1,31}$')
);

INSERT INTO interest_catalog (interest_code, label_fa, icon, sort_order) VALUES
  ('sports', 'ورزش', '⚽', 10),
  ('music', 'موسیقی', '🎵', 20),
  ('movies', 'فیلم و سریال', '🎬', 30),
  ('books', 'کتاب و مطالعه', '📚', 40),
  ('travel', 'سفر و گردش', '✈️', 50),
  ('technology', 'فناوری', '💻', 60),
  ('cooking', 'آشپزی', '🍳', 70),
  ('art', 'هنر و طراحی', '🎨', 80),
  ('gaming', 'بازی و سرگرمی', '🎮', 90),
  ('fitness', 'تناسب اندام', '🏋️', 100),
  ('nature', 'طبیعت', '🌿', 110),
  ('photography', 'عکاسی', '📷', 120),
  ('business', 'کسب‌وکار', '💼', 130),
  ('education', 'آموزش', '🎓', 140),
  ('cars', 'خودرو', '🚗', 150),
  ('pets', 'حیوانات', '🐾', 160),
  ('fashion', 'مد و پوشاک', '👕', 170),
  ('food', 'غذا و کافه', '☕', 180),
  ('entrepreneurship', 'کارآفرینی', '🚀', 190),
  ('volunteering', 'فعالیت اجتماعی', '🤝', 200)
ON CONFLICT (interest_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_interests (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  interest_code varchar(32) NOT NULL REFERENCES interest_catalog(interest_code) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, interest_code)
);

CREATE INDEX IF NOT EXISTS idx_user_interests_code_user
  ON user_interests (interest_code, user_id);

COMMENT ON COLUMN users.bio IS 'Optional user-written profile biography, maximum 300 characters.';
COMMENT ON TABLE interest_catalog IS 'Admin-manageable interest taxonomy; seeded defaults are inserted without overwriting later edits.';
COMMENT ON TABLE user_interests IS 'Normalized many-to-many user interest selections.';
