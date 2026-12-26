const TIPOS = {
  tarefa: 'Tarefa',
  trabalho: 'Trabalho',
  prova: 'Prova',
};
const STATUS_CURSO = { pendente: 'Pendente', cursando: 'Cursando', concluido: 'Concluído' };
const STATUS_PROJETO = { atual: 'Atual', passado: 'Passado' };
const STATUS_RICE = { on_hold: 'On hold', in_progress: 'In progress', blocked: 'Blocked', review: 'Review', functional_test: 'Functional Test', completed: 'Completed' };
const TIPOS_RICE = { rpt: 'RPT', int: 'INT', cnv: 'CNV', ext: 'EXT' };
// Prioridade como no Todoist: P1 é a mais alta; sem prioridade = NULL.
const PRIORIDADES = { 1: 'P1', 2: 'P2', 3: 'P3' };
const REPETICOES = { diaria: 'Todo dia', dias_uteis: 'Dias úteis (seg a sex)', semanal: 'Toda semana', quinzenal: 'A cada 2 semanas', mensal: 'Todo mês' };
const REPETICOES_CURTAS = { diaria: 'diária', dias_uteis: 'dias úteis', semanal: 'semanal', quinzenal: 'quinzenal', mensal: 'mensal' };
const DIAS_AULA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MODELOS = {
  opus: { rotulo: 'Opus', descricao: 'mais capaz, consome mais do limite do plano' },
  sonnet: { rotulo: 'Sonnet', descricao: 'equilibrado' },
  haiku: { rotulo: 'Haiku', descricao: 'rápido, consome menos' },
};
const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const agora = new Date();
const estado = {
  ano: agora.getFullYear(),
  mes: agora.getMonth(),
  faculdadesOcultas: new Set(),
  projetosOcultos: new Set(),
  mostrarConcluidas: false,
  semestresAbertos: new Map(),
  ricesAbertos: new Map(),
  chatEnviando: false,
  chatImagens: [],
};

const TIPOS_IMAGEM = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGENS = 5;
const MAX_BYTES_IMAGEM = 5 * 1024 * 1024;

const conteudo = document.getElementById('conteudo');
const modal = document.getElementById('modal');
const modalCaixa = document.getElementById('modal-caixa');
const toast = document.getElementById('toast');

// ---------- Utilidades ----------

function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hojeISO = () => iso(new Date());
function dataDeISO(s) {
  const [a, m, d] = s.split('-').map(Number);
  return new Date(a, m - 1, d);
}
function formatarDataLonga(s) {
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(dataDeISO(s));
}
const diasEntre = (a, b) => Math.round((dataDeISO(b) - dataDeISO(a)) / 86400000);
const horaDe = (dataHora) => (dataHora ? dataHora.slice(11, 16) : '');

function textoPrazo(item) {
  if (item.status === 'concluida') return { texto: 'concluída', classe: '' };
  const d = diasEntre(hojeISO(), item.data);
  if (d < 0) return { texto: d === -1 ? 'atrasada 1 dia' : `atrasada ${-d} dias`, classe: 'atrasada' };
  if (d === 0) return { texto: 'hoje', classe: 'hoje' };
  if (d === 1) return { texto: 'amanhã', classe: '' };
  return { texto: `em ${d} dias`, classe: '' };
}

let toastTimer;
// acao opcional: { rotulo, fn } mostra um botão no aviso (ex.: "Desfazer").
function mostrarToast(mensagem, tipo = 'erro', acao = null) {
  toast.textContent = mensagem;
  if (acao) {
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'toast-acao';
    botao.textContent = acao.rotulo;
    botao.addEventListener('click', () => { toast.classList.add('oculto'); acao.fn(); }, { once: true });
    toast.append(botao);
  }
  toast.className = `toast ${tipo}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('oculto'), acao ? 7000 : tipo === 'erro' ? 6000 : 2500);
}

// Exclui e oferece "Desfazer" no aviso (o processo principal guarda o que foi apagado, com as cascatas).
async function excluirComDesfazer(metodo, id, mensagem) {
  const r = await chamar(metodo, id);
  await renderizar();
  mostrarToast(mensagem, 'ok', r?.desfazer ? {
    rotulo: 'Desfazer',
    fn: async () => {
      try {
        await window.api.desfazerExclusao(r.desfazer);
        mostrarToast('Restaurado.', 'ok');
      } catch (erro) { mostrarToast(erro.message); }
      renderizar();
    },
  } : null);
  return true;
}

async function chamar(metodo, args) {
  try {
    return await window.api.banco(metodo, args);
  } catch (erro) {
    mostrarToast(erro.message);
    throw erro;
  }
}

function pontoFaculdade(cor) {
  return `<i class="ponto" style="--cor:${esc(cor)}"></i>`;
}

// Markdown mínimo pras respostas do Claude: blocos de código, títulos, listas, negrito, código inline e links.
function renderizarMarkdown(texto) {
  const blocos = [];
  // \u0000 é o marcador interno dos blocos de código: remove do texto vindo de fora.
  let fonte = String(texto ?? '').replace(/\r\n/g, '\n').replace(/\u0000/g, '');
  fonte = fonte.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, codigo) => {
    blocos.push(`<pre><code>${esc(codigo.replace(/\n$/, ''))}</code></pre>`);
    return `\u0000${blocos.length - 1}\u0000`;
  });

  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  const linhas = fonte.split('\n');
  let html = '';
  let parag = [];
  let lista = null;
  const fecharParag = () => {
    if (parag.length) { html += `<p>${parag.map(inline).join('<br>')}</p>`; parag = []; }
  };
  const fecharLista = () => {
    if (lista) { html += `<${lista.tag}>${lista.itens.map((i) => `<li>${inline(i)}</li>`).join('')}</${lista.tag}>`; lista = null; }
  };

  for (const linha of linhas) {
    const bloco = linha.match(/^\u0000(\d+)\u0000$/);
    if (bloco) { fecharParag(); fecharLista(); html += blocos[Number(bloco[1])]; continue; }
    const titulo = linha.match(/^(#{1,3})\s+(.*)$/);
    if (titulo) { fecharParag(); fecharLista(); html += `<h${titulo[1].length + 1}>${inline(titulo[2])}</h${titulo[1].length + 1}>`; continue; }
    const itemNum = linha.match(/^\s*\d+[.)]\s+(.*)$/);
    const itemPonto = linha.match(/^\s*[-*•—]\s+(.*)$/);
    if (itemNum || itemPonto) {
      fecharParag();
      const tag = itemNum ? 'ol' : 'ul';
      if (!lista || lista.tag !== tag) { fecharLista(); lista = { tag, itens: [] }; }
      lista.itens.push((itemNum || itemPonto)[1]);
      continue;
    }
    if (!linha.trim()) { fecharParag(); fecharLista(); continue; }
    fecharLista();
    parag.push(linha);
  }
  fecharParag();
  fecharLista();
  return html;
}

// ---------- Tema ----------

function aplicarTema(tema) {
  if (tema === 'light' || tema === 'dark') document.documentElement.dataset.theme = tema;
  else delete document.documentElement.dataset.theme;
  localStorage.setItem('tema', tema);
  document.querySelectorAll('.tema-seletor button').forEach((b) => b.classList.toggle('ativo', b.dataset.tema === tema));
}

// ---------- Rotas ----------

function rotaAtual() {
  const partes = location.hash.replace(/^#\/?/, '').split('/');
  const nome = partes[0] || 'calendario';
  return { nome, parametro: partes[1] ? Number(partes[1]) : null };
}

async function renderizar() {
  const { nome, parametro } = rotaAtual();
  const rotaMenu = nome === 'proximas' ? 'tarefas' : nome;
  document.querySelectorAll('.menu a').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === rotaMenu));
  conteudo.classList.remove('chat-aberto', 'notas-aberto');
  switch (nome) {
    case 'tarefas':
    case 'proximas': return renderTarefas(); // 'proximas' = endereço antigo
    case 'painel': return renderPainel();
    case 'faculdades': return renderFaculdades();
    case 'projetos': return renderProjetos();
    case 'notas': return renderNotas(); // notas.js
    case 'chats': return parametro ? renderChat(parametro) : renderChats();
    default: return renderCalendario();
  }
}

// ---------- Calendário ----------

async function renderCalendario() {
  const { ano, mes } = estado;
  const deslocamento = new Date(ano, mes, 1).getDay();
  const inicio = iso(new Date(ano, mes, 1 - deslocamento));
  const fim = iso(new Date(ano, mes, 1 - deslocamento + 41));

  // O due date dos RICEs não entra no calendário: ele vira um aviso na tela de Projetos.
  const [atividades, lembretes, faculdades, tarefasRice, projetos, avulsas, aniversarios] = await Promise.all([
    chamar('listarAtividades', { inicio, fim }),
    chamar('listarLembretes', { inicio, fim }),
    chamar('listarFaculdades'),
    chamar('listarTarefasRice', { inicio, fim }),
    chamar('listarProjetos'),
    chamar('listarTarefasAvulsas', { inicio, fim }),
    chamar('listarAniversarios'),
  ]);

  const porDia = new Map();
  const adicionar = (item) => {
    const oculto = item.origem === 'rice' ? estado.projetosOcultos.has(item.projeto_id) : estado.faculdadesOcultas.has(item.faculdade_id);
    if (oculto) return;
    if (!porDia.has(item.data)) porDia.set(item.data, []);
    porDia.get(item.data).push(item);
  };
  lembretes.forEach(adicionar);
  atividades.forEach(adicionar);
  tarefasRice.forEach((t) => adicionar({ ...t, origem: 'rice' }));
  avulsas.forEach((t) => adicionar({ ...t, origem: 'avulsa' }));

  const hoje = hojeISO();
  let celulas = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(ano, mes, 1 - deslocamento + i);
    const chave = iso(d);
    const classes = ['dia', d.getMonth() !== mes ? 'fora' : '', chave === hoje ? 'hoje' : ''].join(' ');
    const itens = aniversariosDoDia(aniversarios, d).map((a) => chipAniversario(a, d.getFullYear())).join('') + (porDia.get(chave) ?? [])
      .map((it) => (it.origem === 'avulsa' ? chipTarefaAvulsa(it) : it.origem === 'rice' ? chipTarefaRice(it) : it.tipo ? chipAtividade(it) : chipLembrete(it)))
      .join('');
    celulas += `
      <div class="${classes}" data-dia="${chave}">
        <div class="dia-topo">
          <span class="dia-num">${d.getDate()}</span>
          <span class="dia-botoes">
            <button class="dia-add" title="Novo lembrete neste dia" data-novo-lembrete="${chave}">🔔</button>
            <button class="dia-add" title="Nova atividade neste dia" data-nova="${chave}">+</button>
          </span>
        </div>
        <div class="dia-itens">${itens}</div>
      </div>`;
  }

  const filtros = faculdades.map((f) => `
    <button class="filtro ${estado.faculdadesOcultas.has(f.id) ? 'inativo' : ''}" data-filtro="${f.id}" title="Mostrar/ocultar">
      ${pontoFaculdade(f.cor)}${esc(f.nome)}
    </button>`).join('') + projetos.filter((p) => p.status !== 'passado').map((p) => `
    <button class="filtro ${estado.projetosOcultos.has(p.id) ? 'inativo' : ''}" data-filtro-projeto="${p.id}" title="Projeto: mostrar/ocultar">
      ${pontoFaculdade(p.cor)}${esc(p.nome)}
    </button>`).join('');

  conteudo.innerHTML = `
    <header class="topo">
      <div class="topo-titulo">
        <button class="btn btn-icone" data-acao="mes-anterior" title="Mês anterior">‹</button>
        <h1>${MESES[mes]} de ${ano}</h1>
        <button class="btn btn-icone" data-acao="mes-seguinte" title="Mês seguinte">›</button>
        <button class="btn" data-acao="hoje">Hoje</button>
      </div>
      <div class="filtros">${filtros}</div>
    </header>
    <div>
      <div class="semana-cabecalho">${DIAS_SEMANA.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="grade">${celulas}</div>
    </div>`;
}

// ---------- Aniversários (repetem todo ano; 29/02 aparece em 28/02 nos anos não bissextos) ----------
const ehBissexto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
function aniversariosDoDia(lista, d) {
  const dia = d.getDate();
  const mes = d.getMonth() + 1;
  const fev28 = mes === 2 && dia === 28 && !ehBissexto(d.getFullYear());
  return lista.filter((a) => a.mes === mes && (a.dia === dia || (fev28 && a.dia === 29)));
}
const idadeEm = (a, ano) => (a.ano ? ano - a.ano : null);
function chipAniversario(a, ano) {
  const idade = idadeEm(a, ano);
  return `
    <button class="chip tipo-aniversario" data-aniversario="${a.id}" title="Aniversário de ${esc(a.nome)}${idade ? ` (${idade} anos)` : ''}">
      <span class="chip-texto">🎂 ${esc(a.nome)}${idade ? ` <b>${idade}</b>` : ''}</span>
    </button>`;
}
function abrirFormularioAniversario({ aniversario, data } = {}) {
  const base = data ? dataDeISO(data) : new Date();
  const a = aniversario ?? { nome: '', dia: base.getDate(), mes: base.getMonth() + 1, ano: null, observacao: '' };
  abrirModal(`
    <h2>${a.id ? 'Editar aniversário' : '🎂 Novo aniversário'}</h2>
    <form data-form="aniversario" data-id="${a.id ?? ''}">
      <label>Nome <input type="text" name="nome" required maxlength="120" value="${esc(a.nome)}" placeholder="Ex.: Mãe, João da faculdade"></label>
      <div class="linha linha-3">
        <label>Dia <input type="number" name="dia" required min="1" max="31" value="${esc(a.dia)}"></label>
        <label>Mês
          <select name="mes">${MESES.map((m, i) => `<option value="${i + 1}" ${i + 1 === a.mes ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </label>
        <label>Ano (opcional) <input type="number" name="ano" min="1900" max="${new Date().getFullYear()}" value="${esc(a.ano ?? '')}" placeholder="Para mostrar a idade"></label>
      </div>
      <label>Observação (opcional) <textarea name="observacao" rows="2" maxlength="1000" placeholder="Ex.: ideia de presente">${esc(a.observacao ?? '')}</textarea></label>
      <p class="dica-form">Aparece no calendário todo ano. O iPhone avisa no dia, às 8h.</p>
      ${rodapeModal(a.id ? 'Salvar' : 'Criar')}
    </form>`);
  modalCaixa.querySelector('input[name="nome"]')?.focus();
}
async function abrirDetalheAniversario(id) {
  const a = await chamar('obterAniversario', id);
  const hoje = new Date();
  let proximo = new Date(hoje.getFullYear(), a.mes - 1, a.dia);
  if (a.dia === 29 && a.mes === 2 && !ehBissexto(proximo.getFullYear())) proximo = new Date(proximo.getFullYear(), 1, 28);
  if (iso(proximo) < hojeISO()) {
    proximo = new Date(hoje.getFullYear() + 1, a.mes - 1, a.dia);
    if (a.dia === 29 && a.mes === 2 && !ehBissexto(proximo.getFullYear())) proximo = new Date(proximo.getFullYear(), 1, 28);
  }
  const idade = idadeEm(a, proximo.getFullYear());
  const quando = iso(proximo) === hojeISO() ? 'é hoje! 🎉' : `em ${formatarDataLonga(iso(proximo))}`;
  abrirModal(`
    <div class="detalhe tipo-aniversario">
      <div><span class="badge tipo-aniversario">Aniversário</span></div>
      <h2>🎂 ${esc(a.nome)}</h2>
      <p class="detalhe-data">📅 <span>${a.dia} de ${MESES[a.mes - 1]}${a.ano ? ` de ${a.ano}` : ''}</span></p>
      <p class="detalhe-data">${idade ? `Faz ${idade} anos ` : 'Próximo aniversário '}${quando}</p>
      ${a.observacao ? `<div class="detalhe-descricao">${esc(a.observacao)}</div>` : ''}
      <div class="modal-acoes">
        <button class="btn btn-perigo" data-aniversario-excluir="${a.id}">Excluir</button>
        <span class="espaco"></span>
        <button class="btn" data-aniversario-editar="${a.id}">Editar</button>
      </div>
    </div>`);
}

function chipAtividade(a) {
  return `
    <button class="chip tipo-${a.tipo} ${a.status === 'concluida' ? 'concluida' : ''}" data-atividade="${a.id}"
            title="${esc(TIPOS[a.tipo])}: ${esc(a.titulo)} · ${esc(a.materia_nome)} (${esc(a.faculdade_nome)})">
      ${pontoFaculdade(a.faculdade_cor)}
      <span class="chip-texto">${a.hora ? `<b>${esc(a.hora)}</b> ` : ''}${esc(a.titulo)}</span>
    </button>`;
}

function chipLembrete(l) {
  return `
    <button class="chip lembrete tipo-lembrete ${l.status === 'concluida' ? 'concluida' : ''}" data-lembrete="${l.id}"
            title="Lembrete: ${esc(l.titulo)} (${esc(l.faculdade_nome)}${l.materia_nome ? ` · ${esc(l.materia_nome)}` : ''})">
      ${pontoFaculdade(l.faculdade_cor)}
      <span class="chip-texto">🔔 ${l.hora ? `<b>${esc(l.hora)}</b> ` : ''}${esc(l.titulo)}</span>
    </button>`;
}

function chipTarefaRice(t) {
  return `
    <button class="chip tipo-projeto ${t.status === 'concluida' ? 'concluida' : ''}" data-tarefa-rice="${t.id}"
            title="Projeto ${esc(t.projeto_nome)} · RICE ${esc(t.rice_nome)}: ${esc(t.titulo)}">
      ${pontoFaculdade(t.projeto_cor)}
      <span class="chip-texto">${t.hora ? `<b>${esc(t.hora)}</b> ` : ''}${esc(t.titulo)}</span>
    </button>`;
}

// Aviso de prazo do RICE: só quando faltam 3, 2 ou 1 dia(s) para o due date (e o RICE não está Completed).
function avisoPrazoRice(r) {
  if (!r.due_date || r.status === 'completed') return null;
  const dias = diasEntre(hojeISO(), r.due_date);
  if (dias < 1 || dias > 3) return null;
  return { dias, texto: dias === 1 ? 'Falta 1 dia para o prazo' : `Faltam ${dias} dias para o prazo` };
}

// Prefixa o tipo, a menos que o nome já comece com ele (ex.: "INT-01 Catracas").
function rotuloRice(r) {
  if (!r.tipo || r.nome.toUpperCase().startsWith(TIPOS_RICE[r.tipo])) return r.nome;
  return `${TIPOS_RICE[r.tipo]} · ${r.nome}`;
}


// ---------- Tarefas (inspirada no Todoist: Atrasadas, Hoje e Próximos dias) ----------

const DIAS_SEMANA_LONGOS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const dataCurta = (s) => { const d = dataDeISO(s); return `${d.getDate()} ${MESES_CURTOS[d.getMonth()]}`; };
const origemDe = (item) => item.origem ?? (item.tipo ? 'atividade' : 'lembrete');

// Último dia mostrado em "Próximos dias": fim do mês atual, ou do mês seguinte a partir do dia 25.
function fimJanelaTarefas(hoje = new Date()) {
  const meses = hoje.getDate() >= 25 ? 2 : 1;
  return iso(new Date(hoje.getFullYear(), hoje.getMonth() + meses, 0));
}

async function renderTarefas() {
  const [atividades, lembretes, tarefasRice, avulsas] = await Promise.all([
    chamar('listarPendentes'), chamar('listarLembretesPendentes'), chamar('listarTarefasRicePendentes'),
    chamar('listarTarefasAvulsasPendentes'),
  ]);
  const concluidas = estado.mostrarConcluidas
    ? await Promise.all([
      chamar('listarConcluidasRecentes', { limite: 30 }),
      chamar('listarTarefasRiceConcluidasRecentes', { limite: 30 }),
      chamar('listarTarefasAvulsasConcluidasRecentes', { limite: 30 }),
    ]).then(([ativs, tarefas, soltas]) => [
      ...ativs,
      ...tarefas.map((t) => ({ ...t, origem: 'rice' })),
      ...soltas.map((t) => ({ ...t, origem: 'avulsa' })),
    ].sort((a, b) => b.data.localeCompare(a.data)))
    : [];

  const hoje = hojeISO();
  const fimJanela = fimJanelaTarefas();
  const pendentes = [...atividades, ...lembretes, ...tarefasRice.map((t) => ({ ...t, origem: 'rice' })),
    ...avulsas.map((t) => ({ ...t, origem: 'avulsa' }))]
    .sort(compararItens);
  const atrasadas = pendentes.filter((i) => i.data < hoje);
  const deHoje = pendentes.filter((i) => i.data === hoje);
  const proximos = pendentes.filter((i) => i.data > hoje && i.data <= fimJanela);
  const depois = pendentes.filter((i) => i.data > fimJanela);
  estado.tarefasAtrasadas = atrasadas; // usado pelo botão "Reagendar"

  const porDia = new Map();
  for (const item of proximos) {
    if (!porDia.has(item.data)) porDia.set(item.data, []);
    porDia.get(item.data).push(item);
  }

  const agoraD = new Date();
  const resumo = [
    `${DIAS_SEMANA_LONGOS[agoraD.getDay()]}, ${agoraD.getDate()} de ${MESES[agoraD.getMonth()]}`,
    deHoje.length ? `${deHoje.length} para hoje` : 'nada para hoje',
    atrasadas.length ? `<span class="resumo-atrasadas">${atrasadas.length} atrasada(s)</span>` : '',
  ].filter(Boolean).join(' · ');

  conteudo.innerHTML = `
    <div class="tarefas">
      <header class="tarefas-topo">
        <div>
          <h1>Tarefas</h1>
          <p class="tarefas-resumo">${resumo}</p>
        </div>
        <button class="btn btn-pequeno" data-acao="alternar-concluidas">${estado.mostrarConcluidas ? 'Ocultar concluídas' : 'Mostrar concluídas'}</button>
      </header>

      ${atrasadas.length ? `
        <section class="tarefas-secao atrasadas">
          <div class="tarefas-secao-cab">
            <h2>Atrasadas <span class="tarefas-contagem">${atrasadas.length}</span></h2>
            <button class="tarefas-link" data-acao="reagendar-atrasadas" title="Muda a data de todas as atrasadas para hoje">Reagendar para hoje</button>
          </div>
          ${atrasadas.map((i) => linhaTarefa(i, { mostrarData: true })).join('')}
        </section>` : ''}

      <section class="tarefas-secao hoje">
        <div class="tarefas-secao-cab">
          <h2>Hoje <span class="tarefas-sub">${dataCurta(hoje)} · ${DIAS_SEMANA_LONGOS[agoraD.getDay()]}</span> ${deHoje.length ? `<span class="tarefas-contagem">${deHoje.length}</span>` : ''}</h2>
        </div>
        ${deHoje.length ? deHoje.map((i) => linhaTarefa(i)).join('') : `<div class="tarefas-vazio">${atrasadas.length ? 'Nada marcado para hoje. Que tal resolver as atrasadas?' : '🎉 Tudo em dia! Aproveite o dia.'}</div>`}
        ${botaoAdicionar(hoje)}
      </section>

      ${secaoProximos(hoje, fimJanela, porDia)}

      ${depois.length ? `
        <details class="tarefas-secao tarefas-depois" ${estado.tarefasDepoisAberto ? 'open' : ''} data-depois>
          <summary><h2>Mais adiante <span class="tarefas-contagem">${depois.length}</span></h2><span class="tarefas-sub">depois de ${dataCurta(fimJanela)}</span></summary>
          ${depois.map((i) => linhaTarefa(i, { mostrarData: true })).join('')}
        </details>` : ''}

      ${concluidas.length ? `
        <section class="tarefas-secao concluidas">
          <div class="tarefas-secao-cab"><h2>Concluídas recentemente <span class="tarefas-contagem">${concluidas.length}</span></h2></div>
          ${concluidas.map((i) => linhaTarefa(i, { mostrarData: true })).join('')}
        </section>` : ''}
    </div>`;
}

function secaoProximos(hoje, fimJanela, porDia) {
  const inicio = dataDeISO(hoje);
  const fim = dataDeISO(fimJanela);
  // Faixa de dias (como o "Em breve" do Todoist): clicar leva ao dia ou cria uma tarefa nele.
  let faixa = '';
  let blocos = '';
  let mesAtual = -1;
  for (let d = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 1); d <= fim; d.setDate(d.getDate() + 1)) {
    const chave = iso(d);
    const itens = porDia.get(chave) ?? [];
    if (d.getMonth() !== mesAtual) {
      mesAtual = d.getMonth();
      faixa += `<span class="faixa-mes">${MESES_CURTOS[mesAtual]}</span>`;
      const temNoMes = [...porDia.keys()].some((k) => dataDeISO(k).getMonth() === mesAtual);
      const titulo = mesAtual === inicio.getMonth() ? `Resto de ${MESES[mesAtual]}` : `${MESES[mesAtual]} de ${d.getFullYear()}`;
      blocos += `<h2 class="tarefas-mes">${titulo}</h2>${temNoMes ? '' : `<div class="tarefas-vazio">Nada marcado em ${MESES[mesAtual]} ainda.</div>`}`;
    }
    const fimDeSemana = d.getDay() === 0 || d.getDay() === 6;
    faixa += `
      <button class="faixa-dia ${itens.length ? 'tem' : ''} ${fimDeSemana ? 'fds' : ''}" ${itens.length ? `data-ir-dia="${chave}"` : `data-nova="${chave}"`}
              title="${itens.length ? `${itens.length} item(ns) em ${dataCurta(chave)}` : `Adicionar tarefa em ${dataCurta(chave)}`}">
        <span>${DIAS_SEMANA[d.getDay()].slice(0, 3)}</span><b>${d.getDate()}</b>${itens.length ? `<i>${itens.length}</i>` : ''}
      </button>`;
    if (!itens.length) continue;
    const dias = diasEntre(hoje, chave);
    blocos += `
      <div class="tarefas-dia" id="dia-${chave}">
        <h3 class="tarefas-dia-cab"><b>${dataCurta(chave)}</b> · ${dias === 1 ? 'Amanhã · ' : ''}${DIAS_SEMANA_LONGOS[d.getDay()]}</h3>
        ${itens.map((i) => linhaTarefa(i)).join('')}
        ${botaoAdicionar(chave)}
      </div>`;
  }
  if (!faixa) return '';
  return `
    <section class="tarefas-secao proximos">
      <div class="tarefas-secao-cab"><h2>Próximos dias <span class="tarefas-contagem">${[...porDia.values()].reduce((n, l) => n + l.length, 0)}</span></h2></div>
      <div class="faixa-dias">${faixa}</div>
      ${blocos}
    </section>`;
}

// Ordem dentro de cada dia: prioridade (P1 primeiro), depois hora, depois título.
function compararItens(a, b) {
  return a.data.localeCompare(b.data) || (a.prioridade ?? 9) - (b.prioridade ?? 9)
    || (a.hora ?? '99').localeCompare(b.hora ?? '99') || String(a.titulo ?? '').localeCompare(String(b.titulo ?? ''));
}

const botaoAdicionar = (data) => `<button class="tarefas-adicionar" data-nova="${data}"><span>+</span> Adicionar tarefa</button>`;

// Uma linha no estilo Todoist: círculo para concluir, título, detalhes embaixo e o "onde" à direita.
function linhaTarefa(item, { mostrarData = false } = {}) {
  const origem = origemDe(item);
  const concluida = item.status === 'concluida';
  const hoje = hojeISO();
  const atrasada = !concluida && item.data < hoje;
  let classeTipo, atributo, titulo, etiqueta, onde, cor;
  if (origem === 'atividade') {
    classeTipo = `tipo-${item.tipo}`; atributo = `data-atividade="${item.id}"`; titulo = esc(item.titulo);
    etiqueta = TIPOS[item.tipo]; onde = esc(item.materia_nome); cor = item.faculdade_cor;
  } else if (origem === 'lembrete') {
    classeTipo = 'tipo-lembrete'; atributo = `data-lembrete="${item.id}"`; titulo = `🔔 ${esc(item.titulo)}`;
    etiqueta = 'Lembrete'; onde = esc(item.materia_nome || item.faculdade_nome); cor = item.faculdade_cor;
  } else if (origem === 'avulsa') {
    classeTipo = 'tipo-avulsa'; atributo = `data-tarefa-avulsa="${item.id}"`; titulo = esc(item.titulo);
    etiqueta = item.nota_id ? 'Nota' : 'Avulsa'; onde = item.nota_id ? `📝 ${esc(item.nota_titulo)}` : 'Sem vínculo'; cor = null;
  } else if (origem === 'rice') {
    classeTipo = 'tipo-projeto'; atributo = `data-tarefa-rice="${item.id}"`; titulo = esc(item.titulo);
    etiqueta = 'Projeto'; onde = `${esc(item.projeto_nome)} · ${esc(item.rice_nome)}`; cor = item.projeto_cor;
  } else {
    classeTipo = 'tipo-projeto'; atributo = `data-rice-prazo="${item.id}"`; titulo = `🎯 ${esc(rotuloRice(item))}`;
    etiqueta = `Due date${item.rice_status ? ` · ${STATUS_RICE[item.rice_status]}` : ''}`; onde = esc(item.projeto_nome); cor = item.projeto_cor;
  }
  const descricao = String(item.descricao ?? '').split('\n').find((l) => l.trim()) ?? '';
  const meta = [
    mostrarData ? `<span class="tarefa-data ${atrasada ? 'atrasada' : ''}">📅 ${dataCurta(item.data)}</span>` : '',
    item.prioridade ? `<span class="tarefa-prio prio-${item.prioridade}" title="Prioridade ${PRIORIDADES[item.prioridade]}">🚩 ${PRIORIDADES[item.prioridade]}</span>` : '',
    item.hora ? `<span class="tarefa-hora">⏰ ${esc(item.hora)}</span>` : '',
    item.repetir ? `<span class="tarefa-repete" title="Repete: ${esc(REPETICOES[item.repetir] ?? '')}">🔁 ${esc(REPETICOES_CURTAS[item.repetir] ?? '')}</span>` : '',
    `<span class="tarefa-etiqueta">${esc(etiqueta)}</span>`,
    descricao ? `<span class="tarefa-desc">${esc(descricao)}</span>` : '',
  ].filter(Boolean).join('');
  return `
    <article class="tarefa ${classeTipo} ${concluida ? 'concluida' : ''} ${item.prioridade ? `prio-${item.prioridade}` : ''}" ${atributo}>
      <button class="tarefa-check" data-concluir-item="${origem}:${item.id}" ${concluida ? 'data-concluida="1"' : ''} ${origem === 'rice-due' && item.rice_status ? `data-status-anterior="${esc(item.rice_status)}"` : ''}
              title="${concluida ? 'Reabrir' : origem === 'rice-due' ? 'Marcar RICE como Completed' : `Concluir${item.prioridade ? ` (prioridade ${PRIORIDADES[item.prioridade]})` : ''}`}" aria-label="Concluir"></button>
      <div class="tarefa-corpo">
        <div class="tarefa-titulo">${titulo}</div>
        <div class="tarefa-meta">${meta}</div>
      </div>
      <span class="tarefa-onde" title="${onde}">${onde}${pontoFaculdade(cor)}</span>
    </article>`;
}

// statusAnterior: ao reabrir um RICE, volta para o status que ele tinha (padrão: In progress).
function definirConclusaoItem(origem, id, concluir, statusAnterior) {
  const status = concluir ? 'concluida' : 'pendente';
  if (origem === 'atividade') return chamar('definirStatusAtividade', { id, status });
  if (origem === 'lembrete') return chamar('definirStatusLembrete', { id, status });
  if (origem === 'rice') return chamar('definirStatusTarefaRice', { id, status });
  if (origem === 'avulsa') return chamar('definirStatusTarefaAvulsa', { id, status });
  const reaberto = statusAnterior && statusAnterior !== 'completed' && STATUS_RICE[statusAnterior] ? statusAnterior : 'in_progress';
  return chamar('definirStatusRice', { id, status: concluir ? 'completed' : reaberto });
}

async function concluirItemTarefa(botao) {
  const [origem, idTexto] = botao.dataset.concluirItem.split(':');
  const id = Number(idTexto);
  const reabrir = botao.dataset.concluida === '1';
  botao.closest('.tarefa')?.classList.add(reabrir ? 'reabrindo' : 'concluindo');
  const [resultado] = await Promise.all([definirConclusaoItem(origem, id, !reabrir), new Promise((r) => setTimeout(r, reabrir ? 0 : 320))]);
  await renderizar();
  if (!reabrir) {
    mostrarToast(resultado?.proximaData ? `Concluída. A próxima ficou para ${dataCurta(resultado.proximaData)}.` : 'Tarefa concluída.', 'ok', {
      rotulo: 'Desfazer',
      fn: async () => { await definirConclusaoItem(origem, id, false, botao.dataset.statusAnterior); renderizar(); },
    });
  }
}

async function reagendarAtrasadas() {
  const itens = (estado.tarefasAtrasadas ?? []).map((i) => ({ origem: origemDe(i), id: i.id, data: i.data }));
  if (!itens.length) return;
  const hoje = hojeISO();
  await chamar('reagendarItens', itens.map((i) => ({ ...i, data: hoje })));
  await renderizar();
  mostrarToast(`${itens.length} tarefa(s) reagendada(s) para hoje.`, 'ok', {
    rotulo: 'Desfazer',
    fn: async () => { await chamar('reagendarItens', itens); renderizar(); },
  });
}

// ---------- Projetos ----------

function opcoesDe(rotulos, atual, { vazio } = {}) {
  const primeira = vazio ? `<option value="" ${!atual ? 'selected' : ''}>${vazio}</option>` : '';
  return primeira + Object.entries(rotulos)
    .map(([v, r]) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${r}</option>`)
    .join('');
}

async function renderProjetos() {
  const projetos = await chamar('listarEstruturaProjetos');
  const avisos = projetos.flatMap((p) => p.rices.map((r) => ({ p, r, aviso: avisoPrazoRice(r) })))
    .filter((x) => x.aviso).sort((a, b) => a.aviso.dias - b.aviso.dias);
  conteudo.innerHTML = `
    <header class="topo"><h1>Projetos</h1></header>
    ${avisos.length ? `<section class="avisos-rice" aria-label="Prazos chegando">${avisos.map(({ p, r, aviso }) => `
      <button class="aviso-rice" data-ir-rice="${r.id}" title="Abrir o RICE">
        <span class="aviso-rice-dias">${aviso.dias}</span>
        <span><b>${esc(rotuloRice(r))}</b> · ${esc(p.nome)}<small>${aviso.texto} (${dataDeISO(r.due_date).toLocaleDateString('pt-BR')})</small></span>
      </button>`).join('')}</section>` : ''}
    ${projetos.length ? projetos.map(cardProjeto).join('') : '<div class="vazio">Nenhum projeto ainda. Crie o primeiro abaixo.</div>'}
    <section class="card">
      <h2>Novo projeto</h2>
      <form class="form-inline form-nova-faculdade" data-form="novo-projeto">
        <label>Nome <input type="text" name="nome" required maxlength="120" placeholder="Ex.: SmartFit"></label>
        <label>Status <select name="status">${opcoesDe(STATUS_PROJETO, 'atual', { vazio: '—' })}</select></label>
        <label>Cor <input type="color" name="cor" value="#ea580c"></label>
        <button class="btn btn-primario">Adicionar</button>
      </form>
    </section>`;
}

function cardProjeto(p) {
  return `
    <section class="card projeto status-${p.status ?? 'nenhum'}" data-projeto="${p.id}">
      <header class="card-topo">
        <h2>${pontoFaculdade(p.cor)}${esc(p.nome)} <span class="contagem-rices">${p.rices.length} RICE(s)</span></h2>
        <div class="acoes">
          <select class="pequeno" data-status-projeto="${p.id}" title="Status do projeto">${opcoesDe(STATUS_PROJETO, p.status, { vazio: '—' })}</select>
          <button class="btn btn-pequeno" data-editar-projeto="${p.id}">Editar</button>
          <button class="btn btn-pequeno btn-perigo" data-excluir-projeto="${p.id}">Excluir</button>
        </div>
      </header>
      <div class="semestres">
        ${p.rices.map(blocoRice).join('') || '<div class="vazio">Nenhum RICE ainda.</div>'}
      </div>
      <form class="form-inline" data-form="novo-rice" data-projeto-id="${p.id}">
        <input type="text" name="nome" placeholder="Novo RICE (ex.: INT-01 Catraca)" required maxlength="200">
        <select class="pequeno" name="tipo" title="Tipo">${opcoesDe(TIPOS_RICE, '', { vazio: 'Tipo' })}</select>
        <select class="pequeno" name="status" title="Status do RICE">${opcoesDe(STATUS_RICE, 'in_progress', { vazio: 'Status' })}</select>
        <input type="date" name="dueDate" title="Due date (opcional)" style="flex:0 0 auto">
        <button class="btn btn-primario btn-pequeno">Adicionar RICE</button>
      </form>
    </section>`;
}

function blocoRice(r) {
  const pendentes = r.tarefas.filter((t) => t.status === 'pendente').length;
  const aberto = estado.ricesAbertos.has(r.id) ? estado.ricesAbertos.get(r.id) : false;
  const aviso = avisoPrazoRice(r);
  const tarefas = r.tarefas.map((t) => {
    const prazo = textoPrazo(t);
    const concluida = t.status === 'concluida';
    return `
      <li class="materia tarefa-rice ${concluida ? 'status-concluido' : ''}">
        <label class="check" title="${concluida ? 'Reabrir' : 'Marcar como concluída'}">
          <input type="checkbox" data-concluir-tarefa-rice="${t.id}" ${concluida ? 'checked' : ''}>
        </label>
        <button class="tarefa-rice-titulo" data-tarefa-rice="${t.id}" title="Ver detalhes">
          <span class="materia-nome">${esc(t.titulo)}</span>
          <span class="materia-contagem">📅 ${dataDeISO(t.data).toLocaleDateString('pt-BR')}${t.hora ? ` às ${esc(t.hora)}` : ''}</span>
        </button>
        <span class="prazo ${prazo.classe}">${prazo.texto}</span>
        <button class="btn btn-pequeno" data-editar-tarefa-rice="${t.id}">Editar</button>
        <button class="btn btn-pequeno btn-perigo" data-excluir-tarefa-rice="${t.id}">Excluir</button>
      </li>`;
  }).join('');

  return `
    <details class="semestre rice rice-${r.status ?? 'nenhum'}" data-rice="${r.id}" ${aberto ? 'open' : ''}>
      <summary>
        ${r.tipo ? `<span class="rice-tipo">${TIPOS_RICE[r.tipo]}</span>` : ''}
        <span class="rice-nome">${esc(r.nome)}</span>
        ${r.status ? `<span class="badge-status">${STATUS_RICE[r.status]}</span>` : ''}
        ${aviso ? `<span class="aviso-prazo" title="Due date ${dataDeISO(r.due_date).toLocaleDateString('pt-BR')}">⚠️ ${aviso.texto}</span>` : ''}
        <span class="semestre-info">
          ${r.due_date ? `🎯 ${dataDeISO(r.due_date).toLocaleDateString('pt-BR')} · ` : ''}${pendentes} pendente(s) · ${r.tarefas.length} tarefa(s)
        </span>
      </summary>
      <div class="semestre-corpo">
        ${r.descricao ? `<div class="rice-comentario">${esc(r.descricao)}</div>` : ''}
        <div class="linha-acoes">
          <label>Status <select class="pequeno" data-status-rice="${r.id}">${opcoesDe(STATUS_RICE, r.status, { vazio: '—' })}</select></label>
          <span class="acoes">
            <button class="btn btn-pequeno" data-editar-rice="${r.id}">Editar RICE</button>
            <button class="btn btn-leve btn-pequeno btn-perigo" data-excluir-rice="${r.id}">Excluir RICE</button>
          </span>
        </div>
        <ul class="materias">${tarefas}</ul>
        <form class="form-inline" data-form="nova-tarefa-rice" data-rice-id="${r.id}">
          <input type="text" name="titulo" placeholder="Nova tarefa" required maxlength="200">
          <input type="date" name="data" required value="${hojeISO()}" title="Data de entrega" style="flex:0 0 auto">
          <button class="btn btn-primario btn-pequeno">Adicionar tarefa</button>
        </form>
      </div>
    </details>`;
}

// ---------- Faculdades ----------

async function renderFaculdades() {
  const [estrutura, info] = await Promise.all([chamar('listarEstrutura'), window.api.info()]);

  conteudo.innerHTML = `
    <header class="topo"><h1>Faculdades e matérias</h1></header>
    ${estrutura.map(cardFaculdade).join('')}
    <section class="card">
      <h2>Nova faculdade</h2>
      <form class="form-inline form-nova-faculdade" data-form="nova-faculdade">
        <label>Nome <input type="text" name="nome" required maxlength="80" placeholder="Ex.: Unicid"></label>
        <label>Cor <input type="color" name="cor" value="#db2777"></label>
        <label>Semestres <input type="number" name="qtdSemestres" min="0" max="20" value="8"></label>
        <button class="btn btn-primario">Adicionar</button>
      </form>
    </section>
    <div class="rodape-info">
      <span>Banco de dados: <code>${esc(info.caminhoBanco)}</code></span>
      <button class="btn btn-leve btn-pequeno" data-acao="abrir-pasta-banco">Abrir pasta</button>
    </div>`;
}

function cardFaculdade(f) {
  return `
    <section class="card" data-faculdade="${f.id}">
      <header class="card-topo">
        <h2>${pontoFaculdade(f.cor)}${esc(f.nome)}</h2>
        <div class="acoes">
          <button class="btn btn-pequeno" data-editar-faculdade="${f.id}">Editar</button>
          <button class="btn btn-pequeno btn-perigo" data-excluir-faculdade="${f.id}">Excluir</button>
        </div>
      </header>
      <div class="semestres">
        ${f.semestres.map(blocoSemestre).join('') || '<div class="vazio">Nenhum semestre ainda.</div>'}
      </div>
      <div><button class="btn btn-leve" data-novo-semestre="${f.id}">+ Adicionar semestre</button></div>
    </section>`;
}

// "Seg e Qua · 19:00–22:30"
function textoAula(m) {
  const dias = m.aula_dias ? m.aula_dias.split(',').map((d) => DIAS_AULA[Number(d)]) : [];
  const diasTexto = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} e ${dias.at(-1)}` : dias[0] ?? '';
  const horas = m.aula_inicio ? `${m.aula_inicio}${m.aula_fim ? `–${m.aula_fim}` : ''}` : '';
  return [diasTexto, horas].filter(Boolean).join(' · ');
}

const formatarNota = (n) => (n == null ? '–' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }));

// Selo com a média da matéria (só aparece se houver alguma nota lançada).
function seloMedia(md) {
  if (!md || md.media == null) return '';
  const classe = md.situacao === 'abaixo' ? 'ruim' : md.situacao === 'em_andamento' && md.precisa > 10 ? 'ruim' : md.media >= md.minima ? 'bom' : 'atencao';
  const dica = md.precisa != null ? `Precisa de ${formatarNota(md.precisa)} nas avaliações que faltam para chegar a ${formatarNota(md.minima)}` : `Média mínima: ${formatarNota(md.minima)}`;
  return `<span class="selo-media ${classe}" title="${esc(dica)}">Média ${formatarNota(md.media)}</span>`;
}

function opcoesStatus(atual) {
  return Object.entries(STATUS_CURSO)
    .map(([v, r]) => `<option value="${v}" ${v === atual ? 'selected' : ''}>${r}</option>`)
    .join('');
}

function blocoSemestre(s) {
  const aberto = estado.semestresAbertos.has(s.id) ? estado.semestresAbertos.get(s.id) : s.status === 'cursando';
  const materias = s.materias.map((m) => `
    <li class="materia status-${m.status}" data-materia="${m.id}">
      <div class="materia-info">
        <button class="materia-nome materia-link" data-abrir-materia="${m.id}" title="Avaliações, média e detalhes">${esc(m.nome)}</button>
        ${m.professor ? `<span class="materia-prof">${esc(m.professor)}</span>` : ''}
        ${textoAula(m) ? `<span class="materia-aula">🕒 ${esc(textoAula(m))}</span>` : ''}
        <span class="materia-contagem">${m.qtd_pendentes} pendente(s) · ${m.qtd_atividades} no total</span>
        ${seloMedia(m.medias)}
      </div>
      <select class="pequeno" data-status-materia="${m.id}" title="Status da matéria">${opcoesStatus(m.status)}</select>
      <button class="btn btn-pequeno" data-editar-materia="${m.id}">Editar</button>
      <button class="btn btn-pequeno btn-perigo" data-excluir-materia="${m.id}">Excluir</button>
    </li>`).join('');

  return `
    <details class="semestre status-${s.status}" data-semestre="${s.id}" ${aberto ? 'open' : ''}>
      <summary>
        <span>Semestre ${s.numero}</span>
        <span class="badge-status">${STATUS_CURSO[s.status]}</span>
        <span class="semestre-info">${s.materias.length} matéria(s)</span>
      </summary>
      <div class="semestre-corpo">
        <div class="linha-acoes">
          <label>Status do semestre <select class="pequeno" data-status-semestre="${s.id}">${opcoesStatus(s.status)}</select></label>
          <button class="btn btn-leve btn-pequeno btn-perigo" data-excluir-semestre="${s.id}">Excluir semestre</button>
        </div>
        <ul class="materias">${materias}</ul>
        <form class="form-inline" data-form="nova-materia" data-semestre-id="${s.id}">
          <input type="text" name="nome" placeholder="Nova matéria" required maxlength="120">
          <input type="text" name="professor" placeholder="Professor (opcional)" maxlength="120">
          <button class="btn btn-primario btn-pequeno">Adicionar matéria</button>
        </form>
      </div>
    </details>`;
}

// ---------- Chats ----------

function badgeModelo(modelo) {
  return `<span class="modelo-badge" title="${esc(MODELOS[modelo]?.descricao ?? '')}">${esc(MODELOS[modelo]?.rotulo ?? modelo)}</span>`;
}

async function renderChats() {
  const [agentes, status] = await Promise.all([chamar('listarAgentes'), window.api.claudeStatus()]);

  const aviso = status.disponivel ? '' : `
    <div class="aviso-claude">
      <b>Claude Code não disponível.</b> O chat usa o Claude Code instalado neste computador (e a sua assinatura).
      Instale-o e faça login pelo terminal com o comando <code>claude</code>. Detalhe: ${esc(status.erro ?? '')}
    </div>`;

  const cards = agentes.map((a) => `
    <section class="card agente-card" data-abrir-chat="${a.id}">
      <h2>${esc(a.tema)}</h2>
      <p class="agente-descricao">${esc(a.descricao)}</p>
      <div class="agente-meta">
        <span>${a.qtd_mensagens} mensagem(ns)${a.ultima_mensagem_em ? ` · última em ${esc(a.ultima_mensagem_em.slice(8, 10))}/${esc(a.ultima_mensagem_em.slice(5, 7))}` : ''}</span>
        ${badgeModelo(a.modelo)}
      </div>
    </section>`).join('');

  conteudo.innerHTML = `
    <header class="topo">
      <h1>Chats com o Claude</h1>
      <button class="btn btn-primario" data-acao="novo-chat">+ Novo chat</button>
    </header>
    ${aviso}
    ${agentes.length ? `<div class="agentes">${cards}</div>` : '<div class="vazio">Nenhum chat ainda. Crie um informando o tema e uma descrição — isso vira o contexto de um agente especialista nesse assunto.</div>'}
    <div class="rodape-info"><span>Cada chat roda pelo Claude Code com a sua conta, usando o limite do seu plano. ${status.disponivel ? `Versão: ${esc(status.versao)}` : ''}</span></div>
    <button class="btn btn-primario btn-guia" data-acao="guia-chat" title="Passo a passo para configurar o chat">Como configurar</button>`;
}

function abrirGuiaChat() {
  abrirModal(`
    <h2>Como configurar o chat</h2>
    <pre class="guia-texto">${esc(GUIA_CHAT)}</pre>
    <div class="modal-acoes"><span class="espaco"></span><button type="button" class="btn" data-fechar>Fechar</button></div>`);
  modalCaixa.classList.add('modal-largo');
}

async function renderChat(id) {
  let agente;
  try {
    agente = await chamar('obterAgente', id);
  } catch {
    location.hash = '#/chats';
    return;
  }
  const mensagens = await chamar('listarMensagens', id);
  limparImagensChat();
  conteudo.classList.add('chat-aberto');

  conteudo.innerHTML = `
    <div class="chat" data-chat="${agente.id}">
      <header class="chat-topo">
        <a class="btn btn-leve" href="#/chats" title="Voltar">‹ Chats</a>
        <h1 title="${esc(agente.tema)}">${esc(agente.tema)}</h1>
        ${badgeModelo(agente.modelo)}
        <button class="btn btn-pequeno" data-editar-agente="${agente.id}">Editar contexto</button>
        <button class="btn btn-pequeno btn-leve" data-limpar-chat="${agente.id}">Limpar conversa</button>
        <button class="btn btn-pequeno btn-perigo" data-excluir-agente="${agente.id}">Excluir</button>
      </header>
      <div class="chat-mensagens" id="chat-mensagens">
        <details class="chat-contexto-box"><summary style="cursor:pointer;color:var(--texto-3);font-size:13px">Contexto do agente</summary><div class="chat-contexto">${esc(agente.descricao)}</div></details>
        ${mensagens.length ? mensagens.map(bolhaMensagem).join('') : `<div class="chat-vazio">Esse agente é especialista em <b>${esc(agente.tema)}</b>. Mande a primeira mensagem — a resposta pode levar alguns segundos.</div>`}
      </div>
      <form class="chat-envio" data-form="chat" data-id="${agente.id}">
        <div class="chat-previas" id="chat-previas"></div>
        <button type="button" class="btn btn-leve btn-anexar" data-anexar title="Anexar imagem (também dá pra colar com Ctrl+V ou arrastar)">📎</button>
        <input type="file" id="chat-arquivo" accept="${TIPOS_IMAGEM.join(',')}" multiple hidden>
        <textarea name="mensagem" rows="1" placeholder="Escreva sua mensagem… (Enter envia, Shift+Enter quebra linha, Ctrl+V cola imagem)"></textarea>
        <button class="btn btn-primario" data-enviar>Enviar</button>
      </form>
    </div>`;
  rolarChat();
  conteudo.querySelector('textarea')?.focus();
}

function bolhaMensagem(m) {
  const fontes = m.previas ?? (m.anexos ?? []).map((nome) => `anexo://img/${m.agente_id}/${encodeURIComponent(nome)}`);
  const imagens = fontes.length
    ? `<div class="msg-imagens">${fontes.map((src) => `<img src="${esc(src)}" alt="Imagem anexada" loading="lazy" decoding="async" data-ampliar>`).join('')}</div>`
    : '';
  const corpo = m.papel === 'assistant' ? renderizarMarkdown(m.conteudo) : esc(m.conteudo);
  const bolha = `<div class="msg ${m.papel}">${imagens}${corpo}<div class="msg-hora">${esc(horaDe(m.criada_em))}</div></div>`;
  // Mensagem mandada pelo celular: o Claude Code deste PC responde (ver processarChatsPendentes em main.js).
  if (m.aguardando) return `${bolha}<div class="msg assistant pensando">Respondendo mensagem do celular</div>`;
  if (m.erro) return `${bolha}<div class="msg erro">Não foi possível responder a mensagem do celular: ${esc(m.erro)}</div>`;
  return bolha;
}

function limparImagensChat() {
  estado.chatImagens.forEach((img) => URL.revokeObjectURL(img.url));
  estado.chatImagens = [];
}

function desenharPrevias() {
  const caixa = document.getElementById('chat-previas');
  if (!caixa) return;
  caixa.innerHTML = estado.chatImagens
    .map((img, i) => `<div class="previa"><img src="${img.url}" alt=""><button type="button" data-remover-imagem="${i}" title="Remover">×</button></div>`)
    .join('');
}

function lerComoBase64(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result).split(',')[1]);
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsDataURL(arquivo);
  });
}

async function adicionarImagensChat(arquivos) {
  for (const arquivo of arquivos) {
    if (!TIPOS_IMAGEM.includes(arquivo.type)) { mostrarToast('Formato não suportado. Use PNG, JPG, GIF ou WEBP.', 'aviso'); continue; }
    if (arquivo.size > MAX_BYTES_IMAGEM) { mostrarToast(`"${arquivo.name}" passa de 5 MB.`, 'aviso'); continue; }
    if (estado.chatImagens.length >= MAX_IMAGENS) { mostrarToast(`No máximo ${MAX_IMAGENS} imagens por mensagem.`, 'aviso'); break; }
    estado.chatImagens.push({ tipo: arquivo.type, dados: await lerComoBase64(arquivo), url: URL.createObjectURL(arquivo) });
  }
  desenharPrevias();
}

function rolarChat() {
  const area = document.getElementById('chat-mensagens');
  if (area) area.scrollTop = area.scrollHeight;
}

async function enviarMensagemChat(form) {
  if (estado.chatEnviando) return;
  const campo = form.elements.mensagem;
  const texto = campo.value.trim();
  const imagens = estado.chatImagens;
  if (!texto && !imagens.length) return;
  const agenteId = Number(form.dataset.id);
  const area = document.getElementById('chat-mensagens');
  area.querySelector('.chat-vazio')?.remove();
  const botoes = form.querySelectorAll('button');

  estado.chatEnviando = true;
  estado.chatImagens = [];
  desenharPrevias();
  campo.value = '';
  campo.style.height = 'auto';
  campo.disabled = true;
  botoes.forEach((b) => { b.disabled = true; });
  area.insertAdjacentHTML('beforeend', bolhaMensagem({
    papel: 'user', conteudo: texto, previas: imagens.map((i) => i.url), criada_em: new Date().toISOString().replace('T', ' '),
  }));
  area.insertAdjacentHTML('beforeend', '<div class="msg assistant pensando" id="msg-pensando">Pensando</div>');
  rolarChat();

  try {
    const resposta = await window.api.claudeEnviar({
      agenteId, mensagem: texto, imagens: imagens.map(({ tipo, dados }) => ({ tipo, dados })),
    });
    document.getElementById('msg-pensando')?.remove();
    area.insertAdjacentHTML('beforeend', bolhaMensagem({ papel: 'assistant', conteudo: resposta.conteudo, criada_em: new Date().toISOString().replace('T', ' ') }));
  } catch (erro) {
    document.getElementById('msg-pensando')?.remove();
    area.insertAdjacentHTML('beforeend', `<div class="msg erro">Falhou: ${esc(erro.message)}</div>`);
  } finally {
    estado.chatEnviando = false;
    if (document.body.contains(campo)) {
      campo.disabled = false;
      botoes.forEach((b) => { b.disabled = false; });
      campo.focus();
    }
    rolarChat();
  }
}

// ---------- Modais ----------

function abrirModal(html) {
  modalCaixa.className = 'modal-caixa'; // tira variações (modal-largo, modal-busca) da janela anterior
  modalCaixa.innerHTML = html;
  modal.classList.remove('oculto');
  aplicarPosicaoModal();
  requestAnimationFrame(aplicarPosicaoModal); // de novo depois de classes como .modal-largo mudarem a largura
  const foco =modalCaixa.querySelector('input:not([type=radio]):not([type=color]), select, textarea');
  foco?.focus();
}

function fecharModal() {
  modal.classList.add('oculto');
  modalCaixa.className = 'modal-caixa';
  modalCaixa.innerHTML = '';
}

const rodapeModal = (textoSalvar = 'Salvar') => `
  <div class="modal-acoes">
    <span class="espaco"></span>
    <button type="button" class="btn" data-fechar>Cancelar</button>
    <button class="btn btn-primario">${textoSalvar}</button>
  </div>`;

function abrirEscolhaDia(data) {
  abrirModal(`
    <h2>O que criar?</h2>
    <p class="detalhe-data">📅 <span>${formatarDataLonga(data)}</span></p>
    <div class="escolha">
      <button class="btn escolha-opcao tipo-tarefa" data-escolha="atividade" data-data="${data}">
        <b>Tarefa</b><span>De uma matéria, de um RICE, de uma nota ou sem vínculo</span>
      </button>
      <button class="btn escolha-opcao tipo-lembrete" data-escolha="lembrete" data-data="${data}">
        <b>🔔 Lembrete</b><span>Aviso ligado a uma faculdade, com ou sem matéria</span>
      </button>
      <button class="btn escolha-opcao tipo-aniversario" data-escolha="aniversario" data-data="${data}">
        <b>🎂 Aniversário</b><span>Aparece todo ano neste dia</span>
      </button>
    </div>
    <div class="modal-acoes"><span class="espaco"></span><button type="button" class="btn" data-fechar>Cancelar</button></div>`);
}

// ---------- Aviso próprio (vai para o iPhone, além dos avisos automáticos) ----------
// Formato guardado: min:N (N min antes do horário; sem horário, antes das 9h) · dia:N (N dias antes, às 9h) · em:AAAA-MM-DDTHH:MM
const OPCOES_AVISO = [
  ['', 'Só os automáticos'], ['min:0', 'Na hora'], ['min:15', '15 min antes'], ['min:60', '1 h antes'],
  ['dia:1', '1 dia antes (9h)'], ['dia:2', '2 dias antes (9h)'], ['em', 'Escolher data e hora…'],
];
function campoAviso(valor) {
  const v = valor ?? '';
  const exato = v.startsWith('em:');
  return `
    <div class="linha campo-aviso">
      <label>Avisar no iPhone
        <select name="aviso" data-campo-aviso>${OPCOES_AVISO.map(([k, r]) => `<option value="${k}" ${(exato ? 'em' : v) === k ? 'selected' : ''}>${r}</option>`).join('')}</select>
      </label>
      <label data-aviso-em ${exato ? '' : 'hidden'}>Data e hora do aviso <input type="datetime-local" name="avisoEm" value="${exato ? esc(v.slice(3)) : ''}"></label>
    </div>`;
}
// Junta o select e a data/hora num valor só.
function valorAviso(dados) {
  if (dados.aviso !== 'em') return dados.aviso || null;
  if (!dados.avisoEm) throw new Error('Escolha a data e a hora do aviso.');
  return `em:${dados.avisoEm.slice(0, 16)}`;
}

// ---------- Formulário único de tarefa: vínculo com matéria, RICE, nota ou nada ----------

const VINCULOS = { materia: '🎓 Matéria', rice: '💼 RICE', nota: '📝 Nota', nenhum: 'Sem vínculo' };
// Cada vínculo mora numa tabela: matéria → atividade, RICE → tarefa_rice, nota/nenhum → tarefa_avulsa.
const ORIGEM_DO_VINCULO = { materia: 'atividade', rice: 'rice', nota: 'avulsa', nenhum: 'avulsa' };

// Atalhos usados pelo resto do app (calendário, notas, projetos).
function abrirFormularioAtividade({ data, atividade, materiaId, titulo, notaId, tipo } = {}) {
  return abrirFormularioTarefa({
    data, titulo, notaId, materiaId, tipo,
    item: atividade, origem: atividade ? 'atividade' : undefined,
    vinculo: atividade || materiaId ? 'materia' : undefined,
  });
}
function abrirFormularioTarefaRice({ data, riceId, tarefa, titulo, notaId } = {}) {
  return abrirFormularioTarefa({ data, titulo, notaId, riceId, item: tarefa, origem: tarefa ? 'rice' : undefined, vinculo: 'rice' });
}

function agruparOpcoes(lista, chaveGrupo, opcao) {
  const grupos = new Map();
  for (const x of lista) {
    const g = chaveGrupo(x);
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(x);
  }
  return [...grupos.entries()].map(([rotulo, itens]) => `<optgroup label="${esc(rotulo)}">${itens.map(opcao).join('')}</optgroup>`).join('');
}

async function abrirFormularioTarefa({ data, item, origem, vinculo, materiaId, riceId, notaId, titulo, tipo } = {}) {
  const [materias, rices, notas] = await Promise.all([
    chamar('listarMateriasParaSelecao'), chamar('listarRicesParaSelecao'), chamar('listarNotasParaSelecao'),
  ]);
  const t = item ?? { titulo: titulo ?? '', descricao: '', data: data ?? hojeISO(), hora: '', tipo: tipo ?? 'tarefa' };
  const v = vinculo
    ?? (origem === 'avulsa' ? (t.nota_id ? 'nota' : 'nenhum') : null)
    ?? (notaId ? 'nota' : null)
    ?? estado.ultimoVinculo ?? 'materia';
  const notaOrigem = notaId ?? t.nota_id ?? '';
  const materiaSel = Number(materiaId ?? t.materia_id) || null;
  const riceSel = Number(riceId ?? t.rice_id) || null;
  const notaSel = Number(v === 'nota' ? (t.nota_id ?? notaId) : null) || null;

  const segmentos = Object.entries(VINCULOS).map(([chave, rotulo]) => `
    <label class="vinculo-opcao"><input type="radio" name="vinculo" value="${chave}" ${chave === v ? 'checked' : ''}><span>${rotulo}</span></label>`).join('');
  const prioridades = [['', 'Sem prioridade'], ...Object.entries(PRIORIDADES)].map(([valor, r]) => `
    <label class="prio-opcao prio-${valor || 0}"><input type="radio" name="prioridade" value="${valor}" ${String(t.prioridade ?? '') === valor ? 'checked' : ''}><span>${r}</span></label>`).join('');
  const avaliacao = (t.tipo ?? 'tarefa') !== 'tarefa';
  const tipos = Object.entries(TIPOS).map(([valor, r]) => `
    <label class="tipo-opcao tipo-${valor}"><input type="radio" name="tipo" value="${valor}" ${valor === (t.tipo ?? 'tarefa') ? 'checked' : ''}><span>${r}</span></label>`).join('');
  const semItens = (texto, rota, botao) => `<p class="vinculo-vazio">${texto} <a href="${rota}" data-fechar>${botao}</a></p>`;

  const painel = {
    materia: materias.length ? `
      <div class="tipos">${tipos}</div>
      <div class="linha campos-avaliacao" ${avaliacao ? '' : 'hidden'}>
        <label>Nota obtida (opcional) <input type="text" inputmode="decimal" name="notaObtida" maxlength="6" value="${esc(t.nota_obtida ?? '')}" placeholder="Ex.: 7,5"></label>
        <label>Peso na média (opcional) <input type="text" inputmode="decimal" name="peso" maxlength="6" value="${esc(t.peso ?? '')}" placeholder="1"></label>
      </div>
      <label>Matéria
        <select name="materiaId" required>
          <option value="">Selecione…</option>
          ${agruparOpcoes(materias, (m) => `${m.faculdade_nome} · Semestre ${m.semestre_numero}`,
            (m) => `<option value="${m.id}" ${m.id === materiaSel ? 'selected' : ''}>${esc(m.nome)}${m.status === 'concluido' ? ' (concluída)' : ''}</option>`)}
        </select>
      </label>` : semItens('Nenhuma matéria cadastrada ainda.', '#/faculdades', 'Cadastrar matérias'),
    rice: rices.length ? `
      <label>RICE
        <select name="riceId" required>
          <option value="">Selecione…</option>
          ${agruparOpcoes(rices, (r) => r.projeto_nome,
            (r) => `<option value="${r.id}" ${r.id === riceSel ? 'selected' : ''}>${esc(rotuloRice(r))}${r.status ? ` (${STATUS_RICE[r.status]})` : ''}</option>`)}
        </select>
      </label>` : semItens('Nenhum RICE cadastrado ainda.', '#/projetos', 'Criar projeto'),
    nota: notas.length ? `
      <label>Nota
        <select name="notaSel" required>
          <option value="">Selecione…</option>
          ${agruparOpcoes(notas, (n) => `${n.colecao_emoji ?? ''} ${n.colecao_nome}`.trim(),
            (n) => `<option value="${n.id}" ${n.id === notaSel ? 'selected' : ''}>${esc(n.titulo)}</option>`)}
        </select>
      </label>
      <p class="dica-form">A tarefa aparece no painel "Tarefas desta nota", no calendário e em Tarefas.</p>` : semItens('Nenhuma nota criada ainda.', '#/notas', 'Ir para Notas'),
    nenhum: '<p class="dica-form">Tarefa solta, sem matéria, RICE ou nota. Aparece no calendário e em Tarefas.</p>',
  };

  abrirModal(`
    <h2>${t.id ? 'Editar tarefa' : 'Nova tarefa'}</h2>
    <form data-form="tarefa" data-id="${t.id ?? ''}" data-origem="${t.id ? origem : ''}">
      <input type="hidden" name="notaOrigem" value="${esc(notaOrigem)}">
      ${notaId && !item ? '<p class="dica-form">📝 Criada a partir de uma nota: ela aparece no painel de tarefas da nota.</p>' : ''}
      <label>Título <input type="text" name="titulo" required maxlength="200" value="${esc(t.titulo)}" placeholder="Ex.: Lista de exercícios 3"></label>
      <div class="vinculo-campo">
        <span class="vinculo-rotulo">Vincular a</span>
        <div class="vinculo-segmentos" role="radiogroup">${segmentos}</div>
      </div>
      ${Object.entries(painel).map(([chave, html]) => `<div class="vinculo-painel" data-painel="${chave}">${html}</div>`).join('')}
      <div class="linha">
        <label>Data <input type="date" name="data" required value="${esc(t.data)}"></label>
        <label>Hora (opcional) <input type="time" name="hora" value="${esc(t.hora ?? '')}"></label>
      </div>
      <div class="linha">
        <div class="prio-campo"><span class="vinculo-rotulo">Prioridade</span><div class="prio-segmentos" role="radiogroup">${prioridades}</div></div>
        <label>Repetir
          <select name="repetir"><option value="">Não repete</option>${Object.entries(REPETICOES).map(([v, r]) => `<option value="${v}" ${v === t.repetir ? 'selected' : ''}>${r}</option>`).join('')}</select>
        </label>
      </div>
      ${campoAviso(t.aviso)}
      <label>Descrição <textarea name="descricao" rows="3" maxlength="5000" placeholder="Detalhes, links, capítulos…">${esc(t.descricao ?? '')}</textarea></label>
      ${t.id && origem ? '<p class="dica-form dica-mover" hidden>Ao salvar, a tarefa muda de vínculo (o histórico de conclusão é mantido).</p>' : ''}
      ${rodapeModal(t.id ? 'Salvar' : 'Criar tarefa')}
    </form>`);
  mostrarPainelVinculo(modalCaixa.querySelector('form[data-form="tarefa"]'));
  modalCaixa.querySelector('input[name="titulo"]')?.focus();
}

// Mostra só o painel do vínculo escolhido; campos escondidos ficam desabilitados (não validam nem são enviados).
function mostrarPainelVinculo(form) {
  if (!form) return;
  const v = form.elements.vinculo.value;
  form.querySelectorAll('.vinculo-painel').forEach((p) => {
    const ativo = p.dataset.painel === v;
    p.hidden = !ativo;
    p.querySelectorAll('input, select, textarea').forEach((campo) => { campo.disabled = !ativo; });
  });
  const aviso = form.querySelector('.dica-mover');
  if (aviso) aviso.hidden = ORIGEM_DO_VINCULO[v] === form.dataset.origem;
}

// Linha extra dos detalhes: prioridade, repetição e (provas/trabalhos) nota e peso.
const numeroBR = (n) => (n == null ? '' : String(n).replace('.', ','));
function extrasDetalhe(t) {
  const partes = [];
  if (t.prioridade) partes.push(`<span class="detalhe-prio prio-${t.prioridade}">🚩 Prioridade ${PRIORIDADES[t.prioridade]}</span>`);
  if (t.repetir) partes.push(`<span>🔁 ${esc(REPETICOES[t.repetir])}</span>`);
  if (t.tipo && t.tipo !== 'tarefa' && (t.nota_obtida != null || t.peso != null)) {
    partes.push(`<span>📊 ${t.nota_obtida != null ? `Nota ${numeroBR(t.nota_obtida)}` : 'Sem nota ainda'}${t.peso != null ? ` · peso ${numeroBR(t.peso)}` : ''}</span>`);
  }
  return partes.length ? `<p class="detalhe-extras">${partes.join('')}</p>` : '';
}

async function abrirDetalheTarefaAvulsa(id) {
  const t = await chamar('obterTarefaAvulsa', id);
  const prazo = textoPrazo(t);
  const novoStatus = t.status === 'pendente' ? 'concluida' : 'pendente';
  abrirModal(`
    <div class="detalhe tipo-avulsa ${t.status === 'concluida' ? 'concluida' : ''}">
      <div><span class="badge tipo-avulsa">${t.nota_id ? 'Tarefa da nota' : 'Tarefa avulsa'}</span></div>
      <h2>${esc(t.titulo)}</h2>
      <p class="detalhe-materia">
        ${t.nota_id
          ? `<span>📝 ${esc(t.colecao_emoji ?? '')} <b>${esc(t.nota_titulo)}</b></span> <button type="button" class="btn btn-pequeno" data-abrir-nota-tarefa="${t.nota_id}">Abrir nota</button>`
          : '<span>Sem vínculo</span>'}
      </p>
      <p class="detalhe-data">📅 <span>${formatarDataLonga(t.data)}${t.hora ? ` às ${esc(t.hora)}` : ''}</span> · <span class="prazo ${prazo.classe}">${prazo.texto}</span></p>
      ${extrasDetalhe(t)}
      ${t.descricao ? `<div class="detalhe-descricao">${esc(t.descricao)}</div>` : ''}
      <div class="modal-acoes">
        <button class="btn btn-perigo" data-avulsa-excluir="${t.id}">Excluir</button>
        <span class="espaco"></span>
        <button class="btn" data-avulsa-editar="${t.id}">Editar</button>
        <button class="btn btn-primario" data-avulsa-status="${t.id}" data-novo-status="${novoStatus}">
          ${t.status === 'pendente' ? 'Marcar como concluída' : 'Reabrir'}
        </button>
      </div>
    </div>`);
}

function chipTarefaAvulsa(t) {
  return `
    <button class="chip tipo-avulsa ${t.status === 'concluida' ? 'concluida' : ''}" data-tarefa-avulsa="${t.id}"
            title="${t.nota_id ? `Nota ${esc(t.nota_titulo)}` : 'Tarefa avulsa'}: ${esc(t.titulo)}">
      ${pontoFaculdade(null)}
      <span class="chip-texto">${t.hora ? `<b>${esc(t.hora)}</b> ` : ''}${t.nota_id ? '📝 ' : ''}${esc(t.titulo)}</span>
    </button>`;
}

async function abrirDetalhe(id) {
  const a = await chamar('obterAtividade', id);
  const prazo = textoPrazo(a);
  const novoStatus = a.status === 'pendente' ? 'concluida' : 'pendente';
  abrirModal(`
    <div class="detalhe tipo-${a.tipo} ${a.status === 'concluida' ? 'concluida' : ''}">
      <div><span class="badge tipo-${a.tipo}">${TIPOS[a.tipo]}</span></div>
      <h2>${esc(a.titulo)}</h2>
      <p class="detalhe-materia">
        ${pontoFaculdade(a.faculdade_cor)}
        <span>${esc(a.faculdade_nome)} · Semestre ${a.semestre_numero} · <b>${esc(a.materia_nome)}</b>${a.materia_professor ? ` — Prof. ${esc(a.materia_professor)}` : ''}</span>
      </p>
      <p class="detalhe-data">📅 <span>${formatarDataLonga(a.data)}${a.hora ? ` às ${esc(a.hora)}` : ''}</span> · <span class="prazo ${prazo.classe}">${prazo.texto}</span></p>
      ${extrasDetalhe(a)}
      ${a.descricao ? `<div class="detalhe-descricao">${esc(a.descricao)}</div>` : ''}
      <div class="modal-acoes">
        <button class="btn btn-perigo" data-detalhe-excluir="${a.id}">Excluir</button>
        <button class="btn btn-leve" data-abrir-materia="${a.materia_id}" title="Avaliações e média da matéria">📊 Matéria</button>
        ${a.status === 'pendente' && a.data >= hojeISO() ? `<button class="btn btn-leve" data-plano-estudos="${a.id}" title="O Claude sugere tarefas de estudo até a data">✨ Plano de estudos</button>` : ''}
        <span class="espaco"></span>
        <button class="btn" data-detalhe-editar="${a.id}">Editar</button>
        <button class="btn btn-primario" data-detalhe-status="${a.id}" data-novo-status="${novoStatus}">
          ${a.status === 'pendente' ? 'Marcar como concluída' : 'Reabrir'}
        </button>
      </div>
    </div>`);
}

function opcoesMateriasDaFaculdade(materias, faculdadeId, selecionada) {
  const lista = materias.filter((m) => m.faculdade_id === Number(faculdadeId));
  return `<option value="">Nenhuma (lembrete geral da faculdade)</option>${lista.map((m) => `
    <option value="${m.id}" ${m.id === Number(selecionada) ? 'selected' : ''}>Semestre ${m.semestre_numero} · ${esc(m.nome)}</option>`).join('')}`;
}

async function abrirFormularioLembrete({ data, lembrete } = {}) {
  const [faculdades, materias] = await Promise.all([chamar('listarFaculdades'), chamar('listarMateriasParaSelecao')]);
  if (!faculdades.length) {
    mostrarToast('Cadastre uma faculdade antes de criar lembretes.', 'aviso');
    location.hash = '#/faculdades';
    return;
  }
  const l = lembrete ?? { titulo: '', descricao: '', data: data ?? hojeISO(), faculdade_id: faculdades[0].id, materia_id: null };
  estado.materiasCache = materias;

  abrirModal(`
    <h2>${l.id ? 'Editar lembrete' : 'Novo lembrete'}</h2>
    <form data-form="lembrete" data-id="${l.id ?? ''}">
      <label>Título <input type="text" name="titulo" required maxlength="200" value="${esc(l.titulo)}" placeholder="Ex.: Início do período de exames"></label>
      <div class="linha">
        <label>Faculdade
          <select name="faculdadeId" required>
            ${faculdades.map((f) => `<option value="${f.id}" ${f.id === l.faculdade_id ? 'selected' : ''}>${esc(f.nome)}</option>`).join('')}
          </select>
        </label>
        <label>Data <input type="date" name="data" required value="${esc(l.data)}"></label>
      </div>
      <label>Hora (opcional: com hora, o aviso chega antes) <input type="time" name="hora" value="${esc(l.hora ?? '')}"></label>
      ${campoAviso(l.aviso)}
      <label>Matéria (opcional)
        <select name="materiaId">${opcoesMateriasDaFaculdade(materias, l.faculdade_id, l.materia_id)}</select>
      </label>
      <label>Descrição <textarea name="descricao" rows="3" maxlength="5000" placeholder="Ex.: conferir o site da faculdade, levar documento…">${esc(l.descricao ?? '')}</textarea></label>
      ${rodapeModal()}
    </form>`);
}

async function abrirDetalheLembrete(id) {
  const l = await chamar('obterLembrete', id);
  const prazo = textoPrazo(l);
  const novoStatus = l.status === 'pendente' ? 'concluida' : 'pendente';
  abrirModal(`
    <div class="detalhe tipo-lembrete ${l.status === 'concluida' ? 'concluida' : ''}">
      <div><span class="badge tipo-lembrete">Lembrete</span></div>
      <h2>${esc(l.titulo)}</h2>
      <p class="detalhe-materia">
        ${pontoFaculdade(l.faculdade_cor)}
        <span>${esc(l.faculdade_nome)}${l.materia_nome ? ` · <b>${esc(l.materia_nome)}</b>` : ' · lembrete geral'}</span>
      </p>
      <p class="detalhe-data">📅 <span>${formatarDataLonga(l.data)}${l.hora ? ` às ${esc(l.hora)}` : ''}</span> · <span class="prazo ${prazo.classe}">${prazo.texto}</span></p>
      ${l.descricao ? `<div class="detalhe-descricao">${esc(l.descricao)}</div>` : ''}
      <div class="modal-acoes">
        <button class="btn btn-perigo" data-lembrete-excluir="${l.id}">Excluir</button>
        <span class="espaco"></span>
        <button class="btn" data-lembrete-editar="${l.id}">Editar</button>
        <button class="btn btn-primario" data-lembrete-status="${l.id}" data-novo-status="${novoStatus}">
          ${l.status === 'pendente' ? 'Marcar como concluído' : 'Reabrir'}
        </button>
      </div>
    </div>`);
}

function abrirFormularioFaculdade(f) {
  abrirModal(`
    <h2>Editar faculdade</h2>
    <form data-form="faculdade" data-id="${f.id}">
      <label>Nome <input type="text" name="nome" required maxlength="80" value="${esc(f.nome)}"></label>
      <label>Cor <input type="color" name="cor" value="${esc(f.cor)}"></label>
      ${rodapeModal()}
    </form>`);
}

function abrirFormularioMateria(m, { voltar = false } = {}) {
  abrirModal(`
    <h2>Editar matéria</h2>
    <form data-form="materia" data-id="${m.id}" ${voltar ? 'data-voltar-materia="1"' : ''}>
      <label>Nome <input type="text" name="nome" required maxlength="120" value="${esc(m.nome)}"></label>
      <label>Professor <input type="text" name="professor" maxlength="120" value="${esc(m.professor ?? '')}"></label>
      <label>Status <select name="status">${opcoesStatus(m.status)}</select></label>
      <fieldset class="dias-aula">
        <legend>Dias de aula (opcional)</legend>
        ${DIAS_AULA.map((d, i) => `<label><input type="checkbox" name="aulaDias" value="${i}" ${(m.aula_dias ?? '').split(',').includes(String(i)) ? 'checked' : ''}><span>${d}</span></label>`).join('')}
      </fieldset>
      <div class="linha">
        <label>Início da aula (opcional) <input type="time" name="aulaInicio" value="${esc(m.aula_inicio ?? '')}"></label>
        <label>Fim da aula (opcional) <input type="time" name="aulaFim" value="${esc(m.aula_fim ?? '')}"></label>
      </div>
      <label>Média para passar (opcional) <input type="text" inputmode="decimal" name="mediaMinima" maxlength="6" value="${esc(numeroBR(m.media_minima))}" placeholder="6"></label>
      ${rodapeModal()}
    </form>`);
}

const SITUACAO = {
  sem_avaliacoes: 'Nenhuma prova ou trabalho cadastrado ainda.',
  aprovado: 'Todas as notas lançadas: média acima da mínima. 🎉',
  abaixo: 'Todas as notas lançadas: média abaixo da mínima.',
  garantido: 'Já garantiu a média mínima, mesmo sem as notas que faltam. 🎉',
  em_andamento: '',
};

async function abrirDetalheMateria(id) {
  const m = await chamar('obterMateriaDetalhe', id);
  const md = m.medias;
  const resumo = md.situacao === 'em_andamento'
    ? `Precisa de <b>${formatarNota(md.precisa)}</b> de média nas ${md.total - md.comNota} avaliação(ões) que faltam para chegar a ${formatarNota(md.minima)}.${md.precisa > 10 ? ' (acima de 10: talvez a escala seja outra, ou será preciso recuperação)' : ''}`
    : SITUACAO[md.situacao];
  const linhas = m.avaliacoes.map((a) => `
    <tr data-avaliacao="${a.id}" class="${a.status === 'concluida' ? 'feita' : ''}">
      <td><span class="badge tipo-${a.tipo}">${TIPOS[a.tipo]}</span></td>
      <td><button class="link-detalhe" data-atividade="${a.id}" data-detalhe-materia>${esc(a.titulo)}</button><small>${dataCurta(a.data)}</small></td>
      <td><input class="nota-campo-num" inputmode="decimal" data-nota-de="${a.id}" value="${esc(numeroBR(a.nota_obtida))}" placeholder="–" maxlength="6" title="Nota obtida"></td>
      <td><input class="nota-campo-num" inputmode="decimal" data-peso-de="${a.id}" value="${esc(numeroBR(a.peso))}" placeholder="1" maxlength="6" title="Peso na média"></td>
    </tr>`).join('');
  const tarefas = m.atividades.filter((a) => a.tipo === 'tarefa');
  abrirModal(`
    <div class="materia-detalhe" data-materia-detalhe="${m.id}">
      <h2>${pontoFaculdade(m.faculdade_cor)}${esc(m.nome)}</h2>
      <p class="detalhe-materia"><span>${esc(m.faculdade_nome)} · Semestre ${m.semestre_numero}${m.professor ? ` · Prof. ${esc(m.professor)}` : ''}${textoAula(m) ? ` · 🕒 ${esc(textoAula(m))}` : ''}</span></p>
      <div class="media-resumo">
        <div><small>Média atual</small><b>${formatarNota(md.media)}</b></div>
        <div><small>Média para passar</small><b>${formatarNota(md.minima)}</b></div>
        <div><small>Notas lançadas</small><b>${md.comNota}/${md.total}</b></div>
      </div>
      ${resumo ? `<p class="media-dica">${resumo}</p>` : ''}
      ${m.avaliacoes.length ? `
        <table class="avaliacoes">
          <thead><tr><th></th><th>Avaliação</th><th>Nota</th><th>Peso</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table>
        <p class="dica-form">Digite a nota e o peso e clique fora do campo para salvar. Sem peso, vale 1.</p>` : ''}
      ${tarefas.length ? `<p class="dica-form">${tarefas.filter((t) => t.status === 'pendente').length} tarefa(s) pendente(s) de ${tarefas.length} nesta matéria.</p>` : ''}
      <div class="modal-acoes">
        <button type="button" class="btn" data-editar-materia-detalhe="${m.id}">Editar matéria</button>
        <span class="espaco"></span>
        <button type="button" class="btn" data-fechar>Fechar</button>
        <button type="button" class="btn btn-primario" data-nova-avaliacao="${m.id}">+ Prova ou trabalho</button>
      </div>
    </div>`);
  modalCaixa.classList.add('modal-largo');
}

function abrirFormularioProjeto(p) {
  abrirModal(`
    <h2>Editar projeto</h2>
    <form data-form="projeto" data-id="${p.id}">
      <label>Nome <input type="text" name="nome" required maxlength="120" value="${esc(p.nome)}"></label>
      <div class="linha">
        <label>Status <select name="status">${opcoesDe(STATUS_PROJETO, p.status, { vazio: '—' })}</select></label>
        <label>Cor <input type="color" name="cor" value="${esc(p.cor)}"></label>
      </div>
      ${rodapeModal()}
    </form>`);
}

function abrirFormularioRice(r) {
  abrirModal(`
    <h2>Editar RICE</h2>
    <form data-form="rice" data-id="${r.id}">
      <label>Nome <input type="text" name="nome" required maxlength="200" value="${esc(r.nome)}"></label>
      <div class="linha">
        <label>Tipo <select name="tipo">${opcoesDe(TIPOS_RICE, r.tipo, { vazio: '—' })}</select></label>
        <label>Status <select name="status">${opcoesDe(STATUS_RICE, r.status, { vazio: '—' })}</select></label>
        <label>Due date <input type="date" name="dueDate" value="${esc(r.due_date ?? '')}"></label>
      </div>
      <label>Descrição <textarea name="descricao" rows="5" maxlength="5000" placeholder="Andamento, motivo do bloqueio, próximos passos…">${esc(r.descricao ?? '')}</textarea></label>
      <p class="dica-form">Com due date preenchido, o RICE aparece no calendário e em Tarefas.</p>
      ${rodapeModal()}
    </form>`);
}

async function abrirDetalheTarefaRice(id) {
  const t = await chamar('obterTarefaRice', id);
  const prazo = textoPrazo(t);
  const novoStatus = t.status === 'pendente' ? 'concluida' : 'pendente';
  abrirModal(`
    <div class="detalhe tipo-projeto ${t.status === 'concluida' ? 'concluida' : ''}">
      <div><span class="badge tipo-projeto">Projeto</span></div>
      <h2>${esc(t.titulo)}</h2>
      <p class="detalhe-materia">
        ${pontoFaculdade(t.projeto_cor)}
        <span>${esc(t.projeto_nome)} · RICE <b>${esc(rotuloRice({ tipo: t.rice_tipo, nome: t.rice_nome }))}</b>${t.rice_status ? ` (${STATUS_RICE[t.rice_status]})` : ''}</span>
      </p>
      <p class="detalhe-data">📅 <span>${formatarDataLonga(t.data)}${t.hora ? ` às ${esc(t.hora)}` : ''}</span> · <span class="prazo ${prazo.classe}">${prazo.texto}</span></p>
      ${extrasDetalhe(t)}
      ${t.descricao ? `<div class="detalhe-descricao">${esc(t.descricao)}</div>` : ''}
      <div class="modal-acoes">
        <button class="btn btn-perigo" data-tarefa-rice-excluir="${t.id}">Excluir</button>
        <span class="espaco"></span>
        <button class="btn" data-tarefa-rice-editar="${t.id}">Editar</button>
        <button class="btn btn-primario" data-tarefa-rice-status="${t.id}" data-novo-status="${novoStatus}">
          ${t.status === 'pendente' ? 'Marcar como concluída' : 'Reabrir'}
        </button>
      </div>
    </div>`);
}

function excluirTarefaRice(id) {
  return excluirComDesfazer('excluirTarefaRice', id, 'Tarefa excluída.');
}

function abrirFormularioAgente(agente) {
  const a = agente ?? { tema: '', descricao: '', modelo: 'opus' };
  abrirModal(`
    <h2>${a.id ? 'Editar contexto do chat' : 'Novo chat com o Claude'}</h2>
    <form data-form="agente" data-id="${a.id ?? ''}">
      <label>Tema <input type="text" name="tema" required maxlength="120" value="${esc(a.tema)}" placeholder="Ex.: Cálculo II — Univesp"></label>
      <label>Descrição / contexto do agente
        <textarea name="descricao" rows="8" required maxlength="20000" placeholder="Explique no que esse agente deve ser especialista: conteúdo da matéria, ementa, bibliografia, estilo de resposta que você prefere, linguagens/ferramentas usadas, o que evitar…">${esc(a.descricao)}</textarea>
      </label>
      <label>Modelo
        <select name="modelo">
          ${Object.entries(MODELOS).map(([v, m]) => `<option value="${v}" ${v === a.modelo ? 'selected' : ''}>${m.rotulo} — ${m.descricao}</option>`).join('')}
        </select>
      </label>
      ${a.id ? '<p style="margin:0;font-size:12.5px;color:var(--texto-3)">Ao salvar, a próxima mensagem abre uma sessão nova no Claude Code com o contexto atualizado; o histórico salvo aqui é reenviado como referência.</p>' : ''}
      ${rodapeModal(a.id ? 'Salvar' : 'Criar chat')}
    </form>`);
}

// ---------- Eventos: área principal ----------

conteudo.addEventListener('click', async (e) => {
  const alvo = e.target;
  if (alvo.closest('a[href^="#"]')) return;

  const concluirItem = alvo.closest('[data-concluir-item]');
  if (concluirItem) return concluirItemTarefa(concluirItem);
  const irDia = alvo.closest('[data-ir-dia]');
  if (irDia) {
    const dia = document.getElementById(`dia-${irDia.dataset.irDia}`);
    dia?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    dia?.classList.add('destaque');
    setTimeout(() => dia?.classList.remove('destaque'), 1200);
    return;
  }

  const abrirMateria = alvo.closest('[data-abrir-materia]');
  if (abrirMateria) return abrirDetalheMateria(Number(abrirMateria.dataset.abrirMateria));

  const irRice = alvo.closest('[data-ir-rice]');
  if (irRice) {
    const el = document.querySelector(`details[data-rice="${irRice.dataset.irRice}"]`);
    if (el) { el.open = true; estado.ricesAbertos.set(Number(irRice.dataset.irRice), true); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('destacar'); setTimeout(() => el.classList.remove('destacar'), 1500); }
    return;
  }

  const chipRice = alvo.closest('[data-tarefa-rice]');
  if (chipRice && !alvo.closest('.check')) return abrirDetalheTarefaRice(Number(chipRice.dataset.tarefaRice));

  const chipAvulsa = alvo.closest('[data-tarefa-avulsa]');
  if (chipAvulsa && !alvo.closest('.check')) return abrirDetalheTarefaAvulsa(Number(chipAvulsa.dataset.tarefaAvulsa));

  const chip = alvo.closest('[data-atividade]');
  if (chip && !alvo.closest('.check')) return abrirDetalhe(Number(chip.dataset.atividade));

  const chipLemb = alvo.closest('[data-lembrete]');
  if (chipLemb && !alvo.closest('.check')) return abrirDetalheLembrete(Number(chipLemb.dataset.lembrete));
  const chipAniv = alvo.closest('[data-aniversario]');
  if (chipAniv) return abrirDetalheAniversario(Number(chipAniv.dataset.aniversario));

  const nova = alvo.closest('[data-nova]');
  if (nova) return abrirFormularioAtividade({ data: nova.dataset.nova });
  const novoLembrete = alvo.closest('[data-novo-lembrete]');
  if (novoLembrete) return abrirFormularioLembrete({ data: novoLembrete.dataset.novoLembrete });

  const filtro = alvo.closest('[data-filtro]');
  if (filtro) {
    const id = Number(filtro.dataset.filtro);
    if (estado.faculdadesOcultas.has(id)) estado.faculdadesOcultas.delete(id);
    else estado.faculdadesOcultas.add(id);
    return renderCalendario();
  }
  const filtroProjeto = alvo.closest('[data-filtro-projeto]');
  if (filtroProjeto) {
    const id = Number(filtroProjeto.dataset.filtroProjeto);
    if (estado.projetosOcultos.has(id)) estado.projetosOcultos.delete(id);
    else estado.projetosOcultos.add(id);
    return renderCalendario();
  }

  const acao = alvo.closest('[data-acao]')?.dataset.acao;
  if (acao === 'mes-anterior' || acao === 'mes-seguinte') {
    const d = new Date(estado.ano, estado.mes + (acao === 'mes-anterior' ? -1 : 1), 1);
    estado.ano = d.getFullYear();
    estado.mes = d.getMonth();
    return renderCalendario();
  }
  if (acao === 'hoje') {
    estado.ano = agora.getFullYear();
    estado.mes = agora.getMonth();
    return renderCalendario();
  }
  if (acao === 'alternar-concluidas') {
    estado.mostrarConcluidas = !estado.mostrarConcluidas;
    return renderTarefas();
  }
  if (acao === 'reagendar-atrasadas') return reagendarAtrasadas();
  if (acao === 'abrir-pasta-banco') return window.api.abrirPastaBanco();
  if (acao === 'novo-chat') return abrirFormularioAgente();
  if (acao === 'guia-chat') return abrirGuiaChat();

  if (alvo.closest('[data-anexar]')) return document.getElementById('chat-arquivo')?.click();
  const removerImagem = alvo.closest('[data-remover-imagem]');
  if (removerImagem) {
    const [removida] = estado.chatImagens.splice(Number(removerImagem.dataset.removerImagem), 1);
    if (removida) URL.revokeObjectURL(removida.url);
    return desenharPrevias();
  }
  const ampliar = alvo.closest('[data-ampliar]');
  if (ampliar) {
    // Todas as imagens da mesma nota (ou da mesma mensagem do chat), para passar com as setas.
    const grupo = [...(ampliar.closest('.nota-leitura, .msg-imagens, .nota-folha') ?? document).querySelectorAll('[data-ampliar]')];
    return Visualizador.abrir(grupo.map((i) => i.getAttribute('src')), Math.max(0, grupo.indexOf(ampliar)));
  }

  const abrirChat = alvo.closest('[data-abrir-chat]');
  if (abrirChat) { location.hash = `#/chats/${abrirChat.dataset.abrirChat}`; return; }

  const editarAgente = alvo.closest('[data-editar-agente]');
  if (editarAgente) return abrirFormularioAgente(await chamar('obterAgente', Number(editarAgente.dataset.editarAgente)));
  const limparChat = alvo.closest('[data-limpar-chat]');
  if (limparChat) {
    if (!confirm('Apagar todas as mensagens desta conversa? O contexto do agente é mantido.')) return;
    await chamar('limparMensagens', Number(limparChat.dataset.limparChat));
    return renderizar();
  }
  const excluirAgente = alvo.closest('[data-excluir-agente]');
  if (excluirAgente) {
    if (!confirm('Excluir este chat e todo o histórico?')) return;
    await chamar('excluirAgente', Number(excluirAgente.dataset.excluirAgente));
    mostrarToast('Chat excluído.', 'ok');
    location.hash = '#/chats';
    return;
  }

  const dia = alvo.closest('[data-dia]');
  if (dia) return abrirEscolhaDia(dia.dataset.dia);

  const editarFaculdade = alvo.closest('[data-editar-faculdade]');
  if (editarFaculdade) {
    const faculdades = await chamar('listarFaculdades');
    const f = faculdades.find((x) => x.id === Number(editarFaculdade.dataset.editarFaculdade));
    return f && abrirFormularioFaculdade(f);
  }
  const excluirFaculdade = alvo.closest('[data-excluir-faculdade]');
  if (excluirFaculdade) {
    if (!confirm('Excluir esta faculdade? Todos os semestres, matérias, atividades e lembretes dela serão apagados.')) return;
    return excluirComDesfazer('excluirFaculdade', Number(excluirFaculdade.dataset.excluirFaculdade), 'Faculdade excluída.');
  }

  const novoSemestre = alvo.closest('[data-novo-semestre]');
  if (novoSemestre) {
    await chamar('criarSemestre', { faculdadeId: Number(novoSemestre.dataset.novoSemestre) });
    return renderFaculdades();
  }
  const excluirSemestre = alvo.closest('[data-excluir-semestre]');
  if (excluirSemestre) {
    if (!confirm('Excluir este semestre? As matérias e atividades dele serão apagadas.')) return;
    return excluirComDesfazer('excluirSemestre', Number(excluirSemestre.dataset.excluirSemestre), 'Semestre excluído.');
  }

  const editarMateria = alvo.closest('[data-editar-materia]');
  if (editarMateria) {
    const materias = await chamar('listarMateriasParaSelecao');
    const m = materias.find((x) => x.id === Number(editarMateria.dataset.editarMateria));
    return m && abrirFormularioMateria(m);
  }
  const excluirMateria = alvo.closest('[data-excluir-materia]');
  if (excluirMateria) {
    if (!confirm('Excluir esta matéria? As atividades dela serão apagadas.')) return;
    return excluirComDesfazer('excluirMateria', Number(excluirMateria.dataset.excluirMateria), 'Matéria excluída.');
  }

  const editarProjeto = alvo.closest('[data-editar-projeto]');
  if (editarProjeto) return abrirFormularioProjeto(await chamar('obterProjeto', Number(editarProjeto.dataset.editarProjeto)));
  const excluirProjeto = alvo.closest('[data-excluir-projeto]');
  if (excluirProjeto) {
    if (!confirm('Excluir este projeto? Todos os RICEs e tarefas dele serão apagados.')) return;
    return excluirComDesfazer('excluirProjeto', Number(excluirProjeto.dataset.excluirProjeto), 'Projeto excluído.');
  }
  const editarRice = alvo.closest('[data-editar-rice]');
  if (editarRice) return abrirFormularioRice(await chamar('obterRice', Number(editarRice.dataset.editarRice)));
  const excluirRice = alvo.closest('[data-excluir-rice]');
  if (excluirRice) {
    return excluirComDesfazer('excluirRice', Number(excluirRice.dataset.excluirRice), 'RICE excluído.');
  }
  const editarTarefaRice = alvo.closest('[data-editar-tarefa-rice]');
  if (editarTarefaRice) return abrirFormularioTarefaRice({ tarefa: await chamar('obterTarefaRice', Number(editarTarefaRice.dataset.editarTarefaRice)) });
  const excluirTarefa = alvo.closest('[data-excluir-tarefa-rice]');
  if (excluirTarefa) return excluirTarefaRice(Number(excluirTarefa.dataset.excluirTarefaRice));
});

conteudo.addEventListener('change', async (e) => {
  const alvo = e.target;
  if (alvo.dataset.concluir) {
    await chamar('definirStatusAtividade', { id: Number(alvo.dataset.concluir), status: alvo.checked ? 'concluida' : 'pendente' });
    return renderizar();
  }
  if (alvo.dataset.concluirLembrete) {
    await chamar('definirStatusLembrete', { id: Number(alvo.dataset.concluirLembrete), status: alvo.checked ? 'concluida' : 'pendente' });
    return renderizar();
  }
  if (alvo.dataset.statusSemestre) {
    await chamar('definirStatusSemestre', { id: Number(alvo.dataset.statusSemestre), status: alvo.value });
    return renderFaculdades();
  }
  if (alvo.dataset.statusMateria) {
    await chamar('definirStatusMateria', { id: Number(alvo.dataset.statusMateria), status: alvo.value });
    return renderFaculdades();
  }
  if (alvo.dataset.concluirTarefaRice) {
    await chamar('definirStatusTarefaRice', { id: Number(alvo.dataset.concluirTarefaRice), status: alvo.checked ? 'concluida' : 'pendente' });
    return renderizar();
  }
  if (alvo.dataset.concluirRice) {
    await chamar('definirStatusRice', { id: Number(alvo.dataset.concluirRice), status: alvo.checked ? 'completed' : 'in_progress' });
    return renderizar();
  }
  if (alvo.dataset.statusProjeto) {
    await chamar('definirStatusProjeto', { id: Number(alvo.dataset.statusProjeto), status: alvo.value });
    return renderProjetos();
  }
  if (alvo.dataset.statusRice) {
    await chamar('definirStatusRice', { id: Number(alvo.dataset.statusRice), status: alvo.value });
    return renderProjetos();
  }
});

conteudo.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!form.dataset.form) return;
  e.preventDefault();
  const dados = Object.fromEntries(new FormData(form));

  if (form.dataset.form === 'nova-materia') {
    await chamar('criarMateria', { semestreId: Number(form.dataset.semestreId), ...dados });
    estado.semestresAbertos.set(Number(form.dataset.semestreId), true);
    mostrarToast('Matéria adicionada.', 'ok');
    return renderFaculdades();
  }
  if (form.dataset.form === 'nova-faculdade') {
    await chamar('criarFaculdade', dados);
    mostrarToast('Faculdade adicionada.', 'ok');
    return renderFaculdades();
  }
  if (form.dataset.form === 'chat') return enviarMensagemChat(form);
  if (form.dataset.form === 'novo-projeto') {
    await chamar('criarProjeto', dados);
    mostrarToast('Projeto adicionado.', 'ok');
    return renderProjetos();
  }
  if (form.dataset.form === 'novo-rice') {
    const novoId = await chamar('criarRice', { projetoId: Number(form.dataset.projetoId), ...dados });
    estado.ricesAbertos.set(novoId, true);
    mostrarToast('RICE adicionado.', 'ok');
    return renderProjetos();
  }
  if (form.dataset.form === 'nova-tarefa-rice') {
    await chamar('criarTarefaRice', { riceId: Number(form.dataset.riceId), ...dados });
    estado.ricesAbertos.set(Number(form.dataset.riceId), true);
    mostrarToast('Tarefa adicionada ao calendário.', 'ok');
    return renderProjetos();
  }
});

conteudo.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && e.target.matches('.chat-envio textarea')) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});

conteudo.addEventListener('change', (e) => {
  if (e.target.id === 'chat-arquivo') {
    adicionarImagensChat([...e.target.files]);
    e.target.value = '';
  }
});

conteudo.addEventListener('paste', (e) => {
  if (!e.target.matches('.chat-envio textarea')) return;
  const arquivos = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (!arquivos.length) return;
  e.preventDefault();
  adicionarImagensChat(arquivos);
});

conteudo.addEventListener('dragover', (e) => {
  const form = e.target.closest?.('.chat');
  if (!form || !e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  document.querySelector('.chat-envio')?.classList.add('arrastando');
});

conteudo.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget || !e.target.closest?.('.chat')?.contains(e.relatedTarget)) {
    document.querySelector('.chat-envio')?.classList.remove('arrastando');
  }
});

conteudo.addEventListener('drop', (e) => {
  if (!e.target.closest?.('.chat')) return;
  e.preventDefault();
  document.querySelector('.chat-envio')?.classList.remove('arrastando');
  adicionarImagensChat([...(e.dataTransfer?.files ?? [])]);
});

conteudo.addEventListener('input', (e) => {
  if (e.target.matches('.chat-envio textarea')) {
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
  }
});

conteudo.addEventListener('toggle', (e) => {
  const det = e.target.closest?.('[data-semestre]');
  if (det) estado.semestresAbertos.set(Number(det.dataset.semestre), det.open);
  const rice = e.target.closest?.('[data-rice]');
  if (rice) estado.ricesAbertos.set(Number(rice.dataset.rice), rice.open);
  if (e.target.matches?.('[data-depois]')) estado.tarefasDepoisAberto = e.target.open;
}, true);

// ---------- Eventos: modal ----------

// Só fecha se o clique começou E terminou no fundo (selecionar texto e soltar fora não fecha).
let cliqueComecouNoFundo = false;
modal.addEventListener('pointerdown', (e) => { cliqueComecouNoFundo = e.target === modal; });
modal.addEventListener('click', (e) => {
  if (e.target === modal && cliqueComecouNoFundo && !arrasteModal.acabouDeArrastar) fecharModal();
});

// ---------- Arrastar a janela (modal) ----------
// Pega pelo título (h2), pela alça no topo ou pelas bordas vazias da caixa.
// A posição fica guardada enquanto o app estiver aberto; duplo clique no título recentraliza.
const arrasteModal = { x: 0, y: 0, ativo: null, acabouDeArrastar: false };

function aplicarPosicaoModal() {
  // Mantém pelo menos uma faixa da caixa dentro da janela, para nunca "perder" o modal.
  modalCaixa.style.translate = '0px 0px';
  const r = modalCaixa.getBoundingClientRect();
  const margem = 60;
  const minX = margem - r.right, maxX = window.innerWidth - margem - r.left;
  const minY = -r.top, maxY = window.innerHeight - 50 - r.top;
  arrasteModal.x = Math.min(maxX, Math.max(minX, arrasteModal.x));
  arrasteModal.y = Math.min(maxY, Math.max(minY, arrasteModal.y));
  modalCaixa.style.translate = `${arrasteModal.x}px ${arrasteModal.y}px`;
}

function podeArrastarDe(alvo) {
  if (alvo === modalCaixa) return true;
  if (alvo.closest('input, select, textarea, button, a, label, [contenteditable="true"], img')) return false;
  if (alvo.matches('.detalhe, .nuvem-janela, form')) return true; // espaço vazio da caixa
  return !!alvo.closest('h2');
}

modalCaixa.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !podeArrastarDe(e.target)) return;
  // Clique na barra de rolagem da própria caixa não arrasta.
  if (e.target === modalCaixa && e.offsetX > modalCaixa.clientWidth) return;
  e.preventDefault();
  arrasteModal.ativo = { px: e.clientX, py: e.clientY, x0: arrasteModal.x, y0: arrasteModal.y, moveu: false };
  modalCaixa.setPointerCapture(e.pointerId);
  modal.classList.add('arrastando');
});
modalCaixa.addEventListener('pointermove', (e) => {
  const a = arrasteModal.ativo;
  if (!a) return;
  const dx = e.clientX - a.px, dy = e.clientY - a.py;
  if (!a.moveu && Math.abs(dx) + Math.abs(dy) < 3) return;
  a.moveu = true;
  arrasteModal.x = a.x0 + dx;
  arrasteModal.y = a.y0 + dy;
  modalCaixa.style.translate = `${arrasteModal.x}px ${arrasteModal.y}px`;
});
function soltarModal() {
  if (!arrasteModal.ativo) return;
  const moveu = arrasteModal.ativo.moveu;
  arrasteModal.ativo = null;
  modal.classList.remove('arrastando');
  if (moveu) {
    aplicarPosicaoModal();
    arrasteModal.acabouDeArrastar = true;
    setTimeout(() => { arrasteModal.acabouDeArrastar = false; }, 0);
  }
}
modalCaixa.addEventListener('pointerup', soltarModal);
modalCaixa.addEventListener('pointercancel', soltarModal);
modalCaixa.addEventListener('dblclick', (e) => {
  if (!podeArrastarDe(e.target)) return;
  arrasteModal.x = 0; arrasteModal.y = 0;
  modalCaixa.style.translate = '0px 0px';
});
window.addEventListener('resize', () => {
  if (!modal.classList.contains('oculto')) aplicarPosicaoModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.classList.contains('oculto')) fecharModal();
});

modalCaixa.addEventListener('change', async (e) => {
  const campoNota = e.target.closest?.('[data-nota-de], [data-peso-de]');
  if (campoNota) {
    const linha = campoNota.closest('tr');
    const id = Number(linha.dataset.avaliacao);
    const materiaId = Number(modalCaixa.querySelector('[data-materia-detalhe]')?.dataset.materiaDetalhe);
    try {
      await chamar('definirNotaAtividade', { id, notaObtida: linha.querySelector('[data-nota-de]').value, peso: linha.querySelector('[data-peso-de]').value });
    } catch { return; }
    // Redesenha a média mantendo o foco no campo para onde a pessoa foi (Tab).
    await new Promise((r) => setTimeout(r, 0));
    const foco = document.activeElement?.matches?.('[data-nota-de], [data-peso-de]')
      ? (document.activeElement.dataset.notaDe ? `[data-nota-de="${document.activeElement.dataset.notaDe}"]` : `[data-peso-de="${document.activeElement.dataset.pesoDe}"]`)
      : null;
    await abrirDetalheMateria(materiaId);
    if (foco) modalCaixa.querySelector(foco)?.focus();
    if (rotaAtual().nome === 'faculdades' || rotaAtual().nome === 'painel') renderizar();
    return;
  }
  if (e.target.name === 'vinculo') return mostrarPainelVinculo(e.target.form);
  if (e.target.matches?.('[data-campo-aviso]')) {
    const em = e.target.form.querySelector('[data-aviso-em]');
    em.hidden = e.target.value !== 'em';
    if (!em.hidden) em.querySelector('input').focus();
  }
  if (e.target.name === 'tipo' && e.target.form?.dataset.form === 'tarefa') {
    const campos = e.target.form.querySelector('.campos-avaliacao');
    if (campos) campos.hidden = e.target.value === 'tarefa';
    return;
  }
  if (e.target.name === 'faculdadeId' && e.target.form?.dataset.form === 'lembrete') {
    e.target.form.elements.materiaId.innerHTML = opcoesMateriasDaFaculdade(estado.materiasCache ?? [], e.target.value, null);
  }
});

modalCaixa.addEventListener('click', async (e) => {
  const alvo = e.target;
  if (alvo.closest('[data-fechar]')) return fecharModal();

  const escolha = alvo.closest('[data-escolha]');
  if (escolha) {
    const { data } = escolha.dataset;
    if (escolha.dataset.escolha === 'lembrete') return abrirFormularioLembrete({ data });
    if (escolha.dataset.escolha === 'aniversario') return abrirFormularioAniversario({ data });
    if (escolha.dataset.escolha === 'tarefa-rice') return abrirFormularioTarefaRice({ data });
    return abrirFormularioAtividade({ data });
  }

  const abrirMateria = alvo.closest('[data-abrir-materia]');
  if (abrirMateria) return abrirDetalheMateria(Number(abrirMateria.dataset.abrirMateria));
  const editarMateriaDetalhe = alvo.closest('[data-editar-materia-detalhe]');
  if (editarMateriaDetalhe) {
    const m = (await chamar('listarMateriasParaSelecao')).find((x) => x.id === Number(editarMateriaDetalhe.dataset.editarMateriaDetalhe));
    return m && abrirFormularioMateria(m, { voltar: true });
  }
  const novaAvaliacao = alvo.closest('[data-nova-avaliacao]');
  if (novaAvaliacao) return abrirFormularioAtividade({ materiaId: Number(novaAvaliacao.dataset.novaAvaliacao), tipo: 'prova' });
  const avaliacao = alvo.closest('[data-detalhe-materia][data-atividade]');
  if (avaliacao) return abrirDetalhe(Number(avaliacao.dataset.atividade));
  const plano = alvo.closest('[data-plano-estudos]');
  if (plano) return abrirPlanoEstudos(Number(plano.dataset.planoEstudos));
  if (alvo.closest('[data-plano-criar]')) return criarTarefasDoPlano();
  const resultadoBusca = alvo.closest('[data-busca-item]');
  if (resultadoBusca) return abrirResultadoBusca(resultadoBusca);

  const editarTarefaRice = alvo.closest('[data-tarefa-rice-editar]');
  if (editarTarefaRice) return abrirFormularioTarefaRice({ tarefa: await chamar('obterTarefaRice', Number(editarTarefaRice.dataset.tarefaRiceEditar)) });
  const excluirTarefa = alvo.closest('[data-tarefa-rice-excluir]');
  if (excluirTarefa) {
    fecharModal();
    return excluirTarefaRice(Number(excluirTarefa.dataset.tarefaRiceExcluir));
  }
  const statusTarefaRice = alvo.closest('[data-tarefa-rice-status]');
  if (statusTarefaRice) {
    await chamar('definirStatusTarefaRice', { id: Number(statusTarefaRice.dataset.tarefaRiceStatus), status: statusTarefaRice.dataset.novoStatus });
    fecharModal();
    return renderizar();
  }

  const editarAvulsa = alvo.closest('[data-avulsa-editar]');
  if (editarAvulsa) {
    const t = await chamar('obterTarefaAvulsa', Number(editarAvulsa.dataset.avulsaEditar));
    return abrirFormularioTarefa({ item: t, origem: 'avulsa' });
  }
  const excluirAvulsa = alvo.closest('[data-avulsa-excluir]');
  if (excluirAvulsa) {
    fecharModal();
    return excluirComDesfazer('excluirTarefaAvulsa', Number(excluirAvulsa.dataset.avulsaExcluir), 'Tarefa excluída.');
  }
  const statusAvulsa = alvo.closest('[data-avulsa-status]');
  if (statusAvulsa) {
    await chamar('definirStatusTarefaAvulsa', { id: Number(statusAvulsa.dataset.avulsaStatus), status: statusAvulsa.dataset.novoStatus });
    fecharModal();
    return renderizar();
  }
  const abrirNota = alvo.closest('[data-abrir-nota-tarefa]');
  if (abrirNota) {
    fecharModal();
    N.notaId = Number(abrirNota.dataset.abrirNotaTarefa);
    N.filtro = 'todas';
    N.busca = '';
    if (location.hash === '#/notas') return renderizar();
    location.hash = '#/notas';
    return;
  }

  const editar = alvo.closest('[data-detalhe-editar]');
  if (editar) return abrirFormularioAtividade({ atividade: await chamar('obterAtividade', Number(editar.dataset.detalheEditar)) });
  const excluir = alvo.closest('[data-detalhe-excluir]');
  if (excluir) {
    fecharModal();
    return excluirComDesfazer('excluirAtividade', Number(excluir.dataset.detalheExcluir), 'Atividade excluída.');
  }
  const status = alvo.closest('[data-detalhe-status]');
  if (status) {
    await chamar('definirStatusAtividade', { id: Number(status.dataset.detalheStatus), status: status.dataset.novoStatus });
    fecharModal();
    return renderizar();
  }

  const editarAniv = alvo.closest('[data-aniversario-editar]');
  if (editarAniv) return abrirFormularioAniversario({ aniversario: await chamar('obterAniversario', Number(editarAniv.dataset.aniversarioEditar)) });
  const excluirAniv = alvo.closest('[data-aniversario-excluir]');
  if (excluirAniv) {
    fecharModal();
    return excluirComDesfazer('excluirAniversario', Number(excluirAniv.dataset.aniversarioExcluir), 'Aniversário excluído.');
  }
  const editarLemb = alvo.closest('[data-lembrete-editar]');
  if (editarLemb) return abrirFormularioLembrete({ lembrete: await chamar('obterLembrete', Number(editarLemb.dataset.lembreteEditar)) });
  const excluirLemb = alvo.closest('[data-lembrete-excluir]');
  if (excluirLemb) {
    fecharModal();
    return excluirComDesfazer('excluirLembrete', Number(excluirLemb.dataset.lembreteExcluir), 'Lembrete excluído.');
  }
  const statusLemb = alvo.closest('[data-lembrete-status]');
  if (statusLemb) {
    await chamar('definirStatusLembrete', { id: Number(statusLemb.dataset.lembreteStatus), status: statusLemb.dataset.novoStatus });
    fecharModal();
    return renderizar();
  }
});

modalCaixa.addEventListener('submit', async (e) => {
  const form = e.target;
  e.preventDefault();
  const dados = Object.fromEntries(new FormData(form));
  const id = form.dataset.id ? Number(form.dataset.id) : null;
  if ('aviso' in dados) {
    try { dados.aviso = valorAviso(dados); } catch (erro) { return mostrarToast(erro.message, 'aviso'); }
    delete dados.avisoEm;
  }

  switch (form.dataset.form) {
    case 'aniversario':
      await chamar(id ? 'atualizarAniversario' : 'criarAniversario', { id, ...dados });
      mostrarToast('Aniversário salvo.', 'ok');
      break;
    case 'atividade': {
      await chamar(id ? 'atualizarAtividade' : 'criarAtividade', { id, ...dados });
      const data = dataDeISO(dados.data);
      estado.ano = data.getFullYear();
      estado.mes = data.getMonth();
      mostrarToast('Atividade salva.', 'ok');
      break;
    }
    case 'lembrete': {
      await chamar(id ? 'atualizarLembrete' : 'criarLembrete', { id, ...dados });
      const data = dataDeISO(dados.data);
      estado.ano = data.getFullYear();
      estado.mes = data.getMonth();
      mostrarToast('Lembrete salvo.', 'ok');
      break;
    }
    case 'faculdade':
      await chamar('atualizarFaculdade', { id, ...dados });
      break;
    case 'projeto':
      await chamar('atualizarProjeto', { id, ...dados });
      break;
    case 'colecao': {
      const novoId = await chamar(id ? 'atualizarColecao' : 'criarColecao', { id, ...dados });
      if (!id) N.filtro = `c:${novoId}`;
      break;
    }
    case 'rice':
      await chamar('atualizarRice', { id, ...dados });
      mostrarToast('RICE salvo.', 'ok');
      break;
    case 'tarefa': {
      const vinculo = dados.vinculo;
      const destino = ORIGEM_DO_VINCULO[vinculo];
      const origemAtual = form.dataset.origem || null;
      const payload = {
        titulo: dados.titulo, descricao: dados.descricao, data: dados.data, hora: dados.hora,
        tipo: dados.tipo, materiaId: dados.materiaId, riceId: dados.riceId,
        prioridade: dados.prioridade || null, repetir: dados.repetir || null, peso: dados.peso, notaObtida: dados.notaObtida, aviso: dados.aviso,
        notaId: vinculo === 'nota' ? dados.notaSel : vinculo === 'nenhum' ? null : (dados.notaOrigem || null),
      };
      if ((vinculo === 'materia' && !dados.materiaId) || (vinculo === 'rice' && !dados.riceId) || (vinculo === 'nota' && !dados.notaSel)) {
        return mostrarToast(`Escolha ${vinculo === 'materia' ? 'uma matéria' : vinculo === 'rice' ? 'um RICE' : 'uma nota'} ou mude o vínculo.`, 'aviso');
      }
      const metodos = {
        atividade: ['criarAtividade', 'atualizarAtividade'],
        rice: ['criarTarefaRice', 'atualizarTarefaRice'],
        avulsa: ['criarTarefaAvulsa', 'atualizarTarefaAvulsa'],
      }[destino];
      if (!id) {
        await chamar(metodos[0], payload);
        estado.ultimoVinculo = vinculo;
      } else if (origemAtual === destino) {
        await chamar(metodos[1], { id, ...payload });
      } else {
        await chamar('moverTarefa', { origem: origemAtual, id, destino, ...payload });
      }
      const data = dataDeISO(dados.data);
      estado.ano = data.getFullYear();
      estado.mes = data.getMonth();
      mostrarToast('Tarefa salva.', 'ok');
      break;
    }
    case 'tarefa-rice': {
      await chamar(id ? 'atualizarTarefaRice' : 'criarTarefaRice', { id, ...dados });
      const data = dataDeISO(dados.data);
      estado.ano = data.getFullYear();
      estado.mes = data.getMonth();
      mostrarToast('Tarefa salva.', 'ok');
      break;
    }
    case 'materia':
      await chamar('atualizarMateria', { id, ...dados, aulaDias: new FormData(form).getAll('aulaDias').join(',') });
      if (form.dataset.voltarMateria) {
        fecharModal();
        await renderizar();
        return abrirDetalheMateria(id);
      }
      break;
    case 'agente': {
      if (id) {
        await chamar('atualizarAgente', { id, ...dados });
        mostrarToast('Contexto atualizado.', 'ok');
      } else {
        const novoId = await chamar('criarAgente', dados);
        fecharModal();
        location.hash = `#/chats/${novoId}`;
        return;
      }
      break;
    }
  }
  fecharModal();
  renderizar();
});

// ---------- Inicialização ----------

// Legenda de cores da barra lateral. Para um tipo novo: crie a classe .tipo-<nome> { --tipo: <cor>; } no CSS e uma linha aqui.
const LEGENDA_CORES = [
  { classe: 'tipo-tarefa', rotulo: 'Tarefa', dica: 'Tarefas das matérias' },
  { classe: 'tipo-trabalho', rotulo: 'Trabalho', dica: 'Trabalhos das matérias' },
  { classe: 'tipo-prova', rotulo: 'Prova', dica: 'Provas das matérias' },
  { classe: 'tipo-lembrete', rotulo: 'Lembrete', dica: 'Lembretes' },
  { classe: 'tipo-projeto', rotulo: 'Projeto', dica: 'Tarefas dos RICEs dos projetos' },
  { classe: 'tipo-avulsa', rotulo: 'Avulsa / nota', dica: 'Tarefas sem vínculo ou criadas a partir de notas' },
  { classe: 'tipo-aniversario', rotulo: 'Aniversário', dica: 'Aniversários (repetem todo ano)' },
];
function desenharLegenda() {
  const caixa = document.getElementById('legenda');
  if (!caixa) return;
  document.getElementById('legenda-previa').innerHTML = LEGENDA_CORES.map((l) => `<i class="${l.classe}"></i>`).join('');
  document.getElementById('legenda-grade').innerHTML = LEGENDA_CORES
    .map((l) => `<span class="legenda-chip ${l.classe}" title="${esc(l.dica)}"><i></i><span>${esc(l.rotulo)}</span></span>`).join('');
  caixa.open = localStorage.getItem('legendaAberta') === '1';
  caixa.addEventListener('toggle', () => localStorage.setItem('legendaAberta', caixa.open ? '1' : '0'));
}
desenharLegenda();

document.getElementById('btn-nova-atividade').addEventListener('click', () => abrirFormularioAtividade());
document.getElementById('btn-novo-lembrete').addEventListener('click', () => abrirFormularioLembrete());
document.querySelector('.tema-seletor').addEventListener('click', (e) => {
  const botao = e.target.closest('[data-tema]');
  if (botao) aplicarTema(botao.dataset.tema);
});
aplicarTema(localStorage.getItem('tema') ?? 'system');
window.addEventListener('hashchange', renderizar);
// Espera os outros scripts (notas.js) carregarem antes do primeiro desenho.
document.addEventListener('DOMContentLoaded', renderizar);
