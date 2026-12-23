import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { initStudy } from './study.js';
import { initWraps } from './wraps.js';

// [kind, label, points, unit, weekly maximum]. The maximums are also enforced in db/schema.sql.
const CHALLENGES = [
  ['read', 'Read your plan', 5, 'per day, up to 7', 7],
  ['verse', 'Say the memory verse from memory', 30, 'once', 1],
  ['fast', 'Keep a fast', 20, 'per fast', 7],
  ['pray', 'Pray for 20 minutes', 10, 'per session', 14],
  ['share', 'Share an insight with someone', 10, 'per share', 7],
];
// One verse per week, by Monday. After the last one, the list starts again.
const VERSES = [
  ['2026-12-21', 'Luke 2:11', 'For unto you is born this day in the city of David a Saviour, which is Christ the Lord.'],
  ['2026-12-28', 'Romans 5:8', 'But God commendeth his love toward us, in that, while we were yet sinners, Christ died for us.'],
  ['2027-01-04', 'Romans 12:2', 'And be not conformed to this world: but be ye transformed by the renewing of your mind, that ye may prove what is that good, and acceptable, and perfect, will of God.'],
  ['2027-01-11', 'Romans 8:28', 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.'],
  ['2027-01-18', 'Proverbs 3:5–6', 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.'],
  ['2027-01-25', 'Romans 1:16', 'For I am not ashamed of the gospel of Christ: for it is the power of God unto salvation to every one that believeth; to the Jew first, and also to the Greek.'],
  ['2027-02-01', 'Luke 9:23', 'And he said to them all, If any man will come after me, let him deny himself, and take up his cross daily, and follow me.'],
  ['2027-02-08', 'Romans 15:13', 'Now the God of hope fill you with all joy and peace in believing, that ye may abound in hope, through the power of the Holy Ghost.'],
];
const ERRORS = {
  bad_invite: 'This invite link is not valid. Ask for a new one.',
  name_taken: 'That name is taken. If it is yours, open your personal link instead. Otherwise pick another.',
  bad_name: 'Enter a name of 1 to 40 characters.',
  board_full: 'This board is full.',
  bad_week: 'The week has changed. Reload the page, then tick again.',
  song_exists: 'That song is already on the list.',
  bad_song: 'That song could not be added. Check the link and the title.',
  too_many_songs: 'The list is full. Remove a song first.',
  owner_only: 'Only the board owner can change the songs.',
  unknown_member: 'You are no longer on this board. Ask for an invite link to join again.',
};
const REFRESH_MS = 20000, SAVE_DELAY_MS = 350;

const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
const points = w => CHALLENGES.reduce((sum, [k, , p]) => sum + (w?.[k] || 0) * p, 0);

const store = {
  get() { try { return localStorage.getItem('bible-challenge-key'); } catch { return null; } },
  set(v) { try { v ? localStorage.setItem('bible-challenge-key', v) : localStorage.removeItem('bible-challenge-key'); } catch { /* private mode: the personal link still works */ } },
};

async function call(fn, body, keepalive = false) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST', keepalive, body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY },
      signal: AbortSignal.timeout(15000),
    });
  } catch { throw new Error('offline'); }
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(data?.message || 'server');
  return data;
}

// ---- state ----
let key = null, invite = null, board = null, view = 'week', week = ymd(monday());
let changes = 0;             // goes up on every tick and save, so an older board response is never shown
const pending = new Map();   // kind -> {week, count, timer, sending}: ticks not yet saved

const mine = () => board?.members.find(m => m.id === board.me);
const savedCount = (kind, wk) => mine()?.weeks[wk]?.[kind] || 0;
const countOf = kind => pending.get(kind)?.week === week ? pending.get(kind).count : savedCount(kind, week);
// Saved weeks, with this member's unsaved ticks on top.
function weeksOf(m) {
  if (m.id !== board.me || !pending.size) return m.weeks;
  const out = { ...m.weeks };
  for (const [kind, p] of pending) out[p.week] = { ...out[p.week], [kind]: p.count };
  return out;
}
// A week still in progress never breaks a streak.
function streak(weeks) {
  const d = monday(); let n = 0;
  if (!points(weeks[ymd(d)])) d.setDate(d.getDate() - 7);
  while (points(weeks[ymd(d)])) { n++; d.setDate(d.getDate() - 7); }
  return n;
}

// ---- saving ticks ----
function bump(kind, by, max) {
  const next = Math.max(0, Math.min(max, countOf(kind) + by));
  if (!board || next === countOf(kind)) return;
  let p = pending.get(kind);
  if (!p || p.week !== week) { if (p) { clearTimeout(p.timer); send(kind, p); } p = { week }; pending.set(kind, p); }
  p.count = next; changes++;
  clearTimeout(p.timer); p.timer = setTimeout(() => save(kind, p), SAVE_DELAY_MS);
  render();
}
const send = (kind, p, keepalive) => call('set_tick', { p_secret: key, p_week: p.week, p_kind: kind, p_count: p.count }, keepalive).catch(() => {});
async function save(kind, p) {
  if (p.sending) return;     // the running save picks up the newest count when it finishes
  p.sending = true;
  let failed = null;
  try {
    for (let sent; sent !== p.count;) {
      sent = p.count;
      await call('set_tick', { p_secret: key, p_week: p.week, p_kind: kind, p_count: sent });
      const m = mine(); if (m) (m.weeks[p.week] ??= {})[kind] = sent;
    }
  } catch (e) { failed = e; }
  clearTimeout(p.timer); p.sending = false; changes++;
  if (pending.get(kind) === p) pending.delete(kind);
  if (failed?.message === 'unknown_member') return showJoin(ERRORS.unknown_member);
  status(failed ? ERRORS[failed.message] || 'That tick was not saved, so it has been undone. Check your connection and try again.' : '');
  render();
}
// Closing the page must not lose a tick that is still waiting to be sent.
addEventListener('pagehide', () => { for (const [kind, p] of pending) { clearTimeout(p.timer); send(kind, p, true); } });
// If the page comes back from the browser's cache, finish those saves normally.
addEventListener('pageshow', e => { if (e.persisted) { for (const [kind, p] of pending) save(kind, p); refresh(); } });

// ---- loading ----
async function refresh() {
  if (!key) return;
  const at = changes, asKey = key;
  try {
    const b = await call('get_board', { p_secret: key });
    if (at !== changes || asKey !== key) return;
    if (!board) status('');
    board = b; showBoard(); status('', 'load');
  } catch (e) {
    if (asKey !== key) return;
    if (e.message === 'unknown_member') showJoin(ERRORS.unknown_member);
    else status(board ? 'Reconnecting. The board may be out of date.' : 'The board could not load. Trying again shortly.', 'load');
  }
}
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

// ---- drawing ----
const messages = {};
function status(text, slot = 'save') {
  messages[slot] = text;
  const t = messages.save || messages.load || '';
  if ($('#status').textContent !== t) $('#status').textContent = t;
  $('#status').hidden = !t;
}
function showJoin(message = '') {
  key = null; board = null; changes++;
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear(); study.end(); wraps.close();
  $('#app').hidden = true; $('#join').hidden = false;
  $('#join-form').hidden = !invite; $('#no-invite').hidden = !!invite;
  status(message); status('', 'load');
}
function showBoard() {
  $('#join').hidden = true; $('#app').hidden = false;
  const base = location.origin + location.pathname;
  $('#lnk').textContent = `${base}#join=${board.invite}`;
  render(); study.update(board.songs, board.owner);
}
function verse() {
  const weeks = Math.round((monday() - new Date(VERSES[0][0] + 'T00:00:00')) / 6048e5);
  return VERSES[((weeks % VERSES.length) + VERSES.length) % VERSES.length];
}
function buildMine() {
  for (const [kind, label, p, unit, max] of CHALLENGES) {
    const row = el('div', 'ch'), text = el('div'), ctr = el('div', 'ctr');
    text.append(el('b', '', label), el('small', '', `${p} points ${unit}`));
    const minus = el('button', '', '−'), n = el('span', '', '0'), plus = el('button', '', '+');
    minus.type = plus.type = 'button';
    minus.setAttribute('aria-label', 'One less: ' + label); plus.setAttribute('aria-label', 'One more: ' + label);
    minus.onclick = () => bump(kind, -1, max); plus.onclick = () => bump(kind, 1, max);
    n.setAttribute('aria-live', 'polite');
    Object.assign(row.dataset, { kind, max });
    ctr.append(minus, n, plus); row.append(text, ctr); $('#mine').append(row);
  }
}
let message = '';
function render() {
  week = ymd(monday());
  const start = monday(), end = monday(); end.setDate(end.getDate() + 6);
  const day = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  $('#wk').textContent = `${day(start)} – ${day(end)}`;
  const [, ref, words] = verse();
  $('#vref').textContent = ref; $('#vtext').textContent = words;
  if (!board) return;

  // Keep the member's own edits to the invite message.
  const text = `Join me in a weekly Bible challenge. We log reading, the memory verse, fasting, prayer and sharing, and a small leaderboard keeps us going. This week's verse is ${ref}.\n\nOpen this link, add your name and tick your first one: ${$('#lnk').textContent}`;
  if ($('#msg').value === message) $('#msg').value = text;
  message = text;

  for (const row of $('#mine').children) {
    const n = countOf(row.dataset.kind), [minus, plus] = row.querySelectorAll('button');
    row.querySelector('span').textContent = n;
    minus.setAttribute('aria-disabled', n <= 0); plus.setAttribute('aria-disabled', n >= +row.dataset.max);
  }
  wraps.update();
  const people = board.members.map(m => {
    const weeks = weeksOf(m);
    return { ...m, now: points(weeks[week]), all: Object.values(weeks).reduce((a, w) => a + points(w), 0), run: streak(weeks) };
  });
  const me = people.find(p => p.id === board.me);
  $('#mytot').textContent = me.now; $('#myname').textContent = me.name;
  $('#count').textContent = `· ${people.length} ${people.length === 1 ? 'member' : 'members'}`;
  $('#bh').textContent = 'Leaderboard · ' + (view === 'week' ? 'this week' : 'all time');
  const score = p => view === 'week' ? p.now : p.all;
  const rows = people.filter(p => view === 'all' || p.now || p.id === board.me).sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  const top = Math.max(1, ...rows.map(score));
  $('#board').replaceChildren(...rows.map(p => {
    const row = el('li', 'row' + (p.id === board.me ? ' me' : ''));
    const rank = 1 + rows.filter(o => score(o) > score(p)).length;   // equal points share a rank
    const name = el('span', 'nm', p.name), bar = el('div', 'bar'), fill = el('i');
    name.append(el('small', '', p.run ? `${p.run} week streak` : p.all ? 'No current streak' : 'Just joined'));
    fill.style.width = score(p) / top * 100 + '%'; bar.append(fill); bar.setAttribute('aria-hidden', 'true');
    const pts = el('span', 'pts', score(p)); pts.append(el('span', 'sr', ' points'));
    row.append(el('span', 'rk', String(rank).padStart(2, '0')), name, bar, pts);
    return row;
  }));
}

// ---- actions ----
async function copy(text, label, source) {
  let note = label + ' copied.';
  try { await navigator.clipboard.writeText(text); }
  catch {
    if (source?.select) source.select(); else if (source) getSelection().selectAllChildren(source);
    note = source ? 'Copying is blocked here. The text is selected, so copy it yourself.' : 'Copying is blocked in this browser.';
  }
  $('#ok').textContent = note; clearTimeout(copy.t); copy.t = setTimeout(() => { $('#ok').textContent = ''; }, 5000);
}
function setView(v) { view = v; $('#t-week').setAttribute('aria-pressed', v === 'week'); $('#t-all').setAttribute('aria-pressed', v === 'all'); render(); }
$('#t-week').onclick = () => setView('week');
$('#t-all').onclick = () => setView('all');
$('#c-link').onclick = () => copy($('#lnk').textContent, 'Invite link', $('#lnk'));
$('#c-msg').onclick = () => copy($('#msg').value, 'Message', $('#msg'));
$('#c-me').onclick = () => copy(`${location.origin}${location.pathname}#me=${key}`, 'Personal link');
$('#join-form').onsubmit = async e => {
  e.preventDefault();
  const button = $('#join-form button'); button.disabled = true; status('');
  try {
    key = await call('join_board', { p_invite: invite, p_name: $('#name').value });
    store.set(key); await refresh();
  } catch (err) { status(ERRORS[err.message] || 'Could not join. Check your connection and try again.'); }
  button.disabled = false;
};
$('#rename').onclick = async () => {
  const name = prompt('Your name on the board', mine().name);
  if (name == null) return;
  try { await call('rename_me', { p_secret: key, p_name: name }); changes++; status(''); await refresh(); }
  catch (e) { status(ERRORS[e.message] || 'Your name was not changed. Check your connection and try again.'); }
};
$('#leave').onclick = async () => {
  if (!confirm('Leave the board? This permanently deletes your name and all your ticks.')) return;
  try { await call('leave_board', { p_secret: key }); store.set(null); invite = board.invite; showJoin('You have left the board and your data is deleted.'); }
  catch (e) { status(ERRORS[e.message] || 'You are still on the board. Check your connection and try again.'); }
};

// Runs a change to the song list, then reloads the board. Returns whether it worked.
async function changeSongs(fn, body) {
  try { await call(fn, { p_secret: key, ...body }); changes++; status(''); await refresh(); return true; }
  catch (e) { status(ERRORS[e.message] || 'The song list was not changed. Check your connection and try again.'); return false; }
}
const study = initStudy(changeSongs);
const wraps = initWraps(CHALLENGES, () => ({ name: mine().name, weeks: weeksOf(mine()) }));

// ---- start ----
function open() {
  const link = new URLSearchParams(location.hash.slice(1)), given = link.get('me');
  invite = link.get('join') || invite;
  // Take the key out of the address bar, so it is not shared by accident.
  if (given || link.get('join')) history.replaceState(null, '', location.pathname);
  const saved = store.get();
  const use = given && (!saved || saved === given || confirm('This device is already on the board as someone else. Switch to the person in this link?'));
  if (use) store.set(given);
  const next = use ? given : saved;
  if (!next) return showJoin();
  if (next !== key) { showJoin(); $('#join').hidden = true; key = next; status('Loading the board…', 'load'); }
  refresh();
}
addEventListener('hashchange', open);
buildMine(); render(); open();
