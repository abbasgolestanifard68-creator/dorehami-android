import { logout } from '../lib/api';
import { clearSession, type Session } from '../lib/session';

export function Home({ session, onLogout }: { session: Session; onLogout: () => void }) {
  async function exit() {
    try {
      await logout(session.accessToken); // اگر شبکه قطع باشد، همچنان نشست محلی پاک می‌شود
    } catch {
      /* نادیده */
    }
    clearSession();
    onLogout();
  }

  const name = `${session.firstName} ${session.lastName}`.trim() || session.username;
  return (
    <main className="card">
      <h1>خوش آمدید، {name}</h1>
      <p>نسخهٔ وب دورهمی آزمایشی است. گفتگو، دوستان و گروه‌ها بعد از آماده شدن سرور آزمایشی (Staging) اضافه می‌شوند.</p>
      <button type="button" onClick={exit}>
        خروج
      </button>
    </main>
  );
}
