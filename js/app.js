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
const TABS = ['cifras', 'tom', 'treino', 'afinar'];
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
const B = Biblioteca;
let pane = 'buscar', levelFilter = '';
const saved = song => songs.includes(song);
const byId = id => songs.find(s => s.id === id);
function row(s, extra = '') {
  const info = s.body ? `${B.level(s.body) || 'sem acordes'} · ${B.countChords(s.body)} acordes` : 'cifra ainda não baixada';
  return `<div class="item"><button data-id="${esc(s.id)}">${esc(s.title)}<small>${esc(s.artist)} · ${info}</small></button>${extra}</div>`;
}
function list() {
  view('list-view');
  document.querySelectorAll('[data-pane]').forEach(b => b.setAttribute('aria-selected', b.dataset.pane === pane));
  ['buscar', 'musicas', 'reps', 'sugerir'].forEach(p => { $('p-' + p).hidden = p !== pane; });
  const q = plain($('q').value);
  const found = songs.filter(s => plain(s.title + ' ' + s.artist).includes(q) && (!levelFilter || B.level(s.body) === levelFilter))
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  $('songs').innerHTML = found.map(s => row(s)).join('') || '<p class="note">Nenhuma música aqui ainda.</p>';
  document.querySelectorAll('[data-level]').forEach(b => b.setAttribute('aria-pressed', b.dataset.level === levelFilter));
  renderSets();
}
document.querySelector('.seg').onclick = e => { if (e.target.dataset.pane) { pane = e.target.dataset.pane; list(); } };
$('levels').onclick = e => { if (e.target.dataset.level != null) { levelFilter = e.target.dataset.level; list(); } };
$('q').oninput = list;
$('songs').onclick = e => { const b = e.target.closest('[data-id]'); if (b) { activeSet = ''; openById(b.dataset.id); } };
function openById(id) {
  const song = byId(id);
  if (!song) return;
  if (song.body) { open(song); scrollTo(0, 0); } else fetchPending(song);
}

function edit(song) {
  editing = song;
  $('e-title').value = song.title; $('e-artist').value = song.artist; $('e-body').value = song.body;
  view('editor');
}
$('new').onclick = () => edit({ title: '', artist: '', body: '' });
$('cancel').onclick = () => (editing.body ? open(editing) : list());
$('editor').onsubmit = e => {
  e.preventDefault();
  const data = { title: $('e-title').value.trim() || 'Sem nome', artist: $('e-artist').value.trim(), body: $('e-body').value.replace(/\t/g, '    ') };
  Object.assign(editing, data);
  if (!editing.id) Object.assign(editing, { id: newId(), shift: 0, capo: 0 });
  if (!saved(editing)) songs.push(editing);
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
  const n = B.countChords(song.body);
  $('s-level').textContent = n ? `${B.level(song.body)} · ${n} acordes` : '';
  const { steps, flat, key } = playSteps(song);
  $('s-title').textContent = song.title; $('s-artist').textContent = song.artist;
  $('s-key').textContent = key ? M.keyName(key.k + song.shift, key.minor) : '—';
  $('s-capo').textContent = song.capo || '0';
  const map = simple ? Extras.simplify : null;
  const chordSpan = (name, text) => `<span data-chord="${esc(name)}">${esc(text)}</span>`;
  $('sheet').innerHTML = M.transposeTabs(M.clean(song.body).split('\n'), steps).map(line => {
    if (M.isTabLine(line)) return esc(line);
    if (M.isChordLine(line)) {
      const moved = steps || simple ? M.transposeLine(line, steps, flat, map) : line;
      return '<span class="c">' + moved.split(M.SPLIT).map(t => {
        const name = M.parseChord(t) ? t : t.replace(/^\(|\)$/g, '');
        return M.parseChord(name) ? chordSpan(name, t) : esc(t);
      }).join('') + '</span>';
    }
    if (/^\s*\[.*\]\s*$/.test(line) && !M.parseChord(line.trim().slice(1, -1))) return `<span class="h">${esc(line)}</span>`;
    // acordes no meio da letra: "[C]Meu [G]amor"
    return line.split(/(\[[^\]]*\])/).map(part => {
      const inner = /^\[(.*)\]$/.exec(part);
      if (!inner || !M.parseChord(inner[1])) return esc(part);
      const name = steps || simple ? M.transposeLine(inner[1], steps, flat, map) : inner[1];
      return `<span class="c">[${chordSpan(name, name)}]</span>`;
    }).join('');
  }).join('\n');
  const unique = [...new Set([...$('sheet').querySelectorAll('[data-chord]')].map(e => e.dataset.chord))];
  if (simple) {
    const before = [...new Set(M.chordsIn(song.body).map(n => steps ? M.transpose(n, steps, flat) : n))];
    const changed = before.filter(n => Extras.simplify(n) !== n).length;
    const capo = M.suggestCapo([...new Set(before.map(n => M.transpose(Extras.simplify(n), song.capo)))]);
    $('s-status').textContent = (changed ? `Simplificado: ${changed} acorde(s) trocado(s).` : 'Esta cifra já usa só acordes básicos.')
      + (capo !== song.capo ? ` Toque em "Capo fácil" para evitar pestanas.` : '');
  }
  $('s-chords').innerHTML = unique.map(n => `<button data-chord="${esc(n)}">${diagram(n)}</button>`).join('');
}
function change(field, delta) {
  if (field === 'capo') current.capo = Math.max(0, Math.min(9, current.capo + delta));
  else current.shift = ((current.shift + delta + 18) % 12) - 6;
  persist(); open(current);
}
// música ainda não salva (vinda da busca) não é gravada ao mudar o tom
function persist() { if (saved(current)) save(); }
$('s-down').onclick = () => change('shift', -1);
$('s-up').onclick = () => change('shift', 1);
$('c-down').onclick = () => change('capo', -1);
$('c-up').onclick = () => change('capo', 1);
$('auto-capo').onclick = () => {
  current.capo = M.suggestCapo([...new Set(M.chordsIn(current.body).map(n => M.transpose(simple ? Extras.simplify(n) : n, current.shift)))]);
  persist(); open(current);
};
$('back').onclick = list;
$('edit').onclick = () => edit(current);
$('del').onclick = async () => {
  if (!(await ask(`Apagar "${current.title}"?`))) return;
  songs = songs.filter(s => s !== current);
  sets.forEach(x => (x.ids = x.ids.filter(id => id !== current.id)));
  save(); saveSets(); list();
};

// Junta o backup com o que já existe: nada é apagado.
function restore(data) {
  const items = Array.isArray(data) ? data : data.songs;
  if (!Array.isArray(items) || !items.every(s => s && typeof s.body === 'string')) throw new Error('não é um backup do Viola Cifra');
  for (const s of items) {
    const id = typeof s.id === 'string' ? s.id : newId();
    const song = { id, title: String(s.title || 'Sem nome'), artist: String(s.artist || ''), genre: String(s.genre || ''), body: s.body, shift: Number(s.shift) || 0, capo: Number(s.capo) || 0 };
    const at = songs.findIndex(x => x.id === id);
    if (at < 0) songs.push(song); else if (song.body || !songs[at].body) songs[at] = song;
  }
  for (const x of (!Array.isArray(data) && data.sets) || []) {
    if (typeof x.name !== 'string' || !Array.isArray(x.ids)) continue;
    const set = createSet(x.name);
    set.ids = [...new Set([...set.ids, ...x.ids.map(String)])];
    set.genre = set.genre || String(x.genre || '');
  }
  save(); saveSets();
  return items.length;
}
const clean = text => text.replace(/^\uFEFF/, '').replace(/\r/g, '').trim();
$('import').onchange = async e => {
  let count = 0, bad = 0;
  for (const file of e.target.files) {
    try {
      const text = clean(await file.text()).replace(/\t/g, '    ');
      // reconhece o backup pelo conteúdo: no celular o nome do arquivo pode mudar
      if (/\.json$/i.test(file.name) || /^(\{\s*"songs"|\[\s*\{)/.test(text)) count += restore(JSON.parse(text));
      else if (/\.html?$/i.test(file.name)) count += restore([Importar.parsePage(text) || {}]);
      else count += restore([{ title: file.name.replace(/\.[^.]+$/, ''), body: text }]);
    } catch (err) { bad++; }
  }
  e.target.value = '';
  list();
  alert(`${count} cifra(s) importada(s)` + (bad ? `, ${bad} arquivo(s) com erro` : ''));
};
function restoreText(text) {
  try {
    const n = restore(JSON.parse(clean(text)));
    list();
    $('restore-text').value = '';
    $('restore-status').textContent = `Backup restaurado: ${n} música(s) e os repertórios.`;
  } catch (e) {
    $('restore-status').textContent = 'Não consegui ler esse backup. Confira se o texto ou o arquivo está completo.';
  }
}
$('restore').onclick = () => { $('restore-box').hidden = !$('restore-box').hidden; $('restore-status').textContent = ''; };
$('restore-file').onchange = async e => { const f = e.target.files[0]; if (f) restoreText(await f.text()); e.target.value = ''; };
$('restore-go').onclick = () => restoreText($('restore-text').value);
$('export').onclick = () => {
  const backup = JSON.stringify({ songs, sets }, null, 1);
  const name = `viola-cifra-backup-${new Date().toISOString().slice(0, 10)}.json`;
  if (window.Android) return Android.saveFile ? Android.saveFile(name, backup) : Android.share(backup);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([backup], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
window.onSaved = ok => alert(ok ? 'Backup salvo.' : 'O backup não foi salvo.');

// No app Android o download e a busca passam pelo lado nativo; no navegador o site bloqueia o download (CORS).
let downloading = null;
window.onCifra = (ok, data) => {
  const job = downloading;
  if (!job) return;
  downloading = null;
  $('cc-go').disabled = false;
  const page = ok ? Importar.parsePage(data) : null;
  if (!page) return job.fail(ok ? 'não achei a cifra nessa página.' : String(data));
  job.done(page);
};
function download(url, done, fail) {
  if (!window.Android) return fail('o navegador não deixa baixar direto (use o APK).');
  if (downloading) return fail('espere o download anterior terminar.');
  downloading = { done, fail };
  $('cc-go').disabled = true;
  Android.download(url);
}
function failed(url, why) {
  $('cc-box').open = true;
  $('cc-url').value = url || '';
  $('cc-status').innerHTML = `Não consegui baixar: ${esc(why)}` + (url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Abrir a música no site</a> e depois colar a cifra aqui.` : '');
  $('cc-box').scrollIntoView({ block: 'center' });
}
// Baixa e abre para ver; só entra na biblioteca quando a pessoa toca em "Salvar".
function preview(url, hint = {}) {
  $('cc-status').textContent = 'Baixando…';
  download(url, page => {
    $('cc-status').textContent = '';
    const have = songs.find(s => s.body && B.same(s, page));
    activeSet = '';
    open(have || { id: newId(), shift: 0, capo: 0, genre: '', ...hint, ...page });
    scrollTo(0, 0);
  }, why => failed(url, why));
}
$('cc').onsubmit = e => {
  e.preventDefault();
  const url = Importar.songUrl($('cc-url').value);
  if (!url) { $('cc-status').textContent = 'Cole o link de uma música, como cifraclub.com.br/artista/musica'; return; }
  preview(url);
};

async function searchSongs(query) {
  try {
    const r = await fetch(Extras.searchUrl(query));
    if (!r.ok) return null;
    const text = await r.text(), songs = Extras.parseSearch(text);
    songs.artists = Extras.parseArtists(text);
    return songs;
  } catch (e) { return null; }
}
// música de um repertório sugerido: procura e baixa quando é aberta pela primeira vez
async function fetchPending(song) {
  pane = 'buscar'; list();
  $('search-q').value = song.title;
  $('search-status').textContent = `Procurando "${song.title}"…`;
  const found = await searchSongs(`${song.title} ${song.artist}`);
  const hit = found && (found.find(s => B.same(s, song)) || found.find(s => B.plain(s.title) === B.plain(song.title)));
  if (!hit) {
    showResults(found, `Escolha a versão de "${song.title}".`);
    if (found && found.length) pending = song; else if (!found) failed('', 'a busca não respondeu.');
    return;
  }
  fill(song, hit.url);
}
let pending = null; // música sem cifra que está esperando a pessoa escolher a versão
function fill(song, url) {
  $('search-status').textContent = 'Baixando…';
  download(url, page => {
    $('search-status').textContent = '';
    Object.assign(song, { body: page.body });
    save(); open(song); scrollTo(0, 0);
  }, why => { $('search-status').textContent = ''; failed(url, why); });
}

let searchId = 0;
function showResults(found, message) {
  pending = null;
  const list = found || [];
  const artists = (found && found.artists || []).slice(0, 3);
  $('search-status').textContent = !found ? 'A busca no Cifra Club não respondeu. Veja as suas músicas abaixo ou use o link.' : list.length || artists.length ? message || '' : 'Nada encontrado.';
  $('found').innerHTML = artists.map(a => `<button data-artist="${esc(a.slug)}" data-name="${esc(a.name)}">🎤 ${esc(a.name)}<small>ver músicas</small></button>`).join('') + list.map(s => `<button data-url="${esc(s.url)}">${esc(s.title)}<small>${esc(s.artist)}</small></button>`).join('');
}
$('search').onsubmit = async e => {
  e.preventDefault();
  const q = $('search-q').value.trim(), id = ++searchId;
  if (!q) { showResults([]); $('search-status').textContent = ''; return; }
  $('search-status').textContent = 'Buscando…';
  const found = await searchSongs(q);
  if (id !== searchId) return;
  showResults(found);
  // as que já estão no aparelho aparecem mesmo sem internet
  const mine = songs.filter(s => B.plain(s.title + ' ' + s.artist).includes(B.plain(q)));
  $('found').insertAdjacentHTML('afterbegin', mine.map(s => `<button data-mine="${esc(s.id)}">${esc(s.title)}<small>${esc(s.artist)} · salva</small></button>`).join(''));
};
async function artistSongs(slug, name) {
  const id = ++searchId;
  $('search-status').textContent = 'Buscando…';
  const found = await searchSongs(name);
  if (id !== searchId) return;
  showResults(found && found.filter(s => s.url.includes(`/${slug}/`)), `Músicas de ${name}`);
}
$('found').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.artist) artistSongs(b.dataset.artist, b.dataset.name);
  else if (b.dataset.mine) { activeSet = ''; openById(b.dataset.mine); }
  else if (pending) fill(pending, b.dataset.url);
  else preview(b.dataset.url);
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
// perguntas em tela própria (as caixas do sistema falham em alguns aparelhos)
function ask(text) {
  $('ask-text').textContent = text;
  $('ask').returnValue = '';
  $('ask').showModal();
  return new Promise(done => $('ask').addEventListener('close', () => done($('ask').returnValue === 'ok'), { once: true }));
}
function createSet(name) {
  let set = sets.find(x => x.name === name);
  if (!set) sets.push((set = { name, ids: [] }));
  return set;
}
function renderSets() {
  const set = currentSet();
  $('sets').innerHTML = sets.map(x => `<button data-set="${esc(x.name)}" aria-pressed="${x === set}">${esc(x.name)}<small>${x.ids.length} música(s)</small></button>`).join('') || '<p class="note">Nenhum repertório ainda.</p>';
  $('set-open').hidden = !set;
  if (!set) return;
  $('set-title').textContent = set.name;
  $('set-songs').innerHTML = set.ids.map(byId).filter(Boolean)
    .map(s => row(s, `<button data-up="${esc(s.id)}" aria-label="Subir">↑</button><button data-out="${esc(s.id)}" aria-label="Tirar do repertório">✕</button>`)).join('') || '<p class="note">Vazio. Adicione uma música abaixo.</p>';
  const out = songs.filter(s => !set.ids.includes(s.id));
  $('set-add').innerHTML = option('', '+ Adicionar música salva…') + out.map(s => option(s.id, `${s.title} – ${s.artist}`)).join('');
}
$('set-form').onsubmit = e => {
  e.preventDefault();
  const name = $('set-name').value.trim();
  if (!name) return;
  createSet(name); activeSet = name; $('set-name').value = '';
  saveSets(); list();
};
$('sets').onclick = e => { const b = e.target.closest('[data-set]'); if (b) { activeSet = b.dataset.set; list(); } };
$('set-songs').onclick = e => {
  const b = e.target.closest('button'), set = currentSet();
  if (!b || !set) return;
  if (b.dataset.id) return openById(b.dataset.id);
  if (b.dataset.out) set.ids = set.ids.filter(id => id !== b.dataset.out);
  const at = set.ids.indexOf(b.dataset.up);
  if (at > 0) [set.ids[at - 1], set.ids[at]] = [set.ids[at], set.ids[at - 1]];
  saveSets(); list();
};
$('set-add').onchange = () => {
  const set = currentSet();
  if (set && $('set-add').value) { set.ids.push($('set-add').value); saveSets(); list(); }
};
$('set-del').onclick = async () => {
  if (!(await ask(`Apagar o repertório "${activeSet}"? As músicas continuam salvas.`))) return;
  sets = sets.filter(x => x.name !== activeSet); activeSet = ''; saveSets(); list();
};
function neighbor(delta) {
  const set = currentSet();
  if (set) openById(set.ids[set.ids.indexOf(current.id) + delta]);
}
$('prev-song').onclick = () => neighbor(-1);
$('next-song').onclick = () => neighbor(1);

const genreOptions = first => option('', first) + B.GENRES.map(g => option(g, g)).join('');
$('d-genre').innerHTML = genreOptions('Sem ritmo');
$('g-genre').innerHTML = genreOptions('Qualquer');
$('save').onclick = () => {
  const known = B.CATALOG.find(c => B.same(c, current));
  $('d-genre').value = current.genre || (known ? known.genre : '');
  $('d-sets').innerHTML = sets.map(x => `<label class="chk"><input type="checkbox" value="${esc(x.name)}" ${x.ids.includes(current.id) ? 'checked' : ''}> ${esc(x.name)}</label>`).join('');
  $('d-new').value = '';
  $('save-dialog').returnValue = '';
  $('save-dialog').showModal();
};
$('save-dialog').addEventListener('close', () => {
  if ($('save-dialog').returnValue !== 'ok') return;
  current.genre = $('d-genre').value;
  if (!saved(current)) songs.push(current);
  const chosen = [...$('d-sets').querySelectorAll('input:checked')].map(i => i.value);
  sets.forEach(x => {
    if (!chosen.includes(x.name)) x.ids = x.ids.filter(id => id !== current.id);
    else if (!x.ids.includes(current.id)) x.ids.push(current.id);
  });
  const name = $('d-new').value.trim();
  if (name) { const set = createSet(name); if (!set.ids.includes(current.id)) set.ids.push(current.id); }
  save(); saveSets(); open(current);
  $('s-status').textContent = 'Música salva.';
});

/* ---------- sugestão de repertório ---------- */
const AI_KEY = 'viola-ia-key'; // fica só neste aparelho e não entra no backup
let suggestion = [];
$('ai-key').value = localStorage.getItem(AI_KEY) || '';
$('ai-key').onchange = () => localStorage.setItem(AI_KEY, $('ai-key').value.trim());
$('ai-forget').onclick = () => { localStorage.removeItem(AI_KEY); $('ai-key').value = ''; $('g-status').textContent = 'Chave apagada.'; };
const filters = () => ({ genre: $('g-genre').value, artist: $('g-artist').value.trim(), era: $('g-era').value, level: $('g-level').value, wish: $('g-wish').value.trim(), count: Math.max(3, Math.min(20, +$('g-count').value || 8)) });
function showSuggestion(items, name) {
  suggestion = items;
  $('g-result').hidden = !items.length;
  $('g-name').value = name;
  $('g-list').innerHTML = items.map((s, i) => `<label class="chk"><input type="checkbox" value="${i}" checked> <span>${esc(s.title)}<small>${esc(s.artist)} · ${s.level ? s.level + (s.estimated ? ' (estimativa)' : '') : 'nível a confirmar'}${s.why ? ' · ' + esc(s.why) : ''}</small></span></label>`).join('');
}
$('g-free').onclick = () => {
  const f = filters(), items = B.suggest(f, songs, Math.random, B.inSets(f.genre, sets, songs));
  $('g-status').textContent = items.length >= f.count ? '' : items.length ? `Só encontrei ${items.length} que ainda não estão nos seus repertórios. A IA traz mais.` : 'Nada novo com esses filtros. Tente menos filtros ou use a IA.';
  showSuggestion(items, [f.genre || f.artist || 'Sugestão', f.level].filter(Boolean).join(' - '));
};
// No APK o pedido sai pelo Android; no site, pelo navegador. Devolve { status, data }.
const posts = new Map();
window.onPost = (id, status, text) => { const done = posts.get(id); posts.delete(id); if (done) done(status, text); };
async function post({ url, options }) {
  let status, text;
  if (window.Android && Android.post) {
    [status, text] = await new Promise(done => {
      const id = newId();
      posts.set(id, (s, t) => done([s, t]));
      Android.post(id, url, JSON.stringify(options.headers), options.body);
    });
    if (!status) throw new TypeError(text);
  } else {
    const r = await fetch(url, options);
    [status, text] = [r.status, await r.text()];
  }
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* resposta que não é JSON */ }
  return { status, data };
}
// Tenta o modelo principal e, se ele falhar por sobrecarga, cota ou conexão, o reserva.
async function askAI(key, wanted, mine) {
  const models = B.isClaude(key) ? [undefined] : B.GEMINI_MODELS;
  for (let i = 0; ; i++) {
    const last = i === models.length - 1;
    try {
      const r = await post(B.aiRequest(key, wanted, mine, models[i]));
      if (last || ![404, 429, 500, 502, 503, 504].includes(r.status)) return r;
    } catch (err) {
      if (last || !(err instanceof TypeError)) throw err;
    }
    $('g-status').textContent = 'O primeiro modelo não respondeu. Tentando o reserva…';
  }
}
$('suggest').onsubmit = async e => {
  e.preventDefault();
  let key;
  try { key = B.cleanKey($('ai-key').value); }
  catch (err) { $('ai-key').closest('details').open = true; $('g-status').textContent = err.message; return; }
  $('ai-key').value = key;
  if (!key) { $('ai-key').closest('details').open = true; $('g-status').textContent = 'Cole a sua chave em "Configurar a IA" ou use a sugestão grátis.'; return; }
  localStorage.setItem(AI_KEY, key);
  $('g-ai').disabled = true;
  $('g-status').textContent = 'A IA está montando o repertório…';
  try {
    const f = filters(), used = B.inSets(f.genre, sets, songs);
    const r = await askAI(key, { ...f, avoid: used }, songs.filter(s => s.body && s.id !== 'demo'));
    const out = B.aiParse(r.status, r.data);
    const fresh = B.without(out.songs, used); // a IA pode ignorar o pedido: confere de novo
    showSuggestion(fresh, out.name);
    $('g-status').textContent = fresh.length < out.songs.length ? `Tirei ${out.songs.length - fresh.length} que já estavam nos seus repertórios.` : '';
  } catch (err) {
    // TypeError: o pedido nem chegou a ter resposta; mostra o motivo que o aparelho informou
    $('g-status').textContent = !(err instanceof TypeError) ? err.message
      : navigator.onLine === false ? 'Você está sem internet.'
      : `Não consegui falar com a IA (${err.message}). Confira a internet e tente de novo.`;
  }
  $('g-ai').disabled = false;
};
$('g-save').onclick = () => {
  const chosen = [...$('g-list').querySelectorAll('input:checked')].map(i => suggestion[i.value]);
  if (!chosen.length) return;
  const set = createSet($('g-name').value.trim() || 'Sugestão');
  set.genre = set.genre || filters().genre;
  for (const s of chosen) {
    let song = (s.id && byId(s.id)) || songs.find(x => B.same(x, s));
    if (!song) songs.push((song = { id: newId(), title: s.title, artist: s.artist, genre: s.genre || filters().genre, body: '', shift: 0, capo: 0 }));
    if (!set.ids.includes(song.id)) set.ids.push(song.id);
  }
  save(); saveSets();
  activeSet = set.name; pane = 'reps';
  $('g-result').hidden = true;
  list(); scrollTo(0, 0);
};

/* ---------- ferramentas da música ---------- */
let simple = false, metroTimer = null, wake = null;
function renderSongTools(song) {
  $('s-status').textContent = '';
  $('save').textContent = saved(song) ? 'Salvar em…' : 'Salvar';
  $('del').hidden = !saved(song);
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
tab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'cifras');
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
