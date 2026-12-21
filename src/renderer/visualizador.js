// Visualizador de imagens (notas e chat): tela cheia, zoom (rodinha, botões, teclado), arrastar para mover,
// navegar entre as imagens e copiar para a área de transferência.

const Visualizador = (() => {
  const ZOOM_MIN = 0.05;
  const ZOOM_MAX = 8;
  const v = { fontes: [], i: 0, zoom: 1, x: 0, y: 0, ajustado: true, arrasto: null };
  let raiz = null;

  function montar() {
    raiz = document.createElement('div');
    raiz.className = 'visualizador';
    raiz.hidden = true;
    raiz.setAttribute('role', 'dialog');
    raiz.setAttribute('aria-label', 'Imagem ampliada');
    raiz.innerHTML = `
      <div class="vis-palco"><img class="vis-img" alt="Imagem ampliada" draggable="false"></div>
      <button class="vis-fechar" data-vis="fechar" title="Fechar (Esc)">✕</button>
      <button class="vis-seta vis-anterior" data-vis="anterior" title="Anterior (←)">‹</button>
      <button class="vis-seta vis-proxima" data-vis="proxima" title="Próxima (→)">›</button>
      <div class="vis-barra">
        <span class="vis-contador"></span>
        <button data-vis="menos" title="Diminuir (−)">−</button>
        <button class="vis-zoom" data-vis="ajustar" title="Ajustar à tela (0)">100%</button>
        <button data-vis="mais" title="Aumentar (+)">+</button>
        <button data-vis="real" title="Tamanho real (1)">1:1</button>
        <span class="vis-sep"></span>
        <button data-vis="copiar" title="Copiar imagem (Ctrl+C)">Copiar</button>
      </div>`;
    document.body.append(raiz);
    raiz.addEventListener('click', aoClicar);
    raiz.addEventListener('wheel', aoRolar, { passive: false });
    raiz.addEventListener('pointerdown', aoApertar);
    raiz.addEventListener('dblclick', aoDuploClique);
    window.addEventListener('pointermove', aoMover);
    window.addEventListener('pointerup', aoSoltar);
    window.addEventListener('resize', () => { if (!raiz.hidden && v.ajustado) ajustar(); });
    document.addEventListener('keydown', aoTeclar, true);
  }

  const img = () => raiz.querySelector('.vis-img');
  const palco = () => raiz.querySelector('.vis-palco');

  function aplicar() {
    // O centro da imagem fica no centro da tela + (x, y); o zoom é em volta do centro da imagem.
    img().style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) scale(${v.zoom})`;
    raiz.querySelector('.vis-zoom').textContent = `${Math.round(v.zoom * 100)}%`;
  }

  // Cabe na tela sem passar do tamanho real.
  function zoomAjustado() {
    const el = img();
    const { width, height } = palco().getBoundingClientRect();
    if (!el.naturalWidth) return 1;
    return Math.min(1, (width - 48) / el.naturalWidth, (height - 120) / el.naturalHeight);
  }
  function ajustar() {
    v.zoom = zoomAjustado();
    v.x = 0; v.y = 0; v.ajustado = true;
    aplicar();
  }
  // Zoom mantendo fixo o ponto (px, py) da tela (relativo ao centro do palco).
  function zoomEm(novo, px = 0, py = 0) {
    const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, novo));
    const f = z / v.zoom;
    v.x = px - (px - v.x) * f;
    v.y = py - (py - v.y) * f;
    v.zoom = z;
    v.ajustado = false;
    aplicar();
  }

  function mostrar(i) {
    v.i = (i + v.fontes.length) % v.fontes.length;
    const el = img();
    el.style.transform = '';
    el.removeAttribute('src');
    raiz.classList.remove('quebrada');
    el.onload = () => ajustar();
    el.onerror = () => raiz.classList.add('quebrada');
    el.src = v.fontes[v.i];
    const varias = v.fontes.length > 1;
    raiz.querySelector('.vis-contador').textContent = varias ? `${v.i + 1} de ${v.fontes.length}` : '';
    raiz.querySelectorAll('.vis-seta').forEach((b) => { b.hidden = !varias; });
  }

  function abrir(fontes, indice = 0) {
    if (!raiz) montar();
    v.fontes = fontes.filter(Boolean);
    if (!v.fontes.length) return;
    raiz.hidden = false;
    document.body.classList.add('visualizando');
    mostrar(indice);
    raiz.querySelector('.vis-fechar').focus();
  }

  function fechar() {
    if (!raiz || raiz.hidden) return;
    raiz.hidden = true;
    document.body.classList.remove('visualizando');
    img().removeAttribute('src');
  }

  // Copia como PNG (o processo principal grava na área de transferência do Windows).
  async function copiar(fonte = v.fontes[v.i]) {
    try {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.src = `${fonte}${fonte.includes('?') ? '&' : '?'}copiar=1`; // URL própria: não reaproveita a versão sem CORS do cache
      await el.decode();
      const canvas = document.createElement('canvas');
      canvas.width = el.naturalWidth;
      canvas.height = el.naturalHeight;
      canvas.getContext('2d').drawImage(el, 0, 0);
      await window.api.copiarImagem(canvas.toDataURL('image/png').split(',')[1]);
      mostrarToast('Imagem copiada. Cole com Ctrl+V.', 'ok');
    } catch (erro) {
      mostrarToast(`Não foi possível copiar a imagem: ${erro.message}`);
    }
  }

  function aoClicar(e) {
    const acao = e.target.closest('[data-vis]')?.dataset.vis;
    if (!acao) {
      // Clique no fundo escuro (fora da imagem e sem arrastar) fecha.
      if (e.target.classList.contains('vis-palco') && !v.arrastou) fechar();
      return;
    }
    if (acao === 'fechar') return fechar();
    if (acao === 'anterior') return mostrar(v.i - 1);
    if (acao === 'proxima') return mostrar(v.i + 1);
    if (acao === 'mais') return zoomEm(v.zoom * 1.25);
    if (acao === 'menos') return zoomEm(v.zoom / 1.25);
    if (acao === 'ajustar') return ajustar();
    if (acao === 'real') { v.x = 0; v.y = 0; return zoomEm(1); }
    if (acao === 'copiar') return copiar();
  }

  function centroRelativo(e) {
    const r = palco().getBoundingClientRect();
    return [e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)];
  }

  function aoRolar(e) {
    e.preventDefault();
    const [px, py] = centroRelativo(e);
    zoomEm(v.zoom * Math.exp(-e.deltaY * 0.0015), px, py);
  }

  function aoDuploClique(e) {
    if (!e.target.classList.contains('vis-img')) return;
    const fit = zoomAjustado();
    if (Math.abs(v.zoom - fit) < 0.01) {
      const [px, py] = centroRelativo(e);
      zoomEm(Math.max(1, fit * 2.5), px, py);
    } else ajustar();
  }

  function aoApertar(e) {
    if (e.button !== 0 || !e.target.closest('.vis-palco')) return;
    v.arrasto = { x: e.clientX, y: e.clientY, ox: v.x, oy: v.y };
    v.arrastou = false;
  }
  function aoMover(e) {
    if (!v.arrasto) return;
    const dx = e.clientX - v.arrasto.x;
    const dy = e.clientY - v.arrasto.y;
    if (!v.arrastou && Math.hypot(dx, dy) < 4) return;
    v.arrastou = true;
    raiz.classList.add('arrastando');
    v.x = v.arrasto.ox + dx;
    v.y = v.arrasto.oy + dy;
    v.ajustado = false;
    aplicar();
  }
  function aoSoltar() {
    if (!v.arrasto) return;
    v.arrasto = null;
    raiz.classList.remove('arrastando');
    setTimeout(() => { v.arrastou = false; }, 0);
  }

  function aoTeclar(e) {
    if (!raiz || raiz.hidden) return;
    const k = e.key;
    const tratadas = {
      Escape: fechar,
      ArrowLeft: () => mostrar(v.i - 1),
      ArrowRight: () => mostrar(v.i + 1),
      '+': () => zoomEm(v.zoom * 1.25),
      '=': () => zoomEm(v.zoom * 1.25),
      '-': () => zoomEm(v.zoom / 1.25),
      0: ajustar,
      1: () => { v.x = 0; v.y = 0; zoomEm(1); },
    };
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c') {
      e.preventDefault(); e.stopPropagation();
      return copiar();
    }
    if (tratadas[k] && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      tratadas[k]();
    }
    // Com o visualizador aberto, os atalhos do app (N, L, 1-7, Ctrl+K) não valem.
    if (k !== 'Tab') e.stopPropagation();
  }

  return { abrir, fechar, copiar, aberto: () => !!raiz && !raiz.hidden };
})();
