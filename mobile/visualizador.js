// Visualizador de imagens das notas no celular: tela cheia, pinça para zoom, dois toques, arrastar,
// passar entre as imagens, copiar e salvar/compartilhar (menu do iPhone, que tem "Salvar Imagem").
const Visualizador = (() => {
  const v = { fontes: [], i: 0, zoom: 1, x: 0, y: 0, dedos: new Map(), gesto: null, ultimoToque: 0, moveu: false, blob: null };
  let raiz = null;

  function montar() {
    raiz = document.createElement('div');
    raiz.className = 'visualizador';
    raiz.hidden = true;
    raiz.innerHTML = `
      <div class="vis-palco"><img class="vis-img" alt="Imagem ampliada" draggable="false"></div>
      <div class="vis-topo"><span class="vis-contador"></span><button data-vis="fechar" aria-label="Fechar">Fechar</button></div>
      <div class="vis-barra">
        <button data-vis="anterior" aria-label="Anterior">‹</button>
        <button data-vis="copiar">Copiar</button>
        <button data-vis="compartilhar">Salvar / Compartilhar</button>
        <button data-vis="proxima" aria-label="Próxima">›</button>
      </div>`;
    document.body.append(raiz);
    const palco = raiz.querySelector('.vis-palco');
    raiz.addEventListener('click', aoClicar);
    palco.addEventListener('pointerdown', aoApertar);
    palco.addEventListener('pointermove', aoMover);
    palco.addEventListener('pointerup', aoSoltar);
    palco.addEventListener('pointercancel', aoSoltar);
  }

  const img = () => raiz.querySelector('.vis-img');
  const centro = () => { const r = raiz.querySelector('.vis-palco').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  function ajustado() {
    const el = img();
    const r = raiz.querySelector('.vis-palco').getBoundingClientRect();
    if (!el.naturalWidth) return 1;
    return Math.min(1, (r.width - 16) / el.naturalWidth, (r.height - 150) / el.naturalHeight);
  }
  function aplicar() { img().style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) scale(${v.zoom})`; }
  function ajustar() { v.zoom = ajustado(); v.x = 0; v.y = 0; aplicar(); }
  // Zoom mantendo fixo o ponto (px, py) da tela.
  function zoomEm(novo, px, py) {
    const [cx, cy] = centro();
    const z = Math.min(8, Math.max(ajustado() * 0.8, novo));
    const f = z / v.zoom;
    v.x = (px - cx) - ((px - cx) - v.x) * f;
    v.y = (py - cy) - ((py - cy) - v.y) * f;
    v.zoom = z;
    aplicar();
  }

  function mostrar(i) {
    v.i = (i + v.fontes.length) % v.fontes.length;
    const el = img();
    el.onload = ajustar;
    el.src = v.fontes[v.i];
    raiz.querySelector('.vis-contador').textContent = v.fontes.length > 1 ? `${v.i + 1} de ${v.fontes.length}` : '';
    raiz.querySelectorAll('[data-vis="anterior"], [data-vis="proxima"]').forEach((b) => { b.hidden = v.fontes.length < 2; });
    // Já baixa a imagem: no iPhone, "Compartilhar" precisa sair logo no toque, sem esperar a rede.
    v.blob = null;
    const fonte = v.fontes[v.i];
    fetch(fonte).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (fonte === v.fontes[v.i]) v.blob = b; }).catch(() => {});
  }

  function abrir(fontes, indice = 0) {
    if (!raiz) montar();
    v.fontes = fontes.filter(Boolean);
    if (!v.fontes.length) return;
    raiz.hidden = false;
    document.body.style.overflow = 'hidden';
    mostrar(indice);
  }
  function fechar() {
    if (!raiz || raiz.hidden) return;
    raiz.hidden = true;
    document.body.style.overflow = '';
    img().removeAttribute('src');
  }

  async function paraPng(blob) {
    if (blob.type === 'image/png') return blob;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    return new Promise((ok) => c.toBlob(ok, 'image/png'));
  }
  function copiar() {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return toast('Este aparelho não deixa copiar imagens. Use "Salvar / Compartilhar".', { erro: true });
    const fonte = v.fontes[v.i];
    // O ClipboardItem recebe uma promessa: assim a cópia continua valendo como "toque do usuário" no iPhone.
    const png = (v.blob ? Promise.resolve(v.blob) : fetch(fonte).then((r) => r.blob())).then(paraPng);
    navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      .then(() => toast('Imagem copiada.'))
      .catch(() => toast('Não foi possível copiar. Use "Salvar / Compartilhar".', { erro: true }));
  }
  function compartilhar() {
    const b = v.blob;
    if (!b) return toast('A imagem ainda está carregando. Tente de novo.', { erro: true });
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[b.type] ?? 'png';
    const arquivo = new File([b], `imagem-da-nota.${ext}`, { type: b.type || 'image/png' });
    if (navigator.canShare?.({ files: [arquivo] })) {
      navigator.share({ files: [arquivo] }).catch(() => {});
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(arquivo);
      a.download = arquivo.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
  }

  function aoClicar(e) {
    const acao = e.target.closest('[data-vis]')?.dataset.vis;
    if (acao === 'fechar') return fechar();
    if (acao === 'anterior') return mostrar(v.i - 1);
    if (acao === 'proxima') return mostrar(v.i + 1);
    if (acao === 'copiar') return copiar();
    if (acao === 'compartilhar') return compartilhar();
  }

  function aoApertar(e) {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    v.dedos.set(e.pointerId, [e.clientX, e.clientY]);
    v.moveu = false;
    iniciarGesto();
  }
  function iniciarGesto() {
    const pts = [...v.dedos.values()];
    if (pts.length >= 2) {
      const [[ax, ay], [bx, by]] = pts;
      v.gesto = { tipo: 'pinca', dist: Math.hypot(bx - ax, by - ay), zoom: v.zoom, mx: (ax + bx) / 2, my: (ay + by) / 2, x: v.x, y: v.y };
    } else if (pts.length === 1) {
      v.gesto = { tipo: 'mover', px: pts[0][0], py: pts[0][1], x: v.x, y: v.y };
    } else v.gesto = null;
  }
  function aoMover(e) {
    if (!v.dedos.has(e.pointerId)) return;
    v.dedos.set(e.pointerId, [e.clientX, e.clientY]);
    const g = v.gesto;
    if (!g) return;
    const pts = [...v.dedos.values()];
    if (g.tipo === 'pinca' && pts.length >= 2) {
      const [[ax, ay], [bx, by]] = pts;
      const mx = (ax + bx) / 2; const my = (ay + by) / 2;
      // Volta ao estado do início da pinça e aplica zoom em volta do ponto médio + deslocamento dos dedos.
      v.zoom = g.zoom; v.x = g.x + (mx - g.mx); v.y = g.y + (my - g.my);
      zoomEm(g.zoom * (Math.hypot(bx - ax, by - ay) / g.dist), mx, my);
      v.moveu = true;
    } else if (g.tipo === 'mover') {
      const dx = e.clientX - g.px; const dy = e.clientY - g.py;
      if (Math.hypot(dx, dy) > 6) v.moveu = true;
      if (!v.moveu) return;
      if (v.zoom <= ajustado() * 1.01) {
        // Sem zoom: arrastar para o lado troca de imagem; para baixo fecha.
        v.x = dx; v.y = Math.max(0, dy);
      } else { v.x = g.x + dx; v.y = g.y + dy; }
      aplicar();
    }
  }
  function aoSoltar(e) {
    v.dedos.delete(e.pointerId);
    const g = v.gesto;
    if (v.dedos.size) return iniciarGesto();
    v.gesto = null;
    const semZoom = v.zoom <= ajustado() * 1.01;
    if (g?.tipo === 'mover' && v.moveu && semZoom) {
      if (Math.abs(v.x) > 70 && v.fontes.length > 1) return mostrar(v.i + (v.x < 0 ? 1 : -1));
      if (v.y > 110) return fechar();
      return ajustar();
    }
    if (g?.tipo === 'pinca' && v.zoom < ajustado()) return ajustar();
    if (!v.moveu) {
      // Dois toques: aproxima no ponto tocado (ou volta ao tamanho da tela).
      const agora = Date.now();
      if (agora - v.ultimoToque < 320) {
        v.ultimoToque = 0;
        if (semZoom) zoomEm(Math.max(1, ajustado() * 2.5), e.clientX, e.clientY); else ajustar();
      } else v.ultimoToque = agora;
    }
  }

  return { abrir, fechar, aberto: () => !!raiz && !raiz.hidden };
})();

// Toque numa imagem da nota (leitura ou edição) abre o visualizador com todas as imagens da nota.
document.addEventListener('click', (e) => {
  const alvo = e.target.closest?.('.leitura figure img, .bloco-imagem img');
  if (!alvo || !alvo.src) return;
  const lista = [...document.querySelectorAll('.leitura figure img, .bloco-imagem img')].filter((i) => i.src);
  Visualizador.abrir(lista.map((i) => i.src), Math.max(0, lista.indexOf(alvo)));
});
