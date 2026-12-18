(() => {
  'use strict';
  /* /#prove (link da bio do Instagram) leva ao espelho */
  if (/^#prove$/i.test(location.hash) && !location.pathname.startsWith('/prove')) { location.replace('/prove' + location.search); return; }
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

  /* Antes e depois: miniatura do volume escolhido e visor em tela cheia */
  $$('dialog.janela').forEach((d) => {
    const amostras = $$('.amostra[data-vol]', d);
    if (!amostras.length) return;
    const mostrar = () => {
      const vol = $$('input[name$="-vol"]', d).find((i) => i.checked);
      amostras.forEach((a) => {
        const antes = a.hidden;
        a.hidden = !vol || vol.value !== a.dataset.vol;
        /* com a simulação na tela, quem fica à vista é a simulação */
        if (antes && !a.hidden && !d.hasAttribute('data-sim-ativo')) a.scrollIntoView({ block: 'nearest', behavior: calmo.matches ? 'auto' : 'smooth' });
      });
    };
    d.addEventListener('change', mostrar);
    mostrar();
  });

  const visor = document.getElementById('visor');
  if (visor && typeof visor.showModal === 'function') {
    const palco = $('[data-palco]', visor);
    const titulo = $('#visor-t', visor);
    const dica = $('[data-dica]', visor);
    let animacao = 0;
    const parar = () => { if (animacao) cancelAnimationFrame(animacao); animacao = 0; };
    const imagem = (orig, classe) => {
      const img = document.createElement('img');
      img.src = orig.dataset.grande;
      img.alt = orig.alt;
      img.width = 960; img.height = 720;
      img.decoding = 'async';
      img.draggable = false;
      img.className = classe;
      return img;
    };
    const comparador = (fotos) => {
      const comp = document.createElement('div');
      comp.className = 'compara';
      const depois = imagem(fotos[1], 'compara__img');
      const antes = imagem(fotos[0], 'compara__img compara__antes');
      const linha = document.createElement('span');
      linha.className = 'compara__linha';
      linha.innerHTML = '<span class="compara__puxador" aria-hidden="true">‹ ›</span>';
      const rotA = document.createElement('span'); rotA.className = 'compara__rot compara__rot--a'; rotA.textContent = 'Antes';
      const rotD = document.createElement('span'); rotD.className = 'compara__rot compara__rot--d'; rotD.textContent = 'Depois';
      const range = document.createElement('input');
      range.type = 'range'; range.min = '0'; range.max = '100'; range.value = '50';
      range.className = 'compara__range';
      range.setAttribute('aria-label', 'Quanto do antes aparece na foto');
      comp.append(depois, antes, linha, rotA, rotD, range);
      const definir = (p) => {
        p = Math.max(0, Math.min(100, p));
        comp.style.setProperty('--pos', p + '%');
        range.value = String(Math.round(p));
      };
      let arrastando = false;
      const mover = (e) => {
        const r = comp.getBoundingClientRect();
        definir(((e.clientX - r.left) / r.width) * 100);
      };
      comp.addEventListener('pointerdown', (e) => {
        parar(); arrastando = true;
        try { comp.setPointerCapture(e.pointerId); } catch (_) {}
        mover(e);
      });
      comp.addEventListener('pointermove', (e) => { if (arrastando) mover(e); });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) => comp.addEventListener(t, () => { arrastando = false; }));
      range.addEventListener('input', () => { parar(); definir(Number(range.value)); });
      definir(50);
      /* Um leve vai e volta mostra que dá para arrastar */
      if (!calmo.matches) {
        let inicio = 0;
        const quadro = (t) => {
          if (!inicio) inicio = t;
          const k = Math.min(1, (t - inicio - 450) / 1300);
          if (k > 0) definir(50 + 20 * Math.sin(k * Math.PI * 2) * (1 - k * .35));
          if (k < 1) animacao = requestAnimationFrame(quadro); else { definir(50); animacao = 0; }
        };
        animacao = requestAnimationFrame(quadro);
      }
      return comp;
    };
    const abrir = (amostra) => {
      parar();
      const fotos = $$('img[data-grande]', amostra);
      palco.replaceChildren();
      const compara = amostra.dataset.modo === 'compara' && fotos.length === 2;
      palco.classList.toggle('visor__palco--grade', !compara && fotos.length > 1);
      if (compara) palco.append(comparador(fotos));
      else fotos.forEach((f) => palco.append(imagem(f, 'visor__foto')));
      titulo.textContent = amostra.dataset.titulo || '';
      dica.hidden = !compara;
      visor.showModal();
    };
    $$('.amostra__btn').forEach((b) => b.addEventListener('click', () => abrir(b.closest('.amostra'))));
    const fechar = () => { parar(); visor.close(); };
    $('.visor__fechar', visor).addEventListener('click', fechar);
    visor.addEventListener('click', (e) => { if (e.target === visor) fechar(); });
    visor.addEventListener('close', () => { parar(); palco.replaceChildren(); });
  }

  /* Carrossel de avaliações */
  $$('[data-carrossel]').forEach((c) => {
    const trilho = $('.carrossel__trilho', c);
    const itens = $$('.aval', trilho);
    const pontos = $('.pontos', c);
    const [ant, prox] = $$('.seta', c);
    itens.forEach(() => pontos.appendChild(document.createElement('span')));
    const passo = () => itens[0].getBoundingClientRect().width + parseFloat(getComputedStyle(trilho).columnGap || 0);
    const atualizar = () => {
      const max = trilho.scrollWidth - trilho.clientWidth;
      /* o padding e o snap deixam o trilho parar alguns px fora do 0 e do fim */
      const folga = passo() * 0.4;
      const i = Math.round(trilho.scrollLeft / passo());
      $$('span', pontos).forEach((p, k) => p.classList.toggle('ativo', k === Math.min(i, itens.length - 1)));
      ant.disabled = trilho.scrollLeft < folga;
      prox.disabled = trilho.scrollLeft > max - folga;
    };
    [ant, prox].forEach((b) => b.addEventListener('click', () => trilho.scrollBy({ left: passo() * Number(b.dataset.dir), behavior: calmo.matches ? 'auto' : 'smooth' })));
    trilho.addEventListener('scroll', () => requestAnimationFrame(atualizar), { passive: true });
    window.addEventListener('resize', atualizar);
    atualizar();
  });

})();
