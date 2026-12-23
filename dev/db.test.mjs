import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, rpc } from './db.mjs';

const db = await openDb();
const invite = (await db.query('select invite_code c from private.settings')).rows[0].c;
const week = (await db.query("select date_trunc('week', now() at time zone 'utc')::date::text w")).rows[0].w;
const join = name => rpc(db, 'join_board', { p_invite: invite, p_name: name });
const board = s => rpc(db, 'get_board', { p_secret: s });
const tick = (s, kind, count, w = week) => rpc(db, 'set_tick', { p_secret: s, p_week: w, p_kind: kind, p_count: count });
const a = await join('  Ada   B '), b = await join('Ben');

test('joining needs the invite code and a usable, unused name', async () => {
  await assert.rejects(rpc(db, 'join_board', { p_invite: 'x', p_name: 'Eve' }), /bad_invite/);
  await assert.rejects(rpc(db, 'join_board', { p_invite: null, p_name: 'Eve' }), /bad_invite/);
  await assert.rejects(join('  '), /bad_name/);
  await assert.rejects(join('x'.repeat(41)), /bad_name/);
  await assert.rejects(join('ada b'), /name_taken/);
  assert.equal((await board(a)).members[0].name, 'Ada B');
});
test('ticks change only the caller', async () => {
  await tick(a, 'read', 3); await tick(a, 'read', 4); await tick(a, 'fast', 1);
  const r = await board(b);
  assert.deepEqual(r.members.map(m => m.weeks), [{ [week]: { read: 4, fast: 1 } }, {}]);
  assert.equal(r.me, r.members[1].id);
});
test('bad ticks are refused', async () => {
  for (const [k, n] of [['read', 8], ['verse', 2], ['read', -1], ['read', null], ['nope', 1]])
    await assert.rejects(tick(a, k, n), /bad_count/);
  for (const w of ['2026-01-05', '2099-01-05', null]) await assert.rejects(tick(a, 'read', 1, w), /bad_week/);
});
test('unknown keys see and change nothing', async () => {
  for (const s of ['', null, 'nope', invite]) {
    await assert.rejects(board(s), /unknown_member/);
    await assert.rejects(tick(s, 'read', 1), /unknown_member/);
    await assert.rejects(rpc(db, 'leave_board', { p_secret: s }), /unknown_member/);
  }
});
test('the public role cannot reach tables or helpers', async () => {
  for (const q of ['select * from private.members', 'select * from private.settings', 'delete from private.ticks', "select private.hash('x')"])
    await assert.rejects(db.transaction(async tx => { await tx.exec('set local role anon'); await tx.query(q); }), /permission denied/);
});
test('responses never include keys', async () => {
  const s = JSON.stringify(await board(a));
  assert.ok(!s.includes(a) && !s.includes(b) && !s.includes('hash'));
});
test('only the owner, the first to join, changes the songs', async () => {
  const add = (s, kind, yt, title = 'Song') => rpc(db, 'add_song', { p_secret: s, p_kind: kind, p_yt: yt, p_title: title });
  assert.deepEqual([(await board(a)).owner, (await board(b)).owner], [true, false]);
  await add(a, 'video', 'abcdefghi_-'); await add(a, 'playlist', 'PLabcdefghijklmnop', ' Mix ');
  await assert.rejects(add(a, 'video', 'abcdefghi_-'), /song_exists/);
  for (const [k, y, t] of [['video', 'short'], ['video', 'abc"efghi_-'], ['film', 'abcdefghi_-'], ['video', 'bbbbbbbbbbb', ' '], ['video', null]])
    await assert.rejects(add(a, k, y, t), /bad_song/);
  const { songs } = await board(b);
  assert.deepEqual(songs.map(s => s.title), ['Song', 'Mix']);
  await assert.rejects(add(b, 'video', 'ccccccccccc'), /owner_only/);
  await assert.rejects(rpc(db, 'remove_song', { p_secret: b, p_id: songs[0].id }), /owner_only/);
  await assert.rejects(add('nope', 'video', 'ccccccccccc'), /unknown_member/);
  await rpc(db, 'remove_song', { p_secret: a, p_id: songs[0].id });
  assert.equal((await board(b)).songs.length, 1);
});
test('rename, limit and leave', async () => {
  await assert.rejects(rpc(db, 'rename_me', { p_secret: b, p_name: 'ADA B' }), /name_taken/);
  await rpc(db, 'rename_me', { p_secret: b, p_name: 'Benjamin' });
  await db.exec('update private.settings set max_members = 2');
  await assert.rejects(join('Cy'), /board_full/);
  await rpc(db, 'leave_board', { p_secret: a });
  assert.deepEqual((await board(b)).members.map(m => m.name), ['Benjamin']);
  assert.equal((await db.query('select count(*)::int n from private.ticks')).rows[0].n, 0);
});
