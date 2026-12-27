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

const reply = JSON.stringify({ nome: 'R', musicas: [{ titulo: 'T', artista: 'A', nivel: 'Básico', motivo: 'm' }] });

test('pedido e resposta do Gemini', () => {
  const req = B.aiRequest('chave', { genre: 'Rock', count: 5 }, []);
  assert.match(req.url, /generativelanguage/);
  assert.strictEqual(JSON.parse(req.options.body).store, false);
  const ok = { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: reply }] }] };
  assert.strictEqual(B.aiParse(200, ok).songs[0].title, 'T');
  assert.throws(() => B.aiParse(400, [{ error: { message: 'API key not valid.' } }]), /recusada/);
  assert.throws(() => B.aiParse(429, null), /Limite/);
});

test('chave do Claude continua funcionando', () => {
  const req = B.aiRequest('sk-ant-x', { count: 5 }, []);
  assert.match(req.url, /anthropic/);
  assert.strictEqual(B.aiParse(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: reply }] }).songs.length, 1);
  assert.throws(() => B.aiParse(200, { stop_reason: 'refusal', content: [] }), /concluiu/);
});

test('limpa a chave colada e recusa chave escondida', () => {
  assert.strictEqual(B.cleanKey(' "AIza\u200babc_-123"\n'), 'AIzaabc_-123');
  assert.throws(() => B.cleanKey('AIza••••••1234'), /copiar/);
  assert.throws(() => B.cleanKey('AIza...1234'), /copiar/);
});

test('não repete músicas de repertórios do mesmo ritmo', () => {
  const songs = [{ id: '1', title: 'Evidências', artist: 'Chitãozinho & Xororó', genre: 'Sertanejo', body: '' }, { id: '2', title: 'Exagerado', artist: 'Cazuza', genre: 'Rock', body: '' }];
  const sets = [{ name: 'a', ids: ['1'] }, { name: 'b', ids: ['2'] }];
  const used = B.inSets('Sertanejo', sets, songs);
  assert.deepStrictEqual(used.map(s => s.id), ['1']);
  assert.ok(!B.suggest({ genre: 'Sertanejo', count: 50 }, songs, Math.random, used).some(s => s.title === 'Evidências'));
  assert.strictEqual(B.without([{ title: 'Evidencias', artist: 'Chitãozinho e Xororó' }], used).length, 0);
  assert.match(JSON.parse(B.aiRequest('k', { count: 5, avoid: used }, []).options.body).input, /não sugira: Evidências/);
});
