// Celular: Painel do semestre e Faculdades e matérias (criar, editar e excluir faculdades, semestres e matérias).
// Tudo vai pela mesma sincronização das outras telas (tabelas faculdade, semestre, materia).
const Faculdades = (() => {
  const STATUS_CURSO = { pendente: 'Pendente', cursando: 'Cursando', concluido: 'Concluído' };
  const CORES = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#d97706', '#059669', '#0891b2', '#475569'];
  const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
  const semestresDe = (fUid) => Dados.filhos('semestre', 'faculdade_id', fUid).sort((a, b) => a.numero - b.numero);
  const materiasDe = (sUid) => Dados.filhos('materia', 'semestre_id', sUid).sort(porNome);
  const atividadesDe = (mUid) => Dados.filhos('atividade', 'materia_id', mUid);

  // ---------- Painel do semestre ----------
  function renderPainel() {
    const hoje = hojeIso();
    const pend = itensAgenda().filter((i) => !i.concluida);
    const paraHoje = pend.filter((i) => i.data === hoje).length;
    const atrasadas = pend.filter((i) => i.data < hoje).length;
    const agoraD = new Date();
    const resumo = [`${DIAS[agoraD.getDay()]}, ${agoraD.getDate()}/${String(agoraD.getMonth() + 1).padStart(2, '0')}`,
      paraHoje ? `${paraHoje} para hoje` : 'nada para hoje', atrasadas ? `<b class="vermelho">${atrasadas} atrasada(s)</b>` : ''].filter(Boolean).join(' · ');

    const semestres = Dados.lista('semestre').filter((s) => s.status === 'cursando')
      .map((s) => ({ s, f: Dados.obter('faculdade', s.faculdade_id) }))
      .filter(({ f }) => f).sort((a, b) => porNome(a.f, b.f) || a.s.numero - b.s.numero);

    const dia = agoraD.getDay();
    const aulas = semestres.flatMap(({ s, f }) => materiasDe(s.uid)
      .filter((m) => m.status === 'cursando' && String(m.aula_dias ?? '').split(',').map(Number).includes(dia) && m.aula_dias)
      .map((m) => ({ m, f })))
      .sort((a, b) => String(a.m.aula_inicio ?? '99').localeCompare(String(b.m.aula_inicio ?? '99')));

    const cartaoMateria = (m) => {
      const ats = atividadesDe(m.uid);
      const feitas = ats.filter((a) => a.status === 'concluida').length;
      const atrasadasM = ats.filter((a) => a.status === 'pendente' && a.data < hoje).length;
      const proxima = ats.filter((a) => a.tipo !== 'tarefa' && a.status === 'pendente' && a.data >= hoje).sort((a, b) => a.data.localeCompare(b.data))[0];
      const md = mediaDa(m);
      const pct = ats.length ? Math.round((feitas / ats.length) * 100) : 0;
      return `<button class="painel-materia" data-medias="${m.uid}">
        <span class="pm-topo"><b>${esc(m.nome)}</b>${seloMedia(md)}</span>
        <span class="barra"><i style="width:${pct}%"></i></span>
        <span class="pm-info">${feitas}/${ats.length} concluída(s)${atrasadasM ? ` · <b class="vermelho">${atrasadasM} atrasada(s)</b>` : ''}${proxima ? ` · próxima: ${esc(TIPOS[proxima.tipo])} ${esc(dataCurta(proxima.data))}` : ''}${md.situacao === 'em_andamento' ? ` · precisa de ${numBR(md.precisa)}` : ''}</span>
      </button>`;
    };

    const limite = somarDias(hoje, 45);
    const avaliacoes = Dados.lista('atividade')
      .filter((a) => a.tipo !== 'tarefa' && a.status === 'pendente' && a.data >= hoje && a.data <= limite)
      .sort((a, b) => a.data.localeCompare(b.data) || String(a.hora ?? '').localeCompare(String(b.hora ?? '')));

    // Carga: pendências por semana (segunda a domingo), próximas 6 semanas.
    const seg = deIso(hoje); seg.setDate(seg.getDate() - ((seg.getDay() + 6) % 7));
    const semanas = Array.from({ length: 6 }, (_, i) => {
      const ini = iso(new Date(seg.getFullYear(), seg.getMonth(), seg.getDate() + i * 7));
      return { ini, fim: somarDias(ini, 6), prova: 0, trabalho: 0, tarefa: 0, projeto: 0, avulsa: 0 };
    });
    const contar = (data, campo) => { const w = semanas.find((x) => data >= x.ini && data <= x.fim); if (w) w[campo] += 1; };
    Dados.lista('atividade').filter((a) => a.status === 'pendente').forEach((a) => contar(a.data, a.tipo));
    Dados.lista('tarefa_rice').filter((a) => a.status === 'pendente').forEach((a) => contar(a.data, 'projeto'));
    [...Dados.lista('tarefa_avulsa'), ...Dados.lista('lembrete')].filter((a) => a.status === 'pendente').forEach((a) => contar(a.data, 'avulsa'));
    const PARTES = [['prova', 'Prova'], ['trabalho', 'Trabalho'], ['tarefa', 'Tarefa'], ['projeto', 'Projeto'], ['avulsa', 'Outros']];
    const total = (w) => PARTES.reduce((n, [k]) => n + w[k], 0);
    const maior = Math.max(6, ...semanas.map(total));

    conteudo.innerHTML = `
      ${cabecalhoSubtela('Painel do semestre')}
      <p class="sub">${resumo}</p>
      ${aulas.length ? `<div class="rotulo-secao">Aulas de hoje</div>
        <div class="grupo">${aulas.map(({ m, f }) => `<button class="linha-simples" data-medias="${m.uid}"><i class="ponto" style="--p:${esc(f.cor)}"></i><span>${esc(m.nome)}</span><small>${m.aula_inicio ? `${esc(m.aula_inicio)}${m.aula_fim ? `–${esc(m.aula_fim)}` : ''}` : 'sem horário'}</small></button>`).join('')}</div>` : ''}
      ${semestres.length ? semestres.map(({ s, f }) => {
        const ms = materiasDe(s.uid).filter((m) => m.status !== 'concluido');
        return `<div class="rotulo-secao"><i class="ponto" style="--p:${esc(f.cor)}"></i>${esc(f.nome)} <small>Semestre ${esc(s.numero)}</small></div>
          <div class="painel-materias">${ms.length ? ms.map(cartaoMateria).join('') : '<p class="sub">Nenhuma matéria em curso neste semestre.</p>'}</div>`;
      }).join('') : `<div class="vazio"><b>🎓</b>Nenhum semestre marcado como "Cursando".<br><button class="link" data-ir="faculdades">Abrir Faculdades e matérias</button></div>`}
      <div class="rotulo-secao">Próximas provas e trabalhos</div>
      <div class="grupo">${avaliacoes.length ? avaliacoes.map((a) => {
        const m = Dados.obter('materia', a.materia_id);
        const s = m && Dados.obter('semestre', m.semestre_id);
        const f = s && Dados.obter('faculdade', s.faculdade_id);
        const dias = Math.round((deIso(a.data) - deIso(hoje)) / 864e5);
        return `<button class="linha-simples c-${a.tipo}" data-item="atividade:${a.uid}">
          <span class="tipo-pilula">${esc(TIPOS[a.tipo])}</span>
          <span class="ls-texto">${esc(a.titulo)}<em>${f ? `<i class="ponto" style="--p:${esc(f.cor)}"></i>` : ''}${esc(m?.nome ?? '')}</em></span>
          <small class="${dias <= 3 ? 'perto' : ''}">${dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : `em ${dias} dias`}</small></button>`;
      }).join('') : '<p class="sub" style="padding:14px;margin:0">Nada nas próximas semanas.</p>'}</div>
      <div class="rotulo-secao">Carga das próximas semanas</div>
      <div class="grupo carga-cel">
        <div class="carga-barras">${semanas.map((w, i) => `<div class="carga-col"><b>${total(w)}</b>
          <div class="carga-pilha" style="height:${Math.round((total(w) / maior) * 100)}%">${PARTES.map(([k]) => (w[k] ? `<i class="c-${k}" style="flex:${w[k]}"></i>` : '')).join('')}</div>
          <small>${i === 0 ? 'esta' : esc(dataCurtaNum(w.ini))}</small></div>`).join('')}</div>
        <div class="carga-legenda">${PARTES.map(([k, r]) => `<span class="c-${k}"><i></i>${r}</span>`).join('')}</div>
      </div>`;
  }
  const dataCurtaNum = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;

  // ---------- Faculdades e matérias ----------
  function render() {
    const faculdades = Dados.lista('faculdade').sort(porNome);
    conteudo.innerHTML = `
      ${cabecalhoSubtela('Faculdades', { acao: '<button class="acao" data-nova-faculdade>+ Faculdade</button>' })}
      <p class="sub">Toque num semestre para ver as matérias; toque numa matéria para ver notas e média.</p>
      ${faculdades.length ? faculdades.map(cartaoFaculdade).join('') : '<div class="vazio"><b>🎓</b>Nenhuma faculdade ainda.</div>'}`;
  }

  function cartaoFaculdade(f) {
    const sems = semestresDe(f.uid);
    return `<div class="faculdade-cartao">
      <div class="fc-topo"><i class="ponto" style="--p:${esc(f.cor)};width:11px;height:11px"></i><h3>${esc(f.nome)}</h3>
        <button class="fc-opcoes" data-editar-faculdade="${f.uid}" aria-label="Editar faculdade">${ico('opcoes')}</button></div>
      <div class="grupo">
        ${sems.map((s) => {
          const ms = materiasDe(s.uid);
          return `<button class="semestre-linha" data-semestre="${s.uid}">
              <span>Semestre ${esc(s.numero)}</span><span class="pill-status st-${s.status}">${STATUS_CURSO[s.status]}</span>
              <small>${ms.length} matéria(s)</small>${ico('seta', 'mais-seta')}</button>
            ${s.status === 'cursando' && ms.length ? `<div class="semestre-materias">${ms.map((m) => `<button data-medias="${m.uid}" class="${m.status === 'concluido' ? 'feita' : ''}"><span>${esc(m.nome)}</span>${seloMedia(mediaDa(m))}</button>`).join('')}</div>` : ''}`;
        }).join('')}
        <button class="adicionar" data-novo-semestre="${f.uid}">Semestre</button>
      </div>
    </div>`;
  }

  function abrirSemestre(uid) {
    const s = Dados.obter('semestre', uid);
    if (!s) return fecharSheet();
    const f = Dados.obter('faculdade', s.faculdade_id);
    const ms = materiasDe(uid);
    abrirSheet(`
      <div class="sheet-topo"><button data-fechar>Fechar</button><b>${esc(f?.nome ?? '')}</b><span></span></div>
      <h2 style="margin:0 0 12px;font-size:22px">Semestre ${esc(s.numero)}</h2>
      <div class="rotulo">Status</div>
      <div class="seg">${Object.entries(STATUS_CURSO).map(([k, r]) => `<button data-status-semestre="${k}" data-uid="${uid}" class="${s.status === k ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="rotulo">Matérias</div>
      <div class="lista-sheet">${ms.map((m) => `<button data-medias="${m.uid}"><span>${esc(m.nome)}<em class="sub-linha">${esc([STATUS_CURSO[m.status], m.professor, textoAula(m)].filter(Boolean).join(' · '))}</em></span>${seloMedia(mediaDa(m))}</button>`).join('')}
        <button class="adicionar" data-nova-materia="${uid}">Matéria</button></div>
      <button class="botao perigo" data-excluir-semestre="${uid}">Excluir semestre</button>`, { cheia: true });
  }

  function formFaculdade(uid) {
    const f = uid ? Dados.obter('faculdade', uid) : { nome: '', cor: CORES[0] };
    const cores = CORES.includes(f.cor) ? CORES : [f.cor, ...CORES];
    abrirSheet(`
      <form id="formFaculdade" data-uid="${uid ?? ''}">
        <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${uid ? 'Editar faculdade' : 'Nova faculdade'}</b><button type="submit" style="font-weight:700">Salvar</button></div>
        <input class="seletor-texto" name="nome" placeholder="Nome (ex.: Unicid)" maxlength="80" required value="${esc(f.nome)}">
        <div class="rotulo">Cor</div>
        <div class="cores">${cores.map((c) => `<label><input type="radio" name="cor" value="${esc(c)}" ${c === f.cor ? 'checked' : ''}><span style="--p:${esc(c)}"></span></label>`).join('')}</div>
        ${uid ? '' : '<div class="rotulo">Quantos semestres criar</div><input class="seletor-texto" name="qtd" type="number" inputmode="numeric" min="0" max="20" value="8">'}
        <button class="botao" type="submit">${uid ? 'Salvar' : 'Criar faculdade'}</button>
        ${uid ? `<button class="botao perigo" type="button" data-excluir-faculdade="${uid}">Excluir faculdade</button>` : ''}
      </form>`);
  }

  function formMateria({ uid = null, semestreUid = null } = {}) {
    const m = uid ? Dados.obter('materia', uid) : { nome: '', professor: '', status: 'cursando', aula_dias: '', aula_inicio: '', aula_fim: '', media_minima: null, semestre_id: semestreUid };
    const dias = String(m.aula_dias ?? '').split(',').filter(Boolean).map(Number);
    abrirSheet(`
      <form id="formMateria" data-uid="${uid ?? ''}" data-semestre="${esc(m.semestre_id)}">
        <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${uid ? 'Editar matéria' : 'Nova matéria'}</b><button type="submit" style="font-weight:700">Salvar</button></div>
        <input class="seletor-texto" name="nome" placeholder="Nome da matéria" maxlength="120" required value="${esc(m.nome)}">
        <input class="seletor-texto" name="professor" placeholder="Professor (opcional)" maxlength="120" value="${esc(m.professor ?? '')}">
        <div class="rotulo">Status</div>
        <input type="hidden" name="status" value="${esc(m.status)}">
        <div class="seg">${Object.entries(STATUS_CURSO).map(([k, r]) => `<button type="button" data-status-materia-form="${k}" class="${m.status === k ? 'on' : ''}">${r}</button>`).join('')}</div>
        <div class="rotulo">Dias de aula (opcional)</div>
        <div class="dias-aula">${DIAS_AULA.map((d, i) => `<label><input type="checkbox" name="aulaDias" value="${i}" ${dias.includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div>
        <div class="linha-campos"><label class="campo-rotulado"><small>Início</small><input type="time" name="aulaInicio" value="${esc(m.aula_inicio ?? '')}"></label><label class="campo-rotulado"><small>Fim</small><input type="time" name="aulaFim" value="${esc(m.aula_fim ?? '')}"></label></div>
        <label class="campo-rotulado"><small>Média mínima para passar (opcional, padrão 6)</small><input class="seletor-texto" name="mediaMinima" inputmode="decimal" placeholder="6" value="${m.media_minima != null ? esc(numBR(m.media_minima)) : ''}"></label>
        <button class="botao" type="submit">${uid ? 'Salvar' : 'Adicionar matéria'}</button>
        ${uid ? `<button class="botao perigo" type="button" data-excluir-materia="${uid}">Excluir matéria</button>` : ''}
      </form>`, { cheia: true });
  }

  function salvarFaculdade(form) {
    const uid = form.dataset.uid || null;
    const nome = form.nome.value.trim();
    if (!nome) return;
    const repetida = Dados.lista('faculdade').some((f) => f.uid !== uid && f.nome.trim().toLowerCase() === nome.toLowerCase());
    if (repetida) return toast('Já existe uma faculdade com esse nome.', { erro: true });
    const cor = form.cor.value || CORES[0];
    const novo = Dados.salvar('faculdade', uid, { nome, cor });
    if (!uid) {
      const qtd = Math.min(Math.max(parseInt(form.qtd.value, 10) || 0, 0), 20);
      for (let i = 1; i <= qtd; i++) Dados.salvar('semestre', null, { faculdade_id: novo, numero: i, status: 'pendente' });
    }
    fecharSheet();
    toast(uid ? 'Faculdade salva.' : 'Faculdade criada.');
    render();
  }

  function salvarMateria(form) {
    const uid = form.dataset.uid || null;
    const nome = form.nome.value.trim();
    if (!nome) return;
    const media = form.mediaMinima.value.trim() ? lerNumero(form.mediaMinima.value, { max: 100 }) : null;
    if (media === undefined) return toast('Média mínima inválida (ex.: 6 ou 7,5).', { erro: true });
    const dias = [...form.querySelectorAll('[name=aulaDias]:checked')].map((c) => c.value);
    const campos = {
      nome, professor: form.professor.value.trim() || null, status: form.status.value,
      aula_dias: dias.length ? dias.join(',') : null, aula_inicio: form.aulaInicio.value || null, aula_fim: form.aulaFim.value || null,
      media_minima: media,
    };
    if (!uid) campos.semestre_id = form.dataset.semestre;
    const salvo = Dados.salvar('materia', uid, campos);
    toast(uid ? 'Matéria salva.' : 'Matéria adicionada.');
    if (uid) abrirMateria(salvo);
    else abrirSemestre(form.dataset.semestre);
    renderizar();
  }

  // ---------- Eventos ----------
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if ('novaFaculdade' in d) return formFaculdade(null);
    if (d.editarFaculdade) return formFaculdade(d.editarFaculdade);
    if (d.excluirFaculdade) {
      const f = Dados.obter('faculdade', d.excluirFaculdade);
      if (!confirm(`Excluir "${f?.nome}" com todos os semestres, matérias, tarefas e lembretes?`)) return;
      fecharSheet();
      excluirComDesfazer('faculdade', d.excluirFaculdade, 'Faculdade excluída.');
      return render();
    }
    if (d.novoSemestre) {
      const numero = Math.max(0, ...semestresDe(d.novoSemestre).map((s) => Number(s.numero) || 0)) + 1;
      Dados.salvar('semestre', null, { faculdade_id: d.novoSemestre, numero, status: 'pendente' });
      toast(`Semestre ${numero} adicionado.`);
      return render();
    }
    if (d.semestre) return abrirSemestre(d.semestre);
    if (d.statusSemestre) {
      Dados.salvar('semestre', d.uid, { status: d.statusSemestre });
      t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
      return renderizar();
    }
    if (d.excluirSemestre) {
      const s = Dados.obter('semestre', d.excluirSemestre);
      if (!confirm(`Excluir o Semestre ${s?.numero} com as matérias e tarefas dele?`)) return;
      fecharSheet();
      excluirComDesfazer('semestre', d.excluirSemestre, 'Semestre excluído.');
      return renderizar();
    }
    if (d.novaMateria) return formMateria({ semestreUid: d.novaMateria });
    if (d.editarMateria) return formMateria({ uid: d.editarMateria });
    if (d.statusMateriaForm) {
      t.form.status.value = d.statusMateriaForm;
      t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
      return;
    }
    if (d.excluirMateria) {
      const m = Dados.obter('materia', d.excluirMateria);
      if (!confirm(`Excluir "${m?.nome}" com as tarefas, trabalhos e provas dela?`)) return;
      fecharSheet();
      excluirComDesfazer('materia', d.excluirMateria, 'Matéria excluída.');
      return renderizar();
    }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'formFaculdade') { e.preventDefault(); salvarFaculdade(e.target); }
    if (e.target.id === 'formMateria') { e.preventDefault(); salvarMateria(e.target); }
  });

  return { render, renderPainel, formMateria };
})();
