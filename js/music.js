// Teoria musical, leitura de cifras e desenhos de acordes no violão.
(function (root) {
  const SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const FLAT = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const TUNING = [40, 45, 50, 55, 59, 64]; // E A D G B E (6ª -> 1ª corda)
  const mod = n => ((n % 12) + 12) % 12;
  const pc = s => mod(BASE[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0));
  const noteName = (n, flat) => (flat ? FLAT : SHARP)[mod(n)];

  const CHORD = /^([A-G][#b]?)((?:maj|min|dim|aug|sus|add|m|M|º|°|\+|-|[0-9]|#|b|\(|\)|\/(?=[0-9#b+-]))*)(?:\/([A-G][#b]?))?$/;
  function parseChord(name) {
    const m = CHORD.exec(String(name).trim().replace(/♯/g, '#').replace(/♭/g, 'b'));
    if (!m) return null;
    return { root: pc(m[1]), suf: m[2], bass: m[3] ? pc(m[3]) : null };
  }

  // Intervalos pedidos pelo sufixo (notação brasileira: 7M, º, 7/9, 4, etc.)
  function intervals(suf) {
    let s = suf.replace(/[()\/]/g, ' ').trim();
    if (/^(º|°|dim)/.test(s)) return [0, 3, 6, 9];
    const set = new Set([0]);
    const minor = /^(m(?!aj)|min|-)/.test(s);
    let third = minor ? 3 : 4, fifth = 7;
    if (/sus2/.test(s)) third = 2;
    else if (/sus|(^|[^0-9#b+-])4(?![0-9])/.test(s) || /^4/.test(s)) third = 5;
    if (/b5|5-|-5/.test(s)) fifth = 6;
    if (/aug|#5|5\+|^\+/.test(s)) fifth = 8;
    set.add(third); set.add(fifth);
    if (/7M|7\+|maj7|M7|maj9/.test(s)) set.add(11);
    else if (/7|(^|[^0-9#b])(9|11|13)/.test(s) && !/add/.test(s)) {
      if (/7/.test(s) || /^m?(9|11|13)/.test(s)) set.add(10);
    }
    if (/6/.test(s)) set.add(9);
    if (/b9|9-/.test(s)) set.add(1); else if (/#9|9\+/.test(s)) set.add(3); else if (/9|sus2|add2|^m?2/.test(s)) set.add(2);
    if (/#11|11\+/.test(s)) set.add(6); else if (/11/.test(s)) set.add(5);
    if (/b13|13-/.test(s)) set.add(8); else if (/13/.test(s)) set.add(9);
    if (/^5$/.test(s)) { set.delete(third); }
    return [...set].sort((a, b) => a - b);
  }

  function transpose(name, steps, flat) {
    const c = parseChord(name);
    if (!c) return name;
    return noteName(c.root + steps, flat) + c.suf + (c.bass == null ? '' : '/' + noteName(c.bass + steps, flat));
  }

  const flatKey = (k, minor) => (minor ? [0, 2, 3, 5, 7, 10] : [1, 3, 5, 8, 10]).includes(mod(k));
  const keyName = (k, minor) => noteName(k, flatKey(k, minor)) + (minor ? 'm' : '');

  // Desenhos abertos consagrados. x = corda abafada.
  const OPEN = {
    C: 'x32010', D: 'xx0232', E: '022100', G: '320003', A: 'x02220', F: '133211',
    Am: 'x02210', Dm: 'xx0231', Em: '022000',
    A7: 'x02020', B7: 'x21202', C7: 'x32310', D7: 'xx0212', E7: '020100', G7: '320001',
    Am7: 'x02010', Dm7: 'xx0211', Em7: '020000',
    C7M: 'x32000', D7M: 'xx0222', F7M: 'xx3210', A7M: 'x02120', G7M: '3x0002',
    Asus4: 'x02230', Dsus4: 'xx0233', Esus4: '022200', Asus2: 'x02200', Dsus2: 'xx0230',
    Cadd9: 'x32030'
  };

  const toFrets = s => [...s].map(c => (c === 'x' ? -1 : parseInt(c, 16)));

  function fingersNeeded(frets) {
    const used = frets.filter(f => f > 0);
    if (!used.length) return 0;
    const min = Math.min(...used);
    const first = frets.indexOf(min);
    // pestana só é possível se nenhuma corda solta estiver depois da primeira presa nela
    const barre = used.filter(f => f === min).length > 1 && !frets.slice(first).includes(0);
    return barre ? 1 + used.filter(f => f > min).length : used.length;
  }

  // Procura o melhor desenho: baixo correto, notas essenciais, mão alcançável.
  function search(c) {
    const ivs = intervals(c.suf);
    const tones = ivs.map(i => mod(c.root + i));
    const bass = c.bass == null ? c.root : c.bass;
    const optional = ivs.length > 3 ? [mod(c.root + 7)] : [];
    const must = tones.filter(t => !optional.includes(t));
    let best = null, bestScore = -Infinity;
    for (let pos = 1; pos <= 10; pos++) {
      const choices = TUNING.map(open => {
        const list = [-1];
        for (const f of [0, pos, pos + 1, pos + 2, pos + 3]) {
          const n = mod(open + f);
          if (tones.includes(n) || n === bass) list.push(f);
        }
        return list;
      });
      const cur = [];
      (function walk(i) {
        if (i === 6) {
          const first = cur.findIndex(f => f >= 0);
          if (first < 0) return;
          const notes = cur.map((f, s) => (f < 0 ? null : mod(TUNING[s] + f)));
          if (notes[first] !== bass) return;
          if (!must.every(t => notes.includes(t))) return;
          if (notes.some((n, s) => s > first && n != null && !tones.includes(n))) return;
          const sounding = cur.filter(f => f >= 0).length;
          if (sounding < Math.min(4, must.length + 1) || fingersNeeded(cur) > 4) return;
          let inner = 0;
          for (let s = first + 1; s < 6; s++) if (cur[s] < 0) inner += s === 5 ? 1 : 3;
          const fretted = cur.filter(f => f > 0);
          const span = fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0;
          const score = sounding * 3 - inner * 3 - pos * 1.5 - span - fingersNeeded(cur) * 1.2
            + (tones.every(t => notes.includes(t)) ? 3 : 0);
          if (score > bestScore) { bestScore = score; best = cur.slice(); }
          return;
        }
        for (const f of choices[i]) { cur[i] = f; walk(i + 1); }
      })(0);
    }
    return best;
  }

  const cache = new Map();
  function shape(name) {
    if (cache.has(name)) return cache.get(name);
    const c = parseChord(name);
    let frets = null;
    if (c) {
      const suf = c.suf.replace(/^maj7$|^M7$/, '7M').replace(/^4$|^sus$/, 'sus4').replace(/^min/, 'm');
      const open = c.bass == null &&
        (OPEN[SHARP[c.root] + suf] || OPEN[FLAT[c.root] + suf]);
      frets = open ? toFrets(open) : search(c);
    }
    cache.set(name, frets);
    return frets;
  }

  const midiOf = frets => frets.map((f, s) => (f < 0 ? null : TUNING[s] + f)).filter(n => n != null);

  // Escolhe a casa do capotraste que deixa os acordes mais fáceis.
  const EASY = new Set(['C', 'D', 'E', 'G', 'A', 'Am', 'Dm', 'Em', 'A7', 'B7', 'C7', 'D7', 'E7', 'G7', 'Am7', 'Em7', 'Dm7', 'C7M', 'D7M', 'F7M', 'A7M', 'Cadd9']);
  function suggestCapo(chords) {
    let best = 0, bestScore = -1;
    for (let capo = 0; capo <= 7; capo++) {
      const score = chords.filter(n => EASY.has(transpose(n, -capo, false))).length - capo * 0.05;
      if (score > bestScore + 1e-9) { bestScore = score; best = capo; }
    }
    return best;
  }

  // Caracteres que não aparecem na tela mas impedem o app de reconhecer os acordes.
  const clean = text => String(text)
    .replace(/\r\n?|[\u2028\u2029\u0085\v\f]/g, '\n')
    .replace(/(?![\n\t])[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Co}]/gu, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u2800\u3000]/g, ' ');

  // Separa uma cifra em texto puro em linhas de acordes, letra e seções.
  function isChordLine(line) {
    // ignora rótulos ("Intro:", "Refrão:") e observações entre parênteses ("(riff)")
    const tokens = line.replace(/^\s*[A-Za-zÀ-ú][A-Za-zÀ-ú0-9 ]{2,20}(:|\s-\s)/, ' ')
      .replace(/(^|\s)\([^)]*[a-zà-ú]{3,}[^)]*\)/gi, ' ')
      .replace(/\[[^\]]*\]/g, ' ').trim().split(/[\s|,]+/)
      .filter(t => t && !/^([|:\-–%.]+|\(?\d+x\)?|x\d+|\(|\))$/i.test(t));
    return tokens.length > 0 && tokens.every(t => parseChord(t.replace(/^\(|\)$/g, '')) || parseChord(t));
  }
  const chordsIn = text => {
    const out = [];
    for (const line of clean(text).split('\n')) {
      if (!isChordLine(line)) continue;
      for (let t of line.replace(/\[[^\]]*\]/g, ' ').split(/[\s|,]+/)) {
        if (!parseChord(t)) t = t.replace(/^\(|\)$/g, '');
        if (parseChord(t)) out.push(t);
      }
    }
    return out;
  };

  const SPLIT = /(\[[^\]]*\]|\s+|[|,]+)/;

  // Tablatura: linhas como "E|--0--2--|". Os números são casas do braço.
  const isTabLine = line => /^\s*[A-Ga-g][#b]?\s*[|:]?[-|]/.test(line) && /-{2}|\|.*-.*\|/.test(line) && /^[^|:-]{0,4}[|:-]/.test(line);
  const FRET = /\d+(?![\dxX])/g;
  const tabStart = line => line.search(/[|:-]/);
  // Soma "steps" casas a um bloco de tablatura; se alguma casa ficar negativa, o bloco sobe uma oitava.
  function transposeTab(lines, steps) {
    const frets = lines.flatMap(l => (l.slice(tabStart(l)).match(FRET) || []).map(Number));
    if (!steps || !frets.length) return lines;
    let s = steps;
    while (Math.min(...frets) + s < 0) s += 12;
    while (Math.max(...frets) + s > 19 && Math.min(...frets) + s - 12 >= 0) s -= 12;
    return lines.map(line => {
      let out = line.slice(0, tabStart(line)), owe = 0;
      for (const part of line.slice(tabStart(line)).split(/(\d+(?![\dxX])|-+)/)) {
        if (/^\d+$/.test(part) && !/^[xX]/.test(line.slice(out.length + part.length))) {
          const next = String(Number(part) + s);
          owe += next.length - part.length;
          out += next;
        } else if (/^-+$/.test(part) && owe) { // compensa nos traços para manter as colunas
          const len = Math.max(1, part.length - owe);
          owe -= part.length - len;
          out += '-'.repeat(len);
        } else out += part;
      }
      return out;
    });
  }
  // Aplica a transposição em todas as tablaturas do texto.
  function transposeTabs(lines, steps) {
    const out = lines.slice();
    for (let i = 0; i < out.length; i++) {
      if (!isTabLine(out[i])) continue;
      let j = i;
      while (j < out.length && isTabLine(out[j])) j++;
      out.splice(i, j - i, ...transposeTab(out.slice(i, j), steps));
      i = j - 1;
    }
    return out;
  }

  // Transpõe uma linha de acordes mantendo cada um na sua coluna.
  function transposeLine(line, steps, flat, map) {
    let out = '', debt = 0;
    for (const part of line.split(SPLIT)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        const len = Math.max(1, part.length - debt);
        debt -= part.length - len;
        out += ' '.repeat(len);
        continue;
      }
      let t = part, pre = '', post = '';
      if (!parseChord(t)) { pre = /^\(/.test(t) ? '(' : ''; post = /\)$/.test(t) ? ')' : ''; t = t.slice(pre.length, t.length - post.length); }
      const next = parseChord(t) ? pre + (map || String)(steps ? transpose(t, steps, flat) : t) + post : part;
      debt += next.length - part.length;
      out += next;
    }
    return out;
  }

  const api = { SHARP, TUNING, mod, noteName, parseChord, intervals, transpose, transposeLine, flatKey, keyName, shape, midiOf, suggestCapo, isChordLine, chordsIn, isTabLine, transposeTabs, SPLIT, clean };
  if (typeof module !== 'undefined') module.exports = api; else root.Music = api;
})(this);
