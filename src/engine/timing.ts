// Time-based checks. All times are evaluated in the owners' time zone.

export interface LocalTime {
  weekday: number; // 0 Sunday .. 6 Saturday
  hour: number; // 0..23
  isoDate: string; // YYYY-MM-DD
}

export function localTime(at: Date, timeZone: string): LocalTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return {
    weekday: days.indexOf(get('weekday')),
    hour: Number(get('hour')),
    isoDate: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

/** Working hours are 09:00 to 17:00, Monday to Thursday, plus Friday before 12:00. */
export function isRiskyHour(t: LocalTime): string | null {
  if (t.weekday === 0 || t.weekday === 6) return 'weekend';
  if (t.hour < 9 || t.hour >= 17) return 'outside working hours';
  if (t.weekday === 5 && t.hour >= 12) return 'Friday afternoon';
  return null;
}

/** True if the next working day after `isoDate` is a public holiday. */
export function dayBeforeHoliday(isoDate: string, holidays: string[]): boolean {
  const d = new Date(`${isoDate}T12:00:00Z`);
  for (let i = 1; i <= 3; i++) {
    const next = new Date(d.getTime() + i * 86_400_000);
    const iso = next.toISOString().slice(0, 10);
    const wd = next.getUTCDay();
    if (holidays.includes(iso)) return true;
    if (wd !== 0 && wd !== 6) return false; // reached a normal working day
  }
  return false;
}
