'use strict';
const M = Music, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const chordName = (root, suf) => M.noteName(root, M.flatKey(root, suf.startsWith('m'))) + suf;

/* ---------- desenho do acorde ---------- */
function diagram(name, label = true) {
  const f = M.shape(name);
  if (!f) return `<small>${esc(name)}: sem desenho</small>`;
  const c = M.parseChord(name), used = f.filter(x => x > 0);
  const base = used.length && Math.max(...used) > 4 ? Math.min(...used) : 1;
  const x = s => 14 + s * 14, y = fr => 34 + (fr - base + 0.5) * 18;
  let svg = `<svg class="dia" viewBox="0 0 100 ${label ? 128 : 112}" role="img" aria-label="${esc(name)}: ${f.map(n => (n < 0 ? 'x' : n)).join(' ')}">`;
  for (let i = 0; i < 5; i++) svg += `<line x1="14" x2="84" y1="${34 + i * 18}" y2="${34 + i * 18}"/>`;
  for (let s = 0; s < 6; s++) svg += `<line x1="${x(s)}" x2="${x(s)}" y1="34" y2="106"/>`;
  if (base === 1) svg += '<rect x="13" y="31" width="72" height="3"/>';
  else svg += `<text x="6" y="${y(base) + 4}">${base}ª</text>`;
  f.forEach((fr, s) => {
    if (fr < 0) svg += `<text x="${x(s)}" y="26">×</text>`;
    else if (fr === 0) svg += `<text x="${x(s)}" y="26">○</text>`;
    else svg += `<circle cx="${x(s)}" cy="${y(fr)}" r="5.5" class="${M.mod(M.TUNING[s] + fr) === c.root ? 'root' : ''}"/>`;
  });
  if (label) svg += `<text x="49" y="123" style="font-size:14px;fill:var(--ink)">${esc(name)}</text>`;
  return svg + '</svg>';
}

/* ---------- som (corda dedilhada, Karplus-Strong) ---------- */
let actx;
const audio = () => { actx = actx || new AudioContext(); actx.resume(); return actx; };
const notes = new Map();
function pluck(midi, when, gain = 0.25) {
  const ac = audio();
  if (!notes.has(midi)) {
    const sr = ac.sampleRate, buf = ac.createBuffer(1, sr * 2, sr), out = buf.getChannelData(0);
    const n = Math.round(sr / (440 * 2 ** ((midi - 69) / 12)));
    for (let i = 0; i < out.length; i++) out[i] = i < n ? Math.random() * 2 - 1 : 0.498 * (out[i - n] + out[i - n + 1]);
    notes.set(midi, buf);
  }
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = notes.get(midi); g.gain.value = gain;
  src.connect(g).connect(ac.destination); src.start(when || ac.currentTime);
}
function strum(name, up = false, when = 0, gain = 0.2) {
  const f = M.shape(name);
  if (!f) return;
  const t = when || audio().currentTime, list = M.midiOf(f);
  (up ? list.reverse() : list).forEach((m, i) => pluck(m, t + i * 0.018, gain));
}

/* ---------- abas ---------- */
const TABS = ['tom', 'cifras', 'treino', 'afinar'];
function tab(name) {
  TABS.forEach(t => {
    $('v-' + t).hidden = t !== name;
    document.querySelector(`[data-tab=${t}]`).setAttribute('aria-selected', t === name);
  });
  if (name !== 'tom') stopMic('listen');
  if (name !== 'afinar') stopMic('tune');
  if (name !== 'treino') stopPractice();
  if (name !== 'cifras') { stopScroll(); leaveSong(); stopMetro(); stage(false); }
  history.replaceState(null, '', '#' + name);
}
document.querySelector('.tabs').onclick = e => { if (e.target.dataset.tab) tab(e.target.dataset.tab); };

/* ---------- microfone ---------- */
let mic = null;
async function openMic(kind, size, onFrame) {
  stopMic();
  const me = (mic = { kind });
  try {
    me.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    if (mic === me) mic = null;
    throw new Error('Não consegui usar o microfone. Permita o acesso no navegador e abra o app por https.');
  }
  if (mic !== me) { me.stream.getTracks().forEach(t => t.stop()); return null; } // cancelado enquanto pedia permissão
  me.ac = new AudioContext();
  const an = me.ac.createAnalyser();
  an.fftSize = size;
  me.ac.createMediaStreamSource(me.stream).connect(an);
  const buf = new Float32Array(size);
  if (onFrame) me.timer = setInterval(() => { an.getFloatTimeDomainData(buf); onFrame(buf, me.ac.sampleRate); }, 120);
  return me;
}
function stopMic(kind) {
  if (!mic || (kind && mic.kind !== kind)) return;
  const me = mic;
  mic = null;
  clearInterval(me.timer);
  if (me.recorder && me.recorder.state !== 'inactive') me.recorder.stop();
  if (me.stream) me.stream.getTracks().forEach(t => t.stop());
  if (me.ac) me.ac.close();
  $('mic').textContent = 'Ouvir ao vivo'; $('rec').textContent = 'Gravar música'; $('tune').textContent = 'Ligar afinador';
  ['mic', 'rec', 'tune'].forEach(id => $(id).classList.remove('on'));
}

/* ---------- aba Tom ---------- */
let result = null, shift = 0, liveLast = '';
const status = t => { $('status').textContent = t; };

function showChord(name) {
  $('chord').textContent = name || '—';
  $('chord-dia').innerHTML = name ? diagram(name, false) : '';
}

$('mic').onclick = async () => {
  if (mic && mic.kind === 'listen') { stopMic(); status('Parado.'); return; }
  let prev = '', count = 0;
  try {
    const ok = await openMic('listen', DSP.SIZE, (buf, sr) => {
      const f = DSP.chroma(buf, sr);
      if (f.rms < 0.012) return;
      const m = DSP.matchChord(f.chroma, f.bass), name = chordName(m.root, m.suf);
      count = name === prev ? count + 1 : 1;
      prev = name;
      if (count >= 3 && name !== liveLast) { liveLast = name; showChord(name); }
    });
    if (!ok) return;
    $('mic').textContent = 'Parar'; $('mic').classList.add('on');
    status('Ouvindo… toque um acorde e deixe soar.');
  } catch (e) { status(e.message); }
};

$('rec').onclick = async () => {
  if (mic && mic.kind === 'record') { stopMic(); return; }
  try {
    const me = await openMic('record', 2048);
    if (!me) return;
    const parts = [];
    me.recorder = new MediaRecorder(me.stream);
    me.recorder.ondataavailable = e => parts.push(e.data);
    me.recorder.onstop = () => load(new Blob(parts, { type: me.recorder.mimeType }));
    me.recorder.start();
    $('rec').textContent = 'Parar e analisar'; $('rec').classList.add('on');
    status('Gravando…');
  } catch (e) { status(e.message); }
};

$('file').onchange = e => { const f = e.target.files[0]; if (f) { stopMic(); load(f); } e.target.value = ''; };

let loadId = 0;
async function load(blob) {
  const id = ++loadId;
  status('Lendo o áudio…');
  try {
    const ac = new OfflineAudioContext(1, 1, 22050);
    const data = await ac.decodeAudioData(await blob.arrayBuffer());
    const x = new Float32Array(data.length);
    for (let c = 0; c < data.numberOfChannels; c++) {
      const ch = data.getChannelData(c);
      for (let i = 0; i < x.length; i++) x[i] += ch[i] / data.numberOfChannels;
    }
    const r = await DSP.analyze(x, data.sampleRate, p => { if (id === loadId) status(`Analisando… ${Math.round(p * 100)}%`); });
    if (id !== loadId) return;
    if (!r.segs.length) { status('Não encontrei acordes. Tente um áudio mais alto e limpo.'); return; }
    result = r; shift = 0;
    URL.revokeObjectURL($('player').src);
    $('player').src = URL.createObjectURL(blob);
    $('player').hidden = false; $('result').hidden = false;
    status('Pronto. Confira os acordes de ouvido: a detecção automática pode errar.');
    renderResult();
  } catch (e) { if (id === loadId) status('Não consegui ler esse arquivo de áudio.'); }
}

function resultChords() {
  const k = M.mod(result.key.k + shift), flat = M.flatKey(k, result.key.minor);
  return { k, names: result.segs.map(s => M.noteName(s.root + shift, flat) + s.suf) };
}
function renderResult() {
  const { k, names } = resultChords(), unique = [...new Set(names)], capo = M.suggestCapo(unique);
  $('key').textContent = 'Tom: ' + M.keyName(k, result.key.minor);
  $('capo').textContent = capo ? `Dica: capotraste na ${capo}ª casa e toque ${unique.map(n => M.transpose(n, -capo)).join(' ')}` : 'Dá para tocar sem capotraste.';
  $('timeline').innerHTML = names.map((n, i) => `<button data-i="${i}">${esc(n)}</button>`).join('');
  $('used').innerHTML = unique.map(n => `<button data-chord="${esc(n)}">${diagram(n)}</button>`).join('');
  showChord(names[0]);
}
$('t-down').onclick = () => { shift--; renderResult(); };
$('t-up').onclick = () => { shift++; renderResult(); };
$('timeline').onclick = e => {
  const i = e.target.dataset.i;
  if (i == null) return;
  $('player').currentTime = result.segs[i].start;
  $('player').play();
};
$('player').ontimeupdate = () => {
  if (!result) return;
  const t = $('player').currentTime, i = result.segs.findIndex(s => t >= s.start && t < s.end);
  [...$('timeline').children].forEach((b, j) => b.classList.toggle('cur', j === i));
  if (i >= 0) showChord(resultChords().names[i]);
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-chord]');
  if (b) strum(b.dataset.chord);
});
$('to-cifra').onclick = () => {
  const { names } = resultChords(), lines = [];
  for (let i = 0; i < names.length; i += 4) lines.push(names.slice(i, i + 4).map(n => n.padEnd(8)).join('').trimEnd());
  tab('cifras');
  edit({ title: '', artist: '', body: lines.join('\n') });
};

/* ---------- aba Cifras ---------- */
const KEY = 'viola-cifras';
const DEMO = { id: 'demo', title: 'Exemplo: Manhã no Terreiro', artist: 'Cifra de demonstração', shift: 0, capo: 0,
  body: '[Verso]\nG              D\nAbro a janela e o sol já chegou\nEm             C\nCanta um passarinho no quintal\nG              D\nPasso um café, o dia começou\nC              D        G\nSimples assim, nada igual\n\n[Refrão]\n   C          G\nÊ, manhã no terreiro\n   D          Em\nVento ligeiro a passar\n   C          G\nMeu violão companheiro\n   D          G\nEnsina o peito a cantar' };
let songs, current = null, editing = null;
try { songs = JSON.parse(localStorage.getItem(KEY)); } catch (e) { songs = null; }
if (!Array.isArray(songs)) songs = [DEMO];
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(songs)); } catch (e) { alert('Sem espaço no aparelho para salvar. Faça um backup.'); }
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function view(name) {
  stopScroll();
  leaveSong();
  if (name !== 'song-view') { stopMetro(); stage(false); }
  ['list-view', 'editor', 'song-view'].forEach(v => { $(v).hidden = v !== name; });
}
function list() {
  view('list-view');
  const q = plain($('q').value);
  renderSets();
  const set = currentSet();
  const pool = set ? set.ids.map(id => songs.find(s => s.id === id)).filter(Boolean) : songs.slice().sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const found = pool.filter(s => plain(s.title + ' ' + s.artist).includes(q));
  $('songs').innerHTML = found.map(s => `<button data-id="${esc(s.id)}">${esc(s.title)}<small>${esc(s.artist)}</small></button>`).join('') || '<p class="note">Nenhuma cifra aqui ainda.</p>';
}
$('q').oninput = list;
$('songs').onclick = e => { const b = e.target.closest('[data-id]'); if (b) open(songs.find(s => s.id === b.dataset.id)); };

function edit(song) {
  editing = song;
  $('e-title').value = song.title; $('e-artist').value = song.artist; $('e-body').value = song.body;
  view('editor');
}
$('new').onclick = () => edit({ title: '', artist: '', body: '' });
$('cancel').onclick = () => (editing.id ? open(editing) : list());
$('editor').onsubmit = e => {
  e.preventDefault();
  const data = { title: $('e-title').value.trim() || 'Sem nome', artist: $('e-artist').value.trim(), body: $('e-body').value.replace(/\t/g, '    ') };
  if (editing.id) Object.assign(editing, data);
  else { editing = { id: newId(), shift: 0, capo: 0, ...data }; songs.push(editing); }
  save(); open(editing);
};

const originalKey = song => {
  const first = M.chordsIn(song.body), last = first[first.length - 1];
  const c = last && M.parseChord(last);
  return c ? { k: c.root, minor: /^m(?!aj)/.test(c.suf) } : null; // estimativa: último acorde
};
// acordes como são tocados: transposição do tom menos o capotraste
function playSteps(song) {
  const key = originalKey(song), steps = song.shift - song.capo;
  return { steps, flat: key ? M.flatKey(key.k + steps, key.minor) : false, key };
}
function open(song) {
  current = song;
  view('song-view');
  renderSongTools(song);
  const { steps, flat, key } = playSteps(song);
  $('s-title').textContent = song.title; $('s-artist').textContent = song.artist;
  $('s-key').textContent = key ? M.keyName(key.k + song.shift, key.minor) : '—';
  $('s-capo').textContent = song.capo || '0';
  $('sheet').innerHTML = song.body.split('\n').map(line => {
    if (M.isChordLine(line)) {
      const moved = steps || simple ? M.transposeLine(line, steps, flat, simple ? Extras.simplify : null) : line;
      return '<span class="c">' + moved.split(/(\[[^\]]*\]|\s+)/).map(t => {
        const name = M.parseChord(t) ? t : t.replace(/^\(|\)$/g, '');
        return M.parseChord(name) ? `<span data-chord="${esc(name)}">${esc(t)}</span>` : esc(t);
      }).join('') + '</span>';
    }
    return /^\s*\[.*\]\s*$/.test(line) ? `<span class="h">${esc(line)}</span>` : esc(line);
  }).join('\n');
  const unique = [...new Set([...$('sheet').querySelectorAll('[data-chord]')].map(e => e.dataset.chord))];
  $('s-chords').innerHTML = unique.map(n => `<button data-chord="${esc(n)}">${diagram(n)}</button>`).join('');
}
function change(field, delta) {
  if (field === 'capo') current.capo = Math.max(0, Math.min(9, current.capo + delta));
  else current.shift = ((current.shift + delta + 18) % 12) - 6;
  save(); open(current);
}
$('s-down').onclick = () => change('shift', -1);
$('s-up').onclick = () => change('shift', 1);
$('c-down').onclick = () => change('capo', -1);
$('c-up').onclick = () => change('capo', 1);
$('auto-capo').onclick = () => {
  current.capo = M.suggestCapo([...new Set(M.chordsIn(current.body).map(n => M.transpose(n, current.shift)))]);
  save(); open(current);
};
$('back').onclick = list;
$('edit').onclick = () => edit(current);
$('del').onclick = () => {
  if (!confirm(`Apagar "${current.title}"?`)) return;
  songs = songs.filter(s => s !== current);
  sets.forEach(x => (x.ids = x.ids.filter(id => id !== current.id)));
  save(); saveSets(); list();
};

$('import').onchange = async e => {
  let count = 0, bad = 0;
  for (const file of e.target.files) {
    try {
      const text = (await file.text()).replace(/\r/g, '').replace(/\t/g, '    ');
      let items;
      if (/\.json$/i.test(file.name)) items = JSON.parse(text);
      else if (/\.html?$/i.test(file.name)) items = [Importar.parsePage(text) || {}];
      else items = [{ title: file.name.replace(/\.[^.]+$/, ''), body: text }];
      if (!Array.isArray(items)) { // backup com repertórios
        for (const x of items.sets || []) {
          if (typeof x.name !== 'string' || !Array.isArray(x.ids)) continue;
          sets = sets.filter(y => y.name !== x.name).concat({ name: x.name, ids: x.ids.map(String) });
        }
        saveSets();
        items = items.songs;
      }
      for (const s of items) {
        if (typeof s.body !== 'string') throw new Error();
        const id = typeof s.id === 'string' ? s.id : newId();
        const song = { id, title: String(s.title || 'Sem nome'), artist: String(s.artist || ''), body: s.body, shift: Number(s.shift) || 0, capo: Number(s.capo) || 0 };
        const at = songs.findIndex(x => x.id === id);
        if (at >= 0) songs[at] = song; else songs.push(song);
        count++;
      }
    } catch (err) { bad++; }
  }
  e.target.value = '';
  save(); list();
  alert(`${count} cifra(s) importada(s)` + (bad ? `, ${bad} arquivo(s) com erro` : ''));
};
$('export').onclick = () => {
  const backup = JSON.stringify({ songs, sets }, null, 1);
  if (window.Android) return Android.share(backup);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([backup], { type: 'application/json' }));
  a.download = 'minhas-cifras.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// No app Android o download é feito pelo lado nativo; no navegador o site bloqueia (CORS).
let downloading = false;
window.onCifra = (ok, data) => {
  downloading = false;
  $('cc-go').disabled = false;
  const song = ok ? Importar.parsePage(data) : null;
  if (!song) { $('cc-status').textContent = ok ? 'Não achei a cifra nessa página.' : 'Não consegui baixar: ' + data; return; }
  const saved = { id: newId(), shift: 0, capo: 0, ...song };
  songs.push(saved);
  save();
  $('cc-url').value = ''; $('cc-status').textContent = '';
  open(saved);
};
$('cc').onsubmit = e => {
  e.preventDefault();
  const url = Importar.songUrl($('cc-url').value);
  if (downloading) return;
  if (!url) { $('cc-status').textContent = 'Cole o link de uma música, como cifraclub.com.br/artista/musica'; return; }
  if (!window.Android) {
    $('cc-status').innerHTML = `O navegador não deixa baixar direto. Use o APK, ou <a href="${esc(url)}" target="_blank" rel="noopener">abra a música</a>, salve a página e use "Importar arquivo".`;
    return;
  }
  downloading = true;
  $('cc-go').disabled = true;
  $('cc-status').textContent = 'Baixando…';
  Android.download(url);
};

let scrollTimer = null;
function stopScroll() { clearInterval(scrollTimer); scrollTimer = null; $('scroll').textContent = '▶ Rolar'; }
$('scroll').onclick = () => {
  if (scrollTimer) return stopScroll();
  let pos = scrollY;
  $('scroll').textContent = '❚❚ Pausar';
  scrollTimer = setInterval(() => {
    pos += $('speed').value / 20;
    scrollTo(0, pos);
    if (innerHeight + scrollY >= document.body.scrollHeight - 2) stopScroll();
  }, 50);
};
$('train-song').onclick = () => {
  const { steps, flat } = playSteps(current);
  const seq = M.chordsIn(current.body).map(n => M.transpose(n, steps, flat)).filter((n, i, a) => n !== a[i - 1]);
  if (!seq.length) return;
  $('prog').value = seq.join(' ');
  resetPractice(); tab('treino');
};

/* ---------- repertórios ---------- */
let sets, activeSet = '';
try { sets = JSON.parse(localStorage.getItem(KEY + '-sets')); } catch (e) { sets = null; }
if (!Array.isArray(sets)) sets = [];
function saveSets() { try { localStorage.setItem(KEY + '-sets', JSON.stringify(sets)); } catch (e) { alert('Sem espaço no aparelho para salvar.'); } }
function currentSet() { return sets.find(x => x.name === activeSet); }
const option = (value, text) => `<option value="${esc(value)}">${esc(text)}</option>`;
function renderSets() {
  $('setlist').innerHTML = option('', 'Todas as músicas') + sets.map(x => option(x.name, x.name)).join('');
  $('setlist').value = activeSet;
  $('set-del').hidden = !currentSet();
}
$('setlist').onchange = () => { activeSet = $('setlist').value; list(); };
$('set-new').onclick = () => {
  const name = (prompt('Nome do repertório') || '').trim();
  if (!name) return;
  if (!sets.some(x => x.name === name)) { sets.push({ name, ids: [] }); saveSets(); }
  activeSet = name; list();
};
$('set-del').onclick = () => {
  if (!confirm(`Apagar o repertório "${activeSet}"? As músicas continuam salvas.`)) return;
  sets = sets.filter(x => x.name !== activeSet); activeSet = ''; saveSets(); list();
};
$('add-set').onchange = () => {
  const set = sets.find(x => x.name === $('add-set').value);
  if (set && !set.ids.includes(current.id)) { set.ids.push(current.id); saveSets(); $('s-status').textContent = `Adicionada a "${set.name}".`; }
  $('add-set').value = '';
};
function neighbor(delta) {
  const set = currentSet(), id = set && set.ids[set.ids.indexOf(current.id) + delta];
  const song = songs.find(s => s.id === id);
  if (song) { open(song); scrollTo(0, 0); }
}
$('prev-song').onclick = () => neighbor(-1);
$('next-song').onclick = () => neighbor(1);

/* ---------- ferramentas da música ---------- */
let simple = false, metroTimer = null, wake = null, shown = null;
function renderSongTools(song) {
  shown = song;
  $('s-status').textContent = '';
  $('add-set').innerHTML = option('', '+ Repertório…') + sets.map(x => option(x.name, x.name)).join('');
  $('add-set').hidden = !sets.length;
  const set = currentSet(), at = set ? set.ids.indexOf(song.id) : -1;
  $('set-nav').hidden = at < 0;
  if (at >= 0) $('set-pos').textContent = `${set.name}: ${at + 1} de ${set.ids.length}`;
  $('youtube').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${song.title} ${song.artist}`);
}
// chamada ao trocar de tela ou redesenhar a música: desliga o que depende da cifra na tela
function leaveSong() {
  if (mic && mic.kind === 'follow') stopMic();
  $('follow').setAttribute('aria-pressed', 'false');
}
function stopMetro() { clearInterval(metroTimer); metroTimer = null; $('metro').setAttribute('aria-pressed', 'false'); }
function click() {
  const ac = audio(), o = ac.createOscillator(), g = ac.createGain();
  o.frequency.value = 1200;
  g.gain.setValueAtTime(0.3, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.05);
  o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.06);
}
function startMetro() {
  const bpm = Math.max(40, Math.min(220, +$('metro-bpm').value || 80));
  $('metro-bpm').value = bpm;
  $('metro').setAttribute('aria-pressed', 'true');
  click();
  metroTimer = setInterval(click, 60000 / bpm);
}
$('metro').onclick = () => (metroTimer ? stopMetro() : startMetro());
$('metro-bpm').onchange = () => { if (metroTimer) { stopMetro(); startMetro(); } };
$('simple').onclick = () => { simple = !simple; $('simple').setAttribute('aria-pressed', simple); open(current); };

$('follow').onclick = async () => {
  if (mic && mic.kind === 'follow') { leaveSong(); $('s-status').textContent = ''; return; }
  stopScroll();
  const spans = [...$('sheet').querySelectorAll('[data-chord]')];
  if (!spans.length) return;
  const step = Extras.follower(spans.map(e => e.dataset.chord));
  let at = -1;
  try {
    const ok = await openMic('follow', DSP.SIZE, (buf, sr) => {
      const f = DSP.chroma(buf, sr);
      if (f.rms < 0.012) return;
      const i = step(f.chroma);
      if (i === at || !spans[i].isConnected) return;
      if (spans[at]) spans[at].classList.remove('cur');
      at = i;
      spans[at].classList.add('cur');
      spans[at].scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    if (!ok) return;
    $('follow').setAttribute('aria-pressed', 'true');
    $('s-status').textContent = 'Toque a música desde o começo.';
  } catch (e) { $('s-status').textContent = e.message; }
};

async function stage(on) {
  document.body.classList.toggle('stage', on);
  try {
    if (on) wake = await navigator.wakeLock.request('screen'); // mantém a tela acesa
    else if (wake) { await wake.release(); wake = null; }
  } catch (e) { /* aparelho sem suporte */ }
}
$('stage').onclick = () => stage(true);
$('stage-off').onclick = () => stage(false);

/* ---------- busca no Cifra Club ---------- */
let searchId = 0;
$('search').onsubmit = async e => {
  e.preventDefault();
  const q = $('search-q').value.trim(), id = ++searchId;
  if (!q) { $('found').innerHTML = ''; return; }
  $('found').innerHTML = '<p class="note">Buscando…</p>';
  let found = null;
  try { const r = await fetch(Extras.searchUrl(q)); if (r.ok) found = Extras.parseSearch(await r.text()); } catch (err) { /* sem rede */ }
  if (id !== searchId) return;
  if (!found || !found.length) { $('found').innerHTML = `<p class="note">${found ? 'Nada encontrado.' : 'A busca não respondeu. Cole o link abaixo.'}</p>`; return; }
  $('found').innerHTML = found.map(s => `<button data-url="${esc(s.url)}">${esc(s.title)}<small>${esc(s.artist)}</small></button>`).join('');
};
$('found').onclick = e => {
  const b = e.target.closest('[data-url]');
  if (!b) return;
  $('cc-url').value = b.dataset.url;
  $('cc').requestSubmit();
  $('cc').scrollIntoView({ block: 'center' });
};

/* ---------- aba Treino ---------- */
// cada posição é uma colcheia: D = para baixo, U = para cima, - = pausa
const PATTERNS = { 'Básica': 'D-D-D-D-', 'Pop': 'D-DU-UDU', 'Balada': 'D-DUDUDU', 'Valsa (3/4)': 'D-DUDU', 'Só baixo e cordas': 'B-D-B-D-' };
$('pattern').innerHTML = Object.keys(PATTERNS).map(p => `<option>${p}</option>`).join('');
let step = 0, tick = 0, practiceTimer = null;
const progression = () => $('prog').value.split(/[\s,|]+/).filter(n => M.parseChord(n));
function renderPractice() {
  const p = progression(), now = p[step % p.length], next = p[(step + 1) % p.length];
  $('p-now').textContent = now || '—'; $('p-next').textContent = next || '—';
  $('p-now-dia').innerHTML = now ? diagram(now, false) : '';
  $('p-next-dia').innerHTML = next ? diagram(next, false) : '';
  const pat = PATTERNS[$('pattern').value];
  $('arrows').textContent = 'Batida: ' + [...pat].map(c => ({ D: '↓', U: '↑', B: 'baixo', '-': '·' }[c])).join(' ');
  $('beats').innerHTML = '<i></i>'.repeat(pat.length / 2);
}
function stopPractice() { clearInterval(practiceTimer); practiceTimer = null; $('p-play').textContent = '▶ Começar'; }
function resetPractice() { stopPractice(); step = tick = 0; renderPractice(); }
function beat() {
  const p = progression(), pat = PATTERNS[$('pattern').value];
  if (!p.length) return stopPractice();
  if (tick && tick % pat.length === 0) { step++; renderPractice(); }
  const i = tick % pat.length, name = p[step % p.length], mark = pat[i];
  if (mark === 'B') pluck(M.midiOf(M.shape(name) || [])[0] || 40, 0, 0.35);
  else if (mark !== '-') strum(name, mark === 'U', 0, mark === 'U' ? 0.1 : 0.18);
  [...$('beats').children].forEach((d, j) => d.classList.toggle('on', j === i >> 1));
  tick++;
}
function startPractice() {
  const bpm = Math.max(40, Math.min(200, +$('bpm').value || 80));
  $('bpm').value = bpm;
  audio();
  $('p-play').textContent = '❚❚ Parar';
  beat();
  practiceTimer = setInterval(beat, 30000 / bpm);
}
$('p-play').onclick = () => { if (practiceTimer) return stopPractice(); step = tick = 0; renderPractice(); startPractice(); };
$('p-step').onclick = () => { stopPractice(); step++; renderPractice(); const p = progression(); if (p.length) strum(p[step % p.length]); };
$('prog').oninput = resetPractice;
$('pattern').onchange = resetPractice;
$('bpm').onchange = () => { if (practiceTimer) { stopPractice(); startPractice(); } };
document.querySelector('.presets').onclick = e => { if (e.target.dataset.p) { $('prog').value = e.target.dataset.p; resetPractice(); } };

/* ---------- aba Afinador ---------- */
$('strings').innerHTML = M.TUNING.map((m, i) => `<button data-midi="${m}">${6 - i}ª ${M.SHARP[m % 12]}</button>`).join('');
$('strings').onclick = e => { const m = e.target.dataset.midi; if (m) pluck(+m, 0, 0.5); };
function showPitch(buf, sr) {
  const f = DSP.pitch(buf, sr);
  if (!f) return;
  const midi = 69 + 12 * Math.log2(f / 440);
  const target = M.TUNING.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
  const cents = Math.round((midi - target) * 100);
  $('note').textContent = M.SHARP[target % 12];
  $('hz').textContent = `${f.toFixed(1)} Hz · corda ${6 - M.TUNING.indexOf(target)}`;
  $('needle').style.left = 50 + Math.max(-50, Math.min(50, cents)) + '%';
  $('advice').textContent = Math.abs(cents) <= 5 ? 'Afinada ✓' : cents < 0 ? 'Baixa: aperte a tarraxa' : 'Alta: afrouxe a tarraxa';
}
$('tune').onclick = async () => {
  if (mic && mic.kind === 'tune') return stopMic();
  try {
    if (!(await openMic('tune', 4096, showPitch))) return;
    $('tune').textContent = 'Desligar'; $('tune').classList.add('on');
  } catch (e) { $('advice').textContent = e.message; }
};

list();
renderPractice();
tab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tom');
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
