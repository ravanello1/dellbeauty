/* Página /prove (o espelho): volume escolhido pelo endereço, texto do volume e botão de agendar.
   Cada volume tem o seu endereço, para usar na bio e nos stories do Instagram:
     /prove/brasileiro · /prove/egipcio · /prove/fox · /prove/glamour
   (o data-slug de cada chip em prove.html; o vercel.json manda esses endereços para esta página).
   A simulação em si fica em simulacao-cilios.js. */
(() => {
  'use strict';
  const raiz = document.querySelector('[data-sim-raiz]');
  if (!raiz) return;
  const vols = Array.from(raiz.querySelectorAll('input[name="cil-vol"]'));
  const desc = raiz.querySelector('[data-pv-desc]');
  const btn = raiz.querySelector('[data-pv-agendar]');
  const txt = btn && btn.querySelector('.btn__txt');
  const titulo = document.querySelector('[data-pv-titulo]');
  const MSG = 'Oi, Iara! Vim pelo espelho do site e quero agendar a extensão de cílios';
  const TITULO = document.title;

  /* Volume que veio no endereço */
  const m = location.pathname.match(/^\/prove\/([a-z-]+)\/?$/);
  const doEndereco = m && vols.find((v) => v.dataset.slug === m[1]);
  if (doEndereco) {
    doEndereco.checked = true;
    if (titulo) {
      const em = document.createElement('em');
      em.textContent = doEndereco.dataset.rotulo;
      titulo.replaceChildren('Prove o volume ', em);
    }
  }

  const atualizar = (trocou) => {
    const v = vols.find((i) => i.checked);
    vols.forEach((i) => i.closest('label').classList.toggle('escolhido', i.checked));
    if (desc) desc.textContent = v ? v.dataset.desc : 'Toque em um volume para ver nos seus olhos.';
    if (btn) btn.href = 'https://wa.me/5541984815419?text=' + encodeURIComponent(MSG + (v ? ', volume ' + v.value : '') + '.');
    if (txt) txt.textContent = v ? 'Agendar o volume ' + v.dataset.rotulo : 'Agendar extensão de cílios';
    document.title = v ? 'Prove o volume ' + v.dataset.rotulo + ' | Dell Beauty' : TITULO;
    /* O endereço acompanha o volume, para a cliente poder mandar o link de um volume */
    if (trocou && v && history.replaceState) {
      try { history.replaceState(null, '', '/prove/' + v.dataset.slug + location.search); } catch (_) {}
    }
  };
  raiz.addEventListener('change', (e) => { if (e.target.name === 'cil-vol') atualizar(true); });
  atualizar(false);

  /* As luzes do espelho acendem uma vez ao abrir a página */
  const espelho = document.querySelector('.espelho');
  if (espelho && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    espelho.classList.add('acendendo');
    setTimeout(() => espelho.classList.remove('acendendo'), 1800);
  }
})();
