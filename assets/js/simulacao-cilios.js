/* Simulação da extensão de cílios: na janela "Extensão de Cílios" (index.html) e no espelho
   da página /prove (prove.html).
   Tudo roda no navegador da cliente: a foto nunca é enviada a servidor nenhum, não é salva
   e é apagada da memória quando a janela fecha (ou quando ela sai da página). A detecção dos
   pontos do rosto usa o MediaPipe Face Landmarker, hospedado no próprio site em
   /assets/vendor/mediapipe-1.4.0/. */
(() => {
  'use strict';

  /* [data-sim] é a área da simulação; os chips de volume (input name="cil-vol") ficam na janela
     (dialog) ou no elemento marcado com [data-sim-raiz] em volta dela */
  const sim = document.querySelector('[data-sim]');
  const janela = sim && sim.closest('dialog, [data-sim-raiz]');
  if (!janela) return;
  const pagina = janela.matches('dialog') ? 'janela' : 'espelho'; /* para a medição de uso */

  /* ===================== Como cada volume é desenhado =====================
     Os cílios são desenhados fio a fio, em 3D, sobre a pálpebra de cada olho: cada fio sai da
     linha dos cílios apontando para a frente, curva para cima (curvatura C/CC/D) e é projetado
     na foto. Visto de frente, o começo dos fios fica encurtado e forma a faixa escura e densa
     junto da raiz, como numa extensão de verdade; nos cantos, onde a pálpebra vira para o lado,
     os fios abrem naturalmente para fora.
     Medidas em milímetros, como no mapping da extensão (o olho é tratado como 30 mm de largura):
       - comp: comprimento dos fios ao longo da pálpebra, em pontos [posição, mm];
               posição 0 = canto interno, 1 = canto externo;
       - fios: quantos fios por leque (Brasileiro = Y, 2 fios; Egípcio = W, 4 a 5 fios…);
       - leques: quantos leques (tufos) na pálpebra de cima;
       - abertura: quanto, em graus, os fios de um leque se abrem;
       - curva: [ângulo inicial acima da horizontal, quanto curva até a ponta] em graus;
       - fora: quantos graus os fios do terço externo puxam para fora (efeito fox);
       - pontas: 0 a 1, quanto os fios se juntam em pontas (efeito "molhado", fox/sirena);
       - espessura: espessura do fio em mm (0,05 a 0,07 nos volumes).
     PARA TROCAR POR IMAGENS PRONTAS: acrescente `imagem` ao volume, por exemplo
       imagem: { src: '/assets/img/cilios/glamour.png?v=1', raiz: 330, inicio: 40, fim: 640 }
     A imagem (PNG transparente ou SVG) deve ser de UM olho, canto interno à esquerda, fios
     subindo e a raiz deles numa linha reta na altura `raiz` (px), indo de x = `inicio`
     (canto interno) até x = `fim` (canto externo). O código curva a imagem ao longo da
     pálpebra e espelha para o outro olho. Troque o ?v= sempre que trocar o arquivo (as
     imagens ficam 30 dias em cache no celular da cliente).
     As chaves são o `value` dos chips de volume no index.html. */
  const VOLUMES = {
    'Brasileiro': {
      comp: [[0, 5.5], [0.15, 7.5], [0.45, 10], [0.8, 11], [1, 10.5]],
      fios: [2, 2], leques: 104, abertura: 16, curva: [20, 74], fora: 14, pontas: 0.15, espessura: 0.07,
    },
    'Egípcio 4D ou 5D': {
      comp: [[0, 5.5], [0.15, 8], [0.45, 11], [0.8, 12], [1, 11.5]],
      fios: [4, 5], leques: 92, abertura: 26, curva: [18, 84], fora: 18, pontas: 0.2, espessura: 0.06,
    },
    'Fox/Sirena': {
      comp: [[0, 5.5], [0.2, 7.5], [0.5, 10], [0.72, 12.5], [0.92, 14], [1, 13.5]],
      fios: [3, 5], leques: 96, abertura: 22, curva: [18, 74], fora: 46, pontas: 0.6, espessura: 0.06,
    },
    'Glamour': {
      comp: [[0, 6], [0.15, 9.5], [0.45, 12], [0.8, 13], [1, 12.5]],
      fios: [4, 6], leques: 100, abertura: 28, curva: [16, 96], fora: 22, pontas: 0.35, espessura: 0.05,
    },
  };
  const VOLUME_PADRAO = 'Brasileiro'; /* a Iara indica o Brasileiro para a primeira vez */
  const COR_FIO = '9,7,7';          /* cor dos fios (r,g,b): preto levemente quente */

  /* Biblioteca e modelo, servidos pelo próprio site (nada vai para outro servidor) */
  const MP = '/assets/vendor/mediapipe-1.4.0';

  /* Pontos do contorno dos olhos no MediaPipe Face Mesh (do canto interno para o externo) */
  const OLHOS = [
    { sup: [133, 173, 157, 158, 159, 160, 161, 246, 33], inf: [133, 155, 154, 153, 145, 144, 163, 7, 33] },
    { sup: [362, 398, 384, 385, 386, 387, 388, 466, 263], inf: [362, 382, 381, 380, 374, 373, 390, 249, 263] },
  ];

  const MAX_LADO = 2000; /* maior lado da foto trabalhada, em px */
  const RETO = 0.6;      /* quanto os fios sobem retos em vez de seguir a curva da pálpebra (0 a 1) */
  const OLHO_MM = 30;    /* largura média do olho, para converter milímetros em pixels */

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
  let ultimoVol = '';        /* último volume escolhido, para voltar depois da manutenção */
  const camadas = new Map(); /* imagens das camadas já carregadas */

  const mostrar = (nome) => {
    etapas.forEach((e) => { e.hidden = e.dataset.simEtapa !== nome; });
    janela.toggleAttribute('data-sim-ativo', nome === 'resultado');
  };
  const rolarAte = (el) => {
    const calmo = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (pagina === 'espelho') {
      /* No espelho, os volumes ficam logo abaixo: o espelho vai para o topo da tela, para
         caberem os dois (se ele já está lá em cima, nada se mexe) */
      const r = sim.getBoundingClientRect();
      if (r.top < 0 || r.top > 40) window.scrollBy({ top: r.top - 8, behavior: calmo ? 'auto' : 'smooth' });
      return;
    }
    el.scrollIntoView({ block: 'nearest', behavior: calmo ? 'auto' : 'smooth' });
  };

  const ONDE = pagina === 'janela' ? 'acima' : 'abaixo'; /* onde ficam os chips de volume */

  const ERROS = {
    negada: 'Não foi possível abrir a câmera porque o acesso foi negado. Você pode liberar a câmera nas configurações do navegador ou escolher uma foto da galeria.',
    semCamera: 'Não encontramos uma câmera disponível neste aparelho. Escolha uma foto da galeria.',
    ocupada: 'A câmera está sendo usada por outro aplicativo. Feche o outro aplicativo e tente de novo, ou escolha uma foto.',
    semRosto: 'Não encontramos um rosto nesta foto. Use uma foto de frente, com os dois olhos aparecendo, abertos e com boa luz.',
    pequeno: 'O rosto ficou pequeno demais na foto. Use uma foto mais de perto, com o rosto ocupando boa parte da imagem.',
    fechados: 'Parece que os olhos estão fechados nesta foto. Use uma foto com os olhos abertos, olhando para a câmera.',
    imagem: 'Não conseguimos abrir esta imagem. Escolha uma foto em JPG ou PNG.',
    motor: 'Não deu para carregar a simulação neste navegador. Atualize a página ou tente em outro navegador.' + (pagina === 'janela' ? ' Você ainda pode ver as fotos de antes e depois logo abaixo.' : ''),
    /* Navegador de dentro do Instagram/Facebook: costuma não liberar a câmera para sites */
    dentroDoApp: 'O navegador do Instagram não deixa abrir a câmera aqui. Toque em ⋯ (ou ⋮) no canto da tela e escolha “Abrir no navegador”, ou escolha uma foto da galeria.',
  };
  const dentroDoApp = /Instagram|FBAN|FBAV|FB_IAB/i.test(navigator.userAgent || '');
  const erro = (tipo, podeCamera = true) => {
    pararCamera();
    if (dentroDoApp && (tipo === 'negada' || tipo === 'semCamera' || tipo === 'ocupada')) tipo = 'dentroDoApp';
    medir('erro', { motivo: tipo });
    msgErro.textContent = ERROS[tipo] || ERROS.motor;
    btnCamera2.hidden = !podeCamera || tipo === 'negada' || tipo === 'semCamera' || tipo === 'dentroDoApp';
    mostrar('erro');
    rolarAte(sim);
  };

  /* Medição de uso: um evento do Google (gtag) com o que a cliente fez, o volume e onde.
     Não vai nada da foto. Não é a conversão do Google Ads (essa continua só no clique do WhatsApp). */
  function medir(acao, extra) {
    if (typeof window.gtag !== 'function') return;
    try { window.gtag('event', 'simulacao_cilios', Object.assign({ acao, pagina, volume: volumeAtual() || '-' }, extra)); } catch (_) {}
  }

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
    pararVivo();
    if (fluxo) fluxo.getTracks().forEach((t) => t.stop());
    fluxo = null;
    if (video) { video.pause(); video.srcObject = null; }
  }

  /* ---------- Prévia ao vivo ----------
     Enquanto a câmera está aberta, cada quadro passa pelo detector (modo vídeo) e recebe os
     cílios do volume escolhido. Nada sai do aparelho: o quadro só é desenhado na tela.
     Em aparelhos lentos, o rastreio nunca é desligado: primeiro desenha menos leques e, se
     ainda assim o detector demorar, ele roda a cada 2 ou 3 quadros (o vídeo continua fluido e
     os cílios ficam na última posição encontrada até a próxima detecção). */
  const vivo = $('[data-sim-vivo]');
  const dica = $('[data-sim-dica]');
  const rotuloVivo = $('[data-sim-vol-vivo]');
  /* Diagnóstico para testar em aparelhos de verdade: abra a página com ?diag no endereço */
  let diag = null;
  if (/[?&]diag\b/.test(location.search) && vivo) {
    diag = document.createElement('span');
    diag.className = 'sim__diag';
    vivo.parentNode.appendChild(diag);
  }
  const DICA = {
    posicionar: 'Olhe para a câmera, com o rosto inteiro no oval e os olhos abertos.',
    vivo: 'Prévia ao vivo: toque nos volumes ' + ONDE + ' para trocar. Tire a foto para ver com mais detalhe.',
  };
  /* Pontos usados (olhos, testa e queixo), suavizados entre quadros para os cílios não tremerem */
  const ENTRADA = 640; /* maior lado da imagem que vai para o detector na prévia ao vivo */
  const PONTOS_VIVO = Array.from(new Set([10, 152].concat(...OLHOS.map((o) => o.sup.concat(o.inf)))));
  let laco = 0, telasVivo = {}, imagensVivo = new Map();
  /* Só mexe na página quando algo muda (não a cada quadro) */
  const textoSe = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
  const attrSe = (el, nome, sim2) => { if (el.hasAttribute(nome) !== sim2) el.toggleAttribute(nome, sim2); };

  function pararVivo() {
    if (laco) cancelAnimationFrame(laco);
    laco = 0;
    sim.removeAttribute('data-sim-vivo');
    sim.removeAttribute('data-sim-rosto');
    if (vivo) { vivo.width = 0; vivo.height = 0; }
    Object.values(telasVivo).forEach((t) => { t.width = 0; t.height = 0; });
    telasVivo = {};
    if (rotuloVivo) rotuloVivo.textContent = '';
    if (dica) dica.textContent = DICA.posicionar;
  }

  async function iniciarVivo(minha) {
    let det;
    try { det = await prepararMotor(); motorPronto = true; await modo(det, 'VIDEO'); } catch (_) { return; }
    if (minha !== geracao || !fluxo) return;
    garantirVolume();
    let ultimoT = -1, ultimoMs = 0, media = 0, quadros = 0, densidade = 1, antes = null, viuRosto = false;
    let mediaDet = 0, deteccoes = 0, pular = 1, semRosto = 0, vel = null, quadroDet = 0;
    const S = Math.min(2, window.devicePixelRatio || 1);
    const quadro = () => {
      if (minha !== geracao || !fluxo) return;
      laco = requestAnimationFrame(quadro);
      if (video.readyState < 2 || !video.videoWidth || video.currentTime === ultimoT) return;
      ultimoT = video.currentTime;
      const t0 = performance.now();
      const w = video.videoWidth, h = video.videoHeight;
      const k = Math.min(1, 960 / Math.max(w, h));
      const W = Math.round(w * k), H = Math.round(h * k);
      if (vivo.width !== W || vivo.height !== H) { vivo.width = W; vivo.height = H; }
      const ctx = vivo.getContext('2d');
      ctx.setTransform(-1, 0, 0, 1, W, 0); /* espelhado, como a cliente se vê */
      ctx.drawImage(video, 0, 0, W, H);
      /* Detecta neste quadro? (em aparelhos lentos, a cada 2 ou 3 quadros) */
      quadros++;
      if (quadros % pular === 0 || !antes) {
        const tD = performance.now();
        /* O detector recebe uma cópia menor do quadro (até 640 px): o rosto é achado igual e
           copiar a imagem da câmera em tamanho cheio (1280 px no celular) pesa mais que detectar */
        const ke = Math.min(1, ENTRADA / Math.max(w, h));
        let fonte = video;
        if (ke < 1) {
          fonte = telaAux(telasVivo, 'entrada', Math.round(w * ke), Math.round(h * ke));
          if (fonte.width !== Math.round(w * ke) || fonte.height !== Math.round(h * ke)) { fonte.width = Math.round(w * ke); fonte.height = Math.round(h * ke); }
          fonte.getContext('2d').drawImage(video, 0, 0, fonte.width, fonte.height);
        }
        let res;
        try { res = det.detectForVideo(fonte, Math.max(tD, ultimoMs + 1)); } catch (_) { pararVivo(); return; }
        ultimoMs = Math.max(tD, ultimoMs + 1);
        const dDet = performance.now() - tD;
        deteccoes++;
        mediaDet = deteccoes < 4 ? dDet : mediaDet * 0.85 + dDet * 0.15;
        /* Só pula detecções quando o detector passa de ~90 ms (abaixo de ~11 por segundo);
           até aí, vídeo e cílios andam juntos, quadro a quadro */
        if (deteccoes > 8) pular = mediaDet > 150 ? 3 : mediaDet > 90 ? 2 : 1;
        const marcas = res && res.faceLandmarks && res.faceLandmarks[0];
        if (marcas) {
          semRosto = 0;
          /* Suavização: parado, o ponto anda pouco (tira o tremor); rápido, acompanha na hora */
          const pts = [];
          PONTOS_VIVO.forEach((i) => {
            const p = { x: marcas[i].x * W, y: marcas[i].y * H, z: (marcas[i].z || 0) * W };
            const q = antes && antes[i];
            if (q) {
              const a = Math.min(1, 0.22 + Math.hypot(p.x - q.x, p.y - q.y) / (W * 0.012));
              p.x = q.x + (p.x - q.x) * a; p.y = q.y + (p.y - q.y) * a; p.z = q.z + (p.z - q.z) * a;
            }
            pts[i] = p;
          });
          /* Velocidade de cada ponto (por quadro), para prever onde os olhos estão nos quadros
             em que o detector não roda: assim os cílios acompanham o rosto em todos os quadros */
          const n = quadros - quadroDet;
          if (antes && n > 0 && n <= 4) {
            vel = [];
            PONTOS_VIVO.forEach((i) => { vel[i] = { x: (pts[i].x - antes[i].x) / n, y: (pts[i].y - antes[i].y) / n, z: (pts[i].z - antes[i].z) / n }; });
          } else vel = null;
          antes = pts; quadroDet = quadros;
        } else if (++semRosto > 1) {
          antes = null; /* uma falha isolada não apaga os cílios; duas seguidas, sim */
        }
      }
      attrSe(sim, 'data-sim-vivo', true);
      const vol = volumeAtual();
      if (antes) {
        /* Quadro sem detecção: os olhos vão para a posição prevista (um pouco aquém, para não passar do ponto) */
        let pontos = antes;
        const desde = quadros - quadroDet;
        if (vel && desde > 0) {
          const f = Math.min(desde, pular) * 0.85;
          pontos = [];
          PONTOS_VIVO.forEach((i) => { const b = antes[i], v = vel[i]; pontos[i] = { x: b.x + v.x * f, y: b.y + v.y * f, z: b.z + v.z * f }; });
        }
        const dados = olhosDe(pontos);
        const cfg = vol && VOLUMES[vol];
        if (cfg && Math.min(dados[0].largura, dados[1].largura) >= 14) {
          const img = cfg.imagem && imagensVivo.get(vol);
          if (cfg.imagem && !img) carregarCamada(vol).then((i) => imagensVivo.set(vol, i)).catch(() => {});
          dados.forEach((o, i) => {
            if (img) desenharImagem(ctx, img, cfg.imagem, o);
            else if (!cfg.imagem) desenharFios(ctx, cfg, o, semente(vol) + i * 7919, { telas: telasVivo, densidade, S });
          });
        }
        attrSe(sim, 'data-sim-rosto', true);
        textoSe(dica, DICA.vivo);
        if (!viuRosto) { viuRosto = true; medir('ao_vivo'); }
      } else {
        attrSe(sim, 'data-sim-rosto', false);
        textoSe(dica, DICA.posicionar);
      }
      const nome = vol ? (janela.querySelector('input[name="cil-vol"]:checked').dataset.rotulo || vol) : '';
      textoSe(rotuloVivo, nome ? 'Volume ' + nome + ' · ao vivo' : 'Escolha um volume ' + ONDE);
      /* Tempo de cada quadro: se passar do aceitável, desenha menos leques */
      const dt = performance.now() - t0;
      media = quadros < 5 ? dt : media * 0.9 + dt * 0.1;
      if (quadros > 15 && media > 70 && densidade > 0.55) densidade = 0.55;
      if (diag) textoSe(diag, Math.round(1000 / Math.max(1, media)) + ' q/s · detector ' + Math.round(mediaDet) + ' ms · a cada ' + pular + ' · ' + w + 'x' + h + ' · leques ' + densidade + (antes ? ' · rosto' : ' · sem rosto'));
    };
    laco = requestAnimationFrame(quadro);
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
    medir('inicio', { fonte: 'camera' });
    try {
      const s = await md.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      if (minha !== geracao) { s.getTracks().forEach((t) => t.stop()); return; }
      fluxo = s;
      video.srcObject = s;
      mostrar('camera');
      await video.play().catch(() => {});
      rolarAte(sim);
      iniciarVivo(minha);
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
    let pts;
    try { await modo(detector, 'IMAGE'); pts = detectar(detector, c); } catch (_) { if (minha === geracao) erro('motor'); return; }
    if (minha !== geracao) return;
    if (!pts) return erro('semRosto');
    const dados = olhosDe(pts);
    if (Math.min(dados[0].largura, dados[1].largura) < 14) return erro('pequeno');
    if (Math.max(dados[0].abertura, dados[1].abertura) < 0.1) return erro('fechados');
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach((p) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    rosto = { x0, y0, x1, y1 };
    janela.setAttribute('data-sim-ativo', '');
    garantirVolume();
    foto = c; olhos = dados; volDesenhado = ''; comCilios = null;
    await desenhar();
    if (minha !== geracao) return;
    mostrar('resultado');
    rolarAte(sim);
    medir('resultado');
  }

  /* Dados de cada olho a partir dos pontos do rosto (x e y em pixels; z, a profundidade,
     menor = mais perto da câmera, na mesma escala de x) */
  function olhosDe(pts) {
    const P = (i) => pts[i];
    /* "Para cima" do rosto, do queixo (152) para a testa (10), em 3D */
    const cimaRosto = norm(sub(P(10), P(152)));
    return OLHOS.map((o) => {
      const sup = o.sup.map(P), inf = o.inf.map(P);
      const largura = dist(sup[0], sup[sup.length - 1]);
      const abertura = dist(sup[4], inf[4]) / (largura || 1);
      return { sup, inf, largura, abertura, largura3d: Math.hypot(largura, sup[0].z - sup[sup.length - 1].z), cimaRosto };
    });
  }

  /* Sem volume marcado: começa pelo Brasileiro, e o chip e a mensagem do WhatsApp acompanham */
  function garantirVolume() {
    if (volumeAtual()) return;
    const padrao = janela.querySelector('input[name="cil-vol"][value="' + VOLUME_PADRAO + '"]:not(:disabled)')
      || janela.querySelector('input[name="cil-vol"]:not(:disabled)');
    if (padrao) { padrao.checked = true; padrao.dispatchEvent(new Event('change', { bubbles: true })); }
  }

  /* O detector trabalha em modo foto (IMAGE) ou vídeo (VIDEO); as trocas entram numa fila */
  let modoMotor = 'IMAGE', filaModo = Promise.resolve();
  function modo(det, m) {
    filaModo = filaModo.catch(() => {}).then(async () => {
      if (modoMotor !== m) { await det.setOptions({ runningMode: m }); modoMotor = m; }
    });
    return filaModo;
  }

  /* Pontos do rosto em pixels da foto. Em fotos bem de perto (só os olhos), o detector não
     reconhece o rosto; com uma margem em volta da foto, reconhece. */
  function detectar(detector, c) {
    for (const k of [1, 0.6, 0.42]) {
      let alvo = c, ox = 0, oy = 0;
      if (k < 1) {
        alvo = document.createElement('canvas');
        alvo.width = c.width; alvo.height = c.height;
        const a = alvo.getContext('2d');
        a.fillStyle = '#808080'; a.fillRect(0, 0, c.width, c.height);
        ox = (c.width * (1 - k)) / 2; oy = (c.height * (1 - k)) / 2;
        a.drawImage(c, ox, oy, c.width * k, c.height * k);
      }
      const res = detector.detect(alvo);
      if (alvo !== c) { alvo.width = 0; alvo.height = 0; }
      const pts = res && res.faceLandmarks && res.faceLandmarks[0];
      if (pts) {
        return pts.map((p) => ({
          x: (p.x * c.width - ox) / k,
          y: (p.y * c.height - oy) / k,
          z: ((p.z || 0) * c.width) / k,
        }));
      }
    }
    return null;
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  /* Vetores 3D */
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z || 0) - (b.z || 0) });
  const soma = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: (a.z || 0) + (b.z || 0) * k });
  const esc = (a, k) => ({ x: a.x * k, y: a.y * k, z: (a.z || 0) * k });
  const pint = (a, b) => a.x * b.x + a.y * b.y + (a.z || 0) * (b.z || 0);
  const vet = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const norm = (a) => { const m = Math.hypot(a.x, a.y, a.z || 0) || 1; return { x: a.x / m, y: a.y / m, z: (a.z || 0) / m }; };

  /* Curva suave (Catmull-Rom) pelos pontos da pálpebra, em 3D, com o comprimento acumulado */
  function curva(pontos) {
    const out = [];
    const n = pontos.length;
    const cr = (a, b, c2, d, t, t2, t3) => 0.5 * (2 * b + (-a + c2) * t + (2 * a - 5 * b + 4 * c2 - d) * t2 + (-a + 3 * b - 3 * c2 + d) * t3);
    for (let i = 0; i < n - 1; i++) {
      const p0 = pontos[Math.max(0, i - 1)], p1 = pontos[i], p2 = pontos[i + 1], p3 = pontos[Math.min(n - 1, i + 2)];
      for (let k = 0; k < 8; k++) {
        const t = k / 8, t2 = t * t, t3 = t2 * t;
        out.push({
          x: cr(p0.x, p1.x, p2.x, p3.x, t, t2, t3),
          y: cr(p0.y, p1.y, p2.y, p3.y, t, t2, t3),
          z: cr(p0.z || 0, p1.z || 0, p2.z || 0, p3.z || 0, t, t2, t3),
        });
      }
    }
    out.push({ x: pontos[n - 1].x, y: pontos[n - 1].y, z: pontos[n - 1].z || 0 });
    let s = 0;
    out.forEach((p, i) => { if (i) s += Math.hypot(p.x - out[i - 1].x, p.y - out[i - 1].y, p.z - out[i - 1].z); p.s = s; });
    return out;
  }

  /* Ponto da curva a uma distância d do canto interno; fora da curva, segue a direção da ponta */
  function pontoEm(c, d) {
    const L = c[c.length - 1].s;
    const lin = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
    if (d <= 0) return lin(c[0], c[1], d / (c[1].s || 1));
    if (d >= L) { const a = c[c.length - 2], b = c[c.length - 1]; return lin(a, b, (d - a.s) / ((b.s - a.s) || 1)); }
    let i = 1;
    while (c[i].s < d) i++;
    const a = c[i - 1], b = c[i];
    return lin(a, b, (d - a.s) / ((b.s - a.s) || 1));
  }

  function carregarCamada(vol) {
    if (!camadas.has(vol)) {
      const cfg = VOLUMES[vol].imagem;
      const img = new Image();
      img.decoding = 'async';
      img.src = cfg.src;
      camadas.set(vol, img.decode().then(() => img));
      camadas.get(vol).catch(() => camadas.delete(vol));
    }
    return camadas.get(vol);
  }

  /* Imagem pronta (opcional, veja VOLUMES): curva a imagem ao longo da pálpebra, em fatias finas */
  function desenharImagem(ctx, img, cfg, olho) {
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

  /* Números "aleatórios" sempre iguais para o mesmo volume, para a simulação não mudar a cada troca */
  const semente = (txt) => { let h = 2166136261; for (const ch of txt) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
  function sorteio(seed) {
    let a = seed >>> 0;
    return (min = 0, max = 1) => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return min + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (max - min);
    };
  }
  const suave = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const perfil = (pts, u) => {
    for (let i = 1; i < pts.length; i++) {
      if (u <= pts[i][0]) { const [u0, v0] = pts[i - 1], [u1, v1] = pts[i]; return v0 + (v1 - v0) * ((u - u0) / ((u1 - u0) || 1)); }
    }
    return pts[pts.length - 1][1];
  };
  const RAD = Math.PI / 180;

  /* Preenche uma faixa ao longo de uma linha, com a largura largura(t), t de 0 (início) a 1 (fim) */
  function faixa(a, q, largura) {
    const n = q.length, esq = [], dir = [];
    for (let j = 0; j < n; j++) {
      const pa = q[Math.max(0, j - 1)], pb = q[Math.min(n - 1, j + 1)];
      let tx = pb.x - pa.x, ty = pb.y - pa.y;
      const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
      const w = largura(j / (n - 1)) / 2;
      esq.push([q[j].x - ty * w, q[j].y + tx * w]);
      dir.push([q[j].x + ty * w, q[j].y - tx * w]);
    }
    a.beginPath();
    a.moveTo(esq[0][0], esq[0][1]);
    for (let j = 1; j < n; j++) a.lineTo(esq[j][0], esq[j][1]);
    for (let j = n - 1; j >= 0; j--) a.lineTo(dir[j][0], dir[j][1]);
    a.closePath();
    a.fill();
  }

  /* Desenha a extensão de um olho fio a fio (veja VOLUMES).
     `vivo` (opcional, na câmera ao vivo): { telas, densidade, S } — reaproveita as telas
     auxiliares entre um quadro e outro e pode desenhar menos leques em aparelhos mais lentos. */
  function desenharFios(ctx, cfg, olho, seed, vivo) {
    const rnd = sorteio(seed);
    const c = curva(olho.sup);
    const L = c[c.length - 1].s;
    const mm = olho.largura3d / OLHO_MM;                    /* pixels por milímetro */
    const eixo = norm(sub(olho.sup[olho.sup.length - 1], olho.sup[0])); /* canto interno → externo */
    const cimaR = olho.cimaRosto;
    const INICIO = 0.11;                                     /* a extensão começa um pouco depois do canto interno */
    const PASSOS = 14;

    /* Referencial de um ponto da pálpebra: ao longo dela (T), para cima (U) e para a frente (F) */
    const referencial = (d) => {
      const tl = norm(sub(pontoEm(c, d + L * 0.04), pontoEm(c, d - L * 0.04)));
      const T = norm(soma(esc(tl, 1 - RETO), eixo, RETO));
      /* "para cima" é o mesmo no olho todo (do rosto, perpendicular ao eixo do olho), para os fios
         dos cantos não deitarem; a frente (F) segue a pálpebra, que nos cantos vira para o lado */
      const U = norm(soma(cimaR, eixo, -pint(cimaR, eixo)));
      let F = norm(vet(T, U));
      F = norm(soma(F, U, -pint(F, U)));
      if (F.z > 0) F = esc(F, -1);                           /* para fora do rosto, na direção da câmera */
      /* No canto interno a pálpebra vira para dentro: sem limitar, os fios deitariam em direção ao nariz */
      const ft = pint(F, T);
      if (ft < -0.1) F = norm(soma(F, T, -0.1 - ft));
      return { T, U, F };
    };
    /* Raiz dos fios: na borda da pálpebra, um fio de cabelo acima da linha que o modelo marca */
    const raizEm = (d, U) => soma(pontoEm(c, d), U, 0.12 * mm);

    const fios = [];
    const nLeques = Math.max(12, Math.round(cfg.leques * (vivo ? vivo.densidade : 1)));
    let tufo = 0, restoTufo = 0;
    for (let i = 0; i < nLeques; i++) {
      const u = INICIO + (1 - INICIO) * Math.min(1, (i + rnd(0.15, 0.85)) / nLeques);
      const d = u * L;
      const { T, U, F } = referencial(d);
      const R = raizEm(d, U);
      const comp = perfil(cfg.comp, u) * mm * rnd(0.9, 1.08);
      const a0 = (cfg.curva[0] + 22 * (1 - suave(0, 0.22, u)) + rnd(-5, 5)) * RAD; /* canto interno sobe mais */
      const giro = (cfg.curva[1] + rnd(-8, 8)) * RAD;
      /* Terço externo puxa para fora; o canto interno, levemente para dentro */
      const base = (cfg.fora * suave(0.45, 1, u) + rnd(-4, 4)) * RAD;
      const n = Math.round(rnd(cfg.fios[0], cfg.fios[1] + 0.999) - 0.499);
      if (restoTufo <= 0) { tufo++; restoTufo = Math.round(rnd(4, 8)); }
      restoTufo--;
      for (let k = 0; k < n; k++) {
        const abre = n > 1 ? ((k + rnd(-0.35, 0.35)) / (n - 1) - 0.5) * cfg.abertura * RAD : rnd(-3, 3) * RAD;
        const ext = comp * rnd(0.9, 1.06);
        const a0f = a0 + rnd(-6, 6) * RAD, girof = giro * rnd(0.85, 1.15);
        const torce = rnd(-18, 18) * RAD; /* fios não são retos: cada um entorta um pouco para um lado */
        const ds = ext / PASSOS;
        const pts = [{ x: R.x, y: R.y }];
        let p = R;
        for (let j = 0; j < PASSOS; j++) {
          const f = (j + 0.5) / PASSOS;
          const a = a0f + girof * Math.pow(f, 1.15);
          /* o leque fica colado na base e abre depois do primeiro quarto do fio */
          const psi = base + abre * Math.min(1, f / 0.3) + torce * f * f + rnd(-0.6, 0.6) * RAD;
          const Up = soma(esc(U, Math.cos(psi)), T, Math.sin(psi));
          const dir = soma(esc(F, Math.cos(a)), Up, Math.sin(a));
          p = soma(p, dir, ds);
          pts.push({ x: p.x, y: p.y });
        }
        fios.push({ pts, tufo, ext });
      }
    }

    /* Pontas que se juntam (efeito molhado/fox): cada fio puxa a ponta para o centro do seu tufo */
    if (cfg.pontas > 0) {
      const centros = new Map();
      fios.forEach((f) => {
        let m = centros.get(f.tufo);
        if (!m) { m = { n: 0, pts: f.pts.map(() => ({ x: 0, y: 0 })) }; centros.set(f.tufo, m); }
        m.n++;
        f.pts.forEach((q, j) => { m.pts[j].x += q.x; m.pts[j].y += q.y; });
      });
      fios.forEach((f) => {
        const m = centros.get(f.tufo);
        f.pts.forEach((q, j) => {
          const k = cfg.pontas * Math.pow(j / PASSOS, 2.2);
          q.x += (m.pts[j].x / m.n - q.x) * k;
          q.y += (m.pts[j].y / m.n - q.y) * k;
        });
      });
    }

    /* Área desenhada, em uma tela auxiliar com mais resolução (fios finos e lisos) */
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    fios.forEach((f) => f.pts.forEach((q) => { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }));
    const margem = 2 * mm + 4;
    x0 = Math.floor(x0 - margem); y0 = Math.floor(y0 - margem); x1 = Math.ceil(x1 + margem); y1 = Math.ceil(y1 + margem);
    const bw = x1 - x0, bh = y1 - y0;
    if (bw <= 0 || bh <= 0) return;
    const S = vivo ? vivo.S : Math.max(1, Math.min(3, Math.sqrt(6e6 / (bw * bh))));
    const aw = Math.round(bw * S), ah = Math.round(bh * S);
    const aux = vivo ? telaAux(vivo.telas, 'aux', aw, ah) : document.createElement('canvas');
    if (!vivo) { aux.width = aw; aux.height = ah; }
    const a = aux.getContext('2d');
    a.setTransform(S, 0, 0, S, -x0 * S, -y0 * S);

    /* Linha dos cílios: a base dos leques forma uma faixa escura contínua junto da pálpebra */
    a.lineCap = 'round'; a.lineJoin = 'round';
    const linha = [];
    for (let k = 0; k <= 40; k++) {
      const u = INICIO * 0.6 + (1 - INICIO * 0.6) * (k / 40);
      linha.push(raizEm(u * L, referencial(u * L).U));
    }
    /* mais fina nas pontas, sumindo antes do canto interno */
    [[1.5, 0.25], [0.9, 0.6], [0.45, 0.9]].forEach(([w, al]) => {
      a.fillStyle = 'rgba(' + COR_FIO + ',' + al + ')';
      faixa(a, linha, (f) => w * mm * suave(0, 0.18, f) * (0.55 + 0.45 * suave(1, 0.85, f)));
    });

    /* Fios: cada um é um traço que afina da raiz até a ponta */
    /* Em fotos de pouca resolução o fio teria menos de um pixel: fica com 0,6 px, mas mais
       transparente, para a soma dos fios não virar um bloco preto */
    const real = cfg.espessura * mm * 2.2;
    const grossura = Math.max(real, 0.6);
    a.fillStyle = 'rgba(' + COR_FIO + ',' + (0.95 * Math.max(0.4, Math.min(1, real / 0.6))).toFixed(3) + ')';
    fios.forEach((f) => faixa(a, f.pts, (t) => grossura * Math.pow(1 - t, 0.75) * (1 + 0.9 * Math.max(0, 1 - t / 0.18)) + 0.06));

    /* Sombra suave que os fios fazem na pele e no olho (desfoque barato: reduz e amplia) */
    const rw = Math.max(1, Math.round(bw / (0.9 * mm + 1))), rh = Math.max(1, Math.round(bh / (0.9 * mm + 1)));
    const red = vivo ? telaAux(vivo.telas, 'red', rw, rh) : document.createElement('canvas');
    if (!vivo) { red.width = rw; red.height = rh; }
    const r = red.getContext('2d');
    r.imageSmoothingQuality = 'high';
    r.drawImage(aux, 0, 0, aw, ah, 0, 0, rw, rh);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 0.28;
    ctx.drawImage(red, 0, 0, rw, rh, x0 - cimaR.x * 0.5 * mm, y0 - cimaR.y * 0.5 * mm, bw, bh);
    ctx.globalAlpha = 1;
    ctx.drawImage(aux, 0, 0, aw, ah, x0, y0, bw, bh);
    ctx.restore();
    if (!vivo) aux.width = aux.height = red.width = red.height = 0;
  }

  /* Tela auxiliar reaproveitada entre quadros: só cresce, e é limpa na área que vai ser usada */
  function telaAux(telas, nome, w, h) {
    let t = telas[nome];
    if (!t) t = telas[nome] = document.createElement('canvas');
    if (t.width < w || t.height < h) { t.width = Math.max(t.width, w); t.height = Math.max(t.height, h); }
    const c = t.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w + 2, h + 2);
    return t;
  }

  const volumeAtual = () => {
    const r = janela.querySelector('input[name="cil-vol"]:checked');
    return r && VOLUMES[r.value] ? r.value : '';
  };

  async function desenhar() {
    if (!foto) return;
    const minha = geracao;
    const vol = volumeAtual();
    if (vol && vol !== volDesenhado) {
      const cfg = VOLUMES[vol];
      let img = null;
      if (cfg.imagem) {
        try { img = await carregarCamada(vol); } catch (_) { img = null; }
        if (minha !== geracao || !foto) return;
      }
      if (volumeAtual() === vol) {
        const c = comCilios && comCilios.width === foto.width ? comCilios : document.createElement('canvas');
        c.width = foto.width; c.height = foto.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(foto, 0, 0);
        olhos.forEach((o, i) => {
          if (img) desenharImagem(ctx, img, cfg.imagem, o);
          else desenharFios(ctx, cfg, o, semente(vol) + i * 7919);
        });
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
    /* Volume que saiu porque o tipo escolhido não tem (ex.: Fox/Sirena no Express) */
    const fora = !vol && ultimoVol && janela.querySelector('input[name="cil-vol"][value="' + ultimoVol + '"]:disabled');
    const tipo = janela.querySelector('input[name="cil-tipo"]:checked');
    rotuloVol.textContent = !vol
      ? (fora && tipo ? ultimoVol + ' não é feito no ' + (tipo.dataset.rotulo || tipo.value) + ': escolha outro volume' : 'Escolha um volume ' + ONDE)
      : semCilios ? 'Sem a extensão' : 'Volume ' + nome;
    tela.setAttribute('aria-label', !vol ? 'Sua foto. Escolha um volume para ver a simulação.' : semCilios ? 'Sua foto, sem a simulação' : 'Simulação do volume ' + nome + ' nos seus olhos');
    btnComparar.setAttribute('aria-pressed', String(semCilios));
    btnComparar.textContent = semCilios ? 'Ver com a extensão' : 'Ver sem a extensão';
    btnComparar.disabled = !vol;
    btnEnquadrar.textContent = aproximado ? 'Ver o rosto todo' : 'Aproximar dos olhos';
  }

  /* Recorte: os dois olhos de perto, ou o rosto todo. Com data-sim-proporcao (largura/altura,
     como no espelho), o recorte tem sempre esse formato */
  const prop = Number(sim.dataset.simProporcao) || 0;
  function enquadramento() {
    const W = foto.width, H = foto.height;
    let x, y, w, h;
    if (aproximado) {
      const a = olhos[0].sup[olhos[0].sup.length - 1], b = olhos[1].sup[olhos[1].sup.length - 1];
      const d = dist(a, b);
      w = d * 1.75; h = prop ? w / prop : w * 0.6;
      x = (a.x + b.x) / 2 - w / 2;
      y = (a.y + b.y) / 2 - h * (prop ? 0.42 : 0.58);
    } else {
      const fw = rosto.x1 - rosto.x0, fh = rosto.y1 - rosto.y0;
      w = fw * 1.5; h = Math.max(fh * 1.35, w * 0.9);
      if (prop) { if (w / h > prop) h = w / prop; else w = h * prop; }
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
  sim.querySelectorAll('[data-sim-foto]').forEach((b) => b.addEventListener('click', () => { prepararMotor(); medir('inicio', { fonte: 'foto' }); arquivo.click(); }));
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
  /* Manutenção não tem prévia: a simulação dá lugar a um aviso, mas a foto continua guardada
     (só na memória, até fechar a janela) e volta com o último volume quando a cliente troca o tipo */
  const avisoManut = $('[data-sim-manut]');
  const emManutencao = () => {
    const t = janela.querySelector('input[name="cil-tipo"]:checked');
    return !!t && t.value === 'manutencao';
  };
  function sincronizarManut() {
    const manut = emManutencao();
    sim.toggleAttribute('data-manut', manut);
    if (avisoManut) avisoManut.hidden = !manut;
    if (manut && fluxo) { geracao++; pararCamera(); mostrar('inicio'); }
    if (manut) janela.removeAttribute('data-sim-ativo');
    else janela.toggleAttribute('data-sim-ativo', !!foto && !sim.querySelector('[data-sim-etapa="resultado"]').hidden);
    return manut;
  }

  janela.addEventListener('change', (e) => {
    if (e.target === arquivo) return;
    if (e.target.name === 'cil-vol' && e.target.checked) ultimoVol = e.target.value;
    if (sincronizarManut()) return;
    if (!foto) { if (fluxo && e.target.name === 'cil-vol') rolarAte(video.parentNode); return; }
    /* Voltando da manutenção (ou de um tipo que não tinha o volume): retoma o último volume */
    if (!volumeAtual() && ultimoVol) {
      const v = janela.querySelector('input[name="cil-vol"][value="' + ultimoVol + '"]:not(:disabled)');
      if (v) { v.checked = true; v.dispatchEvent(new Event('change', { bubbles: true })); return; }
    }
    semCilios = false;
    desenhar().then(() => { if (e.target.name === 'cil-vol') rolarAte(tela); });
  });
  sincronizarManut();
  janela.addEventListener('close', limpar);
  window.addEventListener('pagehide', pararCamera);
})();
