import { useState, type FormEvent } from 'react';
import { ApiException, login } from '../lib/api';
import { installationId, saveSession, type Session } from '../lib/session';

interface Props {
  notice?: string;
  onLoggedIn: (s: Session) => void;
  onRegister: () => void;
}

export function Login({ notice, onLoggedIn, onRegister }: Props) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await login(username.trim(), password, installationId());
      const s: Session = {
        accessToken: r.accessToken,
        refreshToken: r.refreshToken,
        username: r.username,
        firstName: r.firstName,
        lastName: r.lastName,
      };
      saveSession(s);
      onLoggedIn(s);
    } catch (err) {
      setError(err instanceof ApiException ? err.message : 'خطای نامشخص؛ دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="card">
      <h1>دورهمی</h1>
      {notice && <p className="notice">{notice}</p>}
      <form onSubmit={submit}>
        <label>
          نام کاربری
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" dir="ltr" required />
        </label>
        <label>
          رمز عبور
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" dir="ltr" required />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy || !username.trim() || !password}>
          {busy ? '…' : 'ورود'}
        </button>
      </form>
      <button type="button" className="link" onClick={onRegister}>
        ساخت حساب جدید
      </button>
    </main>
  );
}
