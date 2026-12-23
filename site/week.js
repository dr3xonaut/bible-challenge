// Weeks, points and streaks. Weeks start on Monday, in the viewer's own time zone.
// [kind, label, points, unit, weekly maximum]. The maximums are also enforced in db/schema.sql.
export const CHALLENGES = [
  ['read', 'Read your plan', 5, 'per day, up to 7', 7],
  ['verse', 'Say the memory verse from memory', 30, 'once', 1],
  ['fast', 'Keep a fast', 20, 'per fast', 7],
  ['pray', 'Pray for 20 minutes', 10, 'per session', 14],
  ['share', 'Share an insight with someone', 10, 'per share', 7],
];
export const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function monday(now = new Date()) {
  const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d;
}
export const points = counts => CHALLENGES.reduce((sum, [kind, , p]) => sum + (counts?.[kind] || 0) * p, 0);
// A week still in progress never breaks a streak.
export function streak(weeks, now) {
  const d = monday(now); let n = 0;
  if (!points(weeks[ymd(d)])) d.setDate(d.getDate() - 7);
  while (points(weeks[ymd(d)])) { n++; d.setDate(d.getDate() - 7); }
  return n;
}
