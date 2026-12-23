// In-memory Postgres with the real schema and Supabase's roles, for tests and local preview.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
export async function openDb() {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; grant usage on schema public to anon;');
  for (const f of ['schema.sql', '002_study_songs.sql']) await db.exec(await readFile(new URL('../db/' + f, import.meta.url), 'utf8'));
  return db;
}
const ARGS = {
  join_board: ['p_invite', 'p_name'], get_board: ['p_secret'],
  set_tick: ['p_secret', 'p_week', 'p_kind', 'p_count'],
  rename_me: ['p_secret', 'p_name'], leave_board: ['p_secret'],
  add_song: ['p_secret', 'p_kind', 'p_yt', 'p_title'], remove_song: ['p_secret', 'p_id'],
};
// Calls a function the way the public API does: as the anon role.
export async function rpc(db, fn, body) {
  const names = ARGS[fn];
  if (!names) throw new Error('no such function');
  return db.transaction(async tx => {
    await tx.exec('set local role anon');
    const r = await tx.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`)}) as v`, names.map(n => body[n]));
    return r.rows[0].v;
  });
}
