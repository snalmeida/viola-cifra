// Busca, simplificação e acompanhamento. Ideias inspiradas no CifrasHub (actus7/cifrashub, licença MIT).
(function (root) {
  const M = typeof module !== 'undefined' ? require('./music.js') : root.Music;

  const searchUrl = q => `https://solr.sscdn.co/cc/c7/?q=${encodeURIComponent(q)}&limit=15&start=0`;
  // A resposta pode vir como JSON puro ou embrulhada numa chamada de função.
  function parseSearch(text) {
    let docs;
    try { docs = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)).response.docs; }
    catch (e) { return []; }
    const slug = /^[a-z0-9-]+$/i;
    return (docs || []).filter(d => String(d.tipo) === '2' && slug.test(d.dns) && slug.test(d.url))
      .map(d => ({ title: String(d.txt || d.url), artist: String(d.art || d.dns), url: `https://www.cifraclub.com.br/${d.dns}/${d.url}/` }));
  }

  // Tira extensões e baixo invertido: C7M -> C, F#m7/E -> F#m.
  function simplify(name) {
    const c = M.parseChord(name);
    if (!c) return name;
    const root = /^[A-G][#b]?/.exec(name)[0];
    return root + (/^(m(?!aj)|º|°|dim)/.test(c.suf) ? 'm' : '');
  }

  // Acompanha a sequência de acordes pelo som: fica, avança um ou (raramente) salta.
  function follower(chords) {
    const templates = chords.map(n => {
      const c = M.parseChord(n), t = new Array(12).fill(0);
      M.intervals(c.suf).forEach((i, k) => (t[M.mod(c.root + i)] = k ? 1 : 1.5));
      const size = Math.hypot(...t);
      return t.map(v => v / size);
    });
    let belief = chords.map((_, i) => (i ? 0 : 1)), at = 0;
    return function step(chroma) { // chroma normalizado; devolve o índice do acorde atual
      const n = belief.length, next = new Array(n).fill(0.0005 / n);
      belief.forEach((b, i) => {
        next[i] += b * 0.93;
        if (i + 1 < n) next[i + 1] += b * 0.065;
        if (i + 2 < n) next[i + 2] += b * 0.0045;
      });
      let total = 0;
      for (let i = 0; i < n; i++) {
        next[i] *= Math.exp(8 * templates[i].reduce((s, v, p) => s + v * chroma[p], 0));
        total += next[i];
      }
      belief = next.map(v => v / total);
      const top = belief.indexOf(Math.max(...belief));
      if (belief[top] > 0.5) at = top;
      return at;
    };
  }

  const api = { searchUrl, parseSearch, simplify, follower };
  if (typeof module !== 'undefined') module.exports = api; else root.Extras = api;
})(this);
