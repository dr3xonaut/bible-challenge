// Study time: a countdown of at least 30 minutes, with recommended YouTube songs in the page's player.
const MIN = 30, MAX = 240, STEP = 15, SAVED = 'bible-challenge-study';
const $ = s => document.querySelector(s);
const TITLE = document.title;

// Reads a YouTube link. A link to a song inside a playlist means that song.
export function parseYouTube(text) {
  let u; try { u = new URL(text.trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^(www|m|music)\./, ''), parts = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host !== 'youtube.com') return null;
  else if (parts[0] === 'watch') id = u.searchParams.get('v');
  else if (['shorts', 'live', 'embed'].includes(parts[0])) id = parts[1];
  if (/^[\w-]{11}$/.test(id || '')) return { kind: 'video', yt: id };
  const list = u.searchParams.get('list') || '';
  // "RD" lists are mixes made for one viewer; they do not play for other people.
  return parts[0] === 'playlist' && /^[\w-]{12,64}$/.test(list) && !list.startsWith('RD') ? { kind: 'playlist', yt: list } : null;
}

let api = null;
function loadYouTube() {   // only once someone starts music, so YouTube is not contacted before that
  return api ??= new Promise((done, fail) => {
    if (window.YT?.Player) return done(window.YT);
    const no = () => { api = null; fail(new Error('youtube')); };
    window.onYouTubeIframeAPIReady = () => done(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api'; s.onerror = no;
    document.head.append(s); setTimeout(no, 15000);
  });
}

export function initStudy(changeSongs) {
  let minutes = MIN, session = null;            // session: {ends} while running, {left} while paused
  let songs = [], owner = false, drawn = '', pick = null;
  let player = null, ready = false, turn = 0, errors = 0, sound = null;
  const note = t => { $('#st-note').textContent = t; };
  const running = () => !!session?.ends;
  const left = () => !session ? minutes * 60000 : session.ends ? Math.max(0, session.ends - Date.now()) : session.left;
  const save = () => { try { session ? localStorage.setItem(SAVED, JSON.stringify(session)) : localStorage.removeItem(SAVED); } catch { /* the timer still runs without it */ } };

  function draw() {
    const s = Math.ceil(left() / 1000), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0');
    const clock = (h ? h + ':' + two(Math.floor(s / 60) % 60) : two(Math.floor(s / 60))) + ':' + two(s % 60);
    $('#st-clock').textContent = clock;
    document.title = running() ? `${clock} · Study time` : TITLE;
    $('#st-state').textContent = !session ? 'Ready' : running() ? 'Studying' : 'Paused';
    $('#st-go').textContent = !session ? 'Start' : running() ? 'Pause' : 'Resume';
    $('#st-len').hidden = !!session; $('#st-end').hidden = !session;
    $('#st-min').textContent = minutes + ' min';
    $('#st-less').setAttribute('aria-disabled', minutes <= MIN); $('#st-more').setAttribute('aria-disabled', minutes >= MAX);
  }
  function drawSongs() {
    const now = JSON.stringify([songs, owner, pick]);
    if (now === drawn) return; drawn = now;     // unchanged: keep focus where it is
    $('#st-add').hidden = !owner;
    $('#st-songs').replaceChildren(...songs.map(s => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.className = 'pick'; b.textContent = s.title + (s.kind === 'playlist' ? ' (playlist)' : '');
      b.setAttribute('aria-pressed', s.id === pick);
      b.onclick = () => { pick = s.id; errors = 0; drawSongs(); if (running()) { $('#st-music').checked = true; play(); } };
      li.append(b);
      if (owner) {
        const d = document.createElement('button');
        d.type = 'button'; d.className = 'del'; d.textContent = 'Remove'; d.setAttribute('aria-label', 'Remove ' + s.title);
        d.onclick = () => { if (confirm(`Remove “${s.title}” from the list for everyone?`)) changeSongs('remove_song', { p_id: s.id }); };
        li.append(d);
      }
      return li;
    }));
    if (!songs.length) { const li = document.createElement('li'); li.className = 'note'; li.textContent = owner ? 'No songs yet. Add the first one below.' : 'No songs yet. The timer works without music.'; $('#st-songs').append(li); }
  }

  // ---- music ----
  function stopMusic() {
    turn++; ready = false;
    try { player?.destroy(); } catch { /* already gone */ }
    player = null; $('#st-player').replaceChildren(); $('#st-player').hidden = true;
  }
  function cue() {
    const s = songs.find(x => x.id === pick);
    if (!s || !ready) return;
    if (s.kind === 'video') player.loadVideoById(s.yt); else player.loadPlaylist({ listType: 'playlist', list: s.yt });
  }
  function next() {
    if (!songs.length) return stopMusic();
    pick = songs[(songs.findIndex(s => s.id === pick) + 1) % songs.length].id;
    drawSongs(); cue();
  }
  async function play() {
    if (!$('#st-music').checked || !songs.length) return;
    if (player) return cue();
    const mine = ++turn;
    $('#st-player').hidden = false; note('Loading music from YouTube…');
    let YT;
    try { YT = await loadYouTube(); }
    catch { if (mine === turn) { stopMusic(); note('YouTube could not load. The timer is still running.'); } return; }
    if (mine !== turn || !running()) return;
    const box = document.createElement('div'); $('#st-player').replaceChildren(box);
    player = new YT.Player(box, {
      host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
      playerVars: { playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady() { if (mine !== turn) return; ready = true; note('Keep this page open to keep the music playing. If it does not start, press play in the player.'); cue(); },
        onStateChange(e) {
          if (mine !== turn) return;
          if (e.data === YT.PlayerState.PLAYING) { errors = 0; if (!running()) player.pauseVideo(); }
          if (e.data !== YT.PlayerState.ENDED) return;
          const list = player.getPlaylist?.();   // inside a playlist, YouTube moves on by itself
          if (songs.find(s => s.id === pick)?.kind !== 'playlist' || !list || player.getPlaylistIndex() >= list.length - 1) next();
        },
        onError() {
          if (mine !== turn) return;
          if (++errors >= songs.length) { stopMusic(); note('These songs cannot be played here. Their owners may not allow it. The timer is still running.'); }
          else next();
        },
      },
    });
  }

  // ---- timer ----
  function chime() {
    try {
      [0, .35, .7].forEach((t, i) => {
        const o = sound.createOscillator(), g = sound.createGain(), at = sound.currentTime + t;
        o.frequency.value = [523, 659, 784][i];
        g.gain.setValueAtTime(.2, at); g.gain.exponentialRampToValueAtTime(.001, at + .9);
        o.connect(g).connect(sound.destination); o.start(at); o.stop(at + 1);
      });
    } catch { /* no sound available */ }
  }
  function go() {
    if (running()) { session = { left: left() }; if (ready) player.pauseVideo(); else stopMusic(); }
    else {
      try { sound ??= new AudioContext(); sound.resume(); } catch { /* no sound available */ }
      session = { ends: Date.now() + left() }; note(''); errors = 0;
      if (ready) player.playVideo(); else play();
    }
    save(); draw();
  }
  function end() { session = null; stopMusic(); note(''); save(); draw(); }
  function tick() {
    if (!running()) return;
    if (left() > 0) return draw();
    end(); chime(); note('Study time finished. Well done.');
  }

  $('#st-less').onclick = () => { minutes = Math.max(MIN, minutes - STEP); draw(); };
  $('#st-more').onclick = () => { minutes = Math.min(MAX, minutes + STEP); draw(); };
  $('#st-go').onclick = go;
  $('#st-end').onclick = end;
  $('#st-music').onchange = e => { if (!e.target.checked) { stopMusic(); note(''); } else if (running()) play(); };
  $('#st-add').onsubmit = async e => {
    e.preventDefault();
    const v = parseYouTube($('#st-url').value);
    if (!v) return note('That is not a YouTube song or playlist link that other people can play.');
    const b = $('#st-add button'); b.disabled = true; note('');
    if (await changeSongs('add_song', { p_kind: v.kind, p_yt: v.yt, p_title: $('#st-title').value })) $('#st-add').reset();
    b.disabled = false;
  };
  // A reload keeps the countdown. Browsers need a tap before music, so that waits for one.
  let restored = null;
  try {
    const s = JSON.parse(localStorage.getItem(SAVED)), ms = MAX * 60000;
    if (s?.ends > Date.now() && s.ends <= Date.now() + ms) restored = { ends: s.ends };
    else if (s?.left > 0 && s.left <= ms) restored = { left: s.left };
  } catch { /* nothing usable saved */ }
  setInterval(tick, 1000); draw();

  return {
    end() { if (session || player) end(); },
    update(list, isOwner) {
      songs = list; owner = isOwner;
      if (!songs.some(s => s.id === pick)) { pick = songs[0]?.id ?? null; if (player) pick ? cue() : stopMusic(); }
      if (restored) { session = restored; restored = null; if (running() && songs.length) note('Your timer kept going. Pick a song to start the music again.'); }
      draw(); drawSongs();
    },
  };
}
