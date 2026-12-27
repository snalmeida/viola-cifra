const test = require('node:test'), assert = require('node:assert');
const M = require('../js/music.js'), D = require('../js/dsp.js'), E = require('../js/extras.js');

test('simplifica acordes mantendo a coluna', () => {
  assert.strictEqual(E.simplify('F#m7(b5)/E'), 'F#m');
  assert.strictEqual(M.transposeLine('C7M     G/B', 0, false, E.simplify), 'C       G');
});

test('lê o resultado da busca e descarta endereços estranhos', () => {
  const docs = [{ tipo: '2', txt: 'Teste', art: 'Alguém', dns: 'alguem', url: 'teste' }, { tipo: '1', art: 'x', dns: 'x' }, { tipo: '2', dns: '../x', url: 'y' }];
  const r = E.parseSearch(`callback(${JSON.stringify({ response: { docs } })})`);
  assert.deepStrictEqual(r.map(s => s.url), ['https://www.cifraclub.com.br/alguem/teste/']);
  assert.deepStrictEqual(E.parseSearch('erro'), []);
});

test('acompanha os acordes tocados, inclusive repetidos', () => {
  const chords = ['G', 'D', 'Em', 'C', 'G', 'D', 'C'], step = E.follower(chords);
  chords.forEach((name, i) => {
    const notes = new Array(12).fill(0);
    M.midiOf(M.shape(name)).forEach(n => (notes[n % 12] += 1));
    const size = Math.hypot(...notes), chroma = notes.map(v => v / size);
    let at;
    for (let k = 0; k < 15; k++) at = step(chroma);
    assert.strictEqual(at, i, 'parou em ' + at + ' esperando ' + i);
  });
});

test('linhas com rótulo ou observação também simplificam, sem trocar bemol por sustenido', () => {
  assert.ok(M.isChordLine('Intro: C7M  G/B'));
  assert.ok(M.isChordLine('G  D7  (riff)'));
  assert.ok(!M.isChordLine('Ela disse: a vida é bela'));
  assert.strictEqual(M.transposeLine('Intro: Bb7M  F/A', 0, false, E.simplify), 'Intro: Bb    F');
});

test('tom e capo mudam tablatura e outros formatos de acorde', () => {
  assert.deepStrictEqual(M.transposeTabs(['E|--0--2--9--|', 'B|--1--3--8--|'], 2), ['E|--2--4--11-|', 'B|--3--5--10-|']);
  assert.deepStrictEqual(M.transposeTabs(['E|--0--3--|'], -2), ['E|--10-13-|']); // corda solta sobe uma oitava
  assert.ok(!M.isTabLine('E - D - C'));
  assert.ok(M.isChordLine('C|G|Am'));
  assert.ok(M.isChordLine('Intro - G, D, Em'));
  assert.strictEqual(M.transposeLine('C|G, Am', 2), 'D|A, Bm');
});

test('caracteres invisíveis não escondem os acordes', () => {
  const body = '[Primeira Parte]\u200b\n\u2063A2\u00ad   E\u200b\nletra\u2028F#m7\u034f   D2\u0001';
  assert.deepStrictEqual(M.chordsIn(body), ['A2', 'E', 'F#m7', 'D2']);
  assert.strictEqual(M.clean(body).split('\n')[0], '[Primeira Parte]');
  assert.strictEqual(M.clean('A\u00a0\u00a0E\tção'), 'A  E\tção');
  assert.ok(M.intervals === undefined || M.intervals('2').includes(2));
});
