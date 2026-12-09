import { useState, type FormEvent } from 'react';
import { JalaliDatePicker } from '../components/JalaliDatePicker';
import { PasswordRules } from '../components/PasswordRules';
import { ApiException, register } from '../lib/api';
import { toGregorianString, type Ymd } from '../lib/jalali';
import { installationId } from '../lib/session';
import {
  isAtLeastAge, isStrongPassword, isValidInstagram, isValidUsername, parseIsoDate,
} from '../lib/validators';

interface Props {
  onRegistered: (username: string) => void;
  onBack: () => void;
}

export function Register({ onRegistered, onBack }: Props) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [instagram, setInstagram] = useState('');
  const [birth, setBirth] = useState<Ymd | null>(null);
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const iso = birth ? toGregorianString(birth.y, birth.m, birth.d) : null;
  const insta = instagram.trim().replace(/^@/, '');
  const valid =
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    isValidUsername(username.trim()) &&
    isStrongPassword(password) &&
    iso !== null &&
    (insta === '' || isValidInstagram(insta)) &&
    terms;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!iso || !parseIsoDate(iso)) {
      setError('تاریخ تولد معتبر نیست؛ دوباره انتخاب کنید.');
      return;
    }
    if (!isAtLeastAge(iso, 18)) {
      setError('ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await register({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        username: username.trim(),
        password,
        dateOfBirth: iso,
        installationId: installationId(),
        ...(gender ? { gender } : {}),
        ...(insta ? { instagramId: insta } : {}),
      });
      onRegistered(username.trim());
    } catch (err) {
      setError(err instanceof ApiException ? err.message : 'خطای نامشخص؛ دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="card">
      <h1>ساخت حساب دورهمی</h1>
      <form onSubmit={submit}>
        <label>
          نام
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={80} autoComplete="given-name" required />
        </label>
        <label>
          نام خانوادگی
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={80} autoComplete="family-name" required />
        </label>
        <label>
          نام کاربری (انگلیسی، ۳ تا ۳۰ نویسه، حرف، عدد یا _)
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" dir="ltr" required />
        </label>
        <label>
          رمز عبور
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" dir="ltr" required />
        </label>
        <PasswordRules password={password} />
        <JalaliDatePicker value={birth} onChange={setBirth} />
        <fieldset>
          <legend>جنسیت (اختیاری)</legend>
          <label className="inline">
            <input type="radio" name="gender" checked={gender === 'male'} onChange={() => setGender('male')} /> مرد
          </label>
          <label className="inline">
            <input type="radio" name="gender" checked={gender === 'female'} onChange={() => setGender('female')} /> زن
          </label>
          <label className="inline">
            <input type="radio" name="gender" checked={gender === ''} onChange={() => setGender('')} /> ترجیح می‌دهم نگویم
          </label>
        </fieldset>
        <label>
          آیدی اینستاگرام (اختیاری)
          <input value={instagram} onChange={(e) => setInstagram(e.target.value)} dir="ltr" />
        </label>
        <label className="inline">
          <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /> قوانین را می‌پذیرم
        </label>
        <p className="hint">ثبت‌نام فقط برای افراد ۱۸ سال به بالا امکان‌پذیر است.</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || !valid}>
          {busy ? '…' : 'ساخت حساب'}
        </button>
      </form>
      <button type="button" className="link" onClick={onBack} disabled={busy}>
        بازگشت به ورود
      </button>
    </main>
  );
}
