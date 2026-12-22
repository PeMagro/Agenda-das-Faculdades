// Projetos no celular: projetos com seus RICEs (status, entrega, progresso das tarefas).
const Projetos = (() => {
  let filtro = 'atual';

  function progresso(riceUid) {
    const ts = Dados.filhos('tarefa_rice', 'rice_id', riceUid);
    const feitas = ts.filter((t) => t.status === 'concluida').length;
    return { total: ts.length, feitas };
  }

  // Aviso só quando faltam 3, 2 ou 1 dia(s) para a entrega (e o RICE não está Completed).
  function avisoPrazoRice(r) {
    if (!r.due_date || r.status === 'completed') return null;
    const dias = Math.round((deIso(r.due_date) - deIso(hojeIso())) / 864e5);
    if (dias < 1 || dias > 3) return null;
    return { dias, texto: dias === 1 ? 'Falta 1 dia para o prazo' : `Faltam ${dias} dias para o prazo` };
  }

  function faixaAvisos() {
    const avisos = Dados.lista('rice').map((r) => ({ r, a: avisoPrazoRice(r), p: Dados.obter('projeto', r.projeto_id) }))
      .filter((x) => x.a).sort((x, y) => x.a.dias - y.a.dias);
    if (!avisos.length) return '';
    return `<div class="avisos-rice">${avisos.map(({ r, a, p }) => `<button class="aviso-rice" data-rice="${r.uid}">
      <span class="aviso-rice-dias">${a.dias}</span><span><b>${esc(r.nome)}</b>${p ? ` · ${esc(p.nome)}` : ''}<small>${a.texto}</small></span></button>`).join('')}</div>`;
  }

  function render() {
    const projetos = Dados.lista('projeto')
      .filter((p) => filtro === 'todos' || (filtro === 'passado' ? p.status === 'passado' : p.status !== 'passado'))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    conteudo.innerHTML = `
      <div class="topo-linha"><h1 class="titulo">Projetos</h1>${chipSync()}</div>
      ${faixaAvisos()}
      <div class="seg" style="margin-top:8px">${[['atual', 'Atuais'], ['passado', 'Passados'], ['todos', 'Todos']].map(([k, r]) => `<button data-filtro-proj="${k}" class="${filtro === k ? 'on' : ''}">${r}</button>`).join('')}</div>
      ${projetos.length ? projetos.map(cartao).join('') : '<div class="vazio"><b>💼</b>Nenhum projeto aqui.<br>Projetos são criados no computador.</div>'}`;
  }

  function cartao(p) {
    const rices = Dados.filhos('rice', 'projeto_id', p.uid).sort((a, b) =>
      (a.status === 'completed') - (b.status === 'completed') || String(a.due_date ?? '9999').localeCompare(String(b.due_date ?? '9999')));
    return `<div class="projeto">
      <h4><i class="ponto" style="--p:${esc(p.cor)};width:10px;height:10px"></i>${esc(p.nome)}${p.status ? `<small class="${p.status}">${p.status === 'atual' ? 'Atual' : 'Passado'}</small>` : ''}</h4>
      ${rices.length ? rices.map(linhaRice).join('') : '<p class="sub" style="margin:8px 0 0">Sem RICEs.</p>'}
    </div>`;
  }

  function linhaRice(r) {
    const { total, feitas } = progresso(r.uid);
    const aviso = avisoPrazoRice(r);
    return `<button class="rice" data-rice="${r.uid}">
      <div class="rice-topo">${r.tipo ? `<span class="rice-tipo">${esc(TIPOS_RICE[r.tipo])}</span>` : ''}<span style="overflow:hidden;text-overflow:ellipsis">${esc(r.nome)}</span>
        <span class="pill s-${r.status ?? 'nenhum'}">${esc(STATUS_RICE[r.status] ?? 'Sem status')}</span></div>
      <div class="rice-info"><span>${r.due_date ? `Entrega ${esc(dataCurta(r.due_date))}` : 'Sem entrega'}${aviso ? ` <b class="aviso-prazo">⚠️ ${aviso.texto}</b>` : ''}</span><span>${total ? `${feitas}/${total} tarefas` : ''}</span></div>
      ${total ? `<div class="barra"><i style="width:${Math.round((feitas / total) * 100)}%"></i></div>` : ''}
    </button>`;
  }

  function abrirRice(uid) {
    const r = Dados.obter('rice', uid);
    if (!r) return;
    const p = Dados.obter('projeto', r.projeto_id);
    const tarefas = Dados.filhos('tarefa_rice', 'rice_id', uid).sort((a, b) => (a.status === 'concluida') - (b.status === 'concluida') || a.data.localeCompare(b.data));
    const itens = itensAgenda().filter((i) => i.origem === 'tarefa_rice' && i.reg.rice_id === uid);
    const porUid = new Map(itens.map((i) => [i.uid, i]));
    const notas = Dados.filhos('nota', 'rice_id', uid);
    abrirSheet(`
      <div class="sheet-topo"><button data-fechar>Fechar</button><b>${esc(p?.nome ?? '')}</b><span></span></div>
      <h2 style="margin:0 0 4px;font-size:21px">${r.tipo ? `<span class="rice-tipo" style="vertical-align:middle">${esc(TIPOS_RICE[r.tipo])}</span> ` : ''}${esc(r.nome)}</h2>
      ${r.descricao ? `<p class="detalhe-desc">${esc(r.descricao)}</p>` : ''}
      <div class="rotulo" style="margin-top:12px">Status</div>
      <div class="status-grade">${Object.entries(STATUS_RICE).map(([k, rot]) => `<button class="s-${k} ${r.status === k ? 'on' : ''}" data-status-rice="${k}" data-rice-uid="${uid}">${rot}</button>`).join('')}</div>
      <div class="rotulo">Entrega</div>${avisoPrazoRice(r) ? `<div class="aviso-prazo" style="display:inline-block;margin-bottom:8px">⚠️ ${avisoPrazoRice(r).texto}</div>` : ''}
      <div class="linha-campos" style="grid-template-columns:1fr"><input type="date" value="${esc(r.due_date ?? '')}" data-due-rice="${uid}"></div>
      <div class="rotulo">Tarefas</div>
      <div class="grupo" style="background:var(--superficie-2);box-shadow:none">${tarefas.map((t) => linhaItem(porUid.get(t.uid), { mostrarData: true })).join('')}
        <button class="adicionar" data-nova-tarefa-rice="${uid}">Adicionar tarefa</button></div>
      ${notas.length ? `<div class="rotulo">Notas</div><div class="lista-sheet">${notas.map((n) => `<button data-abrir-nota="${n.uid}">🗒️ ${esc(n.titulo)} <small>›</small></button>`).join('')}</div>` : ''}`);
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.filtroProj) { filtro = d.filtroProj; return render(); }
    if (d.rice) return abrirRice(d.rice);
    if (d.statusRice) {
      Dados.salvar('rice', d.riceUid, { status: d.statusRice });
      t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
      return;
    }
    if (d.novaTarefaRice) {
      abrirFormTarefa({ vinculo: 'rice' });
      $('#formTarefa').rice.value = d.novaTarefaRice;
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.dataset.dueRice) Dados.salvar('rice', e.target.dataset.dueRice, { due_date: e.target.value || null });
  });

  return { render, abrirRice };
})();
