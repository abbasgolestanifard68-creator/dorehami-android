import { useState } from 'react';
import { Home } from './screens/Home';
import { Login } from './screens/Login';
import { Register } from './screens/Register';
import { loadSession, type Session } from './lib/session';

type View = 'login' | 'register';

export default function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [view, setView] = useState<View>('login');
  const [notice, setNotice] = useState<string | undefined>(undefined);

  if (session) {
    return <Home session={session} onLogout={() => setSession(null)} />;
  }
  if (view === 'register') {
    return (
      <Register
        onBack={() => setView('login')}
        onRegistered={(username) => {
          setNotice(`حساب شما ساخته شد. حالا با نام کاربری ${username} وارد شوید.`);
          setView('login');
        }}
      />
    );
  }
  return <Login notice={notice} onLoggedIn={setSession} onRegister={() => setView('register')} />;
}
