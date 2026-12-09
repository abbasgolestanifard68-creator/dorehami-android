import { checkPassword } from '../lib/validators';

export function PasswordRules({ password }: { password: string }) {
  const c = checkPassword(password);
  const rules: [boolean, string][] = [
    [c.longEnough, 'حداقل ۱۲ نویسه'],
    [c.hasLower, 'یک حرف کوچک انگلیسی (a-z)'],
    [c.hasUpper, 'یک حرف بزرگ انگلیسی (A-Z)'],
    [c.hasDigit, 'یک عدد انگلیسی (0-9)'],
    [c.hasSymbol, 'یک علامت مانند ! @ # $ % &'],
  ];
  return (
    <ul className="rules" aria-live="polite">
      {rules.map(([ok, text]) => (
        <li key={text} className={ok ? 'ok' : 'no'}>
          {ok ? '✓' : '✗'} {text}
        </li>
      ))}
    </ul>
  );
}
