// Tema claro/escuro e tamanho da letra. Carrega antes da página para não piscar.
(function () {
  const SIZES = [100, 115, 130, 150, 170];
  const root = document.documentElement;
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento */ } };
  let theme = get('viola-tema') || (matchMedia('(prefers-color-scheme: light)').matches ? 'claro' : 'escuro');
  let size = Math.max(0, SIZES.indexOf(+get('viola-fonte')));
  function apply() {
    const light = theme === 'claro';
    root.dataset.theme = theme;
    root.style.fontSize = SIZES[size] + '%';
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = light ? '#f7f5f1' : '#17181b';
    if (window.Android && Android.setTheme) Android.setTheme(light);
    const $ = id => document.getElementById(id);
    if (!$('look')) return;
    $('t-claro').setAttribute('aria-pressed', light);
    $('t-escuro').setAttribute('aria-pressed', !light);
    $('f-size').textContent = SIZES[size] + '%';
    $('f-less').disabled = size === 0;
    $('f-more').disabled = size === SIZES.length - 1;
  }
  apply();
  addEventListener('DOMContentLoaded', () => {
    const $ = id => document.getElementById(id);
    $('look-open').onclick = () => $('look').showModal();
    $('t-claro').onclick = () => { theme = 'claro'; set('viola-tema', theme); apply(); };
    $('t-escuro').onclick = () => { theme = 'escuro'; set('viola-tema', theme); apply(); };
    $('f-less').onclick = () => { size--; set('viola-fonte', SIZES[size]); apply(); };
    $('f-more').onclick = () => { size++; set('viola-fonte', SIZES[size]); apply(); };
    apply();
  });
})();
