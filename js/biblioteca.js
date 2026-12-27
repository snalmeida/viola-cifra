// Níveis por quantidade de acordes, catálogo por ritmo e sugestão de repertório (com ou sem IA).
(function (root) {
  const M = typeof module !== 'undefined' ? require('./music.js') : root.Music;
  const plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  const LEVELS = ['Iniciante', 'Básico', 'Profissional'];
  const countChords = body => new Set(M.chordsIn(body || '')).size;
  // até 4 acordes: iniciante; até 8: básico; acima disso: profissional
  function level(body) {
    const n = countChords(body);
    return n ? LEVELS[n <= 4 ? 0 : n <= 8 ? 1 : 2] : null;
  }

  // Só títulos, artistas e ano aproximado: a cifra é baixada quando a pessoa abre a música.
  const RAW = {
    'Samba': 'As Rosas Não Falam|Cartola|1976;O Mundo é um Moinho|Cartola|1976;Trem das Onze|Adoniran Barbosa|1964;Saudosa Maloca|Adoniran Barbosa|1955;O Sol Nascerá|Cartola|1974;Foi um Rio que Passou em Minha Vida|Paulinho da Viola|1970;Canta Canta, Minha Gente|Martinho da Vila|1974;Não Deixe o Samba Morrer|Alcione|1975;Deixa a Vida Me Levar|Zeca Pagodinho|2002',
    'Pagode': 'Cheia de Manias|Raça Negra|1992;É Tarde Demais|Raça Negra|1995;Que Se Chama Amor|Só Pra Contrariar|1993;Depois do Prazer|Só Pra Contrariar|1997;Marrom Bombom|Os Morenos|1995;Temporal|Art Popular|1996;Deixa Acontecer|Grupo Revelação|2002;Tá Vendo Aquela Lua|Exaltasamba|2011',
    'Sertanejo': 'Evidências|Chitãozinho & Xororó|1990;Fio de Cabelo|Chitãozinho & Xororó|1982;É o Amor|Zezé Di Camargo & Luciano|1991;Pense em Mim|Leandro & Leonardo|1990;Romaria|Renato Teixeira|1977;Tocando em Frente|Almir Sater|1990;Ai Se Eu Te Pego|Michel Teló|2011;Infiel|Marília Mendonça|2016',
    'Rock': 'Tempo Perdido|Legião Urbana|1986;Pais e Filhos|Legião Urbana|1989;Exagerado|Cazuza|1985;Metamorfose Ambulante|Raul Seixas|1973;Maluco Beleza|Raul Seixas|1977;Epitáfio|Titãs|2001;Meu Erro|Os Paralamas do Sucesso|1984;Anna Júlia|Los Hermanos|1999;Primeiros Erros|Capital Inicial|2000',
    'MPB': 'Anunciação|Alceu Valença|1983;Sozinho|Caetano Veloso|1998;O Leãozinho|Caetano Veloso|1977;Velha Infância|Tribalistas|2002;Como Nossos Pais|Elis Regina|1976;Oceano|Djavan|1989;Aquarela|Toquinho|1983;Travessia|Milton Nascimento|1967;Trem-Bala|Ana Vilela|2016',
    'Forró': 'Asa Branca|Luiz Gonzaga|1947;O Xote das Meninas|Luiz Gonzaga|1953;Numa Sala de Reboco|Luiz Gonzaga|1964;Esperando na Janela|Gilberto Gil|2000;Xote dos Milagres|Falamansa|2000;Rindo à Toa|Falamansa|2000',
    'Gospel': 'Faz um Milagre em Mim|Regis Danese|2008;Ressuscita-me|Aline Barros|2011;Raridade|Anderson Freire|2013;Ninguém Explica Deus|Preto no Branco|2015;Lugar Secreto|Gabriela Rocha|2018',
    'Pop': 'Amor I Love You|Marisa Monte|2000;Só Hoje|Jota Quest|2002;Dois Rios|Skank|2003;Pra Você Guardei o Amor|Nando Reis|2009'
  };
  const GENRES = Object.keys(RAW);
  const CATALOG = GENRES.flatMap(genre => RAW[genre].split(';').map(x => {
    const [title, artist, year] = x.split('|');
    return { title, artist, year: +year, genre };
  }));
  const ERAS = { 'ate1989': [0, 1989], '1990': [1990, 1999], '2000': [2000, 2009], '2010': [2010, 9999] };

  // compara títulos sem acento, pontuação, "&"/"e" e artigo inicial
  const loose = s => plain(s).replace(/&/g, ' e ').replace(/^(o|a|os|as) /, '').replace(/[^a-z0-9]/g, '');
  const songKey = s => loose(s.title) + '|' + loose(s.artist);
  const without = (items, used) => {
    const keys = new Set(used.map(songKey));
    return items.filter(s => !keys.has(songKey(s)));
  };
  // músicas que já estão em repertórios daquele ritmo (sem ritmo escolhido: em qualquer um)
  function inSets(genre, sets, songs) {
    const byId = new Map(songs.map(s => [s.id, s]));
    const ids = new Set();
    for (const set of sets) {
      const list = set.ids.map(id => byId.get(id)).filter(Boolean);
      const sameStyle = !genre || set.genre === genre || list.some(s => s.genre === genre);
      if (sameStyle) list.forEach(s => ids.add(s.id));
    }
    return [...ids].map(id => byId.get(id));
  }

  const same = (a, b) => plain(a.title) === plain(b.title) && plain(a.artist) === plain(b.artist);

  // Sugestão sem IA: junta músicas salvas e catálogo que atendam aos filtros.
  // O nível só é conhecido de quem já tem a cifra; as outras ficam "a confirmar".
  function suggest(filters, songs, random = Math.random, used = []) {
    const { genre = '', artist = '', era = '', level: wanted = '', count = 10 } = filters;
    const who = plain(artist), range = ERAS[era];
    const pool = songs.map(s => {
      const known = CATALOG.find(c => same(c, s));
      return { id: s.id, title: s.title, artist: s.artist, genre: s.genre || (known && known.genre) || '', year: known && known.year, level: level(s.body) };
    }).concat(CATALOG.filter(c => !songs.some(s => same(c, s))).map(c => ({ ...c, level: null })));
    return without(pool, used)
      .filter(s => (!genre || s.genre === genre) && (!who || plain(s.artist).includes(who)) &&
        (!range || (s.year >= range[0] && s.year <= range[1])) && (!wanted || !s.level || s.level === wanted))
      .map(s => ({ s, rank: (wanted && s.level === wanted ? -2 : 0) + (s.id ? -1 : 0) + random() }))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, count)
      .map(x => x.s);
  }

  /* ---------- IA com a chave da própria pessoa: Gemini (plano gratuito) ou Claude (pago) ---------- */
  const GEMINI_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']; // o segundo entra se o primeiro falhar
  const isClaude = key => key.startsWith('sk-ant-');
  // Tira o que costuma vir junto ao copiar (espaços, quebras, aspas, caracteres invisíveis).
  function cleanKey(text) {
    const key = String(text).replace(/[\s\u200B-\u200F\u2060\uFEFF"'`\u201C\u201D]/g, '');
    if (/[^\x21-\x7E]|\.\.\./.test(key)) throw new Error('A chave colada está incompleta ou escondida (com ••• ou …). No site, use o botão de copiar ao lado da chave.');
    return key;
  }
  const INSTRUCTIONS = 'Você monta repertórios de violão para um app brasileiro. Sugira apenas músicas que existem, com título e artista como são conhecidos no Cifra Club. Não escreva letras nem cifras. O nível é a sua estimativa pela quantidade de acordes. O motivo tem no máximo uma frase curta, em português.';
  const SCHEMA = {
    type: 'object', additionalProperties: false, required: ['nome', 'musicas'],
    properties: {
      nome: { type: 'string' },
      musicas: { type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['titulo', 'artista', 'nivel', 'motivo'],
        properties: { titulo: { type: 'string' }, artista: { type: 'string' }, nivel: { type: 'string', enum: LEVELS }, motivo: { type: 'string' } }
      } }
    }
  };
  function aiRequest(key, filters, songs, model = GEMINI_MODELS[0]) {
    const lines = [
      filters.genre && `Ritmo: ${filters.genre}`,
      filters.artist && `Artista ou referência de gosto: ${filters.artist}`,
      filters.era && `Época: ${{ ate1989: 'até 1989', 1990: 'anos 1990', 2000: 'anos 2000', 2010: 'de 2010 em diante' }[filters.era]}`,
      filters.level && `Nível no violão: ${filters.level} (Iniciante: até 4 acordes; Básico: até 8; Profissional: cifra completa)`,
      `Quantidade: ${filters.count} músicas`,
      filters.wish && `Pedido: ${filters.wish}`,
      filters.avoid && filters.avoid.length && `Já estão nos meus repertórios, não sugira: ${filters.avoid.slice(0, 150).map(s => `${s.title} (${s.artist})`).join('; ')}`,
      songs.length && `Músicas que já tenho salvas, para entender meu gosto: ${songs.slice(0, 40).map(s => `${s.title} (${s.artist})`).join('; ')}`
    ].filter(Boolean);
    if (!isClaude(key)) {
      return {
        url: 'https://generativelanguage.googleapis.com/v1beta/interactions',
        options: {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            model,
            store: false,
            system_instruction: INSTRUCTIONS,
            input: lines.join('\n'),
            response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA }
          })
        }
      };
    }
    return {
      url: 'https://api.anthropic.com/v1/messages',
      options: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-beta': 'server-side-fallback-2026-07-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: 'claude-opus-5-6',
          max_tokens: 16000,
          fallbacks: 'default',
          output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
          system: INSTRUCTIONS,
          messages: [{ role: 'user', content: lines.join('\n') }]
        })
      }
    };
  }
  // texto da resposta em cada serviço
  function answer(data) {
    if (data.steps) { // Gemini
      if (data.status && data.status !== 'completed') return null;
      return data.steps.filter(s => s.type === 'model_output').flatMap(s => s.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    }
    if (data.stop_reason !== 'end_turn') return null; // Claude
    return data.content.filter(b => b.type === 'text').map(b => b.text).join('');
  }
  function aiParse(status, data) {
    const error = data && (Array.isArray(data) ? data[0] : data).error;
    const message = (error && error.message) || '';
    if (status === 401 || status === 403 || /api key/i.test(message)) throw new Error('A chave foi recusada. Confira e cole de novo.');
    if (status === 429) throw new Error('Limite de pedidos atingido. Tente de novo mais tarde.');
    if (status !== 200 || !data) throw new Error(message || `A IA respondeu com erro ${status}.`);
    const text = answer(data);
    if (text == null) throw new Error('A IA não concluiu a resposta. Tente de novo.');
    let out;
    try { out = JSON.parse(text); } catch (e) { out = null; }
    if (!out || !Array.isArray(out.musicas)) throw new Error('Resposta da IA em formato inesperado. Tente de novo.');
    return {
      name: String(out.nome || 'Sugestão da IA'),
      songs: out.musicas.filter(m => m && m.titulo && m.artista).map(m => ({ title: String(m.titulo), artist: String(m.artista), level: LEVELS.includes(m.nivel) ? m.nivel : null, why: String(m.motivo || ''), estimated: true }))
    };
  }

  const api = { LEVELS, GENRES, CATALOG, countChords, level, suggest, without, inSets, same, plain, isClaude, cleanKey, GEMINI_MODELS, aiRequest, aiParse };
  if (typeof module !== 'undefined') module.exports = api; else root.Biblioteca = api;
})(this);
