// Notas no celular: lista por coleção, leitura (checklist clicável, imagens) e edição em blocos
// (texto + imagens), no mesmo formato de texto usado pelo computador.
const Notas = (() => {
  const RE_IMG = /^!\[img\]\(([0-9a-f-]{36}\.(?:png|jpg|gif|webp))(?: (\d{1,4}))?\)$/;
  // Mesmos ícones do app do computador.
  const EMOJIS_COLECAO = ['📁', '🏠', '🎓', '💼', '💡', '🛒', '📚', '✈️', '💪', '🍳', '💰', '🎯', '🧠', '🎮', '🎵', '❤️'];
  const st = { colecao: 'todas', busca: '', aberta: null, editando: false, timer: null, sujo: false };

  // ---------- Markdown simples (mesmas regras do computador) ----------
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  function renderizar(nota) {
    const linhas = String(nota.conteudo ?? '').replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let lista = null;
    let parag = [];
    let codigo = null;
    const fecharParag = () => { if (parag.length) { html += `<p>${parag.map(inline).join('<br>')}</p>`; parag = []; } };
    const fecharLista = () => { if (lista) { html += `<${lista.tag}>${lista.itens.join('')}</${lista.tag}>`; lista = null; } };
    linhas.forEach((linha, i) => {
      if (codigo !== null) {
        if (/^```/.test(linha)) { html += `<pre><code>${esc(codigo.join('\n'))}</code></pre>`; codigo = null; } else codigo.push(linha);
        return;
      }
      if (/^```/.test(linha)) { fecharParag(); fecharLista(); codigo = []; return; }
      const img = linha.match(RE_IMG);
      if (img) {
        fecharParag(); fecharLista();
        html += `<figure><img data-img="${img[1]}" alt="Imagem da nota" style="${img[2] ? `width:${Math.min(Number(img[2]), 2000)}px` : ''}"></figure>`;
        return;
      }
      const tit = linha.match(/^(#{1,3})\s+(.*)$/);
      if (tit) { fecharParag(); fecharLista(); html += `<h${tit[1].length + 1}>${inline(tit[2])}</h${tit[1].length + 1}>`; return; }
      const chk = linha.match(/^\s*[-*•—]\s+\[([ xX])\]\s+(.*)$/);
      const num = linha.match(/^\s*\d+[.)]\s+(.*)$/);
      const pto = linha.match(/^\s*([-*•—])\s+(.*)$/);
      if (chk || num || pto) {
        fecharParag();
        const tag = num && !chk ? 'ol' : 'ul';
        if (!lista || lista.tag !== tag) { fecharLista(); lista = { tag, itens: [] }; }
        if (chk) {
          const ok = chk[1].trim() !== '';
          lista.itens.push(`<li class="check ${ok ? 'ok' : ''}" data-check="${i}"><i></i><span>${inline(chk[2])}</span></li>`);
        } else if (num) lista.itens.push(`<li>${inline(num[1])}</li>`);
        else lista.itens.push(`<li class="${pto[1] === '—' ? 'travessao' : ''}">${inline(pto[2])}</li>`);
        return;
      }
      if (!linha.trim()) { fecharParag(); fecharLista(); return; }
      fecharLista();
      parag.push(linha);
    });
    if (codigo !== null) html += `<pre><code>${esc(codigo.join('\n'))}</code></pre>`;
    fecharParag(); fecharLista();
    return html || '<p style="color:var(--texto-3)">Nota vazia. Toque em Editar para escrever.</p>';
  }
  async function carregarImagens(raiz, notaUid) {
    for (const img of raiz.querySelectorAll('img[data-img]')) {
      try { img.src = await Dados.urlImagem(notaUid, img.dataset.img); } catch { img.alt = 'Imagem indisponível (sem internet?)'; }
    }
  }
  function resumo(conteudo) {
    return String(conteudo ?? '').split('\n').filter((l) => l.trim() && !RE_IMG.test(l)).slice(0, 2)
      .map((l) => l.replace(/^\s*[-*•—]\s+(\[[ xX]\]\s+)?|^#+\s+|\*\*/g, '')).join(' · ');
  }

  // ---------- Lista ----------
  function render() {
    if (st.aberta) return renderNota();
    const colecoes = Dados.lista('colecao').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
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
        ${selecionada ? chipColecao(selecionada) : ''}
        <button class="chip ${selecionada ? '' : 'ativo'}" data-colecao="todas">Todas</button>
        ${colecoes.filter((c) => c !== selecionada).map(chipColecao).join('')}
      </div>
      ${notas.length ? notas.map(cartao).join('') : `<div class="vazio"><b>🗒️</b>${colecoes.length ? 'Nenhuma nota aqui.' : 'Crie uma coleção para começar.'}</div>`}`;
  }
  function cartao(n) {
    const c = Dados.obter('colecao', n.colecao_id);
    const m = Dados.obter('materia', n.materia_id);
    const r = Dados.obter('rice', n.rice_id);
    const vinc = m ? `📚 ${m.nome}` : r ? `💼 ${r.nome}` : '';
    const d = String(n.atualizada_em ?? '').slice(0, 10);
    return `<button class="nota-card" data-abrir-nota-uid="${n.uid}">
      <h4><span>${Number(n.fixada) ? '📌 ' : ''}${esc(n.titulo)}</span><small style="color:var(--texto-3);font-weight:500;font-size:12px">${d ? esc(dataCurta(d)) : ''}</small></h4>
      <p>${esc(resumo(n.conteudo)) || '<b>vazia</b>'}</p>
      <span class="etiqueta">${esc(`${c?.emoji ?? ''} ${c?.nome ?? ''}`.trim())}</span> ${vinc ? `<span class="etiqueta">${esc(vinc)}</span>` : ''}
    </button>`;
  }

  // ---------- Nota aberta ----------
  function abrir(uid) {
    st.aberta = uid;
    st.editando = false;
    estado.aba = 'notas';
    renderNota();
    window.scrollTo(0, 0);
  }
  function tarefasDaNota(uid) {
    return itensAgenda().filter((i) => i.reg.nota_id === uid);
  }
  function renderNota() {
    const n = Dados.obter('nota', st.aberta);
    if (!n) { st.aberta = null; return render(); }
    const c = Dados.obter('colecao', n.colecao_id);
    const m = Dados.obter('materia', n.materia_id);
    const r = Dados.obter('rice', n.rice_id);
    const tarefas = tarefasDaNota(n.uid);
    const cab = `
      <div class="topo-linha"><button class="acao" data-voltar-notas>‹ Notas</button>
        <span><button class="acao" data-opcoes-nota style="margin-right:14px">•••</button><button class="acao" data-editar-nota style="font-weight:700">${st.editando ? 'OK' : 'Editar'}</button></span></div>`;
    const meta = `<div class="meta"><span>${esc(`${c?.emoji ?? ''} ${c?.nome ?? ''}`.trim())}</span>${m ? `<span>· 📚 ${esc(m.nome)}</span>` : ''}${r ? `<span>· 💼 ${esc(r.nome)}</span>` : ''}</div>`;
    const blocoTarefas = tarefas.length ? `<div class="tarefas-nota"><h5>Tarefas desta nota</h5>${tarefas.map((i) => linhaItem(i, { mostrarData: true })).join('')}</div>` : '';

    if (!st.editando) {
      conteudo.innerHTML = `${cab}<div class="editor-nota"><h1 class="titulo" style="font-size:26px;word-break:break-word">${esc(n.titulo)}</h1>${meta}
        <div class="leitura">${renderizar(n)}</div>${blocoTarefas}
        <button class="adicionar" data-tarefa-nota style="margin-top:10px;padding-left:0">Tarefa nesta nota</button></div>`;
      carregarImagens(conteudo, n.uid);
      return;
    }
    // Edição em blocos: cada imagem é um bloco; o texto entre elas é uma caixa de texto.
    const blocos = [];
    let texto = [];
    for (const l of String(n.conteudo ?? '').split('\n')) {
      const img = l.match(RE_IMG);
      if (img) { blocos.push({ texto: texto.join('\n') }); texto = []; blocos.push({ img: img[1], largura: img[2] }); } else texto.push(l);
    }
    blocos.push({ texto: texto.join('\n') });
    conteudo.innerHTML = `${cab}<div class="editor-nota">
      <input class="titulo-nota" data-campo-titulo value="${esc(n.titulo)}" maxlength="200" placeholder="Título">${meta}
      <div data-blocos>${blocos.map((b) => (b.img
        ? `<div class="bloco-imagem" data-img-bloco="${b.img}" data-largura="${b.largura ?? ''}"><img data-img="${b.img}" alt=""><button data-remover-img aria-label="Remover imagem">✕</button></div>`
        : `<textarea class="bloco-texto" rows="1" placeholder="Escreva aqui…">${esc(b.texto)}</textarea>`)).join('')}</div>
      <div class="barra-formato" style="margin:16px -16px 0;position:sticky;bottom:calc(var(--baixo) + 62px)">
        <button data-fmt="check" title="Checklist">☑︎</button><button data-fmt="topico" title="Tópico">•</button><button data-fmt="travessao" title="Travessão">—</button><button data-fmt="titulo" title="Título">H</button><button data-fmt="imagem" title="Imagem">🖼️</button>
        <button class="mais-tarefa" data-tarefa-nota>+ Tarefa</button>
      </div></div>`;
    conteudo.querySelectorAll('.bloco-texto').forEach(ajustarAltura);
    carregarImagens(conteudo, n.uid);
  }
  function ajustarAltura(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

  function serializar() {
    const partes = [];
    for (const el of conteudo.querySelectorAll('[data-blocos] > *')) {
      if (el.matches('.bloco-texto')) partes.push(el.value);
      else partes.push(`![img](${el.dataset.imgBloco}${el.dataset.largura ? ` ${el.dataset.largura}` : ''})`);
    }
    // Junta os textos vazios ao redor das imagens sem criar linhas em branco extras.
    return partes.filter((p, i) => p !== '' || i === 0 || i === partes.length - 1).join('\n').replace(/^\n+|\n+$/g, '');
  }
  function salvarAgora() {
    clearTimeout(st.timer);
    if (!st.sujo || !st.aberta) return;
    st.sujo = false;
    const titulo = conteudo.querySelector('[data-campo-titulo]')?.value.trim();
    Dados.salvar('nota', st.aberta, { titulo: titulo || 'Sem título', conteudo: serializar() });
  }
  function agendarSalvar() {
    st.sujo = true;
    clearTimeout(st.timer);
    st.timer = setTimeout(salvarAgora, 800);
  }

  let ultimoFoco = null;
  function aplicarFormato(tipo) {
    if (tipo === 'imagem') return $('#arquivoImagem').click();
    const t = ultimoFoco && conteudo.contains(ultimoFoco) ? ultimoFoco : conteudo.querySelector('.bloco-texto:last-of-type');
    if (!t) return;
    const prefixo = { check: '- [ ] ', topico: '- ', travessao: '— ', titulo: '## ' }[tipo];
    const v = t.value;
    const ini = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
    const linhaAtual = v.slice(ini, v.indexOf('\n', ini) === -1 ? v.length : v.indexOf('\n', ini));
    const sem = linhaAtual.replace(/^(\s*[-*•—]\s+(\[[ xX]\]\s+)?|#{1,3}\s+)/, '');
    const nova = linhaAtual.startsWith(prefixo) ? sem : prefixo + sem;
    t.value = v.slice(0, ini) + nova + v.slice(ini + linhaAtual.length);
    const pos = ini + nova.length;
    t.focus();
    t.setSelectionRange(pos, pos);
    ajustarAltura(t);
    agendarSalvar();
  }
  // Enter numa lista continua a lista (checklist, tópico, travessão); Enter num item vazio sai da lista.
  function continuarLista(e) {
    const t = e.target;
    if (!t.matches?.('.bloco-texto') || e.key !== 'Enter' || e.isComposing) return;
    const v = t.value;
    const ini = v.lastIndexOf('\n', t.selectionStart - 1) + 1;
    const linha = v.slice(ini, t.selectionStart);
    const m = linha.match(/^(\s*)([-*•—])\s+(\[[ xX]\]\s+)?/);
    if (!m) return;
    e.preventDefault();
    if (linha.trim() === m[0].trim()) {
      t.value = v.slice(0, ini) + v.slice(t.selectionStart);
      t.setSelectionRange(ini, ini);
    } else {
      const prox = `\n${m[1]}${m[2]} ${m[3] ? '[ ] ' : ''}`;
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
        if (st.aberta !== nota || !st.editando) {
          // Saiu da edição enquanto enviava: acrescenta no fim da nota.
          const n = Dados.obter('nota', nota);
          Dados.salvar('nota', nota, { conteudo: `${n.conteudo ? `${n.conteudo}\n` : ''}![img](${nome} ${largura})` });
          continue;
        }
        const alvo = ultimoFoco && conteudo.contains(ultimoFoco) ? ultimoFoco : [...conteudo.querySelectorAll('.bloco-texto')].pop();
        const corte = alvo.selectionEnd ?? alvo.value.length;
        const antes = alvo.value.slice(0, corte).replace(/\n$/, '');
        const depois = alvo.value.slice(corte).replace(/^\n/, '');
        alvo.value = antes;
        const fig = document.createElement('div');
        fig.className = 'bloco-imagem';
        fig.dataset.imgBloco = nome;
        fig.dataset.largura = String(largura);
        fig.innerHTML = `<img data-img="${nome}" alt=""><button data-remover-img aria-label="Remover imagem">✕</button>`;
        const novo = document.createElement('textarea');
        novo.className = 'bloco-texto';
        novo.rows = 1;
        novo.placeholder = 'Escreva aqui…';
        novo.value = depois;
        alvo.after(fig, novo);
        [alvo, novo].forEach(ajustarAltura);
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
      <select class="seletor" data-mover-colecao>${Dados.lista('colecao').map((c) => `<option value="${c.uid}" ${c.uid === n.colecao_id ? 'selected' : ''}>${esc(`${c.emoji ?? ''} ${c.nome}`.trim())}</option>`).join('')}</select>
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
    const colecoes = Dados.lista('colecao');
    if (!colecoes.length) return novaColecao();
    const col = st.colecao !== 'todas' ? st.colecao : colecoes.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))[0].uid;
    const uid = Dados.salvar('nota', null, { colecao_id: col, titulo: 'Nova nota', conteudo: '', materia_id: null, rice_id: null, fixada: 0 });
    st.aberta = uid;
    st.editando = true;
    renderNota();
    const t = conteudo.querySelector('[data-campo-titulo]');
    t.select();
    t.focus();
  }
  function novaColecao() {
    abrirSheet(`
      <form id="formColecao">
        <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>Nova coleção</b><button type="submit" style="font-weight:700">Criar</button></div>
        <div class="linha-campos" style="grid-template-columns:1fr"><input name="nome" placeholder="Nome (ex.: Faculdade)" maxlength="60" required></div>
        <div class="rotulo">Ícone</div>
        <div class="emoji-grade" role="radiogroup" aria-label="Ícone da coleção">${EMOJIS_COLECAO.map((em, i) => `<label><input type="radio" name="emoji" value="${em}" ${i === 0 ? 'checked' : ''}><span>${em}</span></label>`).join('')}</div>
        <button class="botao" type="submit">Criar coleção</button>
      </form>`);
    setTimeout(() => $('#formColecao').nome.focus(), 300);
  }

  // ---------- Eventos ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-check], [data-campo-titulo]');
    if (!t) return;
    const d = t.dataset;
    if (d.abrirNotaUid) return abrir(d.abrirNotaUid);
    if (d.colecao) {
      st.colecao = d.colecao === st.colecao ? 'todas' : d.colecao;
      render();
      conteudo.querySelector('.chips')?.scrollTo({ left: 0 });
      return;
    }
    if ('novaColecao' in d) return novaColecao();
    if ('voltarNotas' in d) { salvarAgora(); st.aberta = null; st.editando = false; render(); return window.scrollTo(0, 0); }
    if ('editarNota' in d) { salvarAgora(); st.editando = !st.editando; return renderNota(); }
    if ('opcoesNota' in d) { salvarAgora(); return opcoesNota(); }
    if (d.check !== undefined && !st.editando) {
      const n = Dados.obter('nota', st.aberta);
      const linhas = n.conteudo.split('\n');
      const i = Number(d.check);
      linhas[i] = linhas[i].replace(/\[([ xX])\]/, (_, x) => (x.trim() ? '[ ]' : '[x]'));
      Dados.salvar('nota', n.uid, { conteudo: linhas.join('\n') });
      t.classList.toggle('ok');
      return;
    }
    if (d.fmt) { e.preventDefault(); return aplicarFormato(d.fmt); }
    if ('removerImg' in d) {
      const bloco = t.closest('.bloco-imagem');
      const antes = bloco.previousElementSibling;
      const depois = bloco.nextElementSibling;
      bloco.remove();
      if (antes?.matches('.bloco-texto') && depois?.matches('.bloco-texto')) {
        antes.value = [antes.value, depois.value].filter((x) => x !== '').join('\n');
        depois.remove();
        ajustarAltura(antes);
      }
      agendarSalvar();
      return salvarAgora();
    }
    if ('tarefaNota' in d) {
      salvarAgora();
      const sel = ultimoFoco && conteudo.contains(ultimoFoco) ? ultimoFoco.value.slice(ultimoFoco.selectionStart, ultimoFoco.selectionEnd).trim() : '';
      const n = Dados.obter('nota', st.aberta);
      // Nota de uma matéria/RICE: a tarefa vai para lá (e fica ligada à nota); senão é tarefa da nota.
      if (n.materia_id || n.rice_id) {
        abrirFormTarefa({ vinculo: n.materia_id ? 'materia' : 'rice', titulo: sel.replace(/^[-—•]\s+(\[[ xX]\]\s+)?/, '') });
        const f = $('#formTarefa');
        if (n.materia_id) f.materia.value = n.materia_id; else f.rice.value = n.rice_id;
        f.dataset.notaExtra = n.uid;
      } else abrirFormTarefa({ vinculo: 'nota', notaUid: n.uid, titulo: sel.replace(/^[-—•]\s+(\[[ xX]\]\s+)?/, '') });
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
      excluirComDesfazer('nota', uid, 'Nota excluída.');
      return render();
    }
  });
  document.addEventListener('change', (e) => {
    const d = e.target.dataset;
    if ('moverColecao' in d) Dados.salvar('nota', st.aberta, { colecao_id: e.target.value });
    if ('ligarNota' in d) {
      const v = e.target.value;
      Dados.salvar('nota', st.aberta, v.startsWith('rice:') ? { rice_id: v.slice(5), materia_id: null } : { materia_id: v || null, rice_id: null });
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.matches('.bloco-texto')) { ajustarAltura(e.target); agendarSalvar(); }
    if (e.target.matches('[data-campo-titulo]')) agendarSalvar();
    if (e.target.matches('[data-busca-notas]')) {
      st.busca = e.target.value;
      clearTimeout(st.timerBusca);
      st.timerBusca = setTimeout(() => {
        const pos = e.target.selectionStart;
        render();
        const b = conteudo.querySelector('[data-busca-notas]');
        b.focus();
        b.setSelectionRange(pos, pos);
      }, 200);
    }
  });
  document.addEventListener('focusin', (e) => { if (e.target.matches?.('.bloco-texto')) ultimoFoco = e.target; });
  document.addEventListener('keydown', continuarLista);
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'formColecao') return;
    e.preventDefault();
    const nome = e.target.nome.value.trim();
    if (!nome) return;
    const uid = Dados.salvar('colecao', null, { nome, emoji: e.target.emoji.value || '📁' });
    st.colecao = uid;
    fecharSheet();
    render();
  });
  $('#arquivoImagem').addEventListener('change', (e) => {
    const arqs = [...e.target.files];
    e.target.value = '';
    inserirImagens(arqs);
  });
  window.addEventListener('pagehide', salvarAgora);
  document.addEventListener('visibilitychange', () => { if (document.hidden) salvarAgora(); });

  return {
    render, abrir, nova,
    editando: () => estado.aba === 'notas' && st.aberta && st.editando,
  };
})();
