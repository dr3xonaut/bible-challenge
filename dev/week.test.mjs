import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from './db.mjs';
import { CHALLENGES, monday, points, streak, ymd } from '../site/week.js';
const now = new Date(2026, 11, 28, 9); // a Monday
test('weeks start on Monday, across month and year ends', () => {
  assert.equal(ymd(monday(new Date(2026, 11, 28, 0, 0))), '2026-12-28');
  assert.equal(ymd(monday(new Date(2026, 11, 27, 23, 59))), '2026-12-21');
  assert.equal(ymd(monday(new Date(2027, 0, 1))), '2026-12-28');
});
test('points', () => {
  assert.equal(points({ read: 7, verse: 1, fast: 1, pray: 2, share: 1 }), 115);
  assert.equal(points(undefined), 0);
});
test('a streak survives Monday morning, grows with a tick, and ends after a missed week', () => {
  const past = { '2026-12-21': { read: 1 }, '2026-12-14': { pray: 1 } };
  assert.equal(streak(past, now), 2);
  assert.equal(streak({ ...past, '2026-12-28': { read: 1 } }, now), 3);
  assert.equal(streak({ ...past, '2026-12-28': { read: 0 } }, now), 2);
  assert.equal(streak({ '2026-12-14': { read: 7 } }, now), 0);
  assert.equal(streak({}, now), 0);
});
test('the page and the database agree on challenges and limits', async () => {
  const { rows } = await (await openDb()).query('select kind, max_count from private.challenges');
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.kind, r.max_count])), Object.fromEntries(CHALLENGES.map(c => [c[0], c[4]])));
});
