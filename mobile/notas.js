// Notas no celular: lista por coleção (cards que deslizam: à direita "Excluir", à esquerda "Mover")
// e a nota aberta já em edição. O texto é dividido em blocos — texto, item de checklist (caixinha de verdade)
// e imagem — e volta a ser o mesmo texto usado pelo computador ("- [ ] item", "![img](arquivo largura)").
const Notas = (() => {
  const RE_IMG = /^!\[img\]\(([0-9a-f-]{36}\.(?:png|jpg|gif|webp))(?: (\d{1,4}))?\)$/;
  // Item de checklist: "- [ ] texto", "- [x] texto" (aceita também "- [] texto").
  const RE_CHECK = /^(\s*)[-*•—]\s+\[([ xX]?)\]\s?(.*)$/;
  // Mesmos ícones do app do computador.
  const EMOJIS_COLECAO = ['📁', '🏠', '🎓', '💼', '💡', '🛒', '📚', '✈️', '💪', '🍳', '💰', '🎯', '🧠', '🎮', '🎵', '❤️'];
  const st = { colecao: 'todas', busca: '', aberta: null, timer: null, sujo: false };

  function carregarImagens(raiz, notaUid) {
    for (const img of raiz.querySelectorAll('img[data-img]')) {
      Dados.urlImagem(notaUid, img.dataset.img).then((url) => { img.src = url; }).catch(() => { img.alt = 'Imagem indisponível (sem internet?)'; });
    }
  }
  function resumo(conteudo) {
    return String(conteudo ?? '').split('\n').filter((l) => l.trim() && !RE_IMG.test(l)).slice(0, 2)
      .map((l) => l.replace(/^\s*[-*•—]\s+(\[[ xX]?\]\s*)?|^#+\s+|\*\*/g, '')).join(' · ');
  }
  const nomeChave = (s) => String(s ?? '').trim().toLocaleLowerCase('pt-BR');
  const colecoesOrdenadas = () => Dados.lista('colecao').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  // ---------- Lista ----------
  function render() {
    if (st.aberta) return renderNota();
    const colecoes = colecoesOrdenadas();
    if (st.colecao !== 'todas' && !Dados.obter('colecao', st.colecao)) st.colecao = 'todas';
    // A coleção selecionada vai para o início do menu (antes de "Todas"); tocar nela de novo desmarca.
    const selecionada = colecoes.find((c) => c.uid === st.colecao);
    const chipColecao = (c) => `<button class="chip ${c === selecionada ? 'ativo' : ''}" data-colecao="${c.uid}"${c === selecionada ? ' aria-pressed="true" title="Tocar de novo para ver todas"' : ''}>${esc(c.emoji || '📁')} ${esc(c.nome)}${c === selecionada ? '<span class="chip-x" aria-hidden="true">✕</span>' : ''}</button>`;
    const termo = st.busca.trim().toLowerCase();
    const notas = Dados.lista('nota')
      .filter((n) => st.colecao === 'todas' || n.colecao_id === st.colecao)
      .filter((n) => !termo || `${n.titulo}\n${n.conteudo}`.toLowerCase().includes(termo))
      .sort((a, b) => (Number(b.fixada) - Number(a.fixada)) || String(b.atualizada_em).localeCompare(String(a.atualizada_em)));
    conteudo.innerHTML = `
      <div class="topo-linha"><h1 class="titulo">Notas</h1><button class="acao" data-nova-colecao>+ Coleção</button></div>
      <input class="busca" type="search" placeholder="🔍 Buscar nas notas" value="${esc(st.busca)}" data-busca-notas style="margin-top:8px">
      <div class="chips">
        ${selecionada ? `${chipColecao(selecionada)}<button class="chip chip-editar" data-editar-colecao="${selecionada.uid}">✎ Editar</button>` : ''}
        <button class="chip ${selecionada ? '' : 'ativo'}" data-colecao="todas">Todas</button>
        ${colecoes.filter((c) => c !== selecionada).map(chipColecao).join('')}
      </div>
      ${notas.length ? `${notas.map(cartao).join('')}<p class="nota-rodape dica-arrastar">Arraste uma nota para a esquerda para excluir, ou para a direita para mudar de coleção.</p>`
        : `<div class="vazio"><b>🗒️</b>${colecoes.length ? 'Nenhuma nota aqui.' : 'Crie uma coleção para começar.'}</div>`}`;
  }
  function cartao(n) {
    const c = Dados.obter('colecao', n.colecao_id);
    const m = Dados.obter('materia', n.materia_id);
    const r = Dados.obter('rice', n.rice_id);
    const vinc = m ? `📚 ${m.nome}` : r ? `💼 ${r.nome}` : '';
    const d = String(n.atualizada_em ?? '').slice(0, 10);
    return `<div class="nota-swipe" data-swipe="${n.uid}">
      <button class="swipe-acao mover" data-mover-nota="${n.uid}" tabindex="-1"><span>📁</span>Mover</button>
      <button class="swipe-acao excluir" data-excluir-nota-uid="${n.uid}" tabindex="-1"><span>🗑️</span>Excluir</button>
      <button class="nota-card" data-abrir-nota-uid="${n.uid}">
        <h4><span>${Number(n.fixada) ? '📌 ' : ''}${esc(n.titulo)}</span><small style="color:var(--texto-3);font-weight:500;font-size:12px">${d ? esc(dataCurta(d)) : ''}</small></h4>
        <p>${esc(resumo(n.conteudo)) || '<b>vazia</b>'}</p>
        <span class="etiqueta">${esc(`${c?.emoji ?? ''} ${c?.nome ?? ''}`.trim())}</span> ${vinc ? `<span class="etiqueta">${esc(vinc)}</span>` : ''}
      </button>
    </div>`;
  }

  // ---------- Deslizar os cards ----------
  // Arrastar para a esquerda mostra "Excluir" (lado direito); para a direita, "Mover" (lado esquerdo).
  const ACAO = 88;
  const sw = { el: null, card: null, x0: 0, y0: 0, base: 0, dx: 0, trava: null, aberto: null };
  function posicionar(card, x, animar) {
    card.style.transition = animar ? 'transform .22s ease' : 'none';
    card.style.transform = x ? `translateX(${x}px)` : '';
    const caixa = card.closest('.nota-swipe');
    caixa.classList.toggle('mostra-mover', x > 0);
    caixa.classList.toggle('mostra-excluir', x < 0);
  }
  function fecharAberto(animar = true) {
    if (sw.aberto?.isConnected) posicionar(sw.aberto, 0, animar);
    sw.aberto = null;
  }
  document.addEventListener('touchstart', (e) => {
    if (st.aberta || estado.aba !== 'notas') return;
    const card = e.target.closest?.('.nota-swipe .nota-card');
    if (sw.aberto && sw.aberto !== card && !e.target.closest?.('.swipe-acao')) fecharAberto();
    if (!card) return;
    sw.card = card;
    sw.x0 = e.touches[0].clientX;
    sw.y0 = e.touches[0].clientY;
    sw.base = sw.aberto === card ? (card.closest('.nota-swipe').classList.contains('mostra-mover') ? ACAO : -ACAO) : 0;
    sw.dx = 0;
    sw.trava = null;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!sw.card) return;
    const dx = e.touches[0].clientX - sw.x0;
    const dy = e.touches[0].clientY - sw.y0;
    if (!sw.trava && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) sw.trava = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    if (sw.trava !== 'h') return;
    e.preventDefault();
    const largura = sw.card.offsetWidth;
    sw.dx = Math.max(-largura * 0.85, Math.min(largura * 0.85, sw.base + dx));
    posicionar(sw.card, sw.dx, false);
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (!sw.card) return;
    const card = sw.card;
    sw.card = null;
    if (sw.trava !== 'h') return;
    sw.ignorarClique = Date.now();
    const largura = card.offsetWidth;
    // Arrastou bastante: já faz a ação. Arrastou um pouco: deixa o botão à mostra.
    if (sw.dx < -largura * 0.55) { posicionar(card, -largura, true); sw.aberto = null; return setTimeout(() => excluirNota(card.dataset.abrirNotaUid), 180); }
    if (sw.dx > largura * 0.55) { posicionar(card, 0, true); sw.aberto = null; return moverNota(card.dataset.abrirNotaUid); }
    if (sw.dx < -ACAO * 0.5) { posicionar(card, -ACAO, true); sw.aberto = card; return; }
    if (sw.dx > ACAO * 0.5) { posicionar(card, ACAO, true); sw.aberto = card; return; }
    posicionar(card, 0, true);
    sw.aberto = null;
  });

  function excluirNota(uid) {
    sw.aberto = null;
    if (st.aberta === uid) st.aberta = null;
    excluirComDesfazer('nota', uid, 'Nota excluída.');
    render();
    ajustarFab();
  }
  function moverNota(uid) {
    fecharAberto();
    const n = Dados.obter('nota', uid);
    if (!n) return;
    abrirSheet(`
      <div class="sheet-topo"><button data-fechar>Cancelar</button><b>Mover para</b><span></span></div>
      <div class="lista-sheet lista-colecoes">
        ${colecoesOrdenadas().map((c) => `<button data-mover-para="${c.uid}" data-nota="${uid}" class="${c.uid === n.colecao_id ? 'atual' : ''}">${esc(c.emoji || '📁')} ${esc(c.nome)}${c.uid === n.colecao_id ? ' <small>atual</small>' : ''}</button>`).join('')}
      </div>`);
  }

  // ---------- Nota aberta (sempre em edição) ----------
  function abrir(uid) {
    st.aberta = uid;
    estado.aba = 'notas';
    renderNota();
    window.scrollTo(0, 0);
    ajustarFab();
  }
  function voltar() {
    salvarAgora();
    st.aberta = null;
    render();
    window.scrollTo(0, 0);
    ajustarFab();
  }
  function tarefasDaNota(uid) {
    return itensAgenda().filter((i) => i.reg.nota_id === uid);
  }

  // Divide o texto em blocos. Sempre termina com um bloco de texto (onde continuar escrevendo).
  function blocosDe(conteudoNota) {
    const blocos = [];
    let texto = null;
    const fechar = () => { if (texto !== null) { blocos.push({ tipo: 'texto', valor: texto.join('\n') }); texto = null; } };
    for (const linha of String(conteudoNota ?? '').replace(/\r\n/g, '\n').split('\n')) {
      const img = linha.match(RE_IMG);
      const chk = !img && linha.match(RE_CHECK);
      if (img) { fechar(); blocos.push({ tipo: 'img', nome: img[1], largura: img[2] ?? '' }); continue; }
      if (chk) { fechar(); blocos.push({ tipo: 'check', recuo: chk[1], feito: chk[2].trim() !== '', valor: chk[3] }); continue; }
      (texto ??= []).push(linha);
    }
    fechar();
    if (!blocos.length || blocos.at(-1).tipo !== 'texto') blocos.push({ tipo: 'texto', valor: '' });
    return blocos;
  }
  function htmlBloco(b, primeiro) {
    if (b.tipo === 'img') return `<div class="bloco-imagem" data-img-bloco="${b.nome}" data-largura="${b.largura}"><img data-img="${b.nome}" alt=""><button data-remover-img aria-label="Remover imagem">✕</button></div>`;
    if (b.tipo === 'check') {
      return `<div class="bloco-check ${b.feito ? 'feito' : ''}" data-recuo="${esc(b.recuo)}"><button class="caixa" data-alternar-check aria-label="Marcar item" aria-pressed="${b.feito}"></button><textarea class="check-texto" rows="1" placeholder="Item">${esc(b.valor)}</textarea></div>`;
    }
    return `<textarea class="bloco-texto" rows="1" placeholder="${primeiro ? 'Escreva aqui…' : ''}">${esc(b.valor)}</textarea>`;
  }
  function criar(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function renderNota() {
    const n = Dados.obter('nota', st.aberta);
    if (!n) { st.aberta = null; ajustarFab(); return render(); }
    const c = Dados.obter('colecao', n.colecao_id);
    const m = Dados.obter('materia', n.materia_id);
    const r = Dados.obter('rice', n.rice_id);
    const tarefas = tarefasDaNota(n.uid);
    const blocos = blocosDe(n.conteudo);
    conteudo.innerHTML = `
      <div class="topo-linha"><button class="acao" data-voltar-notas>‹ Notas</button><button class="acao" data-opcoes-nota aria-label="Opções da nota">•••</button></div>
      <div class="editor-nota">
        <input class="titulo-nota" data-campo-titulo value="${esc(n.titulo)}" maxlength="200" placeholder="Título">
        <div class="meta"><span>${esc(`${c?.emoji ?? ''} ${c?.nome ?? ''}`.trim())}</span>${m ? `<span>· 📚 ${esc(m.nome)}</span>` : ''}${r ? `<span>· 💼 ${esc(r.nome)}</span>` : ''}</div>
        <div data-blocos>${blocos.map((b, i) => htmlBloco(b, i === 0 && blocos.length === 1)).join('')}</div>
        ${tarefas.length ? `<div class="tarefas-nota"><h5>Tarefas desta nota</h5>${tarefas.map((i) => linhaItem(i, { mostrarData: true })).join('')}</div>` : ''}
        <div class="barra-formato" style="margin:16px -16px 0;position:sticky;bottom:calc(var(--baixo) + 62px)">
          <button data-fmt="check" title="Checklist">☑︎</button><button data-fmt="topico" title="Tópico">•</button><button data-fmt="travessao" title="Travessão">—</button><button data-fmt="titulo" title="Título">H</button><button data-fmt="imagem" title="Imagem">🖼️</button>
          <button class="mais-tarefa" data-tarefa-nota>+ Tarefa</button>
        </div>
      </div>`;
    conteudo.querySelectorAll('textarea').forEach(ajustarAltura);
    carregarImagens(conteudo, n.uid);
  }
  function ajustarAltura(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

  function serializar() {
    const linhas = [];
    for (const el of conteudo.querySelectorAll('[data-blocos] > *')) {
      if (el.matches('.bloco-texto')) linhas.push(el.value);
      else if (el.matches('.bloco-check')) linhas.push(`${el.dataset.recuo ?? ''}- [${el.classList.contains('feito') ? 'x' : ' '}] ${el.querySelector('textarea').value.replace(/\n/g, ' ')}`);
      else linhas.push(`![img](${el.dataset.imgBloco}${el.dataset.largura ? ` ${el.dataset.largura}` : ''})`);
    }
    return linhas.join('\n').replace(/\n+$/, '');
  }
  function salvarAgora() {
    clearTimeout(st.timer);
    // Só salva com o editor na tela (o texto é lido dele).
    if (!st.sujo || !st.aberta || !conteudo.querySelector('[data-blocos]')) return;
    st.sujo = false;
    const titulo = conteudo.querySelector('[data-campo-titulo]')?.value.trim();
    Dados.salvar('nota', st.aberta, { titulo: titulo || 'Sem título', conteudo: serializar() });
  }
  function agendarSalvar() {
    st.sujo = true;
    clearTimeout(st.timer);
    st.timer = setTimeout(salvarAgora, 800);
  }

  function focar(t, pos) {
    t.focus();
    const p = Math.max(0, Math.min(pos ?? t.value.length, t.value.length));
    t.setSelectionRange(p, p);
    ultimoFoco = t;
  }
  // Junta caixas de texto vizinhas (depois de tirar um item ou uma imagem do meio), mantendo o cursor.
  function fundirTextos() {
    const ativo = document.activeElement;
    let pos = ativo?.selectionStart ?? null;
    let destino = null;
    for (const el of [...conteudo.querySelectorAll('[data-blocos] > .bloco-texto')]) {
      const ant = el.previousElementSibling;
      if (!ant?.matches('.bloco-texto') || !el.isConnected) continue;
      const tam = ant.value.length + 1;
      ant.value = `${ant.value}\n${el.value}`;
      if (ativo === el) { destino = ant; pos += tam; }
      el.remove();
      ajustarAltura(ant);
    }
    if (destino) focar(destino, pos);
  }
  // Uma caixa de texto que ganhou linhas "- [ ] ..." vira blocos (texto + itens), com o cursor no mesmo lugar.
  function reestruturar(t) {
    if (!t.matches('.bloco-texto') || !t.value.split('\n').some((l) => RE_CHECK.test(l))) return false;
    const cursor = t.selectionStart;
    const linhas = t.value.split('\n');
    let inicio = 0;
    let linhaCursor = linhas.length - 1;
    let colCursor = 0;
    for (let i = 0; i < linhas.length; i++) {
      if (cursor <= inicio + linhas[i].length) { linhaCursor = i; colCursor = cursor - inicio; break; }
      inicio += linhas[i].length + 1;
    }
    const novos = [];
    let alvo = null;
    let posAlvo = 0;
    let texto = null;
    const fechar = () => { if (texto) { novos.push(criar(htmlBloco({ tipo: 'texto', valor: texto.linhas.join('\n') }))); texto = null; } };
    linhas.forEach((linha, i) => {
      const chk = linha.match(RE_CHECK);
      if (chk) {
        fechar();
        const el = criar(htmlBloco({ tipo: 'check', recuo: chk[1], feito: chk[2].trim() !== '', valor: chk[3] }));
        novos.push(el);
        if (i === linhaCursor) { alvo = el.querySelector('textarea'); posAlvo = Math.max(0, colCursor - (linha.length - chk[3].length)); }
        return;
      }
      if (!texto) texto = { linhas: [] };
      if (i === linhaCursor) { texto.cursorLinha = texto.linhas.length; texto.col = colCursor; }
      texto.linhas.push(linha);
      if (i === linhas.length - 1 || RE_CHECK.test(linhas[i + 1])) {
        const el = criar(htmlBloco({ tipo: 'texto', valor: texto.linhas.join('\n') }));
        if (texto.cursorLinha !== undefined) { alvo = el; posAlvo = texto.linhas.slice(0, texto.cursorLinha).reduce((s, l) => s + l.length + 1, 0) + texto.col; }
        novos.push(el);
        texto = null;
      }
    });
    fechar();
    t.replaceWith(...novos);
    garantirTextoNoFim();
    novos.forEach((el) => ajustarAltura(el.matches('textarea') ? el : el.querySelector('textarea')));
    if (alvo) focar(alvo, posAlvo);
    return true;
  }
  function garantirTextoNoFim() {
    const caixa = conteudo.querySelector('[data-blocos]');
    if (caixa && !caixa.lastElementChild?.matches('.bloco-texto')) caixa.append(criar(htmlBloco({ tipo: 'texto', valor: '' })));
  }
  // Item de checklist vira linha de texto comum (com um prefixo opcional).
  function checkParaTexto(bloco, prefixo = '', manterFoco = true) {
    const valor = prefixo + bloco.querySelector('textarea').value;
    const ant = bloco.previousElementSibling;
    const prox = bloco.nextElementSibling;
    let alvo;
    let pos;
    if (ant?.matches('.bloco-texto')) {
      pos = ant.value.length + 1 + prefixo.length;
      ant.value = `${ant.value}\n${valor}`;
      alvo = ant;
      bloco.remove();
    } else {
      alvo = criar(htmlBloco({ tipo: 'texto', valor }));
      bloco.replaceWith(alvo);
      pos = prefixo.length;
    }
    if (prox?.matches('.bloco-texto') && alvo.nextElementSibling === prox) {
      alvo.value = `${alvo.value}\n${prox.value}`;
      prox.remove();
    }
    ajustarAltura(alvo);
    if (manterFoco) focar(alvo, pos);
    agendarSalvar();
  }

  let ultimoFoco = null;
  function aplicarFormato(tipo) {
    if (tipo === 'imagem') return $('#arquivoImagem').click();
    const t = ultimoFoco && conteudo.contains(ultimoFoco) ? ultimoFoco : [...conteudo.querySelectorAll('.bloco-texto')].pop();
    if (!t) return;
    const prefixo = { check: '- [ ] ', topico: '- ', travessao: '— ', titulo: '## ' }[tipo];
    if (t.matches('.check-texto')) {
      // Num item da checklist: o botão de checklist tira o item; os outros trocam pelo formato escolhido.
      return checkParaTexto(t.closest('.bloco-check'), tipo === 'check' ? '' : prefixo);
    }
    const v = t.value;
    const ini = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
    const fimLinha = v.indexOf('\n', ini) === -1 ? v.length : v.indexOf('\n', ini);
    const linhaAtual = v.slice(ini, fimLinha);
    const sem = linhaAtual.replace(/^(\s*[-*•—]\s+(\[[ xX]?\]\s*)?|#{1,3}\s+)/, '');
    const nova = linhaAtual.startsWith(prefixo) ? sem : prefixo + sem;
    t.value = v.slice(0, ini) + nova + v.slice(fimLinha);
    focar(t, ini + nova.length);
    ajustarAltura(t);
    reestruturar(t);
    agendarSalvar();
  }

  // Enter num tópico/travessão continua a lista; Enter num item vazio sai dela.
  // Na checklist: Enter cria o próximo item; Enter num item vazio (ou Apagar no começo) volta a ser texto.
  function teclas(e) {
    const t = e.target;
    if (e.isComposing) return;
    if (t.matches?.('.check-texto')) {
      const bloco = t.closest('.bloco-check');
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!t.value.trim()) return checkParaTexto(bloco);
        const depois = t.value.slice(t.selectionEnd);
        t.value = t.value.slice(0, t.selectionStart);
        ajustarAltura(t);
        const novo = criar(htmlBloco({ tipo: 'check', recuo: bloco.dataset.recuo ?? '', feito: false, valor: depois }));
        bloco.after(novo);
        ajustarAltura(novo.querySelector('textarea'));
        focar(novo.querySelector('textarea'), 0);
        return agendarSalvar();
      }
      if (e.key === 'Backspace' && t.selectionStart === 0 && t.selectionEnd === 0) {
        e.preventDefault();
        return checkParaTexto(bloco);
      }
      return;
    }
    if (!t.matches?.('.bloco-texto') || e.key !== 'Enter') return;
    const v = t.value;
    const ini = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
    const linha = v.slice(ini, t.selectionStart);
    const m = linha.match(/^(\s*)([-*•—])\s+/);
    if (!m) return;
    e.preventDefault();
    if (linha.trim() === m[0].trim()) {
      t.value = v.slice(0, ini) + v.slice(t.selectionStart);
      t.setSelectionRange(ini, ini);
    } else {
      const prox = `\n${m[1]}${m[2]} `;
      const pos = t.selectionStart + prox.length;
      t.value = v.slice(0, t.selectionStart) + prox + v.slice(t.selectionEnd);
      t.setSelectionRange(pos, pos);
    }
    ajustarAltura(t);
    agendarSalvar();
  }

  async function inserirImagens(arquivos) {
    const nota = st.aberta;
    if (!nota || !arquivos.length) return;
    toast(`Enviando ${arquivos.length > 1 ? `${arquivos.length} imagens` : 'imagem'}…`);
    for (const arq of arquivos) {
      try {
        const { nome, largura } = await Dados.enviarImagem(nota, arq);
        if (st.aberta !== nota) {
          // Saiu da nota enquanto enviava: acrescenta no fim dela.
          const n = Dados.obter('nota', nota);
          Dados.salvar('nota', nota, { conteudo: `${n.conteudo ? `${n.conteudo}\n` : ''}![img](${nome} ${largura})` });
          continue;
        }
        const fig = criar(htmlBloco({ tipo: 'img', nome, largura: String(largura) }));
        const foco = ultimoFoco && conteudo.contains(ultimoFoco) ? ultimoFoco : [...conteudo.querySelectorAll('.bloco-texto')].pop();
        let novo;
        if (foco.matches('.check-texto')) {
          foco.closest('.bloco-check').after(fig);
          novo = criar(htmlBloco({ tipo: 'texto', valor: '' }));
          fig.after(novo);
        } else {
          const corte = foco.selectionEnd ?? foco.value.length;
          const depois = foco.value.slice(corte).replace(/^\n/, '');
          foco.value = foco.value.slice(0, corte).replace(/\n$/, '');
          novo = criar(htmlBloco({ tipo: 'texto', valor: depois }));
          foco.after(fig, novo);
          ajustarAltura(foco);
        }
        ajustarAltura(novo);
        ultimoFoco = novo;
        carregarImagens(fig, nota);
        agendarSalvar();
        salvarAgora();
      } catch (erro) {
        toast(`Imagem não enviada: ${erro.message}`, { erro: true });
      }
    }
  }

  function opcoesNota() {
    const n = Dados.obter('nota', st.aberta);
    abrirSheet(`
      <div class="sheet-topo"><button data-fechar>Fechar</button><b>Nota</b><span></span></div>
      <div class="rotulo">Coleção</div>
      <select class="seletor" data-mover-colecao>${colecoesOrdenadas().map((c) => `<option value="${c.uid}" ${c.uid === n.colecao_id ? 'selected' : ''}>${esc(`${c.emoji ?? ''} ${c.nome}`.trim())}</option>`).join('')}</select>
      <div class="rotulo">Ligada a</div>
      <select class="seletor" data-ligar-nota>
        <option value="">Nada</option>
        <optgroup label="Matérias">${opcoesMaterias(n.materia_id)}</optgroup>
        <optgroup label="RICEs">${Dados.lista('rice').map((r) => `<option value="rice:${r.uid}" ${r.uid === n.rice_id ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</optgroup>
      </select>
      <div class="lista-sheet">
        <button data-fixar-nota>${Number(n.fixada) ? '📌 Desafixar' : '📌 Fixar no topo'}</button>
        <button class="perigo" data-excluir-nota>🗑️ Excluir nota</button>
      </div>`);
  }

  function nova() {
    const colecoes = colecoesOrdenadas();
    if (!colecoes.length) return formColecao();
    const col = st.colecao !== 'todas' ? st.colecao : colecoes[0].uid;
    const uid = Dados.salvar('nota', null, { colecao_id: col, titulo: 'Nova nota', conteudo: '', materia_id: null, rice_id: null, fixada: 0 });
    abrir(uid);
    const t = conteudo.querySelector('[data-campo-titulo]');
    t.select();
    t.focus();
  }

  // Criar (uid = null) ou editar uma coleção.
  function formColecao(uid = null) {
    const c = uid ? Dados.obter('colecao', uid) : null;
    const emoji = c?.emoji || '📁';
    const qtd = c ? Dados.filhos('nota', 'colecao_id', uid).length : 0;
    abrirSheet(`
      <form id="formColecao" data-uid="${uid ?? ''}">
        <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${c ? 'Editar coleção' : 'Nova coleção'}</b><button type="submit" style="font-weight:700">${c ? 'Salvar' : 'Criar'}</button></div>
        <div class="linha-campos" style="grid-template-columns:1fr"><input name="nome" placeholder="Nome (ex.: Faculdade)" maxlength="60" required value="${esc(c?.nome ?? '')}"></div>
        <div class="rotulo">Ícone</div>
        <div class="emoji-grade" role="radiogroup" aria-label="Ícone da coleção">${EMOJIS_COLECAO.map((em) => `<label><input type="radio" name="emoji" value="${em}" ${em === emoji ? 'checked' : ''}><span>${em}</span></label>`).join('')}</div>
        <button class="botao" type="submit">${c ? 'Salvar' : 'Criar coleção'}</button>
        ${c ? `<button class="botao perigo" type="button" data-excluir-colecao="${uid}">Excluir coleção${qtd ? ` e ${qtd} nota(s)` : ''}</button>` : ''}
      </form>`);
    if (!c) setTimeout(() => $('#formColecao').nome.focus(), 300);
  }
  function salvarColecao(form) {
    const nome = form.nome.value.trim();
    if (!nome) return;
    const uid = form.dataset.uid || null;
    const repetida = Dados.lista('colecao').some((c) => c.uid !== uid && nomeChave(c.nome) === nomeChave(nome));
    if (repetida) return toast('Já existe uma coleção com esse nome.', { erro: true });
    const salvo = Dados.salvar('colecao', uid, { nome, emoji: form.emoji.value || '📁' });
    st.colecao = uid ?? salvo;
    fecharSheet();
    render();
    if (uid) toast('Coleção salva.');
  }

  // ---------- Voltar arrastando da esquerda para a direita (nota aberta) ----------
  const volta = { ativo: false, x0: 0, y0: 0, t0: 0, dx: 0, trava: null };
  function temSelecao() {
    const a = document.activeElement;
    return a?.matches?.('textarea, input') && a.selectionStart !== a.selectionEnd;
  }
  document.addEventListener('touchstart', (e) => {
    if (!st.aberta || estado.aba !== 'notas' || sheetAberta() || e.touches.length > 1) return;
    if (e.target.closest?.('.bloco-imagem, .barra-formato') || temSelecao()) return;
    volta.ativo = true;
    volta.x0 = e.touches[0].clientX;
    volta.y0 = e.touches[0].clientY;
    volta.t0 = Date.now();
    volta.dx = 0;
    volta.trava = null;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!volta.ativo) return;
    const dx = e.touches[0].clientX - volta.x0;
    const dy = e.touches[0].clientY - volta.y0;
    if (!volta.trava && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      // Só vale um arrasto rápido, para a direita e bem horizontal (não atrapalha rolar nem selecionar texto).
      volta.trava = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - volta.t0 < 400 && !temSelecao() ? 'h' : 'nao';
    }
    if (volta.trava !== 'h') return;
    e.preventDefault();
    volta.dx = Math.max(0, dx);
    conteudo.style.transition = 'none';
    conteudo.style.transform = `translateX(${volta.dx}px)`;
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (!volta.ativo) return;
    volta.ativo = false;
    if (volta.trava !== 'h') return;
    const sair = volta.dx > Math.min(110, window.innerWidth * 0.3);
    conteudo.style.transition = 'transform .2s ease';
    conteudo.style.transform = sair ? `translateX(${window.innerWidth}px)` : '';
    setTimeout(() => {
      conteudo.style.transition = '';
      conteudo.style.transform = '';
      if (sair) { document.activeElement?.blur?.(); voltar(); }
    }, 200);
  });

  // ---------- Eventos ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-campo-titulo]');
    if (!t) return;
    const d = t.dataset;
    if (d.abrirNotaUid) {
      if (sw.ignorarClique && Date.now() - sw.ignorarClique < 400) return;
      if (sw.aberto) return fecharAberto();
      return abrir(d.abrirNotaUid);
    }
    if (d.excluirNotaUid) return excluirNota(d.excluirNotaUid);
    if (d.moverNota) return moverNota(d.moverNota);
    if (d.moverPara) {
      const n = Dados.obter('nota', d.nota);
      const antes = n?.colecao_id;
      fecharSheet();
      if (!n || antes === d.moverPara) return;
      Dados.salvar('nota', n.uid, { colecao_id: d.moverPara });
      const c = Dados.obter('colecao', d.moverPara);
      toast(`Movida para ${c?.emoji ?? ''} ${c?.nome ?? ''}.`, { acao: { rotulo: 'Desfazer', fn: () => Dados.salvar('nota', n.uid, { colecao_id: antes }) } });
      return render();
    }
    if (d.colecao) {
      st.colecao = d.colecao === st.colecao ? 'todas' : d.colecao;
      render();
      conteudo.querySelector('.chips')?.scrollTo({ left: 0 });
      return;
    }
    if (d.editarColecao) return formColecao(d.editarColecao);
    if (d.excluirColecao) {
      const qtd = Dados.filhos('nota', 'colecao_id', d.excluirColecao).length;
      if (qtd && !confirm(`Excluir a coleção e as ${qtd} nota(s) dela?`)) return;
      fecharSheet();
      st.colecao = 'todas';
      excluirComDesfazer('colecao', d.excluirColecao, 'Coleção excluída.');
      return render();
    }
    if ('novaColecao' in d) return formColecao();
    if ('voltarNotas' in d) return voltar();
    if ('opcoesNota' in d) { salvarAgora(); return opcoesNota(); }
    if ('alternarCheck' in d) {
      e.preventDefault();
      const bloco = t.closest('.bloco-check');
      bloco.classList.toggle('feito');
      t.setAttribute('aria-pressed', bloco.classList.contains('feito'));
      agendarSalvar();
      return salvarAgora();
    }
    if (d.fmt) { e.preventDefault(); return aplicarFormato(d.fmt); }
    if ('removerImg' in d) {
      t.closest('.bloco-imagem').remove();
      fundirTextos();
      garantirTextoNoFim();
      agendarSalvar();
      return salvarAgora();
    }
    if ('tarefaNota' in d) {
      salvarAgora();
      const sel = ultimoFoco && conteudo.contains(ultimoFoco) ? ultimoFoco.value.slice(ultimoFoco.selectionStart, ultimoFoco.selectionEnd).trim() : '';
      const n = Dados.obter('nota', st.aberta);
      const titulo = sel.replace(/^[-—•]\s+(\[[ xX]?\]\s*)?/, '');
      // Nota de uma matéria/RICE: a tarefa vai para lá (e fica ligada à nota); senão é tarefa da nota.
      if (n.materia_id || n.rice_id) {
        abrirFormTarefa({ vinculo: n.materia_id ? 'materia' : 'rice', titulo });
        const f = $('#formTarefa');
        if (n.materia_id) f.materia.value = n.materia_id; else f.rice.value = n.rice_id;
        f.dataset.notaExtra = n.uid;
      } else abrirFormTarefa({ vinculo: 'nota', notaUid: n.uid, titulo });
      return;
    }
    if ('fixarNota' in d) {
      const n = Dados.obter('nota', st.aberta);
      Dados.salvar('nota', n.uid, { fixada: Number(n.fixada) ? 0 : 1 });
      return fecharSheet();
    }
    if ('excluirNota' in d) {
      const uid = st.aberta;
      st.aberta = null;
      fecharSheet();
      return excluirNota(uid);
    }
  });
  // Toque na caixinha não tira o foco (nem fecha o teclado) do texto.
  document.addEventListener('mousedown', (e) => { if (e.target.closest?.('[data-alternar-check], .barra-formato button')) e.preventDefault(); });
  document.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if ('moverColecao' in d) Dados.salvar('nota', st.aberta, { colecao_id: e.target.value });
    if ('ligarNota' in d) {
      const v = e.target.value;
      Dados.salvar('nota', st.aberta, v.startsWith('rice:') ? { rice_id: v.slice(5), materia_id: null } : { materia_id: v || null, rice_id: null });
    }
  });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('.check-texto')) {
      // Colou várias linhas num item: cada linha vira um item.
      if (t.value.includes('\n')) {
        const [primeira, ...resto] = t.value.split('\n');
        t.value = primeira;
        let ultimo = t.closest('.bloco-check');
        for (const linha of resto) {
          const novo = criar(htmlBloco({ tipo: 'check', recuo: ultimo.dataset.recuo ?? '', feito: false, valor: linha }));
          ultimo.after(novo);
          ajustarAltura(novo.querySelector('textarea'));
          ultimo = novo;
        }
        focar(ultimo.querySelector('textarea'));
      }
      ajustarAltura(t);
      return agendarSalvar();
    }
    if (t.matches('.bloco-texto')) {
      ajustarAltura(t);
      if (t.value.includes('[')) reestruturar(t);
      return agendarSalvar();
    }
    if (t.matches('[data-campo-titulo]')) return agendarSalvar();
    if (t.matches('[data-busca-notas]')) {
      st.busca = t.value;
      clearTimeout(st.timerBusca);
      st.timerBusca = setTimeout(() => {
        const pos = t.selectionStart;
        render();
        const b = conteudo.querySelector('[data-busca-notas]');
        b.focus();
        b.setSelectionRange(pos, pos);
      }, 200);
    }
  });
  document.addEventListener('focusin', (e) => { if (e.target.matches?.('.bloco-texto, .check-texto')) ultimoFoco = e.target; });
  document.addEventListener('keydown', teclas);
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'formColecao') return;
    e.preventDefault();
    salvarColecao(e.target);
  });
  $('#arquivoImagem').addEventListener('change', (e) => {
    const arqs = [...e.target.files];
    e.target.value = '';
    inserirImagens(arqs);
  });
  window.addEventListener('pagehide', salvarAgora);
  document.addEventListener('visibilitychange', () => { if (document.hidden) salvarAgora(); });

  return {
    render, abrir, nova, salvar: salvarAgora,
    aberta: () => Boolean(st.aberta),
    // Nota aberta = em edição: a tela não é redesenhada pela sincronização enquanto isso.
    editando: () => estado.aba === 'notas' && Boolean(st.aberta),
  };
})();
