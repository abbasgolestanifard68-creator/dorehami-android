import { useMemo, useState } from 'react';
import { MONTH_NAMES, firstWeekday, format, isAfter, monthLength, today, toPersianDigits, type Ymd } from '../lib/jalali';

const WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج']; // شنبه تا جمعه

interface Props {
  value: Ymd | null;
  onChange: (v: Ymd) => void;
}

/** انتخاب تاریخ تولد شمسی از روی تقویم (سال، ماه، جدول روزها). روزهای آینده غیرفعال‌اند. */
export function JalaliDatePicker({ value, onChange }: Props) {
  const now = useMemo(() => today(), []);
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(value?.y ?? now.y - 25);
  const [month, setMonth] = useState(value?.m ?? 1);

  const years = useMemo(() => {
    const out: number[] = [];
    for (let y = now.y; y >= 1300; y -= 1) out.push(y);
    return out;
  }, [now.y]);

  const len = monthLength(year, month);
  const offset = firstWeekday(year, month);
  const cells: (number | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: len }, (_, i) => i + 1),
  ];
  const selectedDay = value && value.y === year && value.m === month ? value.d : null;

  function pick(d: number) {
    onChange({ y: year, m: month, d });
    setOpen(false);
  }

  return (
    <div className="jalali">
      <button type="button" className="secondary" onClick={() => setOpen(!open)} aria-expanded={open}>
        {value ? `تاریخ تولد: ${toPersianDigits(format(value.y, value.m, value.d))}` : 'تاریخ تولد (شمسی) را انتخاب کنید'}
      </button>
      {open && (
        <div className="jalali-panel" role="dialog" aria-label="انتخاب تاریخ تولد">
          <div className="row">
            <select aria-label="سال" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {toPersianDigits(String(y))}
                </option>
              ))}
            </select>
            <select aria-label="ماه" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTH_NAMES.map((n, i) => (
                <option key={n} value={i + 1}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="grid weekdays">
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>
          <div className="grid">
            {cells.map((d, i) =>
              d === null ? (
                <span key={`empty-${i}`} />
              ) : (
                <button
                  type="button"
                  key={d}
                  className={d === selectedDay ? 'day selected' : 'day'}
                  disabled={isAfter({ y: year, m: month, d }, now)}
                  onClick={() => pick(d)}
                >
                  {toPersianDigits(String(d))}
                </button>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}
