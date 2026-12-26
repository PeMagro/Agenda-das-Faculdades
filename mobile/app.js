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
const STATUS_RICE = { on_hold: 'On hold', in_progress: 'In progress', blocked: 'Blocked', review: 'Review', functional_test: 'Functional Test', completed: 'Completed' };
const TIPOS_RICE = { rpt: 'RPT', int: 'INT', cnv: 'CNV', ext: 'EXT' };
const PRIORIDADES = { 1: 'P1', 2: 'P2', 3: 'P3' };
const REPETICOES = { diaria: 'Todo dia', dias_uteis: 'Dias úteis (seg a sex)', semanal: 'Toda semana', quinzenal: 'A cada 2 semanas', mensal: 'Todo mês' };
const REPETICOES_CURTAS = { diaria: 'diária', dias_uteis: 'dias úteis', semanal: 'semanal', quinzenal: 'quinzenal', mensal: 'mensal' };
const DIAS_AULA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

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
// Próxima data de uma tarefa que se repete (igual ao computador): nunca cai no passado.
function proximaData(data, repetir, hoje = hojeIso()) {
  const avancar = (txt) => {
    const d = deIso(txt);
    if (repetir === 'diaria') d.setDate(d.getDate() + 1);
    else if (repetir === 'dias_uteis') { do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6); }
    else if (repetir === 'semanal') d.setDate(d.getDate() + 7);
    else if (repetir === 'quinzenal') d.setDate(d.getDate() + 14);
    else if (repetir === 'mensal') {
      const dia = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    }
    return iso(d);
  };
  let n = avancar(data);
  for (let i = 0; n < hoje && i < 2000; i++) n = avancar(n);
  return n;
}

// Média ponderada das provas/trabalhos de uma matéria (igual ao computador).
function calcularMedia(avaliacoes, minima) {
  const alvo = minima ?? 6;
  let somaNotas = 0; let pesoComNota = 0; let pesoSemNota = 0;
  for (const a of avaliacoes) {
    const peso = a.peso ?? 1;
    if (a.nota_obtida != null) { somaNotas += a.nota_obtida * peso; pesoComNota += peso; } else pesoSemNota += peso;
  }
  const media = pesoComNota ? somaNotas / pesoComNota : null;
  const pesoTotal = pesoComNota + pesoSemNota;
  let precisa = null;
  if (pesoSemNota > 0 && pesoTotal > 0) precisa = Math.max(0, (alvo * pesoTotal - somaNotas) / pesoSemNota);
  const situacao = !avaliacoes.length ? 'sem_avaliacoes'
    : pesoSemNota === 0 ? (media >= alvo ? 'aprovado' : 'abaixo')
      : precisa === 0 ? 'garantido' : 'em_andamento';
  return { media, precisa, minima: alvo, situacao, total: avaliacoes.length, comNota: avaliacoes.filter((a) => a.nota_obtida != null).length };
}
const numBR = (n) => (n == null ? '–' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
// "7,5" -> 7.5; vazio -> null; inválido -> undefined
function lerNumero(txt, { min = 0, max = 1000 } = {}) {
  const t = String(txt ?? '').trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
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
    itens.push({ origem: 'atividade', uid: a.uid, titulo: a.titulo, data: a.data, hora: a.hora, prioridade: a.prioridade, repetir: a.repetir, concluida: a.status === 'concluida', classe: `c-${a.tipo}`, tipo: TIPOS[a.tipo], onde: m?.nome, cor: corFaculdade(s?.faculdade_id), reg: a });
  }
  for (const l of Dados.lista('lembrete')) {
    const m = Dados.obter('materia', l.materia_id);
    itens.push({ origem: 'lembrete', uid: l.uid, titulo: l.titulo, data: l.data, hora: l.hora, concluida: l.status === 'concluida', classe: 'c-lembrete', tipo: '🔔 Lembrete', onde: m?.nome ?? Dados.obter('faculdade', l.faculdade_id)?.nome, cor: corFaculdade(l.faculdade_id), reg: l });
  }
  for (const t of Dados.lista('tarefa_rice')) {
    const r = Dados.obter('rice', t.rice_id);
    const p = r && Dados.obter('projeto', r.projeto_id);
    itens.push({ origem: 'tarefa_rice', uid: t.uid, titulo: t.titulo, data: t.data, hora: t.hora, prioridade: t.prioridade, repetir: t.repetir, concluida: t.status === 'concluida', classe: 'c-projeto', tipo: 'Projeto', onde: r?.nome, cor: p?.cor, reg: t });
  }
  // O due date dos RICEs não entra na agenda: vira um aviso na tela de Projetos (avisoPrazoRice).
  for (const t of Dados.lista('tarefa_avulsa')) {
    const n = Dados.obter('nota', t.nota_id);
    itens.push({ origem: 'tarefa_avulsa', uid: t.uid, titulo: t.titulo, data: t.data, hora: t.hora, prioridade: t.prioridade, repetir: t.repetir, concluida: t.status === 'concluida', classe: 'c-avulsa', tipo: n ? 'Nota' : 'Avulsa', onde: n?.titulo, reg: t });
  }
  // Mesma ordem do computador: data, prioridade (P1 primeiro, sem prioridade por último), hora, título.
  return itens.sort((a, b) => a.data.localeCompare(b.data)
    || (a.prioridade ?? 9) - (b.prioridade ?? 9)
    || (a.hora || '99').localeCompare(b.hora || '99')
    || String(a.titulo).localeCompare(String(b.titulo), 'pt-BR'));
}

// ---------- Aniversários (repetem todo ano; 29/02 aparece em 28/02 nos anos não bissextos) ----------
const ehBissexto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
function aniversariosNoDia(s) {
  const d = deIso(s);
  const dia = d.getDate();
  const mes = d.getMonth() + 1;
  const fev28 = mes === 2 && dia === 28 && !ehBissexto(d.getFullYear());
  return Dados.lista('aniversario').filter((a) => Number(a.mes) === mes && (Number(a.dia) === dia || (fev28 && Number(a.dia) === 29)))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
function linhaAniversario(a, ano) {
  const idade = a.ano ? ano - Number(a.ano) : null;
  return `
    <div class="linha c-aniversario" data-aniversario="${a.uid}">
      <span class="bolo" aria-hidden="true">🎂</span>
      <div><div class="l-titulo">${esc(a.nome)}</div><div class="l-meta"><span class="tipo">Aniversário</span>${idade ? ` · faz ${idade} anos` : ''}</div></div>
      <div></div>
    </div>`;
}
function abrirFormAniversario({ uid = null, data = null } = {}) {
  const reg = uid ? Dados.obter('aniversario', uid) : null;
  const base = deIso(data ?? hojeIso());
  const a = reg ?? { nome: '', dia: base.getDate(), mes: base.getMonth() + 1, ano: null, observacao: '' };
  abrirSheet(`
    <form id="formAniversario" autocomplete="off">
      <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${reg ? 'Editar aniversário' : '🎂 Novo aniversário'}</b><button type="submit" style="font-weight:700">Salvar</button></div>
      <input class="campo-titulo" name="nome" placeholder="Nome (ex.: Mãe)" value="${esc(a.nome)}" maxlength="120" required>
      <div class="rotulo">Data</div>
      <div class="linha-campos linha-aniv">
        <input name="dia" type="number" inputmode="numeric" min="1" max="31" value="${esc(a.dia)}" aria-label="Dia" required>
        <select class="seletor" name="mes" aria-label="Mês">${MESES.map((m, i) => `<option value="${i + 1}" ${i + 1 === Number(a.mes) ? 'selected' : ''}>${m}</option>`).join('')}</select>
        <input name="ano" type="number" inputmode="numeric" min="1900" max="${new Date().getFullYear()}" value="${esc(a.ano ?? '')}" placeholder="Ano" aria-label="Ano de nascimento (opcional)">
      </div>
      <p class="nota-rodape" style="margin:-4px 2px 12px">O ano é opcional (serve para mostrar a idade). O iPhone avisa no dia, às 8h.</p>
      <textarea class="campo-desc" name="observacao" placeholder="Observação (ex.: ideia de presente)" rows="2" maxlength="1000">${esc(a.observacao ?? '')}</textarea>
      <button class="botao" type="submit">Salvar aniversário</button>
    </form>`);
  $('#formAniversario').dataset.uid = uid ?? '';
  if (!reg) setTimeout(() => $('#formAniversario').nome.focus(), 300);
}
function salvarFormAniversario(form) {
  const nome = form.nome.value.trim();
  const dia = Number(form.dia.value);
  const mes = Number(form.mes.value);
  const anoTxt = form.ano.value.trim();
  const ano = anoTxt ? Number(anoTxt) : null;
  const maxDia = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
  if (!nome) return toast('Escreva o nome.', { erro: true });
  if (!Number.isInteger(dia) || dia < 1 || dia > maxDia) return toast('Dia inválido para esse mês.', { erro: true });
  if (ano !== null && (!Number.isInteger(ano) || ano < 1900 || ano > new Date().getFullYear())) return toast('Ano inválido.', { erro: true });
  if (ano !== null && dia === 29 && mes === 2 && !ehBissexto(ano)) return toast('Esse ano não teve 29 de fevereiro.', { erro: true });
  const uid = form.dataset.uid || null;
  Dados.salvar('aniversario', uid, { nome, dia, mes, ano, observacao: form.observacao.value.trim() || null });
  toast(uid ? 'Salvo.' : 'Aniversário criado.');
  fecharSheet();
}
function abrirDetalheAniversario(uid) {
  const a = Dados.obter('aniversario', uid);
  if (!a) return;
  const h = hojeIso();
  const noAno = (ano) => (Number(a.dia) === 29 && Number(a.mes) === 2 && !ehBissexto(ano) ? `${ano}-02-28` : `${ano}-${p2(a.mes)}-${p2(a.dia)}`);
  let proximo = noAno(Number(h.slice(0, 4)));
  if (proximo < h) proximo = noAno(Number(h.slice(0, 4)) + 1);
  const idade = a.ano ? Number(proximo.slice(0, 4)) - Number(a.ano) : null;
  abrirSheet(`
    <div class="sheet-topo"><button data-fechar>Fechar</button><b></b><button data-editar-aniversario="${uid}">Editar</button></div>
    <h2 style="margin:0 0 4px;font-size:22px">🎂 ${esc(a.nome)}</h2>
    <dl class="detalhe-meta">
      <dt>Data</dt><dd>${Number(a.dia)} de ${MESES[Number(a.mes) - 1]}${a.ano ? ` de ${a.ano}` : ''}</dd>
      <dt>Próximo</dt><dd>${proximo === h ? 'Hoje! 🎉' : esc(dataLonga(proximo))}${idade ? ` · faz ${idade} anos` : ''}</dd>
    </dl>
    ${a.observacao ? `<p class="detalhe-desc">${esc(a.observacao)}</p>` : ''}
    <button class="botao perigo" data-excluir-aniversario="${uid}">Excluir</button>`);
}

// ---------- Aviso próprio (vai para o iPhone, além dos avisos automáticos) ----------
// Formato: min:N (N min antes do horário; sem horário, antes das 9h) · dia:N (N dias antes, às 9h) · em:AAAA-MM-DDTHH:MM
const OPCOES_AVISO = [
  ['', 'Só os automáticos'], ['min:0', 'Na hora'], ['min:15', '15 min antes'], ['min:60', '1 h antes'],
  ['dia:1', '1 dia antes (9h)'], ['dia:2', '2 dias antes (9h)'], ['em', 'Escolher data e hora…'],
];
function campoAviso(valor) {
  const v = valor ?? '';
  const exato = v.startsWith('em:');
  return `
    <div class="rotulo">Avisar no iPhone</div>
    <select class="seletor" name="aviso" data-campo-aviso>${OPCOES_AVISO.map(([k, r]) => `<option value="${k}" ${(exato ? 'em' : v) === k ? 'selected' : ''}>${r}</option>`).join('')}</select>
    <input class="seletor" type="datetime-local" name="avisoEm" value="${exato ? esc(v.slice(3)) : ''}" aria-label="Data e hora do aviso" ${exato ? '' : 'hidden'}>`;
}
// Junta o select e a data/hora num valor só (undefined = faltou a data/hora).
function valorAviso(fd) {
  if (fd.aviso !== 'em') return fd.aviso || null;
  return fd.avisoEm ? `em:${fd.avisoEm.slice(0, 16)}` : undefined;
}
function textoAviso(v) {
  if (!v) return null;
  if (v.startsWith('em:')) return `${dataCurta(v.slice(3, 13))} às ${v.slice(14, 19)}`;
  return OPCOES_AVISO.find(([k]) => k === v)?.[1] ?? null;
}

function linhaItem(item, { mostrarData = false } = {}) {
  const atrasada = !item.concluida && item.data < hojeIso();
  const meta = [`<span class="tipo">${esc(item.tipo)}</span>`];
  if (item.prioridade && PRIORIDADES[item.prioridade]) meta.push(`<span class="prio prio-${item.prioridade}">🚩 ${PRIORIDADES[item.prioridade]}</span>`);
  if (item.hora) meta.push(esc(item.hora));
  if (item.repetir && REPETICOES_CURTAS[item.repetir]) meta.push(`🔁 ${REPETICOES_CURTAS[item.repetir]}`);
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
    <div class="topo-linha"><span class="sub" style="margin:8px 0 0">${esc(dataLonga(h))}</span><span class="topo-acoes">${chipSync()}<button class="btn-busca" data-buscar aria-label="Buscar">🔍</button></span></div>
    <h1 class="titulo">Tarefas</h1>
    <p class="sub">${hoje.filter((i) => !i.concluida).length} para hoje${atrasadas.length ? ` · <span style="color:var(--perigo)">${atrasadas.length} atrasada(s)</span>` : ''}</p>`;

  if (atrasadas.length) {
    html += `<div class="secao-cab vermelho"><h3>Atrasadas <small>${atrasadas.length}</small></h3><button data-reagendar>Reagendar p/ hoje</button></div>
      <div class="grupo">${atrasadas.map((i) => linhaItem(i, { mostrarData: true })).join('')}</div>`;
  }
  html += `<div class="secao-cab"><h3>Hoje <small>${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)}</small></h3></div>
    <div class="grupo">${aniversariosNoDia(h).map((a) => linhaAniversario(a, d.getFullYear())).join('')}${hoje.map((i) => linhaItem(i)).join('')}<button class="adicionar" data-nova="${h}">Adicionar tarefa</button></div>`;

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
    const classes = [...new Set(doDia.map((i) => i.classe))];
    if (aniversariosNoDia(s).length) classes.unshift('c-aniversario');
    const pontos = classes.slice(0, 3).map((c) => `<i class="${c}"></i>`).join('');
    celulas += `<button data-dia="${s}" class="${d.getMonth() !== mes - 1 && estado.modoAgenda === 'mes' ? 'fora' : ''} ${s === h ? 'hoje' : ''} ${s === estado.diaAgenda ? 'sel' : ''}">${d.getDate()}<div class="pontos">${pontos}</div></button>`;
  }
  const doDia = porDia.get(estado.diaAgenda) ?? [];
  const titulo = estado.modoAgenda === 'semana'
    ? `${MESES[deIso(estado.diaAgenda).getMonth()]} ${deIso(estado.diaAgenda).getFullYear()}`
    : `${MESES[mes - 1]} ${ano}`;
  conteudo.innerHTML = `
    <div class="topo-linha"><h1 class="titulo">Agenda</h1><span class="topo-acoes">${chipSync()}<button class="btn-busca" data-buscar aria-label="Buscar">🔍</button></span></div>
    <div class="seg" style="margin-top:8px"><button data-modo="semana" class="${estado.modoAgenda === 'semana' ? 'on' : ''}">Semana</button><button data-modo="mes" class="${estado.modoAgenda === 'mes' ? 'on' : ''}">Mês</button></div>
    <div class="mes-nav"><button data-mes="-1" aria-label="Anterior">‹</button><b>${esc(titulo)}</b><span><button class="hoje-btn" data-ir-hoje>Hoje</button><button data-mes="1" aria-label="Próximo">›</button></span></div>
    <div class="cal">${celulas}</div>
    <p class="dia-cab"><b>${esc(dataCurta(estado.diaAgenda))}</b> · ${esc(dataLonga(estado.diaAgenda))}</p>
    <div class="grupo">${aniversariosNoDia(estado.diaAgenda).map((a) => linhaAniversario(a, deIso(estado.diaAgenda).getFullYear())).join('')}${doDia.map((i) => linhaItem(i)).join('')}<button class="adicionar" data-nova="${estado.diaAgenda}">Adicionar neste dia</button></div>`;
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
  const aguardando = Dados.lista('mensagem').filter((m) => m.aguardando).length;
  const cursando = Dados.lista('semestre').filter((x) => x.status === 'cursando').length;
  const item = (icone, cor, rotulo, attr, detalhe = '') => `
    <button class="mais-item" ${attr}><span class="mais-ico" style="--m:${cor}">${ico(icone)}</span><span class="mais-rotulo">${rotulo}</span>${detalhe}${ico('seta', 'mais-seta')}</button>`;
  const sync = s.erro ? `<small class="vermelho">${esc(s.erro)}</small>` : s.sincronizando ? '<small>Sincronizando…</small>' : `<small class="verde">${esc(quandoFoi(s.ultimo))}</small>`;
  conteudo.innerHTML = `
    <h1 class="titulo">Mais</h1>
    <div class="conta" style="margin-top:12px"><div class="avatar">${esc((u.email || '?')[0].toUpperCase())}</div><div><b>${esc(u.email)}</b><small>Mesma conta do Minhas Finanças</small></div></div>

    <div class="mais-secao">Faculdade</div>
    <div class="grupo mais-grupo">
      ${item('painel', '#2563eb', 'Painel do semestre', 'data-ir="painel"', cursando ? `<small>${cursando} em curso</small>` : '')}
      ${item('faculdade', '#7c3aed', 'Faculdades e matérias', 'data-ir="faculdades"', `<small>${Dados.lista('materia').length} matéria(s)</small>`)}
      ${item('medias', '#059669', 'Notas e médias', 'data-medias=""')}
    </div>

    <div class="mais-secao">Claude</div>
    <div class="grupo mais-grupo">
      ${item('chat', '#d97706', 'Chats com o Claude', 'data-ir="chats"', aguardando ? `<small class="mais-badge">${aguardando} aguardando</small>` : `<small>${Dados.lista('agente').length} chat(s)</small>`)}
    </div>

    <div class="mais-secao">Ferramentas</div>
    <div class="grupo mais-grupo">
      ${item('buscar', '#0891b2', 'Buscar', 'data-buscar')}
      ${item('sino', '#dc2626', 'Avisos no iPhone', 'data-avisos')}
      ${item('calendario', '#db2777', 'Calendário do iPhone', 'data-calendario')}
    </div>

    <div class="mais-secao">App</div>
    <div class="grupo mais-grupo">
      <div class="mais-item"><span class="mais-ico" style="--m:#475569">${ico('tema')}</span><span class="mais-rotulo">Tema</span>
        <div class="seg" style="margin:0;min-width:180px">${['auto', 'claro', 'escuro'].map((t) => `<button data-tema="${t}" class="${tema === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
      ${item('sync', '#16a34a', 'Sincronização', 'data-sincronizar', `${sync}${s.pendentes ? `<small>· ${s.pendentes} p/ enviar</small>` : ''}`)}
    </div>
    <p class="nota-rodape">Sem internet o app continua funcionando; as alterações sobem quando a conexão voltar.</p>
    <div class="grupo mais-grupo"><button class="mais-item vermelho" data-sair><span class="mais-ico" style="--m:#dc2626">${ico('sair')}</span><span class="mais-rotulo">Sair da conta</span></button></div>`;
}
function aplicarTema() {
  const t = localStorage.getItem('ag-tema') || 'auto';
  if (t === 'auto') delete document.documentElement.dataset.tema;
  else document.documentElement.dataset.tema = t;
}

// ---------- Navegação ----------
const TELAS = {
  tarefas: renderTarefas, agenda: renderAgenda, notas: () => Notas.render(), projetos: () => Projetos.render(), mais: renderMais,
  painel: () => Faculdades.renderPainel(), faculdades: () => Faculdades.render(), chats: () => Chats.render(), chat: () => Chats.renderConversa(),
};
// Telas que ficam "dentro" do Mais (a aba Mais continua marcada e há um botão de voltar).
const SUBTELAS = { painel: 'mais', faculdades: 'mais', chats: 'mais', chat: 'chats' };
const ABAS = [['tarefas', 'Tarefas'], ['agenda', 'Agenda'], ['notas', 'Notas'], ['projetos', 'Projetos'], ['mais', 'Mais']];
function desenharAbas() {
  const ativa = estado.aba === 'chat' ? 'mais' : (SUBTELAS[estado.aba] ?? estado.aba);
  $('#abas').innerHTML = ABAS.map(([k, r]) => `<button data-aba="${k}" class="${k === ativa ? 'ativa' : ''}" ${k === ativa ? 'aria-current="page"' : ''}><span class="aba-ico">${ico(k)}</span>${r}</button>`).join('');
}
function ajustarFab() {
  $('#fab').hidden = ['mais', 'faculdades', 'chats', 'chat'].includes(estado.aba) || (estado.aba === 'notas' && Notas.aberta());
  document.body.classList.toggle('em-conversa', estado.aba === 'chat');
}
function renderizar() {
  const y = window.scrollY;
  TELAS[estado.aba]();
  if (estado.aba !== 'chat') window.scrollTo(0, y);
  ajustarFab();
}
function irPara(aba) {
  if (estado.aba === 'notas') Notas.salvar(); // texto da nota aberta que ainda não foi salvo
  estado.aba = aba;
  desenharAbas();
  TELAS[aba]();
  if (aba !== 'chat') window.scrollTo(0, 0);
  ajustarFab();
}
// Cabeçalho das subtelas: "‹ Mais" + título grande.
function cabecalhoSubtela(titulo, { voltar = 'mais', rotuloVoltar = 'Mais', acao = '' } = {}) {
  return `<div class="subtela-topo"><button class="voltar" data-ir="${voltar}">${ico('voltar')}${esc(rotuloVoltar)}</button>${acao}</div>
    <h1 class="titulo">${esc(titulo)}</h1>`;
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
    const proxima = definirStatus(TABELA_DA_ORIGEM[origem], uid, concluir ? 'concluida' : 'pendente');
    if (concluir) {
      toast(proxima ? `Concluída. A próxima ficou para ${dataCurta(proxima).toLowerCase()}.` : 'Concluída.', {
        acao: { rotulo: 'Desfazer', fn: () => definirStatus(TABELA_DA_ORIGEM[origem], uid, 'pendente') },
      });
    }
  };
  if (concluir && botao) {
    botao.classList.add('indo');
    setTimeout(fazer, 280);
  } else fazer();
}
// Muda o status; se a tarefa se repete, cria a próxima ao concluir e a remove ao reabrir (igual ao computador).
// Devolve a data da próxima, quando criada.
function definirStatus(tabela, uid, status) {
  const antes = Dados.obter(tabela, uid);
  if (!antes) return null;
  Dados.salvar(tabela, uid, { status });
  if (!antes.repetir || antes.status === status || tabela === 'lembrete') return null;
  const geradas = Dados.lista(tabela).filter((r) => r.gerada_de === uid);
  if (status === 'pendente') {
    geradas.filter((r) => r.status === 'pendente').forEach((r) => Dados.excluir(tabela, r.uid));
    return null;
  }
  if (geradas.length) return null;
  const data = proximaData(antes.data, antes.repetir);
  const { uid: _u, modificado_em: _m, status: _s, criada_em: _c, gerada_de: _g, nota_obtida: _n, ...copia } = antes;
  if (String(copia.aviso ?? '').startsWith('em:')) copia.aviso = null;
  Dados.salvar(tabela, null, { ...copia, data, status: 'pendente', gerada_de: uid });
  return data;
}

// Exclui com opção de desfazer (no lugar do "tem certeza?").
function excluirComDesfazer(tabela, uid, mensagem = 'Excluído.') {
  const foto = Dados.excluir(tabela, uid);
  toast(mensagem, { acao: { rotulo: 'Desfazer', fn: () => { Dados.restaurar(foto); toast('Restaurado.'); } } });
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
    reg.prioridade && PRIORIDADES[reg.prioridade] ? ['Prioridade', PRIORIDADES[reg.prioridade]] : null,
    reg.repetir && REPETICOES[reg.repetir] ? ['Repete', REPETICOES[reg.repetir]] : null,
    reg.aviso ? ['Aviso', textoAviso(reg.aviso)] : null,
    origem === 'atividade' && reg.tipo !== 'tarefa' ? ['Nota obtida', reg.nota_obtida != null ? `${numBR(reg.nota_obtida)} (peso ${numBR(reg.peso ?? 1)})` : `ainda não (peso ${numBR(reg.peso ?? 1)})`] : null,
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
    ${origem === 'atividade' ? `<button class="botao secundario" data-medias="${reg.materia_id}">📊 Notas e média da matéria</button>` : ''}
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
    prioridade: reg?.prioridade ?? '', repetir: reg?.repetir ?? '', peso: reg?.peso ?? null, notaObtida: reg?.nota_obtida ?? null,
    aviso: reg?.aviso ?? null,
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
        <div class="linha-campos campos-avaliacao" ${f.tipo === 'tarefa' ? 'hidden' : ''}>
          <input name="notaObtida" inputmode="decimal" placeholder="Nota obtida" value="${f.notaObtida != null ? esc(numBR(f.notaObtida)) : ''}" maxlength="6" aria-label="Nota obtida">
          <input name="peso" inputmode="decimal" placeholder="Peso (1)" value="${f.peso != null ? esc(numBR(f.peso)) : ''}" maxlength="6" aria-label="Peso na média">
        </div>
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
      <div class="rotulo">Prioridade</div>
      <div class="seg seg-prio">${[['', 'Sem'], ...Object.entries(PRIORIDADES)].map(([k, r]) => `<button type="button" data-prio="${k}" class="${k ? `prio-${k}` : ''} ${String(f.prioridade) === k ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="rotulo">Repetir</div>
      <select class="seletor" name="repetir"><option value="">Não repetir</option>${Object.entries(REPETICOES).map(([k, r]) => `<option value="${k}" ${k === f.repetir ? 'selected' : ''}>${r}</option>`).join('')}</select>
      ${campoAviso(f.aviso)}
      <input type="hidden" name="tipo" value="${esc(f.tipo)}"><input type="hidden" name="vinculo" value="${v}"><input type="hidden" name="prioridade" value="${esc(String(f.prioridade))}">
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
  const aviso = valorAviso(fd);
  if (aviso === undefined) return toast('Escolha a data e a hora do aviso.', { erro: true });
  const base = {
    titulo, descricao: fd.descricao.trim() || null, data: fd.data, hora: fd.hora || null,
    prioridade: fd.prioridade ? Number(fd.prioridade) : null, repetir: fd.repetir || null, aviso,
  };
  const destino = ORIGEM_DO_VINCULO[v];
  let campos;
  if (v === 'materia') {
    if (!fd.materia) return toast('Escolha a matéria (cadastre no computador).', { erro: true });
    campos = { ...base, materia_id: fd.materia, tipo: fd.tipo, peso: null, nota_obtida: null };
    if (fd.tipo !== 'tarefa') {
      const nota = lerNumero(fd.notaObtida, { max: 100 });
      const peso = lerNumero(fd.peso, { max: 100 });
      if (nota === undefined) return toast('Nota inválida (use números, ex.: 7,5).', { erro: true });
      if (peso === undefined || peso === 0) return toast('Peso inválido (use números maiores que zero).', { erro: true });
      Object.assign(campos, { nota_obtida: nota, peso });
    }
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
      <div class="rotulo">Quando</div>
      <div class="linha-campos"><input type="date" name="data" value="${esc(reg?.data ?? data ?? hojeIso())}" required><input type="time" name="hora" value="${esc(reg?.hora ?? '')}" aria-label="Hora (opcional)"></div>
      ${campoAviso(reg?.aviso)}
      <button class="botao" type="submit">Salvar lembrete</button>
    </form>`);
  const form = $('#formLembrete');
  form.dataset.uid = uid ?? '';
  form.faculdade.addEventListener('change', () => { form.materia.innerHTML = opMat(form.faculdade.value, null); });
}
function salvarFormLembrete(form) {
  const fd = Object.fromEntries(new FormData(form));
  if (!fd.titulo.trim()) return toast('Escreva o título.', { erro: true });
  const aviso = valorAviso(fd);
  if (aviso === undefined) return toast('Escolha a data e a hora do aviso.', { erro: true });
  const campos = { titulo: fd.titulo.trim(), descricao: fd.descricao.trim() || null, faculdade_id: fd.faculdade, materia_id: fd.materia || null, data: fd.data, hora: fd.hora || null, aviso };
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
      <button data-novo-tipo="aniversario">🎂 Aniversário <small>›</small></button>
    </div>`);
  sheet.dataset.dataNovo = data ?? '';
}

// ---------- Eventos ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button, [data-item], [data-dia], [data-aniversario]');
  if (!t) return;
  const d = t.dataset;
  if (d.aba) return irPara(d.aba);
  if (d.aniversario) return abrirDetalheAniversario(d.aniversario);
  if (d.editarAniversario) return abrirFormAniversario({ uid: d.editarAniversario });
  if (d.excluirAniversario) { fecharSheet(); return excluirComDesfazer('aniversario', d.excluirAniversario, 'Aniversário excluído.'); }
  if (d.ir) return irPara(d.ir);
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
    if (d.novoTipo === 'aniversario') return abrirFormAniversario({ data });
    return d.novoTipo === 'tarefa' ? abrirFormTarefa({ data }) : abrirFormLembrete({ data });
  }
  if (d.editar) { const [o, u] = d.editar.split(':'); return abrirFormTarefa({ origem: o, uid: u }); }
  if (d.excluir) {
    const [o, u] = d.excluir.split(':');
    fecharSheet();
    return excluirComDesfazer(TABELA_DA_ORIGEM[o], u, o === 'lembrete' ? 'Lembrete excluído.' : 'Tarefa excluída.');
  }
  if (d.abrirNota) { fecharSheet(); irPara('notas'); return Notas.abrir(d.abrirNota); }
  if (d.vinculo) return mostrarPainel(t.form, d.vinculo);
  if (d.tipo && t.form) {
    t.form.tipo.value = d.tipo;
    t.form.querySelectorAll('[data-tipo]').forEach((b) => b.classList.toggle('on', b === t));
    t.form.querySelector('.campos-avaliacao').hidden = d.tipo === 'tarefa';
    return;
  }
  if ('prio' in d && t.form) {
    t.form.prioridade.value = d.prio;
    t.form.querySelectorAll('[data-prio]').forEach((b) => b.classList.toggle('on', b === t));
    return;
  }
  if ('medias' in d) return d.medias ? abrirMateria(d.medias) : abrirMedias();
  if ('buscar' in d) return abrirBusca();
  if (d.resultado) { const [o, u] = d.resultado.split(':'); return abrirResultado(o, u); }
  if ('avisos' in d) return abrirAvisos();
  if ('calendario' in d) return abrirCalendario();
  if ('calendarioNovo' in d) return abrirCalendario({ novo: true });
  if ('avisoTeste' in d) return avisoTeste();
  if ('copiarCal' in d) return copiar(d.copiarCal);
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
  if (e.target.matches?.('[data-campo-aviso]')) {
    const em = e.target.form.avisoEm;
    em.hidden = e.target.value !== 'em';
    if (!em.hidden) em.focus();
  }
});
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.id === 'formTarefa') { e.preventDefault(); salvarFormTarefa(f); }
  if (f.id === 'formLembrete') { e.preventDefault(); salvarFormLembrete(f); }
  if (f.id === 'formAniversario') { e.preventDefault(); salvarFormAniversario(f); }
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
