// Importa uma cifra do Cifra Club, uma música por vez, a pedido de quem usa o app.
// Mesma ideia do projeto code4music/cifraclub-api: título, artista e o bloco <pre> da cifra.
(function (root) {
  // Aceita só o endereço de uma música e devolve a forma canônica.
  function songUrl(text) {
    const m = /^\s*(?:https?:\/\/)?(?:www\.|m\.)?cifraclub\.com\.br\/([a-z0-9-]+)\/([a-z0-9-]+)\/?(?:[?#]\S*)?\s*$/i.exec(text || '');
    return m ? `https://www.cifraclub.com.br/${m[1].toLowerCase()}/${m[2].toLowerCase()}/` : null;
  }
  function parsePage(html, Parser = root.DOMParser) {
    const doc = new Parser().parseFromString(html, 'text/html');
    const pre = doc.querySelector('.cifra_cnt pre') || doc.querySelector('pre');
    const text = sel => { const el = doc.querySelector(sel); return el ? el.textContent.trim() : ''; };
    const body = pre ? pre.textContent.replace(/\r/g, '').replace(/\t/g, '    ').replace(/^\n+|\s+$/g, '') : '';
    if (!body) return null;
    return { title: text('h1.t1') || text('h1') || 'Sem nome', artist: text('h2.t3') || text('h2'), body };
  }
  const api = { songUrl, parsePage };
  if (typeof module !== 'undefined') module.exports = api; else root.Importar = api;
})(this);
