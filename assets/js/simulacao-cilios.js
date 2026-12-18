/* Simulação da extensão de cílios na janela "Extensão de Cílios".
   Tudo roda no navegador da cliente: a foto nunca é enviada a servidor nenhum, não é salva
   e é apagada da memória quando a janela fecha. A detecção dos pontos do rosto usa o
   MediaPipe Face Landmarker, hospedado no próprio site em /assets/vendor/mediapipe-1.4.0/. */
(() => {
  'use strict';

  const janela = document.getElementById('d-cilios');
  const sim = janela && janela.querySelector('[data-sim]');
  if (!sim) return;

  /* ===================== Camadas de cílios de cada volume =====================
     PARA TROCAR POR IMAGENS MELHORES: substitua os arquivos em /assets/img/cilios/
     (PNG com fundo transparente ou SVG), ajuste os números da camada e troque o ?v= do
     endereço (os arquivos ficam 30 dias em cache no celular da cliente).
     Convenção de cada imagem:
       - desenhada para UM olho, com o canto interno à esquerda e o externo à direita;
       - fios subindo, e a raiz deles numa linha reta horizontal na altura `raiz` (px);
       - `inicio` e `fim`: posição x (px) do canto interno e do canto externo nessa linha.
         O que ficar fora desse trecho (fios que abrem para fora) continua na direção da pálpebra;
       - `escala`: 1 mantém o tamanho; acima de 1 alonga os fios, abaixo encurta.
     O código curva a imagem ao longo da pálpebra de cada olho e espelha para o outro olho.
     As chaves são o `value` dos chips de volume no index.html. */
  const CAMADAS = {
    'Brasileiro':       { src: '/assets/img/cilios/brasileiro.svg?v=4', raiz: 330, inicio: 40, fim: 640, escala: 1 },
    'Egípcio 4D ou 5D': { src: '/assets/img/cilios/egipcio.svg?v=4',    raiz: 330, inicio: 40, fim: 640, escala: 1 },
    'Fox/Sirena':       { src: '/assets/img/cilios/fox.svg?v=4',        raiz: 330, inicio: 40, fim: 640, escala: 1 },
    'Glamour':          { src: '/assets/img/cilios/glamour.svg?v=4',    raiz: 330, inicio: 40, fim: 640, escala: 1 },
  };
  const VOLUME_PADRAO = 'Brasileiro'; /* a Iara indica o Brasileiro para a primeira vez */

  /* Biblioteca e modelo, servidos pelo próprio site (nada vai para outro servidor) */
  const MP = '/assets/vendor/mediapipe-1.4.0';

  /* Pontos do contorno dos olhos no MediaPipe Face Mesh (do canto interno para o externo) */
  const OLHOS = [
    { sup: [133, 173, 157, 158, 159, 160, 161, 246, 33], inf: [133, 155, 154, 153, 145, 144, 163, 7, 33] },
    { sup: [362, 398, 384, 385, 386, 387, 388, 466, 263], inf: [362, 382, 381, 380, 374, 373, 390, 249, 263] },
  ];

  const MAX_LADO = 2000; /* maior lado da foto trabalhada, em px */
  const RETO = 0.6;      /* quanto os fios sobem retos em vez de seguir a curva da pálpebra (0 a 1) */

  const $ = (s) => sim.querySelector(s);
  const etapas = Array.from(sim.querySelectorAll('[data-sim-etapa]'));
  const arquivo = $('[data-sim-arquivo]');
  const video = $('[data-sim-video]');
  const tela = $('[data-sim-tela]');
  const rotuloVol = $('[data-sim-vol]');
  const msgErro = $('[data-sim-msg]');
  const msgEstado = $('[data-sim-estado]');
  const btnComparar = $('[data-sim-comparar]');
  const btnEnquadrar = $('[data-sim-enquadrar]');
  const btnCamera2 = $('[data-sim-camera2]');

  let motor = null;          /* Promise do FaceLandmarker */
  let fluxo = null;          /* MediaStream da câmera */
  let geracao = 0;           /* invalida trabalhos antigos quando a cliente fecha ou recomeça */
  let foto = null;           /* canvas com a foto original */
  let comCilios = null;      /* canvas com a foto + cílios do volume atual */
  let volDesenhado = '';
  let olhos = null;          /* dados dos olhos detectados */
  let rosto = null;          /* caixa do rosto */
  let semCilios = false;
  let aproximado = true;
  let motorPronto = false;
  const camadas = new Map(); /* imagens das camadas já carregadas */

  const mostrar = (nome) => {
    etapas.forEach((e) => { e.hidden = e.dataset.simEtapa !== nome; });
    janela.toggleAttribute('data-sim-ativo', nome === 'resultado');
  };
  const rolarAte = (el) => {
    const calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ block: 'nearest', behavior: calmo ? 'auto' : 'smooth' });
  };

  const ERROS = {
    negada: 'Não foi possível abrir a câmera porque o acesso foi negado. Você pode liberar a câmera nas configurações do navegador ou escolher uma foto da galeria.',
    semCamera: 'Não encontramos uma câmera disponível neste aparelho. Escolha uma foto da galeria.',
    ocupada: 'A câmera está sendo usada por outro aplicativo. Feche o outro aplicativo e tente de novo, ou escolha uma foto.',
    semRosto: 'Não encontramos um rosto nesta foto. Use uma foto de frente, com o rosto inteiro aparecendo, os olhos abertos e boa luz.',
    pequeno: 'O rosto ficou pequeno demais na foto. Use uma foto mais de perto, com o rosto ocupando boa parte da imagem.',
    fechados: 'Parece que os olhos estão fechados nesta foto. Use uma foto com os olhos abertos, olhando para a câmera.',
    imagem: 'Não conseguimos abrir esta imagem. Escolha uma foto em JPG ou PNG.',
    motor: 'Não deu para carregar a simulação neste navegador. Atualize a página ou tente em outro navegador. Você ainda pode ver as fotos de antes e depois logo abaixo.',
  };
  const erro = (tipo, podeCamera = true) => {
    pararCamera();
    msgErro.textContent = ERROS[tipo] || ERROS.motor;
    btnCamera2.hidden = !podeCamera || tipo === 'negada' || tipo === 'semCamera';
    mostrar('erro');
    rolarAte(sim);
  };

  /* ---------- Motor de detecção (carregado só quando a cliente pede) ---------- */
  function prepararMotor() {
    if (!motor) {
      motor = (async () => {
        const { FilesetResolver, FaceLandmarker } = await import(MP + '/vision_bundle.mjs');
        const arquivos = await FilesetResolver.forVisionTasks(MP);
        return FaceLandmarker.createFromOptions(arquivos, {
          baseOptions: { modelAssetPath: MP + '/face_landmarker.task', delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 1,
        });
      })();
      motor.catch(() => { motor = null; });
    }
    return motor;
  }

  /* ---------- Câmera ---------- */
  function pararCamera() {
    if (fluxo) fluxo.getTracks().forEach((t) => t.stop());
    fluxo = null;
    if (video) { video.pause(); video.srcObject = null; }
  }

  async function abrirCamera() {
    const md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') {
      /* Navegador sem acesso direto à câmera: no celular, a escolha de arquivo abre a câmera frontal */
      arquivo.setAttribute('capture', 'user');
      arquivo.click();
      setTimeout(() => arquivo.removeAttribute('capture'), 1000);
      return;
    }
    const minha = ++geracao;
    prepararMotor();
    try {
      const s = await md.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      if (minha !== geracao) { s.getTracks().forEach((t) => t.stop()); return; }
      fluxo = s;
      video.srcObject = s;
      mostrar('camera');
      await video.play().catch(() => {});
      rolarAte(sim);
    } catch (e) {
      if (minha !== geracao) return;
      const n = e && e.name;
      if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') erro('negada');
      else if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') erro('ocupada');
      else erro('semCamera');
    }
  }

  function capturar() {
    if (!fluxo || !video.videoWidth) return;
    const w = video.videoWidth, h = video.videoHeight;
    const k = Math.min(1, MAX_LADO / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    const ctx = c.getContext('2d');
    /* Espelha como a cliente se viu na prévia da selfie */
    ctx.translate(c.width, 0); ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, c.width, c.height);
    pararCamera();
    processar(c);
  }

  /* ---------- Foto escolhida ---------- */
  async function abrirArquivo(file) {
    let img;
    try {
      img = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (_) {
      try { img = await createImageBitmap(file); } catch (__) { img = await lerComoImagem(file); }
    }
    const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
    if (!w || !h) throw new Error('imagem');
    const k = Math.min(1, MAX_LADO / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return c;
  }
  /* Alternativa para navegadores antigos: lê como data: (permitido na CSP), sem enviar nada */
  function lerComoImagem(file) {
    return new Promise((ok, falha) => {
      const r = new FileReader();
      r.onload = () => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = r.result; };
      r.onerror = falha;
      r.readAsDataURL(file);
    });
  }

  /* ---------- Detecção e geometria dos olhos ---------- */
  async function processar(fonte) {
    const minha = ++geracao;
    semCilios = false; aproximado = true;
    msgEstado.textContent = motorPronto ? 'Encontrando os seus olhos…' : 'Preparando a simulação…';
    mostrar('carregando');
    rolarAte(sim);
    let c;
    try {
      c = fonte instanceof HTMLCanvasElement ? fonte : await abrirArquivo(fonte);
    } catch (_) { if (minha === geracao) erro('imagem'); return; }
    if (minha !== geracao) return;
    let detector;
    try { detector = await prepararMotor(); motorPronto = true; } catch (_) { if (minha === geracao) erro('motor'); return; }
    if (minha !== geracao) return;
    msgEstado.textContent = 'Encontrando os seus olhos…';
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); /* deixa a mensagem aparecer */
    let res;
    try { res = detector.detect(c); } catch (_) { if (minha === geracao) erro('motor'); return; }
    if (minha !== geracao) return;
    const pts = res && res.faceLandmarks && res.faceLandmarks[0];
    if (!pts) return erro('semRosto');
    const P = (i) => ({ x: pts[i].x * c.width, y: pts[i].y * c.height });
    const dados = OLHOS.map((o) => {
      const sup = o.sup.map(P), inf = o.inf.map(P);
      const largura = dist(sup[0], sup[sup.length - 1]);
      const abertura = dist(sup[4], inf[4]) / (largura || 1);
      return { sup, inf, largura, abertura };
    });
    if (Math.min(dados[0].largura, dados[1].largura) < 14) return erro('pequeno');
    if (Math.max(dados[0].abertura, dados[1].abertura) < 0.1) return erro('fechados');
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach((p) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    rosto = { x0: x0 * c.width, y0: y0 * c.height, x1: x1 * c.width, y1: y1 * c.height };
    /* Sem volume marcado: começa pelo Brasileiro, e o chip e a mensagem do WhatsApp acompanham */
    janela.setAttribute('data-sim-ativo', '');
    if (!volumeAtual()) {
      const padrao = janela.querySelector('input[name="cil-vol"][value="' + VOLUME_PADRAO + '"]:not(:disabled)')
        || janela.querySelector('input[name="cil-vol"]:not(:disabled)');
      if (padrao) { padrao.checked = true; padrao.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    foto = c; olhos = dados; volDesenhado = ''; comCilios = null;
    await desenhar();
    if (minha !== geracao) return;
    mostrar('resultado');
    rolarAte(sim);
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  /* Curva suave (Catmull-Rom) pelos pontos da pálpebra, com o comprimento acumulado */
  function curva(pontos) {
    const out = [];
    const n = pontos.length;
    for (let i = 0; i < n - 1; i++) {
      const p0 = pontos[Math.max(0, i - 1)], p1 = pontos[i], p2 = pontos[i + 1], p3 = pontos[Math.min(n - 1, i + 2)];
      for (let k = 0; k < 8; k++) {
        const t = k / 8, t2 = t * t, t3 = t2 * t;
        out.push({
          x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
        });
      }
    }
    out.push(pontos[n - 1]);
    let s = 0;
    out.forEach((p, i) => { if (i) s += dist(p, out[i - 1]); p.s = s; });
    return out;
  }

  /* Ponto da curva a uma distância d do canto interno; fora da curva, segue a direção da ponta */
  function pontoEm(c, d) {
    const L = c[c.length - 1].s;
    if (d <= 0) { const [a, b] = [c[0], c[1]]; const k = d / (b.s || 1); return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }; }
    if (d >= L) { const [a, b] = [c[c.length - 2], c[c.length - 1]]; const k = (d - L) / ((b.s - a.s) || 1); return { x: b.x + (b.x - a.x) * k, y: b.y + (b.y - a.y) * k }; }
    let i = 1;
    while (c[i].s < d) i++;
    const a = c[i - 1], b = c[i], k = (d - a.s) / ((b.s - a.s) || 1);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  function carregarCamada(vol) {
    if (!camadas.has(vol)) {
      const cfg = CAMADAS[vol];
      const img = new Image();
      img.decoding = 'async';
      img.src = cfg.src;
      camadas.set(vol, img.decode().then(() => img));
      camadas.get(vol).catch(() => camadas.delete(vol));
    }
    return camadas.get(vol);
  }

  /* Curva a camada de cílios ao longo da pálpebra de um olho, em fatias finas */
  function desenharOlho(ctx, img, cfg, olho) {
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const c = curva(olho.sup);
    const L = c[c.length - 1].s;
    /* "Para cima" do olho: da pálpebra de baixo para a de cima */
    const mSup = olho.sup.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
    const mInf = olho.inf.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
    const cima = { x: mSup.x - mInf.x, y: mSup.y - mInf.y };
    const cm = Math.hypot(cima.x, cima.y) || 1;
    const cimaU = { x: cima.x / cm, y: cima.y / cm };
    const s = (L / (cfg.fim - cfg.inicio)) * (cfg.escala || 1);
    const sx = L / (cfg.fim - cfg.inicio);
    /* Rasteriza a camada já no tamanho final (fica nítida, também com SVG) */
    const camada = document.createElement('canvas');
    camada.width = Math.max(1, Math.round(W * sx));
    camada.height = Math.max(1, Math.round(H * s));
    const cc = camada.getContext('2d');
    cc.imageSmoothingQuality = 'high';
    cc.drawImage(img, 0, 0, camada.width, camada.height);
    const raiz = cfg.raiz * s;
    /* A raiz dos fios fica colada na linha d'água: um pouco abaixo da borda que o modelo marca,
       para não sobrar uma faixa de pele entre os fios e o olho (positivo sobe, negativo desce) */
    const subir = olho.largura * -0.012;
    const N = Math.max(24, Math.min(120, Math.round(L / 2)));
    const passo = W / N;
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    for (let j = 0; j < N; j++) {
      const a0 = j * passo, a1 = a0 + passo;
      const p0 = pontoEm(c, (a0 - cfg.inicio) * sx), p1 = pontoEm(c, (a1 - cfg.inicio) * sx);
      let tx = p1.x - p0.x, ty = p1.y - p0.y;
      const seg = Math.hypot(tx, ty) || 1;
      tx /= seg; ty /= seg;
      let nx = ty, ny = -tx;
      if (nx * cima.x + ny * cima.y < 0) { nx = -nx; ny = -ny; }
      /* Os fios sobem na direção do olho como um todo, não só perpendiculares à pálpebra:
         assim o canto externo, onde a pálpebra desce, não faz os fios tombarem para o lado.
         RETO = 0 segue só a curva da pálpebra; RETO = 1 deixa todos os fios na mesma direção. */
      let ux = nx * (1 - RETO) + cimaU.x * RETO, uy = ny * (1 - RETO) + cimaU.y * RETO;
      const um = Math.hypot(ux, uy) || 1;
      ux /= um; uy /= um;
      /* eixo x = ao longo da pálpebra; eixo y = para dentro do olho (a imagem tem os fios para cima) */
      ctx.setTransform(tx, ty, -ux, -uy, p0.x + nx * subir, p0.y + ny * subir);
      const fx = a0 * sx, fw = passo * sx;
      ctx.drawImage(camada, fx, 0, Math.min(fw + 0.6, camada.width - fx), camada.height, 0, -raiz, seg + 0.6, camada.height);
    }
    ctx.restore();
  }

  const volumeAtual = () => {
    const r = janela.querySelector('input[name="cil-vol"]:checked');
    return r && CAMADAS[r.value] ? r.value : '';
  };

  async function desenhar() {
    if (!foto) return;
    const minha = geracao;
    const vol = volumeAtual();
    if (vol && vol !== volDesenhado) {
      let img;
      try { img = await carregarCamada(vol); } catch (_) { img = null; }
      if (minha !== geracao || !foto) return;
      if (img && volumeAtual() === vol) {
        const c = comCilios && comCilios.width === foto.width ? comCilios : document.createElement('canvas');
        c.width = foto.width; c.height = foto.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(foto, 0, 0);
        olhos.forEach((o) => desenharOlho(ctx, img, CAMADAS[vol], o));
        comCilios = c; volDesenhado = vol;
      }
    }
    if (minha !== geracao || !foto) return;
    const fonte = vol && !semCilios && volDesenhado === vol ? comCilios : foto;
    const r = enquadramento();
    const k = Math.min(1, 1400 / r.w);
    tela.width = Math.max(1, Math.round(r.w * k));
    tela.height = Math.max(1, Math.round(r.h * k));
    const ctx = tela.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fonte, r.x, r.y, r.w, r.h, 0, 0, tela.width, tela.height);
    const nome = vol ? (janela.querySelector('input[name="cil-vol"]:checked').dataset.rotulo || vol) : '';
    rotuloVol.textContent = !vol ? 'Escolha um volume acima' : semCilios ? 'Sem a extensão' : 'Volume ' + nome;
    tela.setAttribute('aria-label', !vol ? 'Sua foto. Escolha um volume para ver a simulação.' : semCilios ? 'Sua foto, sem a simulação' : 'Simulação do volume ' + nome + ' nos seus olhos');
    btnComparar.setAttribute('aria-pressed', String(semCilios));
    btnComparar.textContent = semCilios ? 'Ver com a extensão' : 'Ver sem a extensão';
    btnComparar.disabled = !vol;
    btnEnquadrar.textContent = aproximado ? 'Ver o rosto todo' : 'Aproximar dos olhos';
  }

  /* Recorte: os dois olhos de perto, ou o rosto todo */
  function enquadramento() {
    const W = foto.width, H = foto.height;
    let x, y, w, h;
    if (aproximado) {
      const a = olhos[0].sup[olhos[0].sup.length - 1], b = olhos[1].sup[olhos[1].sup.length - 1];
      const d = dist(a, b);
      w = d * 1.75; h = w * 0.6;
      x = (a.x + b.x) / 2 - w / 2;
      y = (a.y + b.y) / 2 - h * 0.58;
    } else {
      const fw = rosto.x1 - rosto.x0, fh = rosto.y1 - rosto.y0;
      w = fw * 1.5; h = Math.max(fh * 1.35, w * 0.9);
      x = (rosto.x0 + rosto.x1) / 2 - w / 2;
      y = (rosto.y0 + rosto.y1) / 2 - h / 2;
    }
    if (w > W) { h *= W / w; w = W; }
    if (h > H) { w *= H / h; h = H; }
    x = Math.max(0, Math.min(W - w, x));
    y = Math.max(0, Math.min(H - h, y));
    return { x, y, w, h };
  }

  /* ---------- Limpeza: nada da foto fica para trás ---------- */
  function limpar() {
    geracao++;
    pararCamera();
    [foto, comCilios].forEach((c) => { if (c) { c.width = 0; c.height = 0; } });
    foto = comCilios = null; olhos = rosto = null; volDesenhado = '';
    tela.width = 0; tela.height = 0;
    arquivo.value = '';
    mostrar('inicio');
  }

  /* ---------- Eventos ---------- */
  sim.querySelectorAll('[data-sim-camera], [data-sim-camera2]').forEach((b) => b.addEventListener('click', abrirCamera));
  sim.querySelectorAll('[data-sim-foto]').forEach((b) => b.addEventListener('click', () => { prepararMotor(); arquivo.click(); }));
  sim.querySelector('[data-sim-capturar]').addEventListener('click', capturar);
  sim.querySelector('[data-sim-cancelar]').addEventListener('click', limpar);
  sim.querySelector('[data-sim-outra]').addEventListener('click', limpar);
  arquivo.addEventListener('change', () => {
    const f = arquivo.files && arquivo.files[0];
    if (!f) return;
    pararCamera();
    processar(f);
    arquivo.value = '';
  });
  btnComparar.addEventListener('click', () => { semCilios = !semCilios; desenhar(); });
  btnEnquadrar.addEventListener('click', () => { aproximado = !aproximado; desenhar(); });

  /* Troca de volume (ou de tipo) na janela: a simulação acompanha na hora */
  janela.addEventListener('change', (e) => {
    if (e.target === arquivo) return;
    if (sim.hidden) { if (foto || fluxo) limpar(); return; } /* manutenção escondeu a simulação */
    if (!foto) return;
    semCilios = false;
    desenhar().then(() => { if (e.target.name === 'cil-vol') rolarAte(tela); });
  });
  janela.addEventListener('close', limpar);
  window.addEventListener('pagehide', pararCamera);
})();
