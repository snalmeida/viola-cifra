const test = require('node:test'), assert = require('node:assert');
const B = require('../js/biblioteca.js');

test('nível pela quantidade de acordes', () => {
  assert.strictEqual(B.level('C G Am F\nletra'), 'Iniciante');
  assert.strictEqual(B.level('C G Am F Dm'), 'Básico');
  assert.strictEqual(B.level('C G Am F Dm Em A D E'), 'Profissional');
  assert.strictEqual(B.level(''), null);
});

test('sugestão respeita ritmo, época, artista e nível conhecido', () => {
  const songs = [{ id: 'a', title: 'Minha', artist: 'Eu', genre: 'Samba', body: 'C G' }, { id: 'b', title: 'Outra', artist: 'Eu', genre: 'Samba', body: 'C G Am F Dm' }];
  const r = B.suggest({ genre: 'Samba', level: 'Iniciante', count: 50 }, songs);
  assert.strictEqual(r[0].id, 'a');
  assert.ok(!r.some(s => s.id === 'b'));
  assert.ok(r.every(s => s.genre === 'Samba'));
  assert.ok(B.suggest({ genre: 'Rock', era: '1990', count: 50 }, []).every(s => s.year >= 1990 && s.year <= 1999));
  assert.ok(B.suggest({ artist: 'cartola', count: 50 }, []).every(s => s.artist === 'Cartola'));
});

test('pedido à IA e leitura da resposta', () => {
  const body = JSON.parse(B.aiRequest('k', { genre: 'Rock', count: 5 }, []).options.body);
  assert.strictEqual(body.output_config.format.type, 'json_schema');
  const ok = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"nome":"R","musicas":[{"titulo":"T","artista":"A","nivel":"Básico","motivo":"m"}]}' }] };
  assert.strictEqual(B.aiParse(200, ok).songs[0].title, 'T');
  assert.throws(() => B.aiParse(401, {}), /recusada/);
  assert.throws(() => B.aiParse(200, { stop_reason: 'refusal', content: [] }), /concluiu/);
});
