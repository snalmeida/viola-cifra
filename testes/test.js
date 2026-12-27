const test = require('node:test'), assert = require('node:assert');
const M = require('../js/music.js'), D = require('../js/dsp.js');
const SR = 22050;

// violão sintético: cada nota com alguns harmônicos e decaimento
function strum(names, secs = 2) {
  const out = new Float32Array(SR * secs * names.length);
  names.forEach((name, n) => {
    for (const midi of M.midiOf(M.shape(name))) {
      const f = 440 * 2 ** ((midi - 69) / 12);
      for (let i = 0; i < SR * secs; i++) {
        let v = 0;
        for (let h = 1; h <= 4; h++) v += Math.sin(2 * Math.PI * f * h * i / SR) / (h * h);
        out[n * SR * secs + i] += 0.08 * v * Math.exp(-i / SR);
      }
    }
  });
  return out;
}

test('todos os desenhos contêm só notas do acorde e o baixo certo', () => {
  const sufs = ['', 'm', '7', 'm7', '7M', 'sus4', 'sus2', 'add9', 'º', 'm7(b5)', '6', '9', '7/9', '4', 'm6', '+'];
  const names = [];
  for (const r of M.SHARP) for (const s of sufs) names.push(r + s);
  names.push('D/F#', 'C/G', 'A/C#', 'G/B', 'Bb/D', 'Am/G');
  for (const name of names) {
    const f = M.shape(name), c = M.parseChord(name);
    assert.ok(f, 'sem desenho: ' + name);
    const notes = M.midiOf(f).map(n => M.mod(n));
    const tones = M.intervals(c.suf).map(i => M.mod(c.root + i));
    assert.strictEqual(notes[0], c.bass ?? c.root, 'baixo errado: ' + name + ' ' + f);
    assert.ok(notes.slice(1).every(n => tones.includes(n)), 'nota estranha: ' + name + ' ' + f);
  }
});

test('transposição mantém a coluna dos acordes', () => {
  assert.strictEqual(M.transposeLine('C       G/B     Am', 2, false), 'D       A/C#    Bm');
  assert.strictEqual(M.transpose('Bb7M', -1, false), 'A7M');
  assert.ok(M.isChordLine('[Intro] G  D/F#  Em7  C9 (2x)'));
  assert.ok(!M.isChordLine('E eu cantei a minha canção'));
});

test('capotraste simplifica acordes com pestana', () => {
  assert.strictEqual(M.suggestCapo(['Bb', 'Eb', 'F', 'Gm']), 3);
});

test('reconhece acordes e tom de um violão sintético', async () => {
  for (const prog of [['G', 'D', 'Em', 'C', 'G'], ['Am', 'Dm', 'E7', 'Am']]) {
    const r = await D.analyze(strum(prog), SR);
    assert.deepStrictEqual(r.segs.map(s => M.SHARP[s.root] + s.suf), prog);
    assert.strictEqual(M.keyName(r.key.k, r.key.minor), prog[0]);
  }
});

test('afinador mede as seis cordas soltas', () => {
  for (const midi of M.TUNING) {
    const f = 440 * 2 ** ((midi - 69) / 12);
    const buf = Float32Array.from({ length: 4096 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * f * i / 44100));
    assert.ok(Math.abs(1200 * Math.log2(D.pitch(buf, 44100) / f)) < 3, 'corda ' + midi);
  }
});
