// Tela de Notas: coleções → notas, com vínculo opcional a uma matéria ou a um RICE.
// Layout em três colunas (coleções | lista | editor), salvamento automático e checklists.

const EMOJIS_COLECAO = ['📁', '🏠', '🎓', '💼', '💡', '🛒', '📚', '✈️', '💪', '🍳', '💰', '🎯', '🧠', '🎮', '🎵', '❤️'];
const SUGESTOES_COLECAO = [
  { nome: 'Casa', emoji: '🏠' },
  { nome: 'Faculdade', emoji: '🎓' },
  { nome: 'Trabalho', emoji: '💼' },
  { nome: 'Ideias', emoji: '💡' },
];
const FILTROS_NOTAS = {
  todas: { icone: '🗒️', rotulo: 'Todas as notas', teste: () => true },
  fixadas: { icone: '📌', rotulo: 'Fixadas', teste: (n) => n.fixada },
  faculdade: { icone: '🎓', rotulo: 'De matérias', teste: (n) => n.materia_id },
  projetos: { icone: '💼', rotulo: 'De RICEs', teste: (n) => n.rice_id },
};

const N = {
  filtro: 'todas', // chave de FILTROS_NOTAS ou "c:<id da coleção>"
  notaId: null,
  busca: '',
  modo: 'editar', // editar | ler
  colecoes: [],
  notas: [],
  materias: [],
  rices: [],
  sujo: false,
  timer: null,
};

// ---------- Utilidades ----------

const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function agoraLocal() {
  const d = new Date();
  return `${iso(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function dataHoraDe(s) {
  const [data, hora = '00:00:00'] = s.split(' ');
  const [h, m, seg] = hora.split(':').map(Number);
  const d = dataDeISO(data);
  d.setHours(h, m, seg || 0);
  return d;
}

function tempoRelativo(s) {
  const d = dataHoraDe(s);
  const min = Math.round((Date.now() - d) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const dias = diasEntre(iso(d), hojeISO());
  if (dias === 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (dias === 1) return 'ontem';
  if (dias < 7) return DIAS_SEMANA[d.getDay()].toLowerCase();
  return `${d.getDate()} ${MESES_CURTOS[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}

// ---------- Imagens dentro da nota ----------
// Cada imagem ocupa uma linha própria do texto salvo: ![img](<arquivo> <largura em px>).
// No editor essa linha nunca aparece: vira um bloco com a imagem de verdade.
const RE_LINHA_IMAGEM = /^!\[img\]\(([0-9a-f-]{36}\.(?:png|jpg|gif|webp))(?: (\d{1,4}))?\)$/;
const TIPOS_IMAGEM_NOTA = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_BYTES_IMAGEM_NOTA = 15 * 1024 * 1024;
const LARGURA_IMAGEM = { padrao: 560, min: 80, max: 1600 };
const TAMANHOS_IMAGEM = { P: 240, M: 420, G: 640, total: LARGURA_IMAGEM.max };

const urlImagemNota = (notaId, arquivo) => `anexo://nota/${notaId}/${arquivo}`;
const limitarLargura = (px) => Math.min(Math.max(Math.round(px), LARGURA_IMAGEM.min), LARGURA_IMAGEM.max);
const linhaImagem = (arquivo, largura) => `![img](${arquivo}${largura ? ` ${limitarLargura(largura)}` : ''})`;
const ehLinhaImagem = (linha) => RE_LINHA_IMAGEM.test(linha);
const textoSemImagens = (conteudo) => String(conteudo).split('\n').filter((l) => !ehLinhaImagem(l)).join('\n');

// Divide o texto salvo em blocos: sempre texto, imagem, texto, imagem, ..., texto.
function blocosDaNota(conteudo) {
  const blocos = [];
  let texto = [];
  for (const linha of String(conteudo).split('\n')) {
    const m = linha.match(RE_LINHA_IMAGEM);
    if (!m) { texto.push(linha); continue; }
    blocos.push({ tipo: 'texto', valor: texto.join('\n') });
    blocos.push({ tipo: 'imagem', arquivo: m[1], largura: m[2] ? Number(m[2]) : null });
    texto = [];
  }
  blocos.push({ tipo: 'texto', valor: texto.join('\n') });
  return blocos;
}

// Primeira linha com texto, sem marcação de markdown, para a prévia da lista.
function previaNota(conteudo) {
  for (const linha of String(conteudo).split('\n')) {
    if (ehLinhaImagem(linha)) continue;
    const limpa = linha.replace(/^\s*(#{1,3}\s+|[-*•—]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, '').replace(/[*`]/g, '').trim();
    if (limpa) return limpa;
  }
  return String(conteudo).split('\n').some(ehLinhaImagem) ? '📷 Imagem' : 'Sem conteúdo';
}

function textoRodape(n) {
  const imagens = String(n.conteudo).split('\n').filter(ehLinhaImagem).length;
  return `${contarPalavras(textoSemImagens(n.conteudo))} palavra(s)${imagens ? ` · ${imagens} imagem(ns)` : ''} · criada em ${dataHoraDe(n.criada_em).toLocaleDateString('pt-BR')}`;
}
const contarPalavras = (s) => (String(s).match(/\S+/g) ?? []).length;
const notaAtual = () => N.notas.find((n) => n.id === N.notaId) ?? null;
const colecaoDoFiltro = () => (N.filtro.startsWith('c:') ? N.colecoes.find((c) => c.id === Number(N.filtro.slice(2))) : null);

// Texto normalizado de cada nota guardado em cache: a busca não reprocessa notas que não mudaram.
const cacheBusca = new WeakMap();
function textoBusca(n) {
  const c = cacheBusca.get(n);
  if (c && c.titulo === n.titulo && c.conteudo === n.conteudo) return c.texto;
  const texto = normalizar(`${n.titulo}\n${textoSemImagens(n.conteudo)}`);
  cacheBusca.set(n, { titulo: n.titulo, conteudo: n.conteudo, texto });
  return texto;
}

function notasVisiveis() {
  const colecao = colecaoDoFiltro();
  const teste = colecao ? (n) => n.colecao_id === colecao.id : FILTROS_NOTAS[N.filtro]?.teste ?? (() => true);
  const termos = normalizar(N.busca).split(/\s+/).filter(Boolean);
  return N.notas
    .filter(teste)
    .filter((n) => !termos.length || termos.every((t) => textoBusca(n).includes(t)))
    .sort((a, b) => b.fixada - a.fixada || b.atualizada_em.localeCompare(a.atualizada_em) || b.id - a.id);
}

function chipVinculo(n) {
  if (n.materia_id) {
    return `<span class="nota-vinculo" title="Matéria · ${esc(n.faculdade_nome)}">${pontoFaculdade(n.faculdade_cor)}${esc(n.materia_nome)}</span>`;
  }
  if (n.rice_id) {
    return `<span class="nota-vinculo" title="RICE · ${esc(n.projeto_nome)}">${pontoFaculdade(n.projeto_cor)}${esc(rotuloRice({ tipo: n.rice_tipo, nome: n.rice_nome }))}</span>`;
  }
  return '';
}

function opcoesVinculo(n) {
  const atual = n.materia_id ? `m:${n.materia_id}` : n.rice_id ? `r:${n.rice_id}` : '';
  const grupos = new Map();
  for (const m of N.materias) {
    const chave = `🎓 ${m.faculdade_nome} · ${m.semestre_numero}º semestre`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push({ valor: `m:${m.id}`, rotulo: m.nome });
  }
  for (const r of N.rices) {
    const chave = `💼 ${r.projeto_nome}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push({ valor: `r:${r.id}`, rotulo: rotuloRice(r) });
  }
  return `<option value="" ${atual ? '' : 'selected'}>Sem vínculo</option>` + [...grupos.entries()].map(([grupo, itens]) => `
    <optgroup label="${esc(grupo)}">
      ${itens.map((i) => `<option value="${i.valor}" ${i.valor === atual ? 'selected' : ''}>${esc(i.rotulo)}</option>`).join('')}
    </optgroup>`).join('');
}

// Marcadores que o editor cria sozinho: "* " vira tópico e "- " vira travessão.
const MARCADORES_AUTO = { '*': '• ', '-': '— ' };

// Markdown da nota + checklists clicáveis ("- [ ] item" / "- [x] item") + itens com travessão + imagens.
function renderizarNota(n) {
  const imagens = new Map();
  const marcado = String(n.conteudo).split('\n').map((bruta, i) => {
    const linha = bruta.replace(/[\u0000-\u0003]/g, ''); // caracteres usados como marcadores internos
    const img = linha.match(RE_LINHA_IMAGEM);
    if (img) {
      imagens.set(String(i), { arquivo: img[1], largura: img[2] ? Number(img[2]) : null });
      return `\n\u0003${i}\u0003\n`; // linha isolada: vira um parágrafo próprio
    }
    return linha
      .replace(/^(\s*[-*•—]\s+)\[([ xX])\]\s+/, (_, prefixo, x) => `${prefixo}\u0001${i}:${x.trim() ? 1 : 0}\u0001`)
      .replace(/^(\s*—\s+)(?!\u0001)/, '$1\u0002');
  });
  return renderizarMarkdown(marcado.join('\n'))
    .replace(/<p>\u0003(\d+)\u0003<\/p>/g, (_, i) => {
      const img = imagens.get(i);
      if (!img) return '';
      return `<figure class="nota-imagem-leitura" style="${img.largura ? `width:${img.largura}px` : ''}"><img src="${urlImagemNota(n.id, img.arquivo)}" alt="Imagem da nota" loading="lazy" decoding="async" data-ampliar title="Clique para ampliar"></figure>`;
    })
    .replace(/<li>\u0001(\d+):([01])\u0001/g, (_, linha, feito) =>
      `<li class="item-check ${feito === '1' ? 'feito' : ''}"><input type="checkbox" data-nota-check="${linha}" ${feito === '1' ? 'checked' : ''}> `)
    .replace(/<li>\u0002/g, '<li class="item-travessao">');
}

// ---------- Tela ----------

async function renderNotas() {
  await salvarNotaAgora();
  conteudo.classList.add('notas-aberto');
  [N.colecoes, N.notas, N.materias, N.rices] = await Promise.all([
    chamar('listarColecoes'), chamar('listarNotas'), chamar('listarMateriasParaSelecao'), chamar('listarRicesParaSelecao'),
  ]);
  N.notas.forEach((n) => { n.fixada = Number(n.fixada); });

  if (!N.colecoes.length) {
    conteudo.innerHTML = `
      <div class="notas-boas-vindas">
        <div class="notas-boas-vindas-icone">🗒️</div>
        <h1>Notas</h1>
        <p>Organize suas notas em coleções, como pastas. Cada nota pode ficar ligada a uma matéria ou a um RICE, ou a nada.</p>
        <div class="notas-sugestoes">
          ${SUGESTOES_COLECAO.map((s) => `<button class="nota-sugestao" data-colecao-sugerida="${esc(s.nome)}" data-emoji="${s.emoji}"><span>${s.emoji}</span>${esc(s.nome)}</button>`).join('')}
        </div>
        <button class="btn btn-primario" data-nova-colecao>+ Criar outra coleção</button>
      </div>`;
    return;
  }

  if (N.filtro.startsWith('c:') && !colecaoDoFiltro()) N.filtro = 'todas';
  if (!N.notas.some((n) => n.id === N.notaId)) N.notaId = notasVisiveis()[0]?.id ?? null;

  conteudo.innerHTML = `
    <div class="notas">
      <aside class="notas-colecoes" id="notas-colecoes"></aside>
      <section class="notas-lista" id="notas-lista"></section>
      <section class="notas-editor" id="notas-editor"></section>
    </div>`;
  desenharColecoes();
  desenharLista();
  desenharEditor();
}

function desenharColecoes() {
  const alvo = document.getElementById('notas-colecoes');
  if (!alvo) return;
  const contagem = (teste) => N.notas.filter(teste).length;
  const qtdPorColecao = new Map();
  for (const n of N.notas) qtdPorColecao.set(n.colecao_id, (qtdPorColecao.get(n.colecao_id) ?? 0) + 1);

  alvo.innerHTML = `
    <h1 class="notas-titulo">Notas</h1>
    <nav class="notas-filtros">
      ${Object.entries(FILTROS_NOTAS).map(([chave, f]) => `
        <button class="notas-filtro ${N.filtro === chave ? 'ativo' : ''}" data-notas-filtro="${chave}">
          <span class="notas-filtro-icone">${f.icone}</span><span class="notas-filtro-nome">${f.rotulo}</span>
          <span class="notas-filtro-qtd">${contagem(f.teste)}</span>
        </button>`).join('')}
    </nav>
    <div class="notas-secao">
      <span>Coleções</span>
      <button class="notas-mais" data-nova-colecao title="Nova coleção">+</button>
    </div>
    <nav class="notas-filtros">
      ${N.colecoes.map((c) => `
        <div class="notas-filtro-linha">
          <button class="notas-filtro ${N.filtro === `c:${c.id}` ? 'ativo' : ''}" data-notas-filtro="c:${c.id}">
            <span class="notas-filtro-icone">${esc(c.emoji || '📁')}</span><span class="notas-filtro-nome">${esc(c.nome)}</span>
            <span class="notas-filtro-qtd">${qtdPorColecao.get(c.id) ?? 0}</span>
          </button>
          <button class="notas-editar-colecao" data-editar-colecao="${c.id}" title="Renomear ou excluir">⋯</button>
        </div>`).join('')}
    </nav>`;
}

function desenharLista() {
  const alvo = document.getElementById('notas-lista');
  if (!alvo) return;
  const colecao = colecaoDoFiltro();
  const titulo = colecao ? `${colecao.emoji || '📁'} ${colecao.nome}` : `${FILTROS_NOTAS[N.filtro].icone} ${FILTROS_NOTAS[N.filtro].rotulo}`;
  const lista = notasVisiveis();
  const fixadas = lista.filter((n) => n.fixada);
  const outras = lista.filter((n) => !n.fixada);

  const item = (n) => `
    <button class="nota-item ${n.id === N.notaId ? 'ativa' : ''}" data-abrir-nota="${n.id}">
      <span class="nota-item-titulo">${n.fixada ? '<span class="nota-pin">📌</span>' : ''}${esc(n.titulo)}</span>
      <span class="nota-item-previa"><b>${tempoRelativo(n.atualizada_em)}</b> ${esc(previaNota(n.conteudo))}</span>
      <span class="nota-item-meta">
        ${colecao ? '' : `<span class="nota-colecao-tag">${esc(n.colecao_emoji || '📁')} ${esc(n.colecao_nome)}</span>`}
        ${chipVinculo(n)}
      </span>
    </button>`;
  const grupo = (rotulo, itens) => (itens.length ? `${rotulo ? `<div class="nota-grupo">${rotulo}</div>` : ''}${itens.map(item).join('')}` : '');

  const buscaAtiva = document.activeElement?.id === 'notas-busca';
  alvo.innerHTML = `
    <header class="notas-lista-topo">
      <div class="notas-lista-cabecalho">
        <h2 title="${esc(titulo)}">${esc(titulo)}</h2>
        <button class="btn btn-primario btn-pequeno" data-nova-nota title="Nova nota (Ctrl+N)">+ Nota</button>
      </div>
      <input type="search" id="notas-busca" class="notas-busca" placeholder="🔍 Buscar nas notas" value="${esc(N.busca)}">
      <span class="notas-lista-qtd">${lista.length} nota(s)</span>
    </header>
    <div class="notas-itens">
      ${lista.length
        ? grupo(fixadas.length ? 'Fixadas' : '', fixadas) + grupo(fixadas.length && outras.length ? 'Notas' : '', outras)
        : `<div class="notas-vazio">${N.busca ? 'Nenhuma nota encontrada.' : 'Nenhuma nota aqui ainda.<br>Clique em <b>+ Nota</b> para começar.'}</div>`}
    </div>`;
  if (buscaAtiva) {
    const campo = document.getElementById('notas-busca');
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
  }
}

function desenharEditor() {
  const alvo = document.getElementById('notas-editor');
  if (!alvo) return;
  const n = notaAtual();
  if (!n) {
    alvo.innerHTML = '<div class="notas-editor-vazio"><span>🗒️</span>Selecione uma nota ou crie uma nova.</div>';
    return;
  }
  const lendo = N.modo === 'ler';
  const vinculada = Boolean(n.materia_id || n.rice_id);
  alvo.innerHTML = `
    <header class="nota-barra">
      <label class="nota-campo nota-campo-vinculo" title="Vincular a uma matéria ou a um RICE">
        🔗 <select data-nota-vinculo>${opcoesVinculo(n)}</select>
      </label>
      <span class="espaco"></span>
      <button class="btn btn-pequeno nota-btn-tarefa" data-tarefa-da-nota
              title="Criar tarefa ${vinculada ? `${n.materia_id ? 'da matéria' : 'do RICE'} desta nota` : 'ligada a esta nota'} (o texto selecionado vira o título)">+ Tarefa</button>
      <button class="btn btn-pequeno btn-leve" data-resumir-nota title="O Claude resume esta nota em tópicos">✨ Resumir</button>
      <button class="nota-acao ${n.fixada ? 'ativa' : ''}" data-fixar-nota title="${n.fixada ? 'Desafixar' : 'Fixar no topo'}">📌</button>
      <div class="nota-modo" role="group">
        <button class="${lendo ? '' : 'ativo'}" data-modo-nota="editar" title="Editar">✏️</button>
        <button class="${lendo ? 'ativo' : ''}" data-modo-nota="ler" title="Ler (checklists clicáveis)">👁</button>
      </div>
      <button class="nota-acao perigo" data-excluir-nota title="Excluir nota">🗑</button>
    </header>
    <div class="nota-folha">
      <div class="nota-data">
        <select class="nota-colecao-select" data-nota-colecao title="Mover para outra coleção">${N.colecoes.map((c) => `<option value="${c.id}" ${c.id === n.colecao_id ? 'selected' : ''}>${esc(c.emoji || '📁')} ${esc(c.nome)}</option>`).join('')}</select>
        <span>${formatarDataLonga(n.atualizada_em.slice(0, 10))} às ${n.atualizada_em.slice(11, 16)}</span>
      </div>
      <input class="nota-titulo-campo" id="nota-titulo" value="${esc(n.titulo)}" maxlength="200" placeholder="Título" ${lendo ? 'readonly' : ''}>
      ${lendo
        ? `<div class="nota-leitura" id="nota-leitura">${n.conteudo.trim() ? renderizarNota(n) : '<p class="nota-placeholder">Nota vazia. Clique em ✏️ para escrever.</p>'}</div>`
        : `<div class="nota-formatos">
             <button data-formato="titulo" title="Título">H</button>
             <button data-formato="negrito" title="Negrito"><b>B</b></button>
             <button data-formato="lista" title="Lista">•</button>
             <button data-formato="numerada" title="Lista numerada">1.</button>
             <button data-formato="check" title="Checklist">☑</button>
             <button data-formato="codigo" title="Código">&lt;/&gt;</button>
             <button data-formato="imagem" title="Adicionar imagem do computador">🖼</button>
             <span class="nota-dica">Cole (Ctrl+V) ou arraste imagens para dentro da nota</span>
           </div>
           <div class="nota-blocos" id="nota-blocos">${htmlBlocos(n)}</div>
           <input type="file" id="nota-arquivo-imagem" accept="${TIPOS_IMAGEM_NOTA.join(',')}" multiple hidden>`}
      <div class="nota-soltar">Solte para adicionar a imagem à nota</div>
      <section class="nota-tarefas" id="nota-tarefas" hidden></section>
    </div>
    <footer class="nota-rodape"><span id="nota-rodape">${textoRodape(n)}</span> · <span class="nota-salvo" id="nota-salvo">Salvo</span></footer>`;
  carregarTarefasNota(n.id);
  ajustarAlturas();
}

function htmlBlocos(n) {
  const blocos = blocosDaNota(n.conteudo);
  return blocos.map((b, i) => (b.tipo === 'texto'
    ? `<textarea class="nota-bloco-texto" rows="1" spellcheck="true" placeholder="${blocos.length === 1 ? 'Comece a escrever…' : ''}">${esc(b.valor)}</textarea>`
    : htmlImagemEditor(n.id, b))).join('');
}

function htmlImagemEditor(notaId, b) {
  return `
    <figure class="nota-imagem" tabindex="0" data-arquivo="${esc(b.arquivo)}" data-largura="${b.largura ?? ''}"
            style="${b.largura ? `width:${b.largura}px` : ''}" title="Arraste o canto inferior direito para redimensionar">
      <img src="${urlImagemNota(notaId, b.arquivo)}" alt="Imagem da nota" loading="lazy" decoding="async" draggable="false">
      <div class="nota-imagem-acoes">
        ${Object.keys(TAMANHOS_IMAGEM).map((t) => `<button type="button" data-img-tamanho="${t}" title="${t === 'total' ? 'Largura total' : `Tamanho ${t}`}">${t === 'total' ? '↔' : t}</button>`).join('')}
        <button type="button" data-img-ampliar title="Ampliar (ou dê dois cliques na imagem)">⤢</button>
        <button type="button" data-img-copiar title="Copiar imagem (Ctrl+C com a imagem selecionada)">Copiar</button>
        <button type="button" data-img-remover title="Remover imagem">✕</button>
      </div>
    </figure>`;
}

// Textareas crescem com o conteúdo, para o texto e as imagens rolarem juntos.
function ajustarAltura(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight}px`;
}
function ajustarAlturas() {
  document.querySelectorAll('.nota-bloco-texto').forEach(ajustarAltura);
}

const blocosEditor = () => document.getElementById('nota-blocos');

// Reconstrói o texto salvo a partir dos blocos do editor.
function conteudoDoEditor() {
  return [...blocosEditor().children].map((b) => (b.matches('.nota-bloco-texto')
    ? b.value
    : linhaImagem(b.dataset.arquivo, Number(b.dataset.largura) || null))).join('\n');
}

// imediato: ações pontuais (tamanho/remoção de imagem) salvam na hora, sem esperar a digitação parar.
function sincronizarEditor({ imediato = false } = {}) {
  const n = notaAtual();
  if (!n || !blocosEditor()) return;
  n.conteudo = conteudoDoEditor();
  if (!imediato) return agendarSalvar();
  N.sujo = true;
  salvarNotaAgora();
}

function blocoAtivo() {
  const ativo = N.blocoAtivo;
  return ativo?.isConnected ? ativo : document.querySelector('.nota-bloco-texto');
}

function focarBloco(ta, pos) {
  if (!ta) return;
  ta.focus();
  const p = pos ?? ta.value.length;
  ta.setSelectionRange(p, p);
}

function larguraNatural(arquivo) {
  return createImageBitmap(arquivo).then((bmp) => { const w = bmp.width; bmp.close(); return w; }).catch(() => null);
}

// Salva as imagens e insere no ponto indicado: { bloco, pos } dentro de um texto, ou no fim da nota.
async function inserirImagensNota(arquivos, destino = {}) {
  const n = notaAtual();
  if (!n) return;
  const candidatas = [...arquivos].filter((f) => f.type.startsWith('image/'));
  if (!candidatas.length) return mostrarToast('Só dá para adicionar imagens (PNG, JPG, GIF ou WEBP).', 'aviso');
  const validas = candidatas.filter((f) => {
    if (!TIPOS_IMAGEM_NOTA.includes(f.type)) { mostrarToast(`Formato não suportado: ${f.name || f.type}. Use PNG, JPG, GIF ou WEBP.`, 'aviso'); return false; }
    if (f.size > MAX_BYTES_IMAGEM_NOTA) { mostrarToast(`${f.name || 'A imagem'} passa de 15 MB.`, 'aviso'); return false; }
    return true;
  });
  if (!validas.length) return;

  if (blocosEditor()) n.conteudo = conteudoDoEditor(); // não perder o que acabou de ser digitado
  marcarSalvo(validas.length > 1 ? `Adicionando ${validas.length} imagens…` : 'Adicionando imagem…');
  const linhas = [];
  for (const f of validas) {
    try {
      const [dados, largura] = await Promise.all([lerComoBase64(f), larguraNatural(f)]);
      const arquivo = await window.api.salvarImagemNota({ notaId: n.id, tipo: f.type, dados });
      linhas.push(linhaImagem(arquivo, Math.min(largura || LARGURA_IMAGEM.padrao, LARGURA_IMAGEM.padrao)));
    } catch (erro) {
      mostrarToast(`Não foi possível adicionar ${f.name || 'a imagem'}: ${erro.message}`);
    }
  }
  if (!linhas.length) return marcarSalvo('Salvo');

  // A nota pode ter mudado de tela durante o envio: nesse caso as imagens vão para o fim dela.
  const mesmoEditor = N.notaId === n.id && destino.bloco?.isConnected && blocosEditor()?.contains(destino.bloco);
  let focoDepois = null;
  if (mesmoEditor) {
    const filhos = [...blocosEditor().children];
    const indice = filhos.indexOf(destino.bloco);
    const valor = destino.bloco.value;
    const pos = Math.min(destino.pos ?? valor.length, valor.length);
    const antes = valor.slice(0, pos).replace(/\n$/, '');
    const depois = valor.slice(pos).replace(/^\n/, '');
    const partes = filhos.map((b) => (b.matches('.nota-bloco-texto') ? b.value : linhaImagem(b.dataset.arquivo, Number(b.dataset.largura) || null)));
    partes.splice(indice, 1, antes, ...linhas, depois);
    n.conteudo = partes.join('\n');
    // texto logo depois da última imagem inserida = bloco de texto número (índice do bloco + 2 * imagens)
    focoDepois = indice + linhas.length * 2;
  } else {
    n.conteudo = [n.conteudo.replace(/\n+$/, ''), ...linhas, ''].join('\n');
  }
  N.sujo = true;
  await salvarNotaAgora();
  if (N.notaId !== n.id) return;
  desenharEditor();
  if (focoDepois != null) focarBloco(blocosEditor()?.children[focoDepois], 0);
  mostrarToast(linhas.length > 1 ? `${linhas.length} imagens adicionadas.` : 'Imagem adicionada.', 'ok');
}

function removerImagemNota(figura) {
  const anterior = figura.previousElementSibling;
  const proximo = figura.nextElementSibling;
  figura.remove();
  // Junta os textos de antes e depois da imagem num bloco só.
  if (anterior?.matches('.nota-bloco-texto') && proximo?.matches('.nota-bloco-texto')) {
    const pos = anterior.value.length;
    anterior.value = anterior.value && proximo.value ? `${anterior.value}\n${proximo.value}` : anterior.value || proximo.value;
    proximo.remove();
    ajustarAltura(anterior);
    focarBloco(anterior, pos);
  }
  sincronizarEditor({ imediato: true });
  const n = notaAtual();
  const rodape = document.getElementById('nota-rodape');
  if (n && rodape) rodape.textContent = textoRodape(n);
}

function definirLarguraImagem(figura, largura) {
  const px = limitarLargura(largura);
  figura.dataset.largura = String(px);
  figura.style.width = `${px}px`;
  sincronizarEditor({ imediato: true });
}

// Painel "Tarefas desta nota": atividades/tarefas de RICE criadas pelo botão + Tarefa.
async function carregarTarefasNota(notaId) {
  const tarefas = await chamar('listarTarefasDaNota', notaId);
  const alvo = document.getElementById('nota-tarefas');
  if (!alvo || N.notaId !== notaId) return;
  alvo.hidden = !tarefas.length;
  if (!tarefas.length) { alvo.innerHTML = ''; return; }
  const pendentes = tarefas.filter((t) => t.status !== 'concluida').length;
  alvo.innerHTML = `
    <h3>Tarefas desta nota <span>${pendentes} pendente(s) · ${tarefas.length} no total</span></h3>
    <ul>
      ${tarefas.map((t) => {
        const concluida = t.status === 'concluida';
        const prazo = textoPrazo(t);
        const abrir = { rice: `data-tarefa-rice="${t.id}"`, avulsa: `data-tarefa-avulsa="${t.id}"` }[t.origem] ?? `data-atividade="${t.id}"`;
        const vinculo = t.origem === 'rice' ? rotuloRice({ tipo: t.rice_tipo, nome: t.vinculo_nome })
          : t.origem === 'avulsa' ? 'Tarefa da nota' : `${TIPOS[t.tipo]} · ${t.vinculo_nome}`;
        return `
          <li class="nota-tarefa ${concluida ? 'concluida' : ''}" ${abrir} title="Abrir no calendário">
            <label class="check" title="${concluida ? 'Reabrir' : 'Marcar como concluída'}">
              <input type="checkbox" data-nota-concluir="${t.origem}:${t.id}" ${concluida ? 'checked' : ''}>
            </label>
            <span class="nota-tarefa-titulo" title="${esc(t.titulo)}">${esc(t.titulo)}</span>
            <span class="nota-tarefa-vinculo">${pontoFaculdade(t.vinculo_cor)}${esc(vinculo)}</span>
            <span class="nota-tarefa-data">📅 ${dataDeISO(t.data).toLocaleDateString('pt-BR')}${t.hora ? ` ${esc(t.hora)}` : ''}</span>
            <span class="prazo ${prazo.classe}">${prazo.texto}</span>
          </li>`;
      }).join('')}
    </ul>`;
}

// Texto selecionado na nota (editor ou leitura), limpo para virar título da tarefa.
function textoSelecionadoNota() {
  const ta = blocosEditor() ? blocoAtivo() : null;
  const bruto = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : String(window.getSelection() ?? '');
  return bruto
    .split('\n').map((l) => l.replace(/^\s*([-*•—]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,3}\s+)/, '').trim()).filter(Boolean).join(' ')
    .replace(/[*`]/g, '').slice(0, 200);
}

async function criarTarefaDaNota() {
  const n = notaAtual();
  if (!n) return;
  const titulo = textoSelecionadoNota();
  await salvarNotaAgora();
  // Nota ligada a matéria/RICE: a tarefa já vem nesse vínculo; senão, fica ligada à própria nota.
  if (n.materia_id) return abrirFormularioTarefa({ vinculo: 'materia', materiaId: n.materia_id, titulo, notaId: n.id });
  if (n.rice_id) return abrirFormularioTarefa({ vinculo: 'rice', riceId: n.rice_id, titulo, notaId: n.id });
  return abrirFormularioTarefa({ vinculo: 'nota', titulo, notaId: n.id });
}

// ---------- Ações ----------

function marcarSalvo(texto) {
  const el = document.getElementById('nota-salvo');
  if (el) el.textContent = texto;
}

function agendarSalvar() {
  N.sujo = true;
  marcarSalvo('Salvando…');
  clearTimeout(N.timer);
  N.timer = setTimeout(salvarNotaAgora, 500);
}

async function salvarNotaAgora() {
  clearTimeout(N.timer);
  N.timer = null;
  const n = notaAtual();
  if (!n || !N.sujo) return;
  N.sujo = false;
  try {
    await chamar('atualizarNota', {
      id: n.id, colecaoId: n.colecao_id, titulo: n.titulo.trim() || 'Sem título',
      conteudo: n.conteudo, materiaId: n.materia_id, riceId: n.rice_id,
    });
    n.atualizada_em = agoraLocal();
    marcarSalvo('Salvo');
    desenharLista();
    const rodape = document.getElementById('nota-rodape');
    if (rodape) rodape.textContent = textoRodape(n);
  } catch {
    N.sujo = true;
    marcarSalvo('Erro ao salvar');
  }
}

async function novaNota() {
  await salvarNotaAgora();
  const colecao = colecaoDoFiltro() ?? N.colecoes.find((c) => c.id === notaAtual()?.colecao_id) ?? N.colecoes[0];
  if (!colecao) return abrirFormularioColecao();
  const id = await chamar('criarNota', { colecaoId: colecao.id, titulo: 'Nova nota', conteudo: '' });
  N.notaId = id;
  N.busca = '';
  N.modo = 'editar';
  if (!N.filtro.startsWith('c:') && N.filtro !== 'todas') N.filtro = 'todas';
  await renderNotas();
  const titulo = document.getElementById('nota-titulo');
  titulo?.focus();
  titulo?.select();
}

function abrirFormularioColecao(c = {}) {
  const emojiAtual = c.emoji || '📁';
  abrirModal(`
    <h2>${c.id ? 'Editar coleção' : 'Nova coleção'}</h2>
    <form data-form="colecao" data-id="${c.id ?? ''}">
      <label>Nome <input type="text" name="nome" required maxlength="80" value="${esc(c.nome ?? '')}" placeholder="Ex.: Casa"></label>
      <fieldset class="emoji-grade">
        <legend>Ícone</legend>
        ${EMOJIS_COLECAO.map((e) => `<label><input type="radio" name="emoji" value="${e}" ${e === emojiAtual ? 'checked' : ''}><span>${e}</span></label>`).join('')}
      </fieldset>
      <div class="modal-acoes">
        ${c.id ? `<button type="button" class="btn btn-perigo" data-excluir-colecao="${c.id}">Excluir coleção</button>` : ''}
        <span class="espaco"></span>
        <button type="button" class="btn" data-fechar>Cancelar</button>
        <button class="btn btn-primario">${c.id ? 'Salvar' : 'Criar'}</button>
      </div>
    </form>`);
  modalCaixa.querySelector('input[name="nome"]').focus();
}

// ---------- Resumo da nota pelo Claude ----------

let resumoNota = null;
async function resumirNota(n) {
  await salvarNotaAgora();
  resumoNota = { notaId: n.id, texto: '' };
  abrirModal(`
    <h2>✨ Resumo: ${esc(n.titulo)}</h2>
    <div class="resumo-nota" id="resumo-nota"><div class="msg assistant pensando">O Claude está lendo a nota</div></div>
    <div class="modal-acoes">
      <span class="espaco"></span>
      <button type="button" class="btn" data-fechar>Fechar</button>
      <button type="button" class="btn" data-resumo-copiar disabled>Copiar</button>
      <button type="button" class="btn btn-primario" data-resumo-inserir disabled>Adicionar ao fim da nota</button>
    </div>`);
  modalCaixa.classList.add('modal-largo');
  const area = document.getElementById('resumo-nota');
  try {
    const texto = await window.api.claudeResumirNota({ notaId: n.id });
    if (!document.body.contains(area) || resumoNota?.notaId !== n.id) return;
    resumoNota.texto = texto;
    area.innerHTML = `<div class="resumo-texto">${esc(texto)}</div>`;
    modalCaixa.querySelectorAll('[data-resumo-copiar], [data-resumo-inserir]').forEach((b) => { b.disabled = false; });
  } catch (erro) {
    if (document.body.contains(area)) area.innerHTML = `<div class="msg erro">Falhou: ${esc(erro.message)}</div>`;
  }
}

modalCaixa.addEventListener('click', async (e) => {
  if (e.target.closest('[data-resumo-copiar]') && resumoNota?.texto) {
    const campo = Object.assign(document.createElement('textarea'), { value: resumoNota.texto });
    document.body.append(campo);
    campo.select();
    document.execCommand('copy');
    campo.remove();
    return mostrarToast('Resumo copiado.', 'ok');
  }
  if (e.target.closest('[data-resumo-inserir]') && resumoNota?.texto) {
    const n = N.notas.find((x) => x.id === resumoNota.notaId);
    if (!n) return;
    n.conteudo = `${n.conteudo.replace(/\s+$/, '')}\n\nResumo (Claude):\n${resumoNota.texto}`;
    N.sujo = true;
    fecharModal();
    await salvarNotaAgora();
    desenharEditor();
    mostrarToast('Resumo adicionado ao fim da nota.', 'ok');
  }
});

// Insere marcação de markdown no cursor (ou em volta da seleção) do editor.
function aplicarFormato(tipo) {
  if (tipo === 'imagem') return document.getElementById('nota-arquivo-imagem')?.click();
  const ta = blocoAtivo();
  if (!ta) return;
  const { selectionStart: ini, selectionEnd: fim, value } = ta;
  const selecionado = value.slice(ini, fim);
  const inicioLinha = value.lastIndexOf('\n', ini - 1) + 1;
  const prefixos = { titulo: '## ', lista: '• ', numerada: '1. ', check: '- [ ] ' };
  if (prefixos[tipo]) {
    ta.setRangeText(prefixos[tipo], inicioLinha, inicioLinha, 'end');
  } else if (tipo === 'negrito') {
    ta.setRangeText(`**${selecionado || 'texto'}**`, ini, fim, selecionado ? 'end' : 'select');
  } else if (tipo === 'codigo') {
    ta.setRangeText(selecionado.includes('\n') ? `\`\`\`\n${selecionado}\n\`\`\`` : `\`${selecionado || 'código'}\``, ini, fim, selecionado ? 'end' : 'select');
  }
  ta.focus();
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---------- Eventos ----------

conteudo.addEventListener('click', async (e) => {
  const alvo = e.target;
  if (!alvo.closest('.notas, .notas-boas-vindas')) return;

  const sugestao = alvo.closest('[data-colecao-sugerida]');
  if (sugestao) {
    const id = await chamar('criarColecao', { nome: sugestao.dataset.colecaoSugerida, emoji: sugestao.dataset.emoji });
    N.filtro = `c:${id}`;
    return renderNotas();
  }
  if (alvo.closest('[data-nova-colecao]')) return abrirFormularioColecao();
  const editarColecao = alvo.closest('[data-editar-colecao]');
  if (editarColecao) return abrirFormularioColecao(N.colecoes.find((c) => c.id === Number(editarColecao.dataset.editarColecao)));

  const filtro = alvo.closest('[data-notas-filtro]');
  if (filtro) {
    await salvarNotaAgora();
    N.filtro = filtro.dataset.notasFiltro;
    const visiveis = notasVisiveis();
    if (!visiveis.some((n) => n.id === N.notaId)) N.notaId = visiveis[0]?.id ?? null;
    desenharColecoes();
    desenharLista();
    return desenharEditor();
  }
  if (alvo.closest('[data-nova-nota]')) return novaNota();
  const abrir = alvo.closest('[data-abrir-nota]');
  if (abrir) {
    await salvarNotaAgora();
    N.notaId = Number(abrir.dataset.abrirNota);
    desenharLista();
    return desenharEditor();
  }

  const n = notaAtual();
  if (!n) return;
  const modo = alvo.closest('[data-modo-nota]');
  if (modo) {
    await salvarNotaAgora();
    N.modo = modo.dataset.modoNota;
    desenharEditor();
    if (N.modo === 'editar') focarBloco(document.querySelector('.nota-bloco-texto:last-of-type'));
    return;
  }
  if (alvo.closest('[data-tarefa-da-nota]')) return criarTarefaDaNota();
  const tamanho = alvo.closest('[data-img-tamanho]');
  if (tamanho) return definirLarguraImagem(tamanho.closest('.nota-imagem'), TAMANHOS_IMAGEM[tamanho.dataset.imgTamanho]);
  if (alvo.closest('[data-img-remover]')) return removerImagemNota(alvo.closest('.nota-imagem'));
  if (alvo.closest('[data-img-ampliar]')) return ampliarImagemEditor(alvo.closest('.nota-imagem').querySelector('img'));
  if (alvo.closest('[data-img-copiar]')) return Visualizador.copiar(alvo.closest('.nota-imagem').querySelector('img').getAttribute('src'));
  // Clique no espaço vazio abaixo do texto: continua escrevendo no fim.
  if (alvo.id === 'nota-blocos') return focarBloco(alvo.lastElementChild?.matches('.nota-bloco-texto') ? alvo.lastElementChild : null);
  const formato = alvo.closest('[data-formato]');
  if (formato) return aplicarFormato(formato.dataset.formato);
  if (alvo.closest('[data-fixar-nota]')) {
    n.fixada = n.fixada ? 0 : 1;
    await chamar('definirFixadaNota', { id: n.id, fixada: n.fixada });
    desenharColecoes();
    desenharLista();
    return desenharEditor();
  }
  if (alvo.closest('[data-resumir-nota]')) return resumirNota(n);
  if (alvo.closest('[data-excluir-nota]')) {
    clearTimeout(N.timer);
    N.sujo = false;
    const visiveis = notasVisiveis();
    const pos = visiveis.findIndex((x) => x.id === n.id);
    N.notaId = (visiveis[pos + 1] ?? visiveis[pos - 1])?.id ?? null;
    return excluirComDesfazer('excluirNota', n.id, `Nota "${n.titulo}" excluída.`);
  }
});

conteudo.addEventListener('input', (e) => {
  const alvo = e.target;
  if (alvo.id === 'notas-busca') {
    N.busca = alvo.value;
    clearTimeout(N.timerBusca);
    N.timerBusca = setTimeout(desenharLista, 120); // espera a pessoa parar de digitar
    return;
  }
  const n = notaAtual();
  if (!n) return;
  if (alvo.id === 'nota-titulo') { n.titulo = alvo.value; agendarSalvar(); }
  if (alvo.matches('.nota-bloco-texto')) { ajustarAltura(alvo); sincronizarEditor(); }
});

conteudo.addEventListener('change', async (e) => {
  const alvo = e.target;
  const n = notaAtual();
  if (!n || !alvo.closest('.notas')) return;
  if (alvo.matches('[data-nota-concluir]')) {
    const [origem, id] = alvo.dataset.notaConcluir.split(':');
    const status = alvo.checked ? 'concluida' : 'pendente';
    const metodo = { rice: 'definirStatusTarefaRice', avulsa: 'definirStatusTarefaAvulsa' }[origem] ?? 'definirStatusAtividade';
    await chamar(metodo, { id: Number(id), status });
    return carregarTarefasNota(n.id);
  }
  if (alvo.matches('[data-nota-colecao]')) {
    n.colecao_id = Number(alvo.value);
    const c = N.colecoes.find((x) => x.id === n.colecao_id);
    n.colecao_nome = c.nome;
    n.colecao_emoji = c.emoji;
  } else if (alvo.matches('[data-nota-vinculo]')) {
    const [tipo, id] = alvo.value.split(':');
    n.materia_id = tipo === 'm' ? Number(id) : null;
    n.rice_id = tipo === 'r' ? Number(id) : null;
    const m = N.materias.find((x) => x.id === n.materia_id);
    const r = N.rices.find((x) => x.id === n.rice_id);
    Object.assign(n, {
      materia_nome: m?.nome, faculdade_nome: m?.faculdade_nome, faculdade_cor: m?.faculdade_cor,
      rice_nome: r?.nome, rice_tipo: r?.tipo, projeto_nome: r?.projeto_nome, projeto_cor: r?.projeto_cor,
    });
  } else if (alvo.matches('[data-nota-check]')) {
    // Checklist no modo leitura: troca [ ] <-> [x] na linha correspondente.
    const linhas = n.conteudo.split('\n');
    const i = Number(alvo.dataset.notaCheck);
    linhas[i] = linhas[i].replace(/^(\s*[-*•—]\s+)\[([ xX])\]/, (_, p, x) => `${p}[${x.trim() ? ' ' : 'x'}]`);
    n.conteudo = linhas.join('\n');
    alvo.closest('li')?.classList.toggle('feito', alvo.checked);
  } else {
    return;
  }
  N.sujo = true;
  await salvarNotaAgora();
  desenharColecoes();
  // O vínculo libera/bloqueia o botão "+ Tarefa".
  if (alvo.matches('[data-nota-vinculo]')) desenharEditor();
});

conteudo.addEventListener('keydown', (e) => {
  if (e.target.id === 'nota-titulo' && e.key === 'Enter') {
    e.preventDefault();
    focarBloco(document.querySelector('.nota-bloco-texto'), 0);
    return;
  }
  // Imagem selecionada (com foco): Ctrl+C copia, Enter/espaço amplia.
  if (e.target.matches?.('.nota-imagem') && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    return Visualizador.copiar(e.target.querySelector('img').getAttribute('src'));
  }
  if (e.target.matches?.('.nota-imagem') && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    return ampliarImagemEditor(e.target.querySelector('img'));
  }
  // Imagem selecionada (com foco): Delete/Backspace remove.
  if (e.target.matches?.('.nota-imagem') && (e.key === 'Delete' || e.key === 'Backspace')) {
    e.preventDefault();
    return removerImagemNota(e.target);
  }
  if (e.target.matches?.('.nota-bloco-texto') && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const ta = e.target;
    const ini = ta.selectionStart;
    const inicioLinha = ta.value.lastIndexOf('\n', ini - 1) + 1;
    const antes = ta.value.slice(inicioLinha, ini);
    const semSelecao = ini === ta.selectionEnd;
    // Espaço logo depois de "*" ou "-" no início da linha troca pelo tópico (•) ou travessão (—).
    const auto = e.key === ' ' && semSelecao && antes.match(/^(\s*)([*-])$/);
    if (auto) {
      e.preventDefault();
      ta.setSelectionRange(ini - 1, ini);
      document.execCommand('insertText', false, MARCADORES_AUTO[auto[2]]); // mantém o Ctrl+Z funcionando
      return;
    }
    // Backspace no começo do texto logo abaixo de uma imagem seleciona a imagem (o próximo Backspace apaga).
    if (e.key === 'Backspace' && semSelecao && ini === 0 && ta.previousElementSibling?.matches('.nota-imagem')) {
      e.preventDefault();
      ta.previousElementSibling.focus();
      return;
    }
    if (e.key === 'Delete' && semSelecao && ini === ta.value.length && ta.nextElementSibling?.matches('.nota-imagem')) {
      e.preventDefault();
      ta.nextElementSibling.focus();
      return;
    }
    // Backspace logo depois do marcador remove o tópico/travessão e a linha volta ao normal.
    const marcador = e.key === 'Backspace' && semSelecao && antes.match(/^(\s*)[•—] $/);
    if (marcador) {
      e.preventDefault();
      ta.setSelectionRange(ini - 2, ini);
      document.execCommand('delete');
      return;
    }
  }
  // Enter numa linha de lista continua a lista; numa linha só com o marcador, encerra.
  if (e.target.matches?.('.nota-bloco-texto') && e.key === 'Enter' && !e.shiftKey) {
    const ta = e.target;
    const ini = ta.selectionStart;
    const inicioLinha = ta.value.lastIndexOf('\n', ini - 1) + 1;
    const linha = ta.value.slice(inicioLinha, ini);
    const m = linha.match(/^(\s*)([-*•—]\s+\[[ xX]\]\s+|[-*•—]\s+|(\d+)([.)])\s+)(.*)$/);
    if (!m) return;
    e.preventDefault();
    if (!m[5].trim()) {
      ta.setRangeText('', inicioLinha, ini, 'end');
    } else {
      const marcador = m[3] ? `${Number(m[3]) + 1}${m[4]} ` : m[2].replace(/\[[xX]\]/, '[ ]');
      ta.setRangeText(`\n${m[1]}${marcador}`, ini, ta.selectionEnd, 'end');
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === 'n' && rotaAtual().nome === 'notas' && modal.classList.contains('oculto')) {
    e.preventDefault();
    novaNota();
  }
});

modalCaixa.addEventListener('click', async (e) => {
  const excluir = e.target.closest('[data-excluir-colecao]');
  if (!excluir) return;
  const id = Number(excluir.dataset.excluirColecao);
  const qtd = N.notas.filter((n) => n.colecao_id === id).length;
  if (!confirm(qtd ? `Excluir a coleção e as ${qtd} nota(s) dentro dela?` : 'Excluir esta coleção?')) return;
  if (N.filtro === `c:${id}`) N.filtro = 'todas';
  fecharModal();
  await excluirComDesfazer('excluirColecao', id, 'Coleção excluída.');
});

window.addEventListener('hashchange', () => salvarNotaAgora());
window.addEventListener('beforeunload', () => salvarNotaAgora());

// Clicar no "+ Tarefa" não pode desfazer a seleção de texto (ela vira o título da tarefa).
conteudo.addEventListener('mousedown', (e) => {
  if (e.target.closest('[data-tarefa-da-nota]')) e.preventDefault();
});

// ---------- Imagens: colar, arrastar, escolher arquivo, redimensionar ----------

conteudo.addEventListener('focusin', (e) => {
  if (e.target.matches?.('.nota-bloco-texto')) N.blocoAtivo = e.target;
});

conteudo.addEventListener('paste', (e) => {
  const ta = e.target;
  if (!ta.matches?.('.nota-bloco-texto')) return;
  const arquivos = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  // Se a área de transferência também tem texto (ex.: células do Excel), cola o texto normalmente.
  if (!arquivos.length || e.clipboardData.getData('text/plain').trim()) return;
  e.preventDefault();
  inserirImagensNota(arquivos, { bloco: ta, pos: ta.selectionStart });
});

const temArquivos = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
conteudo.addEventListener('dragover', (e) => {
  const folha = e.target.closest?.('.nota-folha');
  if (!folha || !temArquivos(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  folha.classList.add('arrastando');
});
conteudo.addEventListener('dragleave', (e) => {
  const folha = e.target.closest?.('.nota-folha');
  if (folha && !folha.contains(e.relatedTarget)) folha.classList.remove('arrastando');
});
conteudo.addEventListener('drop', (e) => {
  const folha = e.target.closest?.('.nota-folha');
  if (!folha || !temArquivos(e)) return;
  e.preventDefault();
  folha.classList.remove('arrastando');
  // Solta num texto: entra no cursor (se for o bloco em edição) ou no fim dele; numa imagem: logo depois dela.
  let destino = {};
  const ta = e.target.closest('.nota-bloco-texto');
  const figura = e.target.closest('.nota-imagem');
  if (ta) destino = { bloco: ta, pos: ta === document.activeElement ? ta.selectionStart : ta.value.length };
  else if (figura?.nextElementSibling?.matches('.nota-bloco-texto')) destino = { bloco: figura.nextElementSibling, pos: 0 };
  else if (blocosEditor()) {
    const ultimo = blocosEditor().lastElementChild;
    if (ultimo?.matches('.nota-bloco-texto')) destino = { bloco: ultimo, pos: ultimo.value.length };
  }
  inserirImagensNota(e.dataTransfer.files, destino);
});

conteudo.addEventListener('change', (e) => {
  if (e.target.id !== 'nota-arquivo-imagem') return;
  const arquivos = [...e.target.files];
  e.target.value = '';
  const ta = blocoAtivo();
  if (arquivos.length) inserirImagensNota(arquivos, ta ? { bloco: ta, pos: ta.selectionStart } : {});
});

// Redimensionar pelo canto da imagem (CSS resize): ao soltar o mouse, grava a nova largura.
let figuraRedimensionando = null;
conteudo.addEventListener('pointerdown', (e) => {
  figuraRedimensionando = e.target.closest?.('.nota-imagem') ?? null;
});
document.addEventListener('pointerup', () => {
  const figura = figuraRedimensionando;
  figuraRedimensionando = null;
  if (!figura?.isConnected) return;
  const largura = parseFloat(figura.style.width);
  if (largura && Math.round(largura) !== Number(figura.dataset.largura)) definirLarguraImagem(figura, largura);
});

// Abre o visualizador com todas as imagens da nota em edição, a partir da escolhida.
function ampliarImagemEditor(img) {
  const todas = [...document.querySelectorAll('#nota-blocos .nota-imagem img')];
  Visualizador.abrir(todas.map((i) => i.getAttribute('src')), Math.max(0, todas.indexOf(img)));
}
conteudo.addEventListener('dblclick', (e) => {
  const img = e.target.closest?.('.nota-imagem img');
  if (img) ampliarImagemEditor(img);
});

// Arquivo de imagem sumiu do disco: mostra um aviso no lugar em vez de um ícone quebrado.
conteudo.addEventListener('error', (e) => {
  if (e.target.tagName === 'IMG' && e.target.closest('.nota-imagem, .nota-imagem-leitura')) {
    e.target.closest('.nota-imagem, .nota-imagem-leitura').classList.add('quebrada');
  }
}, true);
