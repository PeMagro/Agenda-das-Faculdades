// Painel do semestre: resumo do dia, aulas de hoje, matérias em curso (progresso e média),
// próximas provas/trabalhos e a carga das próximas semanas.

async function renderPainel() {
  const p = await chamar('painel');
  const agoraD = new Date();
  const resumo = [
    `${DIAS_SEMANA_LONGOS[agoraD.getDay()]}, ${agoraD.getDate()} de ${MESES[agoraD.getMonth()]}`,
    p.paraHoje ? `${p.paraHoje} para hoje` : 'nada para hoje',
    p.atrasadas ? `<span class="resumo-atrasadas">${p.atrasadas} atrasada(s)</span>` : '',
  ].filter(Boolean).join(' · ');

  const aulas = p.aulasHoje.length ? `
    <section class="card painel-aulas">
      <h2>Aulas de hoje</h2>
      <ul>${p.aulasHoje.map((m) => `
        <li>${pontoFaculdade(m.faculdade_cor)}<button class="materia-link" data-abrir-materia="${m.id}">${esc(m.nome)}</button>
          <span>${m.aula_inicio ? `${esc(m.aula_inicio)}${m.aula_fim ? `–${esc(m.aula_fim)}` : ''}` : 'horário não informado'}</span></li>`).join('')}
      </ul>
    </section>` : '';

  const semestres = p.semestres.map((s) => `
    <section class="card painel-semestre">
      <h2>${pontoFaculdade(s.faculdade_cor)}${esc(s.faculdade_nome)} <span class="contagem-rices">Semestre ${s.numero}</span></h2>
      ${s.materias.length ? `<div class="painel-materias">${s.materias.map(cardMateriaPainel).join('')}</div>`
        : '<div class="vazio">Nenhuma matéria em curso neste semestre.</div>'}
    </section>`).join('');

  const avaliacoes = p.avaliacoes.length
    ? p.avaliacoes.map((a) => {
      const dias = diasEntre(p.hoje, a.data);
      return `
        <li class="painel-avaliacao tipo-${a.tipo}" data-atividade="${a.id}">
          <span class="badge tipo-${a.tipo}">${TIPOS[a.tipo]}</span>
          <span class="painel-av-titulo">${esc(a.titulo)}<small>${pontoFaculdade(a.faculdade_cor)}${esc(a.materia_nome)}</small></span>
          <span class="painel-av-quando ${dias <= 3 ? 'perto' : ''}">${dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : `em ${dias} dias`}<small>${dataCurta(a.data)}${a.hora ? ` · ${esc(a.hora)}` : ''}</small></span>
        </li>`;
    }).join('')
    : '<li class="vazio">Nenhuma prova ou trabalho nas próximas semanas.</li>';

  const maior = Math.max(6, ...p.semanas.map((w) => w.prova + w.trabalho + w.tarefa + w.projeto + w.outros));
  const barras = p.semanas.map((w, i) => {
    const total = w.prova + w.trabalho + w.tarefa + w.projeto + w.outros;
    const parte = (n, classe, rotulo) => (n ? `<i class="${classe}" style="flex:${n}" title="${n} ${rotulo}"></i>` : '');
    return `
      <div class="carga-semana" title="${total} item(ns) pendente(s)">
        <div class="carga-barra" style="height:${Math.round((total / maior) * 100)}%">
          ${parte(w.prova, 'tipo-prova', 'prova(s)')}${parte(w.trabalho, 'tipo-trabalho', 'trabalho(s)')}${parte(w.tarefa, 'tipo-tarefa', 'tarefa(s)')}${parte(w.projeto, 'tipo-projeto', 'de projeto')}${parte(w.outros, 'tipo-avulsa', 'outro(s)')}
        </div>
        <b>${total}</b>
        <small>${i === 0 ? 'esta semana' : `${dataCurta(w.inicio)}`}</small>
      </div>`;
  }).join('');

  conteudo.innerHTML = `
    <div class="painel">
      <header class="tarefas-topo">
        <div><h1>Painel do semestre</h1><p class="tarefas-resumo">${resumo}</p></div>
        <a class="btn btn-pequeno" href="#/tarefas">Ver tarefas</a>
      </header>
      <div class="painel-grade">
        <div class="painel-coluna">
          ${aulas}
          ${semestres || '<section class="card"><div class="vazio">Nenhum semestre marcado como "Cursando". Marque em Faculdades e matérias.</div></section>'}
        </div>
        <div class="painel-coluna">
          <section class="card">
            <h2>Próximas provas e trabalhos</h2>
            <ul class="painel-avaliacoes">${avaliacoes}</ul>
          </section>
          <section class="card">
            <h2>Carga das próximas semanas</h2>
            <div class="carga">${barras}</div>
            <div class="legenda carga-legenda">
              <span class="legenda-item"><i class="ponto tipo-prova"></i>Prova</span>
              <span class="legenda-item"><i class="ponto tipo-trabalho"></i>Trabalho</span>
              <span class="legenda-item"><i class="ponto tipo-tarefa"></i>Tarefa</span>
              <span class="legenda-item"><i class="ponto tipo-projeto"></i>Projeto</span>
              <span class="legenda-item"><i class="ponto tipo-avulsa"></i>Outros</span>
            </div>
          </section>
        </div>
      </div>
    </div>`;
}

function cardMateriaPainel(m) {
  const pct = m.total ? Math.round((m.concluidas / m.total) * 100) : 0;
  const md = m.medias;
  const media = md.media != null
    ? `${seloMedia(md)}${md.situacao === 'em_andamento' ? `<small class="painel-precisa">precisa de ${formatarNota(md.precisa)}</small>` : ''}`
    : '<small class="painel-precisa">sem notas</small>';
  return `
    <button class="painel-materia" data-abrir-materia="${m.id}" title="Ver avaliações e média">
      <span class="painel-materia-topo"><b>${esc(m.nome)}</b>${media}</span>
      <span class="progresso"><i style="width:${pct}%"></i></span>
      <span class="painel-materia-info">
        ${m.concluidas}/${m.total} concluída(s)${m.atrasadas ? ` · <span class="atrasada">${m.atrasadas} atrasada(s)</span>` : ''}
        ${m.proxima ? ` · próxima: ${esc(TIPOS[m.proxima.tipo])} ${dataCurta(m.proxima.data)}` : ''}
      </span>
    </button>`;
}
