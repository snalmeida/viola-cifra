const test = require('node:test'), assert = require('node:assert');
const { songUrl } = require('../js/importar.js');

test('aceita só links de música do Cifra Club', () => {
  assert.strictEqual(songUrl('m.cifraclub.com.br/Artista/musica?x=1'), 'https://www.cifraclub.com.br/artista/musica/');
  for (const bad of ['https://exemplo.com/a/b', 'https://cifraclub.com.br.exemplo.com/a/b', 'cifraclub.com.br/artista', 'javascript:alert(1)'])
    assert.strictEqual(songUrl(bad), null, bad);
});
