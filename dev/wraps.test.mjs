import test from 'node:test';
import assert from 'node:assert/strict';
const { monthOf, monthStats, monthsWithTicks } = await import('../site/wraps.js');
const C = [['read', 'Read', 5], ['verse', 'Verse', 30]];
test('weeks count in the month that holds their Thursday', () => {
  assert.equal(monthOf('2026-12-28'), '2026-12'); // Thursday is 31 December
  assert.equal(monthOf('2026-11-30'), '2026-12'); // Thursday is 3 December
  assert.equal(monthOf('2027-01-25'), '2027-01');
});
test('month totals', () => {
  const w = { '2026-11-30': { read: 2 }, '2026-12-21': { read: 7, verse: 1 }, '2027-01-04': { read: 0 } };
  const s = monthStats(w, '2026-12', C);
  assert.deepEqual([s.total, s.best, s.active, s.counts.map(c => c.n)], [75, 65, 2, [9, 1]]);
  assert.deepEqual(monthsWithTicks(w, C), ['2026-12']);
});
