// Busca geral (Ctrl+K), atalhos de teclado, janela de Ajustes (avisos, bandeja, backup),
// plano de estudos com o Claude e abertura de itens vindos das notificações.

// ---------- Busca (Ctrl+K) ----------

const ROTULOS_BUSCA = {
  atividade: (r) => TIPOS[r.subtipo] ?? 'Tarefa', tarefa_rice: () => 'Projeto', tarefa_avulsa: () => 'Tarefa',
  lembrete: () => 'Lembrete', nota: () => 'Nota', materia: () => 'Matéria', rice: () => 'RICE',
};
const busca = { timer: null, resultados: [], selecionado: 0 };

function abrirBusca() {
  abrirModal(`
    <div class="busca">
      <input type="search" class="busca-campo" id="busca-campo" placeholder="Buscar tarefas, provas, notas, matérias, RICEs…" maxlength="100" autocomplete="off">
      <ul class="busca-lista" id="busca-lista"><li class="busca-dica">Digite pelo menos 2 letras. ↑ ↓ para escolher, Enter para abrir.</li></ul>
    </div>`);
  modalCaixa.classList.add('modal-busca');
  document.getElementById('busca-campo').focus();
}

async function executarBusca(termo) {
  const lista = document.getElementById('busca-lista');
  if (!lista) return;
  if (termo.trim().length < 2) {
    busca.resultados = [];
    lista.innerHTML = '<li class="busca-dica">Digite pelo menos 2 letras. ↑ ↓ para escolher, Enter para abrir.</li>';
    return;
  }
  const resultados = await chamar('buscar', termo);
  if (document.getElementById('busca-campo')?.value !== termo) return; // a pessoa já digitou outra coisa
  busca.resultados = resultados;
  busca.selecionado = 0;
  lista.innerHTML = resultados.length
    ? resultados.map((r, i) => `
      <li><button class="busca-item ${i === 0 ? 'ativo' : ''} ${r.status === 'concluida' || r.status === 'completed' || r.status === 'concluido' ? 'concluido' : ''}" data-busca-item="${i}">
        <span class="busca-tipo">${esc(ROTULOS_BUSCA[r.tipo]?.(r) ?? r.tipo)}</span>
        <span class="busca-titulo">${esc(r.titulo)}</span>
        <span class="busca-onde">${r.cor ? pontoFaculdade(r.cor) : ''}${esc([r.onde, r.data ? dataCurta(r.data) : ''].filter(Boolean).join(' · '))}</span>
      </button></li>`).join('')
    : '<li class="busca-dica">Nada encontrado.</li>';
}

function moverSelecaoBusca(delta) {
  const itens = [...modalCaixa.querySelectorAll('.busca-item')];
  if (!itens.length) return;
  busca.selecionado = (busca.selecionado + delta + itens.length) % itens.length;
  itens.forEach((b, i) => b.classList.toggle('ativo', i === busca.selecionado));
  itens[busca.selecionado].scrollIntoView({ block: 'nearest' });
}

async function abrirResultadoBusca(botao) {
  const r = busca.resultados[Number(botao.dataset.buscaItem)];
  if (!r) return;
  fecharModal();
  if (r.tipo === 'atividade') return abrirDetalhe(r.id);
  if (r.tipo === 'tarefa_rice') return abrirDetalheTarefaRice(r.id);
  if (r.tipo === 'tarefa_avulsa') return abrirDetalheTarefaAvulsa(r.id);
  if (r.tipo === 'lembrete') return abrirDetalheLembrete(r.id);
  if (r.tipo === 'materia') return abrirDetalheMateria(r.id);
  if (r.tipo === 'rice') return abrirFormularioRice(await chamar('obterRice', r.id));
  if (r.tipo === 'nota') {
    N.notaId = r.id;
    N.filtro = 'todas';
    N.busca = '';
    if (location.hash === '#/notas') return renderizar();
    location.hash = '#/notas';
  }
}

modalCaixa.addEventListener('input', (e) => {
  if (e.target.id !== 'busca-campo') return;
  clearTimeout(busca.timer);
  const termo = e.target.value;
  busca.timer = setTimeout(() => executarBusca(termo), 120);
});

modalCaixa.addEventListener('keydown', (e) => {
  if (e.target.id !== 'busca-campo') return;
  if (e.key === 'ArrowDown') { e.preventDefault(); moverSelecaoBusca(1); }
  if (e.key === 'ArrowUp') { e.preventDefault(); moverSelecaoBusca(-1); }
  if (e.key === 'Enter') {
    e.preventDefault();
    const botao = modalCaixa.querySelectorAll('.busca-item')[busca.selecionado];
    if (botao) abrirResultadoBusca(botao);
  }
});

// ---------- Atalhos de teclado ----------

const TELAS_ATALHO = ['calendario', 'tarefas', 'painel', 'faculdades', 'projetos', 'notas', 'chats'];
const ATALHOS = [
  ['Ctrl + K', 'Buscar em tudo'],
  ['N', 'Nova tarefa'],
  ['L', 'Novo lembrete'],
  ['1 a 7', 'Calendário, Tarefas, Painel, Faculdades, Projetos, Notas, Chats'],
  ['Ctrl + N', 'Nova nota (na tela Notas)'],
  ['Esc', 'Fechar a janela aberta'],
  ['F5', 'Recarregar a tela'],
];

const digitando = (el) => el?.closest?.('input, textarea, select, [contenteditable="true"]');

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    return abrirBusca();
  }
  if (e.ctrlKey || e.metaKey || e.altKey || digitando(e.target) || !modal.classList.contains('oculto')) return;
  const tecla = e.key.toLowerCase();
  if (tecla === 'n') { e.preventDefault(); return abrirFormularioAtividade(); }
  if (tecla === 'l') { e.preventDefault(); return abrirFormularioLembrete(); }
  if (/^[1-7]$/.test(e.key)) { location.hash = `#/${TELAS_ATALHO[Number(e.key) - 1]}`; }
});

// ---------- Ajustes ----------

async function abrirAjustes() {
  const p = await window.api.preferencias.obter();
  const av = p.avisos;
  const opcoes = [[0, 'Na hora'], [5, '5 min antes'], [10, '10 min antes'], [15, '15 min antes'], [30, '30 min antes'], [60, '1 hora antes'], [120, '2 horas antes']];
  abrirModal(`
    <h2>⚙️ Ajustes</h2>
    <form data-form="ajustes" class="ajustes">
      <fieldset>
        <legend>Avisos neste computador</legend>
        <label class="ajuste-check"><input type="checkbox" name="ligado" ${av.ligado ? 'checked' : ''}> Avisar de tarefas, provas e lembretes com hora marcada</label>
        <label>Quando avisar
          <select name="antecedencia">${opcoes.map(([v, r]) => `<option value="${v}" ${v === av.antecedencia ? 'selected' : ''}>${r}</option>`).join('')}</select>
        </label>
        <div class="ajuste-resumo">
          <label class="ajuste-check"><input type="checkbox" name="resumo" ${av.resumo ? 'checked' : ''}> Resumo do dia às</label>
          <input type="time" name="resumoHora" value="${esc(av.resumoHora)}" aria-label="Hora do resumo do dia">
        </div>
        <p class="dica-form">O resumo mostra o que vence hoje, as provas e trabalhos de amanhã e as atrasadas. No iPhone os avisos são ligados em Mais &gt; Avisos.</p>
        <button type="button" class="btn btn-pequeno" data-testar-aviso ${p.notificacoes ? '' : 'disabled'}>Mostrar um aviso de teste</button>
      </fieldset>
      <fieldset>
        <legend>Ao fechar a janela</legend>
        <label class="ajuste-check"><input type="checkbox" name="bandeja" ${p.bandeja ? 'checked' : ''}> Continuar aberta perto do relógio (os avisos seguem funcionando)</label>
        <label class="ajuste-check"><input type="checkbox" name="iniciarComWindows" ${p.iniciarComWindows ? 'checked' : ''}> Abrir junto com o Windows (já perto do relógio, sem janela)</label>
      </fieldset>
      <fieldset>
        <legend>Backup</legend>
        <label class="ajuste-check"><input type="checkbox" name="backupDiario" ${p.backupDiario ? 'checked' : ''}> Fazer uma cópia por dia automaticamente (guarda as 14 últimas)</label>
        <p class="dica-form">${p.backup.ultimo ? `Último backup automático: ${dataCurta(p.backup.ultimo)} · ${p.backup.quantidade} guardado(s).` : 'Ainda não há backup automático (o primeiro é feito alguns segundos depois de abrir o app).'}</p>
        <div class="ajuste-botoes">
          <button type="button" class="btn btn-pequeno" data-backup="exportar">Salvar uma cópia…</button>
          <button type="button" class="btn btn-pequeno" data-backup="restaurar">Restaurar de um backup…</button>
          <button type="button" class="btn btn-pequeno btn-leve" data-backup="pasta">Abrir pasta dos backups</button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Atalhos de teclado</legend>
        <dl class="atalhos">${ATALHOS.map(([k, d]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(d)}</dd>`).join('')}</dl>
      </fieldset>
      ${rodapeModal('Salvar')}
    </form>`);
  modalCaixa.classList.add('modal-largo');
}

modalCaixa.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.dataset.form !== 'ajustes') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const f = form.elements;
  try {
    await window.api.preferencias.salvar({
      avisos: { ligado: f.ligado.checked, antecedencia: Number(f.antecedencia.value), resumo: f.resumo.checked, resumoHora: f.resumoHora.value },
      bandeja: f.bandeja.checked,
      iniciarComWindows: f.iniciarComWindows.checked,
      backupDiario: f.backupDiario.checked,
    });
    fecharModal();
    mostrarToast('Ajustes salvos.', 'ok');
  } catch (erro) {
    mostrarToast(erro.message);
  }
}, true);

modalCaixa.addEventListener('click', async (e) => {
  if (e.target.closest('[data-testar-aviso]')) {
    const ok = await window.api.preferencias.testarAviso();
    return mostrarToast(ok ? 'Aviso enviado. Se ele não apareceu, confira as notificações do Windows (Configurações > Sistema > Notificações).' : 'Este Windows não aceita notificações.', ok ? 'ok' : 'aviso');
  }
  const acao = e.target.closest('[data-backup]')?.dataset.backup;
  if (!acao) return;
  try {
    if (acao === 'pasta') return window.api.backup.abrirPasta();
    if (acao === 'exportar') {
      const caminho = await window.api.backup.exportar();
      if (caminho) mostrarToast('Cópia salva.', 'ok');
    }
    if (acao === 'restaurar') await window.api.backup.restaurar({}); // a tela recarrega sozinha ao terminar
  } catch (erro) {
    mostrarToast(erro.message);
  }
});

document.getElementById('btn-ajustes')?.addEventListener('click', () => abrirAjustes());
document.getElementById('btn-busca')?.addEventListener('click', () => abrirBusca());

// ---------- Plano de estudos com o Claude ----------

const plano = { atividade: null, itens: [] };

async function abrirPlanoEstudos(atividadeId) {
  const a = await chamar('obterAtividade', atividadeId);
  plano.atividade = a;
  plano.itens = [];
  abrirModal(`
    <h2>✨ Plano de estudos</h2>
    <p class="detalhe-materia">${pontoFaculdade(a.faculdade_cor)}<span>${esc(TIPOS[a.tipo])}: <b>${esc(a.titulo)}</b> · ${esc(a.materia_nome)} · ${dataCurta(a.data)}</span></p>
    <form data-form="plano">
      <label>O que cai / observações (opcional)
        <textarea name="observacoes" rows="3" maxlength="3000" placeholder="Ex.: capítulos 3 a 5, listas 1 e 2; tenho pouco tempo na quarta…"></textarea>
      </label>
      <p class="dica-form">O Claude usa também as notas ligadas a esta matéria. Você escolhe quais sugestões viram tarefas.</p>
      <div class="plano-resultado" id="plano-resultado"></div>
      <div class="modal-acoes">
        <span class="espaco"></span>
        <button type="button" class="btn" data-fechar>Fechar</button>
        <button class="btn btn-primario" data-plano-gerar>Gerar sugestões</button>
      </div>
    </form>`);
  modalCaixa.classList.add('modal-largo');
}

modalCaixa.addEventListener('submit', async (e) => {
  const form = e.target;
  if (form.dataset.form !== 'plano') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const area = document.getElementById('plano-resultado');
  const botao = form.querySelector('[data-plano-gerar]');
  botao.disabled = true;
  area.innerHTML = '<div class="msg assistant pensando">O Claude está montando o plano</div>';
  try {
    plano.itens = await window.api.claudePlanoEstudos({ atividadeId: plano.atividade.id, observacoes: form.elements.observacoes.value });
    if (!document.body.contains(area)) return;
    area.innerHTML = plano.itens.length ? `
      <ul class="plano-lista">${plano.itens.map((i, k) => `
        <li><label><input type="checkbox" data-plano-item="${k}" checked>
          <span><b>${esc(i.titulo)}</b><small>${dataCurta(i.data)} · ${esc(DIAS_SEMANA_LONGOS[dataDeISO(i.data).getDay()])}</small>${i.descricao ? `<em>${esc(i.descricao)}</em>` : ''}</span>
        </label></li>`).join('')}
      </ul>
      <button type="button" class="btn btn-primario" data-plano-criar>Criar tarefas marcadas</button>` : '<p class="dica-form">O Claude não sugeriu nada. Tente de novo com mais detalhes.</p>';
    botao.textContent = 'Gerar de novo';
  } catch (erro) {
    if (document.body.contains(area)) area.innerHTML = `<div class="msg erro">Falhou: ${esc(erro.message)}</div>`;
  } finally {
    botao.disabled = false;
  }
}, true);

async function criarTarefasDoPlano() {
  const marcados = [...modalCaixa.querySelectorAll('[data-plano-item]:checked')].map((c) => plano.itens[Number(c.dataset.planoItem)]);
  if (!marcados.length) return mostrarToast('Marque pelo menos uma sugestão.', 'aviso');
  const a = plano.atividade;
  for (const i of marcados) {
    await chamar('criarAtividade', { materiaId: a.materia_id, tipo: 'tarefa', titulo: i.titulo, descricao: i.descricao, data: i.data });
  }
  fecharModal();
  await renderizar();
  mostrarToast(`${marcados.length} tarefa(s) de estudo criada(s) em ${a.materia_nome}.`, 'ok');
}

// ---------- Pedidos do processo principal ----------

window.api.aoAbrirItem((item) => {
  if (!item) return;
  if (item.origem === 'tela') { location.hash = `#/${item.id}`; return; }
  const abrir = { atividade: abrirDetalhe, rice: abrirDetalheTarefaRice, avulsa: abrirDetalheTarefaAvulsa, lembrete: abrirDetalheLembrete }[item.origem];
  abrir?.(Number(item.id));
});

window.api.aoAtalho((nome) => {
  if (nome === 'nova-tarefa') abrirFormularioAtividade();
});
