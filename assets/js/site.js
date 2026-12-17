(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const calmo = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* Ano no rodapé */
  const ano = $('[data-ano]');
  if (ano) ano.textContent = new Date().getFullYear();

  /* WhatsApp: mede o clique (conversão do Google Ads) e abre a conversa */
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-wa]');
    if (!link) return;
    const novaAba = e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1;
    if (typeof window.gtag_report_conversion !== 'function') return;
    if (novaAba) {
      try { gtag('event', 'conversion', { send_to: 'AW-18009082379/kNXOCIWU6L8cEIuUs4tD' }); } catch (_) {}
      return;
    }
    e.preventDefault();
    window.gtag_report_conversion(link.href);
  });

  /* Topo que muda ao rolar e botão flutuante */
  const topo = $('[data-topo]');
  const flut = $('[data-wa-flutuante]');
  const hero = $('.hero');
  let ticking = false;
  const aoRolar = () => {
    const y = window.scrollY;
    topo && topo.classList.toggle('rolou', y > 24);
    if (flut && hero) flut.classList.toggle('visivel', y > hero.offsetHeight * 0.6);
    paralaxe(y);
    ticking = false;
  };
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(aoRolar); } }, { passive: true });

  /* Paralaxe suave na foto da Iara */
  const fotoHero = $('[data-parallax] img');
  const telaGrande = window.matchMedia('(min-width: 861px) and (hover: hover)');
  function paralaxe(y) {
    if (!fotoHero || calmo.matches || !telaGrande.matches || y > window.innerHeight * 1.2) return;
    fotoHero.style.setProperty('--px', (y * -0.06).toFixed(1) + 'px');
  }
  aoRolar();

  /* Menu no celular */
  const menuBtn = $('[data-menu-btn]');
  const menu = $('#menu');
  const fecharMenu = () => {
    if (!menu.classList.contains('aberto')) return;
    menu.classList.remove('aberto');
    menuBtn.setAttribute('aria-expanded', 'false');
    $('.sr', menuBtn).textContent = 'Abrir menu';
    document.body.classList.remove('travado');
  };
  if (menuBtn && menu) {
    menuBtn.addEventListener('click', () => {
      const abrir = !menu.classList.contains('aberto');
      if (!abrir) return fecharMenu();
      menu.classList.add('aberto');
      menuBtn.setAttribute('aria-expanded', 'true');
      $('.sr', menuBtn).textContent = 'Fechar menu';
      document.body.classList.add('travado');
    });
    $$('a', menu).forEach((a) => a.addEventListener('click', fecharMenu));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenu(); });
    window.matchMedia('(min-width: 901px)').addEventListener('change', fecharMenu);
  }

  /* Animações de entrada (com escalonamento dentro do mesmo grupo) */
  const animados = $$('[data-anima]');
  if ('IntersectionObserver' in window && !calmo.matches) {
    const grupos = new Map();
    animados.forEach((el) => {
      const pai = el.parentElement;
      const i = grupos.get(pai) || 0;
      el.style.setProperty('--atraso', Math.min(i * 0.09, 0.45) + 's');
      grupos.set(pai, i + 1);
    });
    const io = new IntersectionObserver((entradas) => {
      entradas.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('visto'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    animados.forEach((el) => io.observe(el));
  } else {
    animados.forEach((el) => el.classList.add('visto'));
  }

  /* Link ativo no menu */
  const links = $$('.menu ul a');
  if ('IntersectionObserver' in window) {
    const ioSec = new IntersectionObserver((entradas) => {
      entradas.forEach((en) => {
        if (!en.isIntersecting) return;
        links.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + en.target.id)));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    links.forEach((a) => { const s = $(a.getAttribute('href')); if (s) ioSec.observe(s); });
  }

  /* Janelas dos procedimentos */
  const fecharJanela = (d) => {
    if (!d.open || d.classList.contains('fechando')) return;
    if (calmo.matches) { d.close(); return; }
    d.classList.add('fechando');
    setTimeout(() => { d.classList.remove('fechando'); d.close(); }, 280);
  };
  $$('[data-abre]').forEach((btn) => {
    const d = document.getElementById(btn.dataset.abre);
    if (!d || typeof d.showModal !== 'function') return;
    btn.addEventListener('click', () => { d.showModal(); document.body.classList.add('travado'); });
  });
  $$('dialog.janela').forEach((d) => {
    d.addEventListener('close', () => document.body.classList.remove('travado'));
    d.addEventListener('cancel', (e) => { e.preventDefault(); fecharJanela(d); });
    d.addEventListener('click', (e) => { if (e.target === d) fecharJanela(d); });
    $$('[data-fecha]', d).forEach((b) => b.addEventListener('click', () => fecharJanela(d)));
  });

  /* Mensagem do WhatsApp conforme a escolha dentro da janela */
  $$('dialog.janela').forEach((d) => {
    const btn = $('a[data-wa][data-wa-base]', d);
    if (!btn) return;
    const txt = $('.btn__txt', btn);
    const base = btn.dataset.waBase;
    const rotuloPadrao = btn.dataset.waRotulo || (txt ? txt.textContent : '');
    const opcoes = $$('input[type="radio"][data-parte]', d);
    const atualizar = () => {
      const tipo = opcoes.find((i) => i.name.endsWith('-tipo') && i.checked);
      const valor = tipo ? tipo.value : '';
      /* Grupos que só aparecem com um tipo (data-so) ou somem com ele (data-nao) */
      $$('[data-so], [data-nao]', d).forEach((g) => {
        const mostra = g.dataset.so ? g.dataset.so === valor : g.dataset.nao !== valor;
        const apareceu = mostra && g.hidden && g.dataset.so;
        g.hidden = !mostra;
        if (!mostra) $$('input', g).forEach((i) => { i.checked = false; });
        if (apareceu && iniciado) g.scrollIntoView({ block: 'center', behavior: calmo.matches ? 'auto' : 'smooth' });
      });
      opcoes.forEach((i) => {
        if (!i.dataset.tipos) return;
        const pode = !tipo || i.dataset.tipos.split(' ').includes(tipo.value);
        i.disabled = !pode;
        if (!pode) i.checked = false;
        i.closest('label').classList.toggle('indisponivel', !pode);
      });
      const escolhidas = opcoes.filter((i) => i.checked);
      opcoes.forEach((i) => i.closest('label').classList.toggle('escolhido', i.checked));
      const inicio = (tipo && tipo.dataset.base) || base;
      const msg = inicio + escolhidas.map((i) => i.dataset.parte).join('') + '.';
      btn.href = 'https://wa.me/5541984815419?text=' + encodeURIComponent(msg);
      if (txt) txt.textContent = escolhidas.length ? 'Agendar ' + escolhidas.map((i) => i.dataset.rotulo).join(' · ') : rotuloPadrao;
    };
    let iniciado = false;
    opcoes.forEach((i) => i.addEventListener('change', atualizar));
    atualizar();
    iniciado = true;
  });

  /* Carrossel de avaliações */
  $$('[data-carrossel]').forEach((c) => {
    const trilho = $('.carrossel__trilho', c);
    const itens = $$('.aval', trilho);
    const pontos = $('.pontos', c);
    const [ant, prox] = $$('.seta', c);
    itens.forEach(() => pontos.appendChild(document.createElement('span')));
    const passo = () => itens[0].getBoundingClientRect().width + parseFloat(getComputedStyle(trilho).columnGap || 0);
    const atualizar = () => {
      const max = trilho.scrollWidth - trilho.clientWidth - 2;
      const i = Math.round(trilho.scrollLeft / passo());
      $$('span', pontos).forEach((p, k) => p.classList.toggle('ativo', k === Math.min(i, itens.length - 1)));
      ant.disabled = trilho.scrollLeft <= 2;
      prox.disabled = trilho.scrollLeft >= max;
    };
    [ant, prox].forEach((b) => b.addEventListener('click', () => trilho.scrollBy({ left: passo() * Number(b.dataset.dir), behavior: calmo.matches ? 'auto' : 'smooth' })));
    trilho.addEventListener('scroll', () => requestAnimationFrame(atualizar), { passive: true });
    window.addEventListener('resize', atualizar);
    atualizar();
  });

})();
