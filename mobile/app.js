// App do celular: navegação, Tarefas, Agenda, formulário de tarefa/lembrete, Mais.
// Notas e Projetos ficam em notas.js e projetos.js. Dados vêm de Dados (dados.js).
const $ = (s, el = document) => el.querySelector(s);
const conteudo = $('#conteudo');
const sheet = $('#sheet');
const fundoSheet = $('#fundoSheet');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const TIPOS = { tarefa: 'Tarefa', trabalho: 'Trabalho', prova: 'Prova' };
const STATUS_RICE = { on_hold: 'On hold', in_progress: 'In progress', blocked: 'Blocked', review: 'Review', completed: 'Completed' };
const TIPOS_RICE = { rpt: 'RPT', int: 'INT', cnv: 'CNV', ext: 'EXT' };

const estado = { aba: 'tarefas', diaAgenda: null, mesAgenda: null, modoAgenda: 'mes', ultimoVinculo: localStorage.getItem('ag-vinculo') || 'materia' };

// ---------- Datas ----------
const p2 = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hojeIso = () => iso(new Date());
const deIso = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d); };
const somarDias = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
function dataCurta(s) {
  if (!s) return '';
  const h = hojeIso();
  if (s === h) return 'Hoje';
  if (s === somarDias(h, 1)) return 'Amanhã';
  if (s === somarDias(h, -1)) return 'Ontem';
  const d = deIso(s);
  const dif = (d - deIso(h)) / 864e5;
  if (dif > 0 && dif < 7) return DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1);
  return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}`;
}
function dataLonga(s) {
  const d = deIso(s);
  return `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}`;
}
// Janela da tela Tarefas: até o fim do mês; a partir do dia 25, até o fim do mês seguinte (igual ao computador).
function fimJanela() {
  const h = new Date();
  const meses = h.getDate() >= 25 ? 2 : 1;
  return iso(new Date(h.getFullYear(), h.getMonth() + meses, 0));
}

// ---------- Itens da agenda (todas as origens num formato só) ----------
function corFaculdade(uid) { return Dados.obter('faculdade', uid)?.cor ?? '#9a9da8'; }

function itensAgenda() {
  const itens = [];
  for (const a of Dados.lista('atividade')) {
    const m = Dados.obter('materia', a.materia_id);
    const s = m && Dados.obter('semestre', m.semestre_id);
    itens.push({ origem: 'atividade', uid: a.uid, titulo: a.titulo, data: a.data, hora: a.hora, concluida: a.status === 'concluida', classe: `c-${a.tipo}`, tipo: TIPOS[a.tipo], onde: m?.nome, cor: corFaculdade(s?.faculdade_id), reg: a });
  }
  for (const l of Dados.lista('lembrete')) {
    const m = Dados.obter('materia', l.materia_id);
    itens.push({ origem: 'lembrete', uid: l.uid, titulo: l.titulo, data: l.data, concluida: l.status === 'concluida', classe: 'c-lembrete', tipo: '🔔 Lembrete', onde: m?.nome ?? Dados.obter('faculdade', l.faculdade_id)?.nome, cor: corFaculdade(l.faculdade_id), reg: l });
  }
  for (const t of Dados.lista('tarefa_rice')) {
    const r = Dados.obter('rice', t.rice_id);
    const p = r && Dados.obter('projeto', r.projeto_id);
    itens.push({ origem: 'tarefa_rice', uid: t.uid, titulo: t.titulo, data: t.data, hora: t.hora, concluida: t.status === 'concluida', classe: 'c-projeto', tipo: 'Projeto', onde: r?.nome, cor: p?.cor, reg: t });
  }
  for (const r of Dados.lista('rice')) {
    if (!r.due_date) continue;
    const p = Dados.obter('projeto', r.projeto_id);
    itens.push({ origem: 'rice', uid: r.uid, titulo: `Entrega: ${r.nome}`, data: r.due_date, concluida: r.status === 'completed', classe: 'c-projeto', tipo: 'RICE', onde: p?.nome, cor: p?.cor, reg: r });
  }
  for (const t of Dados.lista('tarefa_avulsa')) {
    const n = Dados.obter('nota', t.nota_id);
    itens.push({ origem: 'tarefa_avulsa', uid: t.uid, titulo: t.titulo, data: t.data, hora: t.hora, concluida: t.status === 'concluida', classe: 'c-avulsa', tipo: n ? 'Nota' : 'Avulsa', onde: n?.titulo, reg: t });
  }
  return itens.sort((a, b) => (a.data + (a.hora || '99')).localeCompare(b.data + (b.hora || '99')));
}

function linhaItem(item, { mostrarData = false } = {}) {
  const atrasada = !item.concluida && item.data < hojeIso();
  const meta = [`<span class="tipo">${esc(item.tipo)}</span>`];
  if (item.hora) meta.push(esc(item.hora));
  if (mostrarData) meta.push(`<span class="${atrasada ? 'atraso' : ''}">${esc(dataCurta(item.data))}</span>`);
  return `
    <div class="linha ${item.classe} ${item.concluida ? 'concluida' : ''}" data-item="${item.origem}:${item.uid}">
      <button class="circulo ${item.concluida ? 'feito' : ''}" data-concluir="${item.origem}:${item.uid}" aria-label="Concluir"></button>
      <div><div class="l-titulo">${esc(item.titulo)}</div><div class="l-meta">${meta.join(' · ')}</div></div>
      ${item.onde ? `<div class="l-onde"><i class="ponto" style="--p:${esc(item.cor || '#9a9da8')}"></i>${esc(item.onde)}</div>` : '<div></div>'}
    </div>`;
}

// ---------- Tarefas ----------
function renderTarefas() {
  const h = hojeIso();
  const fim = fimJanela();
  const itens = itensAgenda();
  const atrasadas = itens.filter((i) => !i.concluida && i.data < h);
  const hoje = itens.filter((i) => i.data === h);
  const proximos = itens.filter((i) => !i.concluida && i.data > h && i.data <= fim);
  const depois = itens.filter((i) => !i.concluida && i.data > fim);
  const d = new Date();

  let html = `
    <div class="topo-linha"><span class="sub" style="margin:8px 0 0">${esc(dataLonga(h))}</span>${chipSync()}</div>
    <h1 class="titulo">Tarefas</h1>
    <p class="sub">${hoje.filter((i) => !i.concluida).length} para hoje${atrasadas.length ? ` · <span style="color:var(--perigo)">${atrasadas.length} atrasada(s)</span>` : ''}</p>`;

  if (atrasadas.length) {
    html += `<div class="secao-cab vermelho"><h3>Atrasadas <small>${atrasadas.length}</small></h3><button data-reagendar>Reagendar p/ hoje</button></div>
      <div class="grupo">${atrasadas.map((i) => linhaItem(i, { mostrarData: true })).join('')}</div>`;
  }
  html += `<div class="secao-cab"><h3>Hoje <small>${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}</small></h3></div>
    <div class="grupo">${hoje.map((i) => linhaItem(i)).join('')}<button class="adicionar" data-nova="${h}">Adicionar tarefa</button></div>`;

  // Próximos dias, agrupados por dia.
  const porDia = new Map();
  for (const i of proximos) (porDia.get(i.data) ?? porDia.set(i.data, []).get(i.data)).push(i);
  let mesAtual = d.getMonth();
  html += '<div class="secao-cab"><h3>Próximos dias</h3></div>';
  if (!porDia.size) html += '<div class="grupo"><div class="vazio" style="padding:18px">Nada até o fim do mês. 🎉</div></div>';
  for (const [dia, lista] of porDia) {
    const dd = deIso(dia);
    if (dd.getMonth() !== mesAtual) {
      mesAtual = dd.getMonth();
      html += `<div class="secao-cab" style="margin-top:14px"><h3 style="text-transform:none">${MESES[mesAtual][0].toUpperCase() + MESES[mesAtual].slice(1)} de ${dd.getFullYear()}</h3></div>`;
    }
    html += `<p class="dia-cab"><b>${esc(dataCurta(dia))}</b> · ${esc(dataLonga(dia))}</p><div class="grupo">${lista.map((i) => linhaItem(i)).join('')}</div>`;
  }
  if (depois.length) {
    html += `<details class="mais-tarde"><summary>Mais adiante (${depois.length})</summary><div class="grupo">${depois.map((i) => linhaItem(i, { mostrarData: true })).join('')}</div></details>`;
  }
  conteudo.innerHTML = html;
}

// ---------- Agenda ----------
function renderAgenda() {
  const h = hojeIso();
  estado.diaAgenda ??= h;
  estado.mesAgenda ??= h.slice(0, 7);
  const [ano, mes] = estado.mesAgenda.split('-').map(Number);
  const itens = itensAgenda();
  const porDia = new Map();
  for (const i of itens) (porDia.get(i.data) ?? porDia.set(i.data, []).get(i.data)).push(i);

  let celulas = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((l) => `<div class="dsem">${l}</div>`).join('');
  const primeiro = new Date(ano, mes - 1, 1);
  const inicio = new Date(primeiro);
  inicio.setDate(1 - primeiro.getDay());
  const semanas = estado.modoAgenda === 'semana' ? 1 : 6;
  if (estado.modoAgenda === 'semana') {
    const sel = deIso(estado.diaAgenda);
    inicio.setTime(sel.getTime());
    inicio.setDate(sel.getDate() - sel.getDay());
  }
  for (let k = 0; k < semanas * 7; k++) {
    const d = new Date(inicio);
    d.setDate(inicio.getDate() + k);
    const s = iso(d);
    if (estado.modoAgenda === 'mes' && k >= 35 && d.getMonth() !== mes - 1) break;
    const doDia = (porDia.get(s) ?? []).filter((i) => !i.concluida);
    const pontos = [...new Set(doDia.map((i) => i.classe))].slice(0, 3).map((c) => `<i class="${c}"></i>`).join('');
    celulas += `<button data-dia="${s}" class="${d.getMonth() !== mes - 1 && estado.modoAgenda === 'mes' ? 'fora' : ''} ${s === h ? 'hoje' : ''} ${s === estado.diaAgenda ? 'sel' : ''}">${d.getDate()}<div class="pontos">${pontos}</div></button>`;
  }
  const doDia = porDia.get(estado.diaAgenda) ?? [];
  const titulo = estado.modoAgenda === 'semana'
    ? `${MESES[deIso(estado.diaAgenda).getMonth()]} ${deIso(estado.diaAgenda).getFullYear()}`
    : `${MESES[mes - 1]} ${ano}`;
  conteudo.innerHTML = `
    <div class="topo-linha"><h1 class="titulo">Agenda</h1>${chipSync()}</div>
    <div class="seg" style="margin-top:8px"><button data-modo="semana" class="${estado.modoAgenda === 'semana' ? 'on' : ''}">Semana</button><button data-modo="mes" class="${estado.modoAgenda === 'mes' ? 'on' : ''}">Mês</button></div>
    <div class="mes-nav"><button data-mes="-1" aria-label="Anterior">‹</button><b>${esc(titulo)}</b><span><button class="hoje-btn" data-ir-hoje>Hoje</button><button data-mes="1" aria-label="Próximo">›</button></span></div>
    <div class="cal">${celulas}</div>
    <p class="dia-cab"><b>${esc(dataCurta(estado.diaAgenda))}</b> · ${esc(dataLonga(estado.diaAgenda))}</p>
    <div class="grupo">${doDia.map((i) => linhaItem(i)).join('')}<button class="adicionar" data-nova="${estado.diaAgenda}">Adicionar neste dia</button></div>`;
}

// ---------- Mais ----------
function chipSync() {
  const s = Dados.status;
  if (s.erro) return `<span class="sync-chip erro"><i></i>${/internet/.test(s.erro) ? 'Offline' : 'Erro'}</span>`;
  if (s.pendentes || s.sincronizando) return `<span class="sync-chip pendente"><i></i>${s.sincronizando ? 'Sincronizando' : `${s.pendentes} pendente(s)`}</span>`;
  return '<span class="sync-chip"><i></i>Sincronizado</span>';
}
function quandoFoi(isoTxt) {
  if (!isoTxt) return 'nunca';
  const seg = Math.round((Date.now() - Date.parse(isoTxt)) / 1000);
  if (seg < 60) return 'agora';
  if (seg < 3600) return `há ${Math.round(seg / 60)} min`;
  return new Date(isoTxt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
function renderMais() {
  const u = Dados.usuario;
  const s = Dados.status;
  const tema = localStorage.getItem('ag-tema') || 'auto';
  const conta = (t) => Dados.lista(t).length;
  conteudo.innerHTML = `
    <h1 class="titulo">Mais</h1>
    <div class="conta" style="margin-top:12px"><div class="avatar">${esc((u.email || '?')[0].toUpperCase())}</div><div><b>${esc(u.email)}</b><small>Mesma conta do Minhas Finanças</small></div></div>
    <div class="grupo">
      <button class="item-ajuste" data-sincronizar><span>Sincronização</span>${s.erro ? `<span class="vermelho">${esc(s.erro)}</span>` : s.sincronizando ? '<small>Sincronizando…</small>' : `<span class="verde">✓ ${esc(quandoFoi(s.ultimo))}</span>`}</button>
      <div class="item-ajuste"><span>Esperando envio</span><small>${s.pendentes ? `${s.pendentes} alteração(ões)` : 'nada'}</small></div>
    </div>
    <p class="nota-rodape">Sem internet o app continua funcionando; as alterações sobem quando a conexão voltar. Toque em Sincronização para atualizar agora.</p>
    <div class="grupo">
      <div class="item-ajuste"><span>Faculdades</span><small>${conta('faculdade')}</small></div>
      <div class="item-ajuste"><span>Matérias</span><small>${conta('materia')}</small></div>
      <div class="item-ajuste"><span>Projetos / RICEs</span><small>${conta('projeto')} / ${conta('rice')}</small></div>
      <div class="item-ajuste"><span>Notas</span><small>${conta('nota')}</small></div>
    </div>
    <p class="nota-rodape">Faculdades, semestres e matérias são cadastrados no computador. Os chats com o Claude também ficam só lá.</p>
    <div class="grupo">
      <div class="item-ajuste"><span>Tema</span><div class="seg" style="margin:0;min-width:190px">${['auto', 'claro', 'escuro'].map((t) => `<button data-tema="${t}" class="${tema === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
    </div>
    <div class="grupo"><button class="item-ajuste vermelho" data-sair>Sair da conta</button></div>`;
}
function aplicarTema() {
  const t = localStorage.getItem('ag-tema') || 'auto';
  if (t === 'auto') delete document.documentElement.dataset.tema;
  else document.documentElement.dataset.tema = t;
}

// ---------- Navegação ----------
const TELAS = { tarefas: renderTarefas, agenda: renderAgenda, notas: () => Notas.render(), projetos: () => Projetos.render(), mais: renderMais };
function renderizar() {
  const y = window.scrollY;
  TELAS[estado.aba]();
  window.scrollTo(0, y);
  $('#fab').hidden = estado.aba === 'mais';
}
function irPara(aba) {
  estado.aba = aba;
  document.querySelectorAll('#abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === aba));
  TELAS[aba]();
  window.scrollTo(0, 0);
  $('#fab').hidden = aba === 'mais';
}

// ---------- Sheet (painel de baixo) ----------
let aoFecharSheet = null;
function abrirSheet(html, { cheia = false, aoFechar = null } = {}) {
  aoFecharSheet = aoFechar;
  sheet.innerHTML = `<div class="pegador"></div>${html}`;
  sheet.classList.toggle('cheia', cheia);
  sheet.hidden = false;
  fundoSheet.hidden = false;
  sheet.scrollTop = 0;
  requestAnimationFrame(() => { sheet.classList.add('aberto'); fundoSheet.classList.add('aberto'); });
  document.body.style.overflow = 'hidden';
}
function fecharSheet() {
  if (sheet.hidden) return;
  const fn = aoFecharSheet;
  aoFecharSheet = null;
  fn?.();
  sheet.classList.remove('aberto');
  fundoSheet.classList.remove('aberto');
  document.body.style.overflow = '';
  setTimeout(() => { if (!sheet.classList.contains('aberto')) { sheet.hidden = true; fundoSheet.hidden = true; sheet.innerHTML = ''; } }, 260);
}
fundoSheet.addEventListener('click', fecharSheet);
const sheetAberta = () => !sheet.hidden && sheet.classList.contains('aberto');

// ---------- Toast ----------
let timerToast;
function toast(msg, { erro = false, acao = null } = {}) {
  const t = $('#toast');
  t.className = `toast ${erro ? 'erro' : ''}`;
  t.innerHTML = `<span>${esc(msg)}</span>${acao ? `<button>${esc(acao.rotulo)}</button>` : ''}`;
  if (acao) t.querySelector('button').onclick = () => { acao.fn(); t.hidden = true; };
  t.hidden = false;
  clearTimeout(timerToast);
  timerToast = setTimeout(() => { t.hidden = true; }, acao ? 5000 : 2600);
}

// ---------- Concluir / reagendar ----------
const TABELA_DA_ORIGEM = { atividade: 'atividade', lembrete: 'lembrete', tarefa_rice: 'tarefa_rice', tarefa_avulsa: 'tarefa_avulsa', rice: 'rice' };
function alternarConclusao(origem, uid, botao) {
  const reg = Dados.obter(TABELA_DA_ORIGEM[origem], uid);
  if (!reg) return;
  if (origem === 'rice') {
    const anterior = reg.status;
    const concluir = anterior !== 'completed';
    Dados.salvar('rice', uid, { status: concluir ? 'completed' : 'review' });
    if (concluir) toast('RICE concluído.', { acao: { rotulo: 'Desfazer', fn: () => Dados.salvar('rice', uid, { status: anterior }) } });
    return;
  }
  const concluir = reg.status !== 'concluida';
  const fazer = () => {
    Dados.salvar(TABELA_DA_ORIGEM[origem], uid, { status: concluir ? 'concluida' : 'pendente' });
    if (concluir) toast('Concluída.', { acao: { rotulo: 'Desfazer', fn: () => Dados.salvar(TABELA_DA_ORIGEM[origem], uid, { status: 'pendente' }) } });
  };
  if (concluir && botao) {
    botao.classList.add('indo');
    setTimeout(fazer, 280);
  } else fazer();
}
function reagendarAtrasadas() {
  const h = hojeIso();
  const atrasadas = itensAgenda().filter((i) => !i.concluida && i.data < h);
  const antes = atrasadas.map((i) => [i.origem, i.uid, i.data]);
  const campo = (o) => (o === 'rice' ? 'due_date' : 'data');
  for (const i of atrasadas) Dados.salvar(TABELA_DA_ORIGEM[i.origem], i.uid, { [campo(i.origem)]: h });
  toast(`${atrasadas.length} reagendada(s) para hoje.`, {
    acao: { rotulo: 'Desfazer', fn: () => antes.forEach(([o, u, d]) => Dados.salvar(TABELA_DA_ORIGEM[o], u, { [campo(o)]: d })) },
  });
}

// ---------- Detalhe de um item ----------
function abrirDetalhe(origem, uid) {
  if (origem === 'rice') return Projetos.abrirRice(uid);
  const reg = Dados.obter(TABELA_DA_ORIGEM[origem], uid);
  if (!reg) return;
  const item = itensAgenda().find((i) => i.origem === origem && i.uid === uid);
  const nota = Dados.obter('nota', reg.nota_id);
  const linhas = [
    ['Tipo', item.tipo],
    ['Data', `${dataLonga(reg.data)}${reg.hora ? ` às ${reg.hora}` : ''}`],
    item.onde && origem !== 'tarefa_avulsa' ? [origem === 'tarefa_rice' ? 'RICE' : origem === 'lembrete' ? 'Onde' : 'Matéria', item.onde] : null,
    nota ? ['Nota', nota.titulo] : null,
    ['Situação', reg.status === 'concluida' ? '✓ Concluída' : 'Pendente'],
  ].filter(Boolean);
  abrirSheet(`
    <div class="sheet-topo"><button data-fechar>Fechar</button><b></b><button data-editar="${origem}:${uid}">Editar</button></div>
    <div class="${item.classe}" style="display:flex;gap:12px;align-items:flex-start">
      <button class="circulo ${reg.status === 'concluida' ? 'feito' : ''}" data-concluir="${origem}:${uid}" style="margin-top:6px;flex:none"></button>
      <h2 style="margin:0 0 4px;font-size:21px;word-break:break-word">${esc(reg.titulo)}</h2>
    </div>
    ${reg.descricao ? `<p class="detalhe-desc" style="margin-top:8px">${esc(reg.descricao)}</p>` : ''}
    <dl class="detalhe-meta">${linhas.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${nota ? `<button class="botao secundario" data-abrir-nota="${nota.uid}">🗒️ Abrir nota</button>` : ''}
    <button class="botao perigo" data-excluir="${origem}:${uid}">Excluir</button>`);
}

// ---------- Formulário de tarefa (com vínculo) e de lembrete ----------
const VINCULOS = { materia: 'Matéria', rice: 'RICE', nota: 'Nota', nenhum: 'Nada' };
const ORIGEM_DO_VINCULO = { materia: 'atividade', rice: 'tarefa_rice', nota: 'tarefa_avulsa', nenhum: 'tarefa_avulsa' };

function opcoesMaterias(sel) {
  const ordem = { cursando: 0, pendente: 1, concluido: 2 };
  const ms = Dados.lista('materia').map((m) => {
    const s = Dados.obter('semestre', m.semestre_id);
    const f = s && Dados.obter('faculdade', s.faculdade_id);
    return { m, rot: `${m.nome}${f ? ` · ${f.nome}` : ''}`, o: ordem[m.status] ?? 3 };
  }).sort((a, b) => a.o - b.o || a.rot.localeCompare(b.rot, 'pt-BR'));
  return ms.map(({ m, rot }) => `<option value="${m.uid}" ${m.uid === sel ? 'selected' : ''}>${esc(rot)}${m.status === 'concluido' ? ' (concluída)' : ''}</option>`).join('');
}
function opcoesRices(sel) {
  return Dados.lista('projeto').sort((a, b) => (a.status === 'passado') - (b.status === 'passado') || a.nome.localeCompare(b.nome, 'pt-BR')).map((p) => {
    const rs = Dados.filhos('rice', 'projeto_id', p.uid).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    if (!rs.length) return '';
    return `<optgroup label="${esc(p.nome)}">${rs.map((r) => `<option value="${r.uid}" ${r.uid === sel ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}</optgroup>`;
  }).join('');
}
function opcoesNotas(sel) {
  return Dados.lista('nota').sort((a, b) => String(b.atualizada_em).localeCompare(String(a.atualizada_em))).map((n) => {
    const c = Dados.obter('colecao', n.colecao_id);
    return `<option value="${n.uid}" ${n.uid === sel ? 'selected' : ''}>${esc(`${c?.emoji ?? ''} ${n.titulo}`.trim())}</option>`;
  }).join('');
}

// item: { origem, uid } para editar; senão cria. pre: { data, vinculo, notaUid, titulo }
function abrirFormTarefa({ origem = null, uid = null, data = null, vinculo = null, notaUid = null, titulo = '' } = {}) {
  if (origem === 'lembrete') return abrirFormLembrete({ uid });
  const reg = origem ? Dados.obter(TABELA_DA_ORIGEM[origem], uid) : null;
  const v = reg
    ? (origem === 'atividade' ? 'materia' : origem === 'tarefa_rice' ? 'rice' : reg.nota_id ? 'nota' : 'nenhum')
    : (vinculo ?? estado.ultimoVinculo);
  const f = {
    titulo: reg?.titulo ?? titulo, descricao: reg?.descricao ?? '', data: reg?.data ?? data ?? hojeIso(), hora: reg?.hora ?? '',
    tipo: reg?.tipo ?? 'tarefa', materia: reg?.materia_id ?? null, rice: reg?.rice_id ?? null, nota: reg?.nota_id ?? notaUid,
  };
  const h = hojeIso();
  abrirSheet(`
    <form id="formTarefa" autocomplete="off">
      <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${reg ? 'Editar tarefa' : 'Nova tarefa'}</b><button type="submit" style="font-weight:700">${reg ? 'Salvar' : 'Criar'}</button></div>
      <input class="campo-titulo" name="titulo" placeholder="O que precisa ser feito?" value="${esc(f.titulo)}" maxlength="200" required>
      <textarea class="campo-desc" name="descricao" placeholder="Descrição" rows="2" maxlength="5000">${esc(f.descricao)}</textarea>
      <div class="rotulo">Vincular a</div>
      <div class="seg" data-vinculos>${Object.entries(VINCULOS).map(([k, r]) => `<button type="button" data-vinculo="${k}" class="${k === v ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div data-painel="materia">
        <select class="seletor" name="materia">${opcoesMaterias(f.materia) || '<option value="">Nenhuma matéria cadastrada</option>'}</select>
        <div class="tipos">${Object.entries(TIPOS).map(([k, r]) => `<button type="button" class="c-${k} ${k === f.tipo ? 'on' : ''}" data-tipo="${k}">${r}</button>`).join('')}</div>
      </div>
      <div data-painel="rice"><select class="seletor" name="rice">${opcoesRices(f.rice) || '<option value="">Nenhum RICE cadastrado</option>'}</select></div>
      <div data-painel="nota"><select class="seletor" name="nota">${opcoesNotas(f.nota) || '<option value="">Nenhuma nota</option>'}</select></div>
      <div data-painel="nenhum"><p class="sub" style="margin:0 2px 12px">Tarefa solta, sem matéria, RICE ou nota.</p></div>
      <div class="rotulo">Quando</div>
      <div class="datas">
        <button type="button" data-data="${h}">Hoje</button><button type="button" data-data="${somarDias(h, 1)}">Amanhã</button>
        <button type="button" data-data="${somarDias(h, ((8 - deIso(h).getDay()) % 7) || 7)}">Próx. segunda</button>
      </div>
      <div class="linha-campos"><input type="date" name="data" value="${esc(f.data)}" required><input type="time" name="hora" value="${esc(f.hora)}"></div>
      <input type="hidden" name="tipo" value="${esc(f.tipo)}"><input type="hidden" name="vinculo" value="${v}">
      <button class="botao" type="submit">${reg ? 'Salvar' : 'Criar tarefa'}</button>
    </form>`, { cheia: false });
  const form = $('#formTarefa');
  form.dataset.origem = origem ?? '';
  form.dataset.uid = uid ?? '';
  mostrarPainel(form, v);
  marcarData(form);
  if (!reg) setTimeout(() => form.titulo.focus(), 300);
}
function mostrarPainel(form, v) {
  form.vinculo.value = v;
  form.querySelectorAll('[data-vinculo]').forEach((b) => b.classList.toggle('on', b.dataset.vinculo === v));
  form.querySelectorAll('[data-painel]').forEach((p) => {
    p.hidden = p.dataset.painel !== v;
    p.querySelectorAll('select').forEach((s) => { s.disabled = p.hidden; });
  });
}
function marcarData(form) {
  form.querySelectorAll('[data-data]').forEach((b) => b.classList.toggle('on', b.dataset.data === form.data.value));
}

function salvarFormTarefa(form) {
  const v = form.vinculo.value;
  const fd = Object.fromEntries(new FormData(form));
  const titulo = fd.titulo.trim();
  if (!titulo) return toast('Escreva o título.', { erro: true });
  if (!fd.data) return toast('Escolha a data.', { erro: true });
  const base = { titulo, descricao: fd.descricao.trim() || null, data: fd.data, hora: fd.hora || null };
  const destino = ORIGEM_DO_VINCULO[v];
  let campos;
  if (v === 'materia') {
    if (!fd.materia) return toast('Escolha a matéria (cadastre no computador).', { erro: true });
    campos = { ...base, materia_id: fd.materia, tipo: fd.tipo };
  } else if (v === 'rice') {
    if (!fd.rice) return toast('Escolha o RICE.', { erro: true });
    campos = { ...base, rice_id: fd.rice };
  } else if (v === 'nota') {
    if (!fd.nota) return toast('Escolha a nota.', { erro: true });
    campos = { ...base, nota_id: fd.nota };
  } else campos = { ...base, nota_id: null };

  const origem = form.dataset.origem || null;
  const uid = form.dataset.uid || null;
  if (!origem) {
    // Criada a partir de uma nota de matéria/RICE: fica ligada à nota também.
    if (form.dataset.notaExtra && (v === 'materia' || v === 'rice')) campos.nota_id = form.dataset.notaExtra;
    Dados.salvar(destino, null, { ...campos, status: 'pendente' });
    estado.ultimoVinculo = v;
    localStorage.setItem('ag-vinculo', v);
    toast('Tarefa criada.');
  } else if (origem === destino) {
    Dados.salvar(destino, uid, campos);
    toast('Salvo.');
  } else {
    // Mudou o vínculo: cria no lugar novo (mantendo status e nota) e apaga o antigo, como no computador.
    const antiga = Dados.obter(TABELA_DA_ORIGEM[origem], uid);
    const extra = { status: antiga.status, criada_em: antiga.criada_em };
    if (destino !== 'tarefa_avulsa' && antiga.nota_id && !campos.nota_id) extra.nota_id = antiga.nota_id;
    Dados.salvar(destino, null, { ...extra, ...campos });
    Dados.excluir(TABELA_DA_ORIGEM[origem], uid);
    toast('Tarefa movida.');
  }
  fecharSheet();
}

function abrirFormLembrete({ uid = null, data = null } = {}) {
  const reg = uid ? Dados.obter('lembrete', uid) : null;
  const facs = Dados.lista('faculdade').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  if (!facs.length) return toast('Cadastre uma faculdade no computador primeiro.', { erro: true });
  const fac = reg?.faculdade_id ?? facs[0].uid;
  const materiasDa = (fu) => Dados.lista('materia').filter((m) => Dados.obter('semestre', m.semestre_id)?.faculdade_id === fu);
  const opMat = (fu, sel) => `<option value="">Nenhuma matéria</option>${materiasDa(fu).map((m) => `<option value="${m.uid}" ${m.uid === sel ? 'selected' : ''}>${esc(m.nome)}</option>`).join('')}`;
  abrirSheet(`
    <form id="formLembrete" autocomplete="off">
      <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${reg ? 'Editar lembrete' : '🔔 Novo lembrete'}</b><button type="submit" style="font-weight:700">Salvar</button></div>
      <input class="campo-titulo" name="titulo" placeholder="Lembrar de…" value="${esc(reg?.titulo ?? '')}" maxlength="200" required>
      <textarea class="campo-desc" name="descricao" placeholder="Descrição" rows="2" maxlength="5000">${esc(reg?.descricao ?? '')}</textarea>
      <div class="rotulo">Faculdade</div>
      <select class="seletor" name="faculdade">${facs.map((f) => `<option value="${f.uid}" ${f.uid === fac ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}</select>
      <select class="seletor" name="materia">${opMat(fac, reg?.materia_id)}</select>
      <div class="rotulo">Data</div>
      <div class="linha-campos" style="grid-template-columns:1fr"><input type="date" name="data" value="${esc(reg?.data ?? data ?? hojeIso())}" required></div>
      <button class="botao" type="submit">Salvar lembrete</button>
    </form>`);
  const form = $('#formLembrete');
  form.dataset.uid = uid ?? '';
  form.faculdade.addEventListener('change', () => { form.materia.innerHTML = opMat(form.faculdade.value, null); });
}
function salvarFormLembrete(form) {
  const fd = Object.fromEntries(new FormData(form));
  if (!fd.titulo.trim()) return toast('Escreva o título.', { erro: true });
  const campos = { titulo: fd.titulo.trim(), descricao: fd.descricao.trim() || null, faculdade_id: fd.faculdade, materia_id: fd.materia || null, data: fd.data };
  const uid = form.dataset.uid || null;
  Dados.salvar('lembrete', uid, uid ? campos : { ...campos, status: 'pendente' });
  toast(uid ? 'Salvo.' : 'Lembrete criado.');
  fecharSheet();
}

function abrirEscolhaNovo(data) {
  abrirSheet(`
    <div class="sheet-topo"><button data-fechar>Cancelar</button><b>Adicionar</b><span></span></div>
    <div class="lista-sheet">
      <button data-novo-tipo="tarefa">☑️ Tarefa <small>›</small></button>
      <button data-novo-tipo="lembrete">🔔 Lembrete <small>›</small></button>
    </div>`);
  sheet.dataset.dataNovo = data ?? '';
}

// ---------- Eventos ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button, [data-item], [data-dia]');
  if (!t) return;
  const d = t.dataset;
  if (d.aba) return irPara(d.aba);
  if ('fechar' in d) return fecharSheet();
  if (d.concluir) {
    e.stopPropagation();
    const [o, u] = d.concluir.split(':');
    alternarConclusao(o, u, t);
    if (sheetAberta() && !t.closest('.grupo')) setTimeout(fecharSheet, 300);
    return;
  }
  if (d.item) { const [o, u] = d.item.split(':'); return abrirDetalhe(o, u); }
  if ('reagendar' in d) return reagendarAtrasadas();
  if (d.nova) return abrirEscolhaNovo(d.nova);
  if (d.novoTipo) {
    const data = sheet.dataset.dataNovo || null;
    return d.novoTipo === 'tarefa' ? abrirFormTarefa({ data }) : abrirFormLembrete({ data });
  }
  if (d.editar) { const [o, u] = d.editar.split(':'); return abrirFormTarefa({ origem: o, uid: u }); }
  if (d.excluir) {
    const [o, u] = d.excluir.split(':');
    if (!confirm('Excluir este item? Ele some também do computador.')) return;
    Dados.excluir(TABELA_DA_ORIGEM[o], u);
    fecharSheet();
    return toast('Excluído.');
  }
  if (d.abrirNota) { fecharSheet(); irPara('notas'); return Notas.abrir(d.abrirNota); }
  if (d.vinculo) return mostrarPainel(t.form, d.vinculo);
  if (d.tipo && t.form) {
    t.form.tipo.value = d.tipo;
    t.form.querySelectorAll('[data-tipo]').forEach((b) => b.classList.toggle('on', b === t));
    return;
  }
  if (d.data && t.form) { t.form.data.value = d.data; return marcarData(t.form); }
  if (d.dia) { estado.diaAgenda = d.dia; estado.mesAgenda = d.dia.slice(0, 7); return renderAgenda(); }
  if (d.modo) { estado.modoAgenda = d.modo; return renderAgenda(); }
  if (d.mes) {
    if (estado.modoAgenda === 'semana') estado.diaAgenda = somarDias(estado.diaAgenda, 7 * Number(d.mes));
    else {
      const [a, m] = estado.mesAgenda.split('-').map(Number);
      const nd = new Date(a, m - 1 + Number(d.mes), 1);
      estado.diaAgenda = iso(nd);
    }
    estado.mesAgenda = estado.diaAgenda.slice(0, 7);
    return renderAgenda();
  }
  if ('irHoje' in d) { estado.diaAgenda = hojeIso(); estado.mesAgenda = estado.diaAgenda.slice(0, 7); return renderAgenda(); }
  if ('sincronizar' in d) { Dados.sincronizar(); return renderMais(); }
  if (d.tema) { localStorage.setItem('ag-tema', d.tema); aplicarTema(); return renderMais(); }
  if ('sair' in d) {
    if (!confirm('Sair da conta neste celular?')) return;
    Dados.sair().then(() => location.reload());
  }
});
document.addEventListener('change', (e) => {
  if (e.target.name === 'data' && e.target.form?.id === 'formTarefa') marcarData(e.target.form);
});
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.id === 'formTarefa') { e.preventDefault(); salvarFormTarefa(f); }
  if (f.id === 'formLembrete') { e.preventDefault(); salvarFormLembrete(f); }
});
$('#fab').addEventListener('click', () => {
  if (estado.aba === 'notas') return Notas.nova();
  if (estado.aba === 'projetos') return abrirFormTarefa({ vinculo: 'rice' });
  if (estado.aba === 'agenda') return abrirEscolhaNovo(estado.diaAgenda);
  abrirFormTarefa();
});

// ---------- Início ----------
async function iniciarApp() {
  $('#telaLogin').hidden = true;
  $('#telaApp').hidden = false;
  irPara(estado.aba);
  Dados.sincronizar();
}
Dados.aoMudar((tipo) => {
  if ($('#telaApp').hidden) return;
  if (tipo === 'status') {
    const chip = conteudo.querySelector('.sync-chip');
    if (chip) chip.outerHTML = chipSync();
    if (estado.aba === 'mais' && !sheetAberta()) renderMais();
    return;
  }
  // Não redesenha a nota que está sendo editada.
  if (Notas.editando()) return;
  renderizar();
});

$('#formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = $('#lBotao');
  b.disabled = true;
  b.textContent = 'Entrando…';
  try {
    await Dados.entrar($('#lEmail').value, $('#lSenha').value);
    b.textContent = 'Baixando seus dados…';
    await Dados.sincronizar();
    iniciarApp();
  } catch (erro) {
    toast(erro.message, { erro: true });
  } finally {
    b.disabled = false;
    b.textContent = 'Entrar';
  }
});

aplicarTema();
// Volta ao app (ou reabre): busca o que mudou no computador.
document.addEventListener('visibilitychange', () => { if (!document.hidden && Dados.usuario) Dados.sincronizar(); });
window.addEventListener('online', () => Dados.usuario && Dados.sincronizar());
setInterval(() => { if (!document.hidden && Dados.usuario) Dados.sincronizar(); }, 60 * 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

window.addEventListener('DOMContentLoaded', async () => {
  try {
    const u = await Dados.iniciar();
    if (u) iniciarApp();
    else $('#telaLogin').hidden = false;
  } catch (erro) {
    $('#telaLogin').hidden = false;
    toast(erro.message, { erro: true });
  }
});
