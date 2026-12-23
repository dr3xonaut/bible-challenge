// Monthly wrap: one member's month as a Three.js scene, saved or shared as a picture or a short video.
// Everything is made in the browser. Nothing is uploaded, and nothing is shared until the member does it.
const W = 1080, H = 1920, CLIP_MS = 6000;
const $ = s => document.querySelector(s);

// A week belongs to the month that holds its Thursday, so every week counts once.
export function monthOf(week) {
  const [y, m, d] = week.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 3)).toISOString().slice(0, 7);
}
export function monthStats(weeks, month, challenges) {
  const own = Object.entries(weeks).filter(([w]) => monthOf(w) === month);
  const counts = challenges.map(([kind, label, p]) => ({ kind, label, points: p, n: own.reduce((a, [, c]) => a + (c[kind] || 0), 0) }));
  const perWeek = own.map(([, c]) => challenges.reduce((a, [k, , p]) => a + (c[k] || 0) * p, 0));
  return { month, counts, total: perWeek.reduce((a, b) => a + b, 0), best: Math.max(0, ...perWeek), active: perWeek.filter(Boolean).length };
}
export const monthsWithTicks = (weeks, challenges) =>
  [...new Set(Object.keys(weeks).map(monthOf))].sort().reverse().filter(m => monthStats(weeks, m, challenges).total);

const NOUNS = { read: ['reading day', 'reading days'], verse: ['verse by heart', 'verses by heart'], fast: ['fast', 'fasts'], pray: ['prayer session', 'prayer sessions'], share: ['insight shared', 'insights shared'] };

// One ring per challenge and one lit page per tick, around a core that grows with the points.
async function makeScene(stats) {
  const T = await import('./vendor/three.js');
  const gl = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  gl.setSize(W, H, false); gl.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene(); scene.background = new T.Color('#121311'); scene.fog = new T.Fog('#121311', 15, 30);
  const camera = new T.PerspectiveCamera(38, W / H, .1, 60); camera.position.set(0, 10, 19.5); camera.lookAt(0, -1.5, 0);
  scene.add(new T.HemisphereLight('#f7f7f3', '#1c2a03', 1.1));
  const sun = new T.DirectionalLight('#ffffff', 2.6); sun.position.set(5, 9, 6); scene.add(sun);
  const glow = new T.PointLight('#c3ee4a', 60, 14); scene.add(glow);
  const root = new T.Group(); scene.add(root);
  const page = new T.BoxGeometry(.1, 1, .52);
  const lit = new T.MeshStandardMaterial({ color: '#c3ee4a', roughness: .38, metalness: .05, emissive: '#5d7d12', emissiveIntensity: .5 });
  const pale = new T.MeshStandardMaterial({ color: '#f2f2ec', roughness: .55 });
  const dim = new T.MeshStandardMaterial({ color: '#34362f', roughness: .9 });
  const top = Math.max(...stats.counts.map(c => c.n));
  const rings = stats.counts.map((c, i) => {
    const radius = 1.55 + i * .72, slots = Math.round(radius * 9), on = Math.min(slots, c.n);
    const group = new T.Group(), meshes = [[on, c.n && c.n === top ? lit : pale, 0], [slots - on, dim, on]].filter(m => m[0]).map(([n, mat, from]) => {
      const mesh = new T.InstancedMesh(page, mat, n); mesh.frustumCulled = false; group.add(mesh); return { mesh, n, from, lit: mat !== dim };
    });
    root.add(group); return { group, meshes, radius, slots, i };
  });
  const core = new T.Mesh(new T.IcosahedronGeometry(.5 + Math.min(.5, stats.total / 1200), 1), new T.MeshStandardMaterial({ color: '#c3ee4a', emissive: '#a8d62c', emissiveIntensity: .7, flatShading: true, roughness: .3 }));
  root.add(core);
  const o = new T.Object3D(), TAU = Math.PI * 2;
  return {
    canvas: gl.domElement,
    draw(t) {           // t runs from 0 to 1 and joins up with itself, so clips loop
      root.rotation.y = t * TAU / 5;
      for (const { meshes, radius, slots, i } of rings) for (const { mesh, n, from, lit } of meshes) {
        for (let k = 0; k < n; k++) {
          const a = (from + k) / slots * TAU + i * .5, wave = Math.sin(a * 3 + t * TAU + i);
          const h = lit ? 1.05 + .4 * wave : .16;
          o.position.set(Math.cos(a) * radius, h / 2 - .5, Math.sin(a) * radius); o.rotation.set(0, -a + .45, 0); o.scale.set(1, h, 1);
          o.updateMatrix(); mesh.setMatrixAt(k, o.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
      core.position.y = .75 + .14 * Math.sin(t * TAU); core.rotation.set(t * TAU, t * TAU, 0); glow.position.copy(core.position);
      gl.render(scene, camera);
    },
    dispose() { page.dispose(); core.geometry.dispose(); [lit, pale, dim, core.material].forEach(m => m.dispose()); gl.dispose(); gl.forceContextLoss(); },
  };
}

function drawCard(g, scene, stats, name) {
  g.drawImage(scene.canvas, 0, 0, W, H);
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(18,19,17,.9)'); shade.addColorStop(.3, 'rgba(18,19,17,0)'); shade.addColorStop(.62, 'rgba(18,19,17,0)'); shade.addColorStop(.8, 'rgba(18,19,17,.92)');
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  const text = (s, x, y, font, color, spacing = '0px', align = 'left') => { g.font = font; g.fillStyle = color; g.letterSpacing = spacing; g.textAlign = align; g.fillText(s, x, y); };
  const sans = '"Hanken Grotesk",sans-serif', mono = '"IBM Plex Mono",monospace', L = 84, R = W - 84;
  const [y, m] = stats.month.split('-').map(Number), when = new Date(Date.UTC(y, m - 1, 1));
  text('BIBLE CHALLENGE', L, 190, `500 28px ${mono}`, '#c3ee4a', '4px');
  text(when.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }), L - 6, 330, `300 150px ${sans}`, '#f2f2ec', '-9px');
  let who = name; g.font = `300 44px ${sans}`; g.letterSpacing = '-1px';
  while (who && g.measureText(who).width > R - L - 130) who = [...who].slice(0, -2).join('') + '…';
  text(who ? `${who} · ${y}` : String(y), L, 400, `300 44px ${sans}`, '#a9aaa2', '-1px');
  text(String(stats.total), L - 6, 1440, `300 190px ${sans}`, '#f2f2ec', '-11px');
  text(`POINTS · ${stats.active} ACTIVE ${stats.active === 1 ? 'WEEK' : 'WEEKS'} · BEST WEEK ${stats.best}`, L, 1494, `500 26px ${mono}`, '#a9aaa2', '2px');
  const shown = stats.counts.filter(c => c.n), top = Math.max(...shown.map(c => c.n));
  shown.forEach((c, i) => {
    const x = i % 2 ? W / 2 + 20 : L, yy = 1590 + Math.floor(i / 2) * 78;
    text(String(c.n), x, yy, `400 56px ${sans}`, c.n === top ? '#c3ee4a' : '#f2f2ec', '-2px');
    const w = g.measureText(String(c.n)).width;
    text(NOUNS[c.kind][c.n === 1 ? 0 : 1], x + w + 16, yy, `300 36px ${sans}`, '#f2f2ec', '-1px');
  });
}

export function initWraps(challenges, getMe) {
  const dialog = $('#wrap'), out = $('#wrap-canvas'), g = out.getContext('2d');
  out.width = W; out.height = H;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let scene = null, stats = null, me = null, frame = 0, start = 0, opening = 0, busy = false;
  const note = t => { $('#wrap-note').textContent = t; };
  const paint = t => { scene.draw(t); drawCard(g, scene, stats, $('#wrap-name').checked ? me.name : ''); };
  const loop = now => { frame = requestAnimationFrame(loop); paint((now - start) % CLIP_MS / CLIP_MS); };
  const play = () => { cancelAnimationFrame(frame); start = performance.now(); if (calm.matches) paint(.1); else loop(start); };
  const lock = on => { busy = on; for (const id of ['#wrap-image', '#wrap-video', '#wrap-month', '#wrap-name']) $(id).disabled = on; };
  function close() { opening++; cancelAnimationFrame(frame); scene?.dispose(); scene = null; }

  async function show() {
    close(); const mine = opening;
    stats = monthStats(me.weeks, $('#wrap-month').value, challenges);
    out.setAttribute('aria-label', `Your wrap: ${stats.total} points. ` + stats.counts.filter(c => c.n).map(c => `${c.n} ${NOUNS[c.kind][c.n === 1 ? 0 : 1]}`).join(', '));
    lock(true); note('Drawing your month…');
    try {
      await Promise.all(['300 100px "Hanken Grotesk"', '400 56px "Hanken Grotesk"', '500 28px "IBM Plex Mono"'].map(f => document.fonts.load(f))).catch(() => {});
      const s = await makeScene(stats);
      if (mine !== opening) return s.dispose();
      scene = s; play(); lock(false); note('');
    } catch { if (mine === opening) note('This browser could not draw the wrap. Try a newer browser or another device.'); }
  }
  // Uses the phone's share sheet where there is one, otherwise saves the file.
  async function hand(blob, ext) {
    const file = new File([blob], `bible-challenge-${stats.month}.${ext}`, { type: blob.type });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return note('Shared.'); }
      catch (e) { if (e.name === 'AbortError') return note(''); }   // anything else: save it instead
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    note('Saved to your downloads. Post it wherever you like.');
  }
  const type = window.MediaRecorder && out.captureStream && ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  $('#wrap-video').hidden = !type;
  $('#wrap-image').onclick = () => { if (scene && !busy) { paint(.1); out.toBlob(b => b ? hand(b, 'png') : note('The picture could not be made. Try again.'), 'image/png'); } };
  $('#wrap-video').onclick = async () => {
    if (!scene || busy) return;
    lock(true); note('Recording 6 seconds. Keep this page open…');
    const mine = opening;
    try {
      const rec = new MediaRecorder(out.captureStream(30), { mimeType: type, videoBitsPerSecond: 8e6 }), bits = [];
      rec.ondataavailable = e => bits.push(e.data);
      const done = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = no; });
      cancelAnimationFrame(frame); start = performance.now(); loop(start);
      rec.start(); setTimeout(() => rec.state !== 'inactive' && rec.stop(), CLIP_MS);
      await done; rec.stream.getTracks().forEach(t => t.stop());
      if (mine !== opening) return;
      // The share sheet needs a fresh tap, so the finished clip waits for one.
      const b = $('#wrap-send'); b.hidden = false; note('Your video is ready.');
      b.onclick = () => { b.hidden = true; hand(new Blob(bits, { type: type.split(';')[0] }), type.includes('mp4') ? 'mp4' : 'webm'); };
      play();
    } catch { note('The video could not be recorded. The picture still works.'); if (scene) play(); }
    finally { if (mine === opening) lock(false); }
  };
  $('#wrap-month').onchange = () => { $('#wrap-send').hidden = true; show(); };
  $('#wrap-name').onchange = () => { $('#wrap-send').hidden = true; if (scene && calm.matches) paint(.1); };
  $('#wrap-close').onclick = () => dialog.close();
  dialog.onclose = close;
  $('#wrap-open').onclick = () => {
    me = getMe(); const months = monthsWithTicks(me.weeks, challenges);
    if (!months.length) return;
    $('#wrap-month').replaceChildren(...months.map(m => new Option(new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), m)));
    $('#wrap-name').checked = false; $('#wrap-send').hidden = true; note('');
    dialog.showModal(); show();
  };
  return {
    update() { const has = monthsWithTicks(getMe().weeks, challenges).length > 0; $('#wrap-open').disabled = !has; $('#wrap-empty').hidden = has; },
    close() { if (dialog.open) dialog.close(); },
  };
}
