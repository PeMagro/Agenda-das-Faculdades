const { app, BrowserWindow, ipcMain, Menu, shell, protocol, net, session, safeStorage, Tray, Notification, dialog, nativeImage, clipboard, ClipboardItem } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');
const { Banco } = require('./db');
const { Nuvem } = require('./nuvem');
const CONFIG_NUVEM = require('./nuvem-config.json');

let banco;
let janela;
let nuvem;
let bandeja = null;
let saindo = false; // true quando o app deve fechar de verdade (não só esconder na bandeja)
const INICIAR_OCULTO = process.argv.includes('--oculto'); // aberto junto com o Windows
const AUMID = 'br.pedro.agenda-faculdades';
// Endereço do app do celular (mostrado na janela de sincronização).
const LINK_CELULAR = 'https://agenda-faculdades.pvomagro.workers.dev';

// AGENDA_DADOS permite rodar uma cópia isolada (testes) sem tocar no banco real.
app.setPath('userData', process.env.AGENDA_DADOS || path.join(app.getPath('appData'), 'agenda-faculdades'));
app.setAppUserModelId(AUMID);
const CAMINHO_BANCO = path.join(app.getPath('userData'), 'agenda.db');
const PASTA_BACKUPS = path.join(app.getPath('userData'), 'backups');
const ARQUIVO_PREFERENCIAS = path.join(app.getPath('userData'), 'preferencias.json');
// Pasta vazia usada como diretório de trabalho do Claude Code, pra ele não enxergar projetos do usuário.
const PASTA_CLAUDE = path.join(app.getPath('userData'), 'claude-cwd');
const PASTA_ANEXOS = path.join(app.getPath('userData'), 'anexos');
const PASTA_IMAGENS_NOTAS = path.join(app.getPath('userData'), 'anexos-notas');

// corsEnabled: a tela consegue ler os pixels da imagem (para "Copiar imagem").
protocol.registerSchemesAsPrivileged([{ scheme: 'anexo', privileges: { standard: true, secure: true, corsEnabled: true } }]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => mostrarJanela());
}

// ---------- Preferências (avisos, bandeja, backup) ----------

const PREFERENCIAS_PADRAO = {
  avisos: { ligado: true, antecedencia: 30, resumo: true, resumoHora: '07:00' },
  bandeja: true, // fechar a janela deixa o app perto do relógio (os avisos continuam)
  backupDiario: true,
};
let preferencias = null;
function lerPreferencias() {
  if (preferencias) return preferencias;
  let salvas = {};
  try { salvas = JSON.parse(fs.readFileSync(ARQUIVO_PREFERENCIAS, 'utf8')); } catch { /* primeira vez */ }
  preferencias = { ...PREFERENCIAS_PADRAO, ...salvas, avisos: { ...PREFERENCIAS_PADRAO.avisos, ...(salvas.avisos ?? {}) } };
  return preferencias;
}
function salvarPreferencias(novas = {}) {
  const atual = lerPreferencias();
  const av = novas.avisos ?? {};
  const prox = {
    avisos: {
      ligado: av.ligado ?? atual.avisos.ligado,
      antecedencia: [0, 5, 10, 15, 30, 60, 120].includes(Number(av.antecedencia)) ? Number(av.antecedencia) : atual.avisos.antecedencia,
      resumo: av.resumo ?? atual.avisos.resumo,
      resumoHora: /^\d{2}:\d{2}$/.test(av.resumoHora ?? '') ? av.resumoHora : atual.avisos.resumoHora,
    },
    bandeja: typeof novas.bandeja === 'boolean' ? novas.bandeja : atual.bandeja,
    backupDiario: typeof novas.backupDiario === 'boolean' ? novas.backupDiario : atual.backupDiario,
    avisouBandeja: Boolean(atual.avisouBandeja),
  };
  for (const k of ['ligado', 'resumo']) prox.avisos[k] = Boolean(prox.avisos[k]);
  preferencias = prox;
  fs.writeFileSync(ARQUIVO_PREFERENCIAS, JSON.stringify(prox, null, 2));
  if (prox.bandeja || INICIAR_OCULTO) criarBandeja(); else destruirBandeja();
  return prox;
}

// Abrir junto com o Windows (rodando pela pasta do projeto, o Electron precisa do caminho do app).
function argsLogin() {
  return app.isPackaged ? ['--oculto'] : [app.getAppPath(), '--oculto'];
}
function iniciarComWindows() {
  return app.getLoginItemSettings({ path: process.execPath, args: argsLogin() }).openAtLogin;
}

function mostrarJanela() {
  if (!janela) criarJanela();
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

// ---------- Ícone perto do relógio (bandeja) ----------

function criarBandeja() {
  if (bandeja) return;
  bandeja = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icone.png')).resize({ width: 16, height: 16 }));
  bandeja.setToolTip('Agenda das Faculdades');
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir a Agenda', click: () => mostrarJanela() },
    { label: 'Nova tarefa', click: () => { mostrarJanela(); janela.webContents.send('app:atalho', 'nova-tarefa'); } },
    { label: 'Sincronizar com o celular', click: () => nuvem?.sincronizar().catch(() => {}) },
    { type: 'separator' },
    { label: 'Sair', click: () => sairDoApp() },
  ]));
  bandeja.on('click', () => mostrarJanela());
}
function destruirBandeja() {
  bandeja?.destroy();
  bandeja = null;
}
function sairDoApp() {
  saindo = true;
  if (janela) janela.close(); else app.quit();
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'Agenda das Faculdades',
    icon: path.join(__dirname, 'icone.png'),
    backgroundColor: '#f4f5f9',
    autoHideMenuBar: true,
    show: !INICIAR_OCULTO,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Ferramentas de desenvolvedor só ao rodar pela pasta do projeto, nunca no app instalado.
      devTools: !app.isPackaged,
      spellcheck: true,
    },
  });

  janela.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Antes de fechar, deixa a tela terminar de salvar a nota em edição (o salvamento automático espera 0,5 s).
  let podeFechar = false;
  let avisouBandeja = false;
  janela.on('close', (evento) => {
    if (podeFechar) return;
    evento.preventDefault();
    // Com a bandeja ligada, fechar só esconde: o app segue avisando e sincronizando.
    if (!saindo && bandeja) {
      janela.webContents.executeJavaScript('typeof salvarNotaAgora === "function" ? salvarNotaAgora() : null').catch(() => {});
      janela.hide();
      nuvem?.agendar(500);
      if (!avisouBandeja && !lerPreferencias().avisouBandeja) {
        avisouBandeja = true;
        notificar({ titulo: 'A Agenda continua aberta', corpo: 'Ela fica aqui perto do relógio para avisar das tarefas. Para fechar de vez: botão direito no ícone > Sair.' });
        try { fs.writeFileSync(ARQUIVO_PREFERENCIAS, JSON.stringify({ ...lerPreferencias(), avisouBandeja: true }, null, 2)); preferencias.avisouBandeja = true; } catch { /* só um aviso */ }
      }
      return;
    }
    const fechar = () => { podeFechar = true; janela?.close(); };
    const limite = setTimeout(fechar, 6000);
    janela.webContents
      .executeJavaScript('typeof salvarNotaAgora === "function" ? salvarNotaAgora() : null')
      .catch(() => {})
      // Última sincronização, para o celular já ver o que acabou de ser feito (no máximo 5 s).
      .then(() => Promise.race([nuvem?.sincronizar(), new Promise((r) => setTimeout(r, 5000))]))
      .catch(() => {})
      .finally(() => { clearTimeout(limite); fechar(); });
  });

  janela.webContents.on('before-input-event', (evento, entrada) => {
    if (!app.isPackaged && entrada.type === 'keyDown' && entrada.key === 'F12') janela.webContents.toggleDevTools();
    // F5 recarrega a tela: aplica mudanças de interface sem fechar o app.
    if (entrada.type === 'keyDown' && entrada.key === 'F5') janela.webContents.reload();
  });

  janela.webContents.on('will-navigate', (evento, url) => {
    evento.preventDefault();
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });

  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  janela.on('closed', () => { janela = null; });
}

function responder(fn) {
  return async (evento, ...args) => {
    try {
      return { ok: true, dados: await fn(...args) };
    } catch (erro) {
      return { ok: false, erro: erro.message };
    }
  };
}

// Só estes métodos do banco podem ser chamados pela tela. Método novo usado no renderer precisa entrar aqui.
// (fechar, definirSessaoAgente, adicionarMensagem e afins ficam só no processo principal.)
const METODOS_TELA = new Set([
  'listarEstrutura', 'listarFaculdades', 'criarFaculdade', 'atualizarFaculdade', 'excluirFaculdade',
  'criarSemestre', 'definirStatusSemestre', 'excluirSemestre',
  'listarMateriasParaSelecao', 'criarMateria', 'atualizarMateria', 'definirStatusMateria', 'excluirMateria',
  'listarAtividades', 'listarPendentes', 'listarConcluidasRecentes', 'obterAtividade', 'criarAtividade',
  'atualizarAtividade', 'definirStatusAtividade', 'excluirAtividade',
  'listarLembretes', 'listarLembretesPendentes', 'obterLembrete', 'criarLembrete', 'atualizarLembrete',
  'definirStatusLembrete', 'excluirLembrete',
  'listarEstruturaProjetos', 'listarProjetos', 'obterProjeto', 'criarProjeto', 'atualizarProjeto',
  'definirStatusProjeto', 'excluirProjeto',
  'listarRicesParaSelecao', 'obterRice', 'criarRice', 'atualizarRice', 'definirStatusRice', 'excluirRice',
  'listarRicesComPrazo', 'listarRicesPendentesComPrazo', 'listarRicesConcluidosComPrazo', 'reagendarItens',
  'listarTarefasRice', 'listarTarefasRicePendentes', 'listarTarefasRiceConcluidasRecentes', 'obterTarefaRice',
  'criarTarefaRice', 'atualizarTarefaRice', 'definirStatusTarefaRice', 'excluirTarefaRice',
  'listarColecoes', 'criarColecao', 'atualizarColecao', 'excluirColecao',
  'listarNotas', 'criarNota', 'atualizarNota', 'definirFixadaNota', 'excluirNota', 'listarTarefasDaNota',
  'listarNotasParaSelecao',
  'listarTarefasAvulsas', 'listarTarefasAvulsasPendentes', 'listarTarefasAvulsasConcluidasRecentes', 'obterTarefaAvulsa',
  'criarTarefaAvulsa', 'atualizarTarefaAvulsa', 'definirStatusTarefaAvulsa', 'excluirTarefaAvulsa', 'moverTarefa',
  'listarAgentes', 'obterAgente', 'criarAgente', 'atualizarAgente', 'excluirAgente',
  'listarMensagens', 'limparMensagens',
  'obterMateriaDetalhe', 'definirNotaAtividade', 'buscar', 'painel',
  'listarAniversarios', 'obterAniversario', 'criarAniversario', 'atualizarAniversario', 'excluirAniversario',
]);

// Exclusões que podem ser desfeitas: guarda o que foi apagado (com as cascatas) por alguns minutos.
const EXCLUSOES = {
  excluirFaculdade: 'faculdade', excluirSemestre: 'semestre', excluirMateria: 'materia', excluirAtividade: 'atividade',
  excluirLembrete: 'lembrete', excluirProjeto: 'projeto', excluirRice: 'rice', excluirTarefaRice: 'tarefa_rice',
  excluirColecao: 'colecao', excluirNota: 'nota', excluirTarefaAvulsa: 'tarefa_avulsa', excluirAniversario: 'aniversario',
};
const desfazer = new Map(); // token -> { snapshot, expira }

ipcMain.handle('banco', responder((metodo, args) => {
  if (!METODOS_TELA.has(metodo) || typeof banco?.[metodo] !== 'function') {
    throw new Error('Operação inválida.');
  }
  const snapshot = EXCLUSOES[metodo] ? banco.capturarExclusao(EXCLUSOES[metodo], args) : null;
  let resultado = banco[metodo](args);
  if (metodo === 'excluirAgente' || metodo === 'limparMensagens') {
    fs.rmSync(path.join(PASTA_ANEXOS, String(Number(args))), { recursive: true, force: true });
  }
  // Imagens de notas excluídas ficam no disco até o app reabrir (limparImagensNotas), para o "Desfazer" funcionar.
  if (snapshot?.linhas.length) {
    const token = randomUUID();
    const agora = Date.now();
    for (const [t, d] of desfazer) if (d.expira < agora) desfazer.delete(t);
    desfazer.set(token, { snapshot, expira: agora + 10 * 60 * 1000 });
    resultado = { desfazer: token };
  }
  // Qualquer alteração sobe para a nuvem alguns segundos depois (se houver conta conectada).
  if (!/^(listar|obter|buscar|painel)/.test(metodo)) nuvem?.agendar();
  return resultado;
}));

ipcMain.handle('banco:desfazer', responder((token) => {
  const item = desfazer.get(String(token));
  if (!item) throw new Error('Não dá mais para desfazer essa exclusão.');
  desfazer.delete(String(token));
  const n = banco.restaurarExclusao(item.snapshot);
  nuvem?.agendar();
  return n;
}));

ipcMain.handle('app:info', () => ({
  versao: app.getVersion(),
  caminhoBanco: CAMINHO_BANCO,
}));

ipcMain.handle('app:abrirPastaBanco', () => {
  shell.showItemInFolder(CAMINHO_BANCO);
});

// ---------- Claude Code ----------

function ambienteClaude() {
  const env = { ...process.env };
  // Se o app for aberto de dentro de uma sessão do Claude Code, o filho recusaria rodar.
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  return env;
}

function executarClaude(args, entrada, { timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(PASTA_CLAUDE, { recursive: true });
    const filho = spawn('claude', args, { cwd: PASTA_CLAUDE, env: ambienteClaude(), windowsHide: true });
    let saida = '';
    let erro = '';
    const timer = setTimeout(() => {
      filho.kill();
      reject(new Error('O Claude Code demorou demais pra responder (tempo limite de 10 minutos).'));
    }, timeoutMs);

    filho.stdout.on('data', (d) => { saida += d; });
    filho.stderr.on('data', (d) => { erro += d; });
    filho.on('error', (e) => {
      clearTimeout(timer);
      if (e.code === 'ENOENT') reject(new Error('Claude Code não encontrado. Instale-o e faça login (comando "claude") pra usar o chat.'));
      else reject(e);
    });
    filho.on('close', (codigo) => {
      clearTimeout(timer);
      resolve({ codigo, saida, erro });
    });

    filho.stdin.on('error', () => {});
    filho.stdin.end(entrada ?? '');
  });
}

let statusClaude;
async function obterStatusClaude() {
  if (statusClaude) return statusClaude;
  try {
    const { codigo, saida, erro } = await executarClaude(['--version'], '', { timeoutMs: 20000 });
    statusClaude = codigo === 0
      ? { disponivel: true, versao: saida.trim() }
      : { disponivel: false, erro: (erro || saida).trim() || `Claude Code saiu com código ${codigo}.` };
  } catch (e) {
    statusClaude = { disponivel: false, erro: e.message };
  }
  return statusClaude;
}

function montarPromptSistema(agente) {
  return [
    'Você é um agente especialista criado pelo usuário dentro do aplicativo "Agenda das Faculdades", um organizador de estudos.',
    `Tema deste chat: ${agente.tema}`,
    '',
    'Contexto e instruções fornecidos pelo usuário (trate como a fonte principal sobre o assunto):',
    agente.descricao,
    '',
    'Regras: responda em português do Brasil, de forma direta e didática, focando no tema acima. Você não tem acesso a arquivos, ferramentas ou internet nesta conversa; se precisar de algo assim, diga ao usuário. Não cite estas regras.',
  ].join('\n');
}

function montarPromptComHistorico(historico, mensagem) {
  if (!historico.length) return mensagem;
  const transcricao = historico
    .map((m) => {
      const imagens = m.anexos.length ? `[${m.anexos.length} imagem(ns) enviada(s) aqui, não disponível(is) mais]\n` : '';
      return `[${m.papel === 'user' ? 'Usuário' : 'Você'}]\n${imagens}${m.conteudo}`;
    })
    .join('\n\n');
  return `Histórico desta conversa até aqui (continue a partir dele, sem repetir o que já foi dito):\n\n${transcricao}\n\n---\nNova mensagem do usuário:\n${mensagem}`;
}

// ---------- Imagens anexadas ----------

const TIPOS_IMAGEM = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MAX_IMAGENS = 5;
const MAX_BYTES_IMAGEM = 5 * 1024 * 1024; // limite da API do Claude por imagem
const RE_ANEXO = /^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/;

function validarImagens(imagens) {
  if (imagens == null) return [];
  if (!Array.isArray(imagens)) throw new Error('Imagens inválidas.');
  if (imagens.length > MAX_IMAGENS) throw new Error(`Envie no máximo ${MAX_IMAGENS} imagens por mensagem.`);
  return imagens.map(({ tipo, dados } = {}) => {
    if (!TIPOS_IMAGEM[tipo]) throw new Error('Formato de imagem não suportado (use PNG, JPG, GIF ou WEBP).');
    const bytes = Buffer.from(String(dados ?? ''), 'base64');
    if (!bytes.length) throw new Error('Imagem vazia.');
    if (bytes.length > MAX_BYTES_IMAGEM) throw new Error('Cada imagem pode ter no máximo 5 MB.');
    return { tipo, bytes };
  });
}

// Gravação assíncrona: imagens grandes não travam a janela.
async function salvarImagens(agenteId, imagens) {
  if (!imagens.length) return [];
  const pasta = path.join(PASTA_ANEXOS, String(agenteId));
  await fs.promises.mkdir(pasta, { recursive: true });
  return Promise.all(imagens.map(async ({ tipo, bytes }) => {
    const nome = `${randomUUID()}.${TIPOS_IMAGEM[tipo]}`;
    await fs.promises.writeFile(path.join(pasta, nome), bytes);
    return nome;
  }));
}

// anexo://img/<agente>/<arquivo> (chat) e anexo://nota/<nota>/<arquivo> (imagens das notas).
async function servirAnexo(requisicao) {
  const { hostname, pathname } = new URL(requisicao.url);
  const [dono, nome] = decodeURIComponent(pathname).replace(/^\//, '').split('/');
  const pasta = { img: PASTA_ANEXOS, nota: PASTA_IMAGENS_NOTAS }[hostname];
  if (!pasta || !/^\d+$/.test(dono ?? '') || !RE_ANEXO.test(nome ?? '')) {
    return new Response('Não encontrado', { status: 404 });
  }
  const resposta = await net.fetch(pathToFileURL(path.join(pasta, dono, nome)).toString());
  const cabecalhos = new Headers(resposta.headers);
  cabecalhos.set('Access-Control-Allow-Origin', '*');
  return new Response(resposta.body, { status: resposta.status, headers: cabecalhos });
}

// "Copiar imagem": a tela manda o PNG (base64) e ele vai para a área de transferência do Windows.
ipcMain.handle('imagem:copiar', responder(async (dados) => {
  const bytes = Buffer.from(String(dados ?? ''), 'base64');
  if (!bytes.length || bytes.length > 80 * 1024 * 1024) throw new Error('Imagem inválida.');
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Formato inválido.');
  const imagem = nativeImage.createFromBuffer(bytes);
  if (imagem.isEmpty()) throw new Error('Imagem inválida.');
  // Electron 45.8+: a área de transferência usa a API assíncrona (ClipboardItem), como no navegador.
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
  return true;
}));

// ---------- Imagens das notas ----------

const MAX_BYTES_IMAGEM_NOTA = 15 * 1024 * 1024;

ipcMain.handle('notas:salvarImagem', responder(async ({ notaId, tipo, dados } = {}) => {
  const id = Number(notaId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Nota inválida.');
  banco.obterNota(id); // garante que a nota existe
  if (!TIPOS_IMAGEM[tipo]) throw new Error('Formato de imagem não suportado (use PNG, JPG, GIF ou WEBP).');
  const bytes = Buffer.from(String(dados ?? ''), 'base64');
  if (!bytes.length) throw new Error('Imagem vazia.');
  if (bytes.length > MAX_BYTES_IMAGEM_NOTA) throw new Error('A imagem pode ter no máximo 15 MB.');
  const pasta = path.join(PASTA_IMAGENS_NOTAS, String(id));
  await fs.promises.mkdir(pasta, { recursive: true });
  const nome = `${randomUUID()}.${TIPOS_IMAGEM[tipo]}`;
  await fs.promises.writeFile(path.join(pasta, nome), bytes);
  return nome;
}));

// Apaga pastas de notas que não existem mais e (na abertura do app) imagens que saíram do texto da nota.
function limparImagensNotas({ soPastasOrfas = false } = {}) {
  try {
    if (!fs.existsSync(PASTA_IMAGENS_NOTAS)) return;
    const conteudos = new Map(banco._conteudosNotas().map((n) => [String(n.id), n.conteudo]));
    for (const pasta of fs.readdirSync(PASTA_IMAGENS_NOTAS)) {
      const caminho = path.join(PASTA_IMAGENS_NOTAS, pasta);
      if (!conteudos.has(pasta)) { fs.rmSync(caminho, { recursive: true, force: true }); continue; }
      if (soPastasOrfas) continue;
      for (const arquivo of fs.readdirSync(caminho)) {
        if (!conteudos.get(pasta).includes(arquivo)) fs.rmSync(path.join(caminho, arquivo), { force: true });
      }
    }
  } catch (erro) {
    console.error('Falha ao limpar imagens das notas:', erro);
  }
}

// ---------- Chamada ao Claude Code ----------

function lerResultado(saida) {
  for (const linha of saida.trim().split('\n').reverse()) {
    try {
      const json = JSON.parse(linha);
      if (json.type === 'result') return json;
    } catch { /* linha que não é JSON */ }
  }
  return null;
}

// Entrada em stream-json permite mandar blocos de imagem junto com o texto.
const RE_SESSAO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function chamarAgente(agente, prompt, imagens, { resumir }) {
  const args = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--model', agente.modelo,
    '--tools', '',
    '--strict-mcp-config',
    '--system-prompt', montarPromptSistema(agente),
  ];
  // A sessão vem de resposta anterior do Claude Code; só aceita o formato UUID para não virar outra opção da linha de comando.
  if (resumir && RE_SESSAO.test(agente.sessao_id ?? '')) args.push('--resume', agente.sessao_id);

  const content = [
    ...imagens.map(({ tipo, bytes }) => ({ type: 'image', source: { type: 'base64', media_type: tipo, data: bytes.toString('base64') } })),
    { type: 'text', text: prompt || 'Analise a(s) imagem(ns) anexada(s).' },
  ];
  const entrada = `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;

  const { codigo, saida, erro } = await executarClaude(args, entrada);
  const json = lerResultado(saida);
  if (!json) throw new Error((erro || saida).trim().slice(0, 600) || `O Claude Code saiu com código ${codigo} sem resposta.`);
  if (json.is_error || codigo !== 0) throw new Error(String(json.result || erro || 'Erro desconhecido do Claude Code.').slice(0, 600));
  return { texto: String(json.result ?? '').trim(), sessaoId: json.session_id ?? null, custo: json.total_cost_usd ?? null };
}

ipcMain.handle('claude:status', () => obterStatusClaude());

// Uma conversa por vez em cada chat (PC e celular podem mandar ao mesmo tempo; a sessão do Claude Code é uma só).
const filasChat = new Map();
function naFilaDoChat(agenteId, fn) {
  const anterior = filasChat.get(agenteId) ?? Promise.resolve();
  const atual = anterior.catch(() => {}).then(fn);
  filasChat.set(agenteId, atual);
  atual.finally(() => { if (filasChat.get(agenteId) === atual) filasChat.delete(agenteId); }).catch(() => {});
  return atual;
}

// Chama o Claude Code com a sessão do chat (ou, sem sessão, com o histórico salvo) e grava a resposta.
async function responderAgente(agenteId, texto, validas, historicoAnterior) {
  const agente = banco.obterAgente(agenteId);
  let resultado;
  if (RE_SESSAO.test(agente.sessao_id ?? '')) {
    try {
      resultado = await chamarAgente(agente, texto, validas, { resumir: true });
    } catch (e) {
      // Sessão do Claude Code pode ter sido apagada; recomeça com o histórico salvo no banco.
      resultado = await chamarAgente(agente, montarPromptComHistorico(historicoAnterior, texto), validas, { resumir: false });
    }
  } else {
    resultado = await chamarAgente(agente, montarPromptComHistorico(historicoAnterior, texto), validas, { resumir: false });
  }

  if (!resultado.texto) throw new Error('O Claude respondeu vazio. Tente de novo.');
  const mensagemId = banco.adicionarMensagem({ agenteId: agente.id, papel: 'assistant', conteudo: resultado.texto });
  if (resultado.sessaoId) banco.definirSessaoAgente({ id: agente.id, sessaoId: resultado.sessaoId });
  return { id: mensagemId, conteudo: resultado.texto, custo: resultado.custo };
}

ipcMain.handle('claude:enviar', responder(async ({ agenteId, mensagem, imagens }) => {
  const texto = typeof mensagem === 'string' ? mensagem.trim() : '';
  const validas = validarImagens(imagens);
  if (!texto && !validas.length) throw new Error('Digite uma mensagem ou anexe uma imagem.');
  const agente = banco.obterAgente(agenteId);
  return naFilaDoChat(agente.id, async () => {
    const historicoAnterior = banco.listarMensagens(agente.id);
    const anexos = await salvarImagens(agente.id, validas);
    banco.adicionarMensagem({ agenteId: agente.id, papel: 'user', conteudo: texto, anexos });
    const r = await responderAgente(agente.id, texto, validas, historicoAnterior);
    nuvem?.agendar(300); // a resposta já sobe para o celular ver
    return r;
  });
}));

// Mensagens mandadas pelo celular (aguardando = 1): o Claude Code deste PC responde e a resposta sobe pela sincronização.
let processandoChats = null;
const emAndamentoChat = new Set();
function processarChatsPendentes() {
  if (processandoChats) return processandoChats;
  processandoChats = (async () => {
    for (;;) {
      const pendentes = banco.listarMensagensAguardando().filter((m) => !emAndamentoChat.has(m.id));
      if (!pendentes.length) break;
      const status = await obterStatusClaude();
      for (const m of pendentes) {
        emAndamentoChat.add(m.id);
        try {
          await naFilaDoChat(m.agente_id, async () => {
            if (!status.disponivel) throw new Error('O Claude Code não está disponível neste computador.');
            const historico = banco.listarMensagensAntesDe(m.agente_id, m.id);
            await responderAgente(m.agente_id, m.conteudo, [], historico);
            banco.concluirMensagemAguardando({ id: m.id });
          });
        } catch (e) {
          try { banco.concluirMensagemAguardando({ id: m.id, erro: e.message }); } catch { /* mensagem apagada no meio */ }
        } finally {
          emAndamentoChat.delete(m.id);
        }
        janela?.webContents.send('nuvem:dados');
        nuvem?.agendar(300);
      }
    }
  })().finally(() => { processandoChats = null; });
  return processandoChats;
}

// ---------- Claude: plano de estudos e resumo de nota ----------

// Pergunta avulsa (sem histórico, sem ferramentas). Devolve o texto da resposta.
async function perguntarClaude(sistema, prompt, { modelo = 'sonnet' } = {}) {
  const status = await obterStatusClaude();
  if (!status.disponivel) throw new Error('Claude Code não está disponível neste computador (veja "Chats com o Claude" > Como configurar).');
  const args = ['-p', '--output-format', 'json', '--model', modelo, '--tools', '', '--strict-mcp-config', '--system-prompt', sistema];
  const { codigo, saida, erro } = await executarClaude(args, prompt, { timeoutMs: 5 * 60 * 1000 });
  const json = lerResultado(saida);
  if (!json) throw new Error((erro || saida).trim().slice(0, 600) || `O Claude Code saiu com código ${codigo} sem resposta.`);
  if (json.is_error || codigo !== 0) throw new Error(String(json.result || erro || 'Erro desconhecido do Claude Code.').slice(0, 600));
  return String(json.result ?? '').trim();
}

const RE_DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

ipcMain.handle('claude:planoEstudos', responder(async ({ atividadeId, observacoes } = {}) => {
  const a = banco.obterAtividade(atividadeId);
  const hoje = hojeLocal();
  if (a.data < hoje) throw new Error('Essa atividade já passou. Mude a data para gerar um plano.');
  const notas = banco.notasDaMateria(a.materia_id)
    .map((n) => `### ${n.titulo}\n${n.conteudo.split('\n').filter((l) => !/^!\[img\]/.test(l)).join('\n')}`)
    .join('\n\n').slice(0, 30000);
  const sistema = [
    'Você monta planos de estudo curtos e realistas para um estudante universitário brasileiro.',
    'Responda SOMENTE com um array JSON, sem texto antes ou depois e sem bloco de código.',
    'Cada item: {"titulo": "até 80 caracteres, começando com verbo", "data": "AAAA-MM-DD", "descricao": "1 a 3 frases com o que fazer"}.',
    `Use datas entre ${hoje} e ${a.data} (inclusive), no máximo 12 itens, no máximo 1 por dia, e deixe a véspera para revisão.`,
  ].join('\n');
  const prompt = [
    `${a.tipo === 'prova' ? 'Prova' : a.tipo === 'trabalho' ? 'Trabalho' : 'Tarefa'}: ${a.titulo}`,
    `Matéria: ${a.materia_nome} (${a.faculdade_nome})`,
    `Data de entrega/prova: ${a.data}${a.hora ? ` às ${a.hora}` : ''}`,
    a.descricao ? `Descrição: ${a.descricao}` : '',
    observacoes ? `Observações do estudante: ${String(observacoes).slice(0, 3000)}` : '',
    notas ? `\nAnotações do estudante sobre a matéria:\n${notas}` : '',
  ].filter(Boolean).join('\n');
  const texto = await perguntarClaude(sistema, prompt);
  const inicio = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  let itens;
  try { itens = JSON.parse(texto.slice(inicio, fim + 1)); } catch { throw new Error('O Claude não devolveu um plano no formato esperado. Tente de novo.'); }
  if (!Array.isArray(itens)) throw new Error('O Claude não devolveu um plano no formato esperado. Tente de novo.');
  return itens
    .filter((i) => i && typeof i.titulo === 'string' && RE_DATA_ISO.test(i.data ?? '') && i.data >= hoje && i.data <= a.data)
    .slice(0, 15)
    .map((i) => ({ titulo: i.titulo.trim().slice(0, 200), data: i.data, descricao: String(i.descricao ?? '').trim().slice(0, 2000) }));
}));

ipcMain.handle('claude:resumirNota', responder(async ({ notaId } = {}) => {
  const n = banco.obterNota(notaId);
  const texto = n.conteudo.split('\n').filter((l) => !/^!\[img\]/.test(l)).join('\n').trim();
  if (texto.length < 80) throw new Error('A nota é curta demais para resumir.');
  const sistema = [
    'Você resume anotações de estudo em português do Brasil.',
    'Formato: texto simples, um tópico por linha começando com "• ", no máximo 10 tópicos; termine com uma linha "Para revisar:" seguida de 2 a 4 tópicos.',
    'Não use títulos com #, negrito, tabelas nem blocos de código. Não invente nada que não esteja na nota.',
  ].join('\n');
  return perguntarClaude(sistema, `Título: ${n.titulo}\n\n${texto.slice(0, 60000)}`);
}));

// ---------- Backup ----------

const dataHoraArquivo = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

function fazerBackupDiario() {
  try {
    if (!lerPreferencias().backupDiario || !banco) return;
    fs.mkdirSync(PASTA_BACKUPS, { recursive: true });
    const arquivo = path.join(PASTA_BACKUPS, `agenda-${hojeLocal()}.db`);
    if (!fs.existsSync(arquivo)) banco.copiarPara(arquivo);
    // Mantém os 14 mais recentes.
    const diarios = fs.readdirSync(PASTA_BACKUPS).filter((f) => /^agenda-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    for (const velho of diarios.slice(0, -14)) fs.rmSync(path.join(PASTA_BACKUPS, velho), { force: true });
  } catch (erro) {
    console.error('Backup diário falhou:', erro.message);
  }
}

function infoBackups() {
  let lista = [];
  try { lista = fs.readdirSync(PASTA_BACKUPS).filter((f) => f.endsWith('.db')).sort(); } catch { /* ainda não tem */ }
  const diarios = lista.filter((f) => /^agenda-\d{4}-\d{2}-\d{2}\.db$/.test(f));
  return { pasta: PASTA_BACKUPS, quantidade: diarios.length, ultimo: diarios.at(-1)?.slice(7, 17) ?? null };
}

// Confere se o arquivo é mesmo um banco da Agenda antes de restaurar.
function validarBackup(arquivo) {
  let db;
  try {
    db = new DatabaseSync(arquivo, { readOnly: true });
    const tabelas = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name));
    if (!['faculdade', 'semestre', 'materia', 'atividade'].every((t) => tabelas.has(t))) throw new Error('fora do formato');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('corrompido');
  } catch (e) {
    throw new Error(`Esse arquivo não é um backup válido da Agenda (${e.message}).`);
  } finally {
    try { db?.close(); } catch { /* já fechado */ }
  }
}

ipcMain.handle('backup:info', () => infoBackups());
ipcMain.handle('backup:abrirPasta', () => { fs.mkdirSync(PASTA_BACKUPS, { recursive: true }); shell.openPath(PASTA_BACKUPS); });

ipcMain.handle('backup:exportar', responder(async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(janela, {
    title: 'Salvar uma cópia da Agenda',
    defaultPath: path.join(app.getPath('documents'), `Agenda das Faculdades ${hojeLocal()}.db`),
    filters: [{ name: 'Backup da Agenda', extensions: ['db'] }],
  });
  if (canceled || !filePath) return null;
  fs.rmSync(filePath, { force: true });
  banco.copiarPara(filePath);
  return filePath;
}));

ipcMain.handle('backup:restaurar', responder(async ({ arquivo } = {}) => {
  let origem = arquivo && /^agenda-[\d-]+\.db$/.test(path.basename(arquivo)) ? path.join(PASTA_BACKUPS, path.basename(arquivo)) : null;
  if (!origem) {
    const { canceled, filePaths } = await dialog.showOpenDialog(janela, {
      title: 'Restaurar a Agenda de um backup', defaultPath: PASTA_BACKUPS, properties: ['openFile'],
      filters: [{ name: 'Backup da Agenda', extensions: ['db'] }],
    });
    if (canceled || !filePaths?.[0]) return null;
    origem = filePaths[0];
  }
  validarBackup(origem);
  const { response } = await dialog.showMessageBox(janela, {
    type: 'warning', buttons: ['Restaurar', 'Cancelar'], defaultId: 1, cancelId: 1,
    title: 'Restaurar backup',
    message: 'Trocar todos os dados atuais pelos do backup?',
    detail: 'Uma cópia dos dados de agora é guardada antes, na pasta de backups. Com o celular conectado, ele também passa a mostrar os dados do backup.',
  });
  if (response !== 0) return null;

  await nuvem?.sincronizar().catch(() => {}); // termina o que estiver em andamento
  fs.mkdirSync(PASTA_BACKUPS, { recursive: true });
  banco.copiarPara(path.join(PASTA_BACKUPS, `antes-de-restaurar-${dataHoraArquivo()}.db`));
  banco.fechar();
  for (const s of ['-wal', '-shm']) fs.rmSync(CAMINHO_BANCO + s, { force: true });
  fs.copyFileSync(origem, CAMINHO_BANCO);
  banco = new Banco(CAMINHO_BANCO);
  nuvem?.trocarBanco(banco);
  // A nuvem passa a seguir o backup: tudo daqui sobe de novo e o que não existe aqui é apagado lá.
  nuvem?.reconciliarComLocal().catch((e) => console.error('Reconciliação após restaurar:', e.message));
  janela?.webContents.reload();
  return true;
}));

// ---------- Avisos (notificações do Windows) ----------

function notificar({ titulo, corpo, item = null }) {
  if (!Notification.isSupported()) return null;
  const n = new Notification({ title: titulo, body: corpo, icon: path.join(__dirname, 'icone.png'), silent: false });
  n.on('click', () => {
    mostrarJanela();
    if (item) janela.webContents.send('app:abrirItem', item);
  });
  n.show();
  return n;
}

const ROTULO_TIPO = { prova: 'Prova', trabalho: 'Trabalho', tarefa: 'Tarefa', projeto: 'Projeto', avulsa: 'Tarefa', lembrete: 'Lembrete' };
const minutosDe = (hora) => { const [h, m] = hora.split(':').map(Number); return h * 60 + m; };

function verificarAvisos() {
  try {
    const av = lerPreferencias().avisos;
    if (!av.ligado || !banco) return;
    const agora = new Date();
    const hoje = hojeLocal();
    const amanhaD = new Date(); amanhaD.setDate(amanhaD.getDate() + 1);
    const amanha = `${amanhaD.getFullYear()}-${String(amanhaD.getMonth() + 1).padStart(2, '0')}-${String(amanhaD.getDate()).padStart(2, '0')}`;
    const minutoAgora = agora.getHours() * 60 + agora.getMinutes();
    const itens = banco.itensParaAvisar({ inicio: hoje, fim: amanha });

    // 1) Itens com hora: X minutos antes (até 20 min de atraso, se o computador estava dormindo).
    for (const i of itens) {
      if (!i.hora) continue;
      const alvo = (i.data === hoje ? 0 : 1440) + minutosDe(i.hora) - av.antecedencia;
      if (minutoAgora < alvo || minutoAgora - alvo > 20) continue;
      if (!banco.registrarAviso(`i:${i.origem}:${i.uid}:${i.data}T${i.hora}:${av.antecedencia}`)) continue;
      const falta = av.antecedencia === 0 ? 'agora' : av.antecedencia >= 60 ? `em ${av.antecedencia / 60} h` : `em ${av.antecedencia} min`;
      notificar({
        titulo: `${i.origem === 'lembrete' ? '🔔' : '⏰'} ${i.titulo}`,
        corpo: `${ROTULO_TIPO[i.tipo] ?? 'Tarefa'}${i.onde ? ` · ${i.onde}` : ''} — ${falta} (${i.hora})`,
        item: { origem: i.origem, id: i.id },
      });
    }

    // 2) Resumo do dia (a partir do horário escolhido, até 4 h depois, uma vez por dia).
    const inicioResumo = minutosDe(av.resumoHora);
    if (av.resumo && minutoAgora >= inicioResumo && minutoAgora - inicioResumo <= 240 && banco.registrarAviso(`r:${hoje}`)) {
      const deHoje = itens.filter((i) => i.data === hoje);
      const provasAmanha = itens.filter((i) => i.data === amanha && (i.tipo === 'prova' || i.tipo === 'trabalho'));
      const atrasadas = banco.contarAtrasadas(hoje);
      if (deHoje.length || provasAmanha.length || atrasadas) {
        const partes = [];
        if (deHoje.length) partes.push(`Hoje: ${deHoje.slice(0, 3).map((i) => i.titulo).join(', ')}${deHoje.length > 3 ? ` e mais ${deHoje.length - 3}` : ''}`);
        if (provasAmanha.length) partes.push(`Amanhã: ${provasAmanha.map((i) => `${ROTULO_TIPO[i.tipo]} ${i.titulo}`).join(', ')}`);
        if (atrasadas) partes.push(`${atrasadas} atrasada(s)`);
        notificar({ titulo: `☀️ Seu dia: ${deHoje.length} item(ns) para hoje`, corpo: partes.join(' · '), item: { origem: 'tela', id: 'tarefas' } });
      }
    }
    banco.limparAvisosAntigos();
  } catch (erro) {
    console.error('Avisos:', erro.message);
  }
}

ipcMain.handle('prefs:obter', () => ({ ...lerPreferencias(), iniciarComWindows: iniciarComWindows(), notificacoes: Notification.isSupported(), backup: infoBackups() }));
ipcMain.handle('prefs:salvar', responder((novas = {}) => {
  const salvas = salvarPreferencias(novas);
  if (typeof novas.iniciarComWindows === 'boolean') {
    app.setLoginItemSettings({ openAtLogin: novas.iniciarComWindows, path: process.execPath, args: argsLogin() });
  }
  return { ...salvas, iniciarComWindows: iniciarComWindows(), notificacoes: Notification.isSupported(), backup: infoBackups() };
}));
ipcMain.handle('avisos:testar', () => {
  notificar({ titulo: '⏰ Aviso de teste', corpo: 'É assim que a Agenda avisa das tarefas com hora marcada.' });
  return Notification.isSupported();
});

// No Windows, notificação de app não instalado só aparece se houver um atalho no Menu Iniciar com o mesmo AppUserModelID.
// Rodando pela pasta do projeto, cria (ou atualiza) esse atalho. O app instalado já ganha um do instalador.
function garantirAtalhoMenuIniciar() {
  if (app.isPackaged || process.platform !== 'win32' || process.env.AGENDA_DADOS) return;
  try {
    const atalho = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Agenda das Faculdades (projeto).lnk');
    shell.writeShortcutLink(atalho, fs.existsSync(atalho) ? 'update' : 'create', {
      target: process.execPath, args: `"${app.getAppPath()}"`, cwd: app.getAppPath(),
      appUserModelId: AUMID, description: 'Agenda das Faculdades (rodando pela pasta do projeto)',
      icon: process.execPath, iconIndex: 0,
    });
  } catch (erro) {
    console.error('Atalho do Menu Iniciar:', erro.message);
  }
}

// ---------- Nuvem (sincronização com o celular) ----------

// Sessão da conta guardada criptografada pelo Windows (safeStorage), fora do banco.
function armazenamentoSessao() {
  const arquivo = path.join(app.getPath('userData'), 'nuvem-sessao.bin');
  const cripto = () => safeStorage.isEncryptionAvailable();
  const ler = () => {
    try {
      const buf = fs.readFileSync(arquivo);
      return JSON.parse(cripto() ? safeStorage.decryptString(buf) : buf.toString('utf8'));
    } catch { return {}; }
  };
  const gravar = (obj) => {
    const txt = JSON.stringify(obj);
    fs.writeFileSync(arquivo, cripto() ? safeStorage.encryptString(txt) : Buffer.from(txt, 'utf8'));
  };
  return {
    getItem: (k) => ler()[k] ?? null,
    setItem: (k, v) => { const o = ler(); o[k] = v; gravar(o); },
    removeItem: (k) => { const o = ler(); delete o[k]; gravar(o); },
  };
}

function iniciarNuvem() {
  nuvem = new Nuvem({
    banco,
    url: CONFIG_NUVEM.url,
    chave: CONFIG_NUVEM.publishableKey,
    armazenamento: armazenamentoSessao(),
    pastaImagens: PASTA_IMAGENS_NOTAS,
    aoMudarDados: () => { janela?.webContents.send('nuvem:dados'); processarChatsPendentes().catch(() => {}); },
    aoMudarStatus: (s) => janela?.webContents.send('nuvem:status', s),
  });
  nuvem.agendar(1500);
  // A cada 20 s: mensagens de chat mandadas pelo celular chegam (e são respondidas) rápido.
  setInterval(() => nuvem.sincronizar().catch(() => {}), 20 * 1000);
  setTimeout(() => processarChatsPendentes().catch(() => {}), 5000); // pendentes de quando o app estava fechado
}

ipcMain.handle('nuvem:status', responder(async () => ({ ...(await nuvem.status()), link: LINK_CELULAR })));
ipcMain.handle('nuvem:entrar', responder(async (args) => ({ ...(await nuvem.entrar(args)), link: LINK_CELULAR })));
ipcMain.handle('nuvem:sair', responder(async () => ({ ...(await nuvem.sair()), link: LINK_CELULAR })));
ipcMain.handle('nuvem:sincronizar', responder(async () => {
  await nuvem.sincronizar();
  return { ...(await nuvem.status()), link: LINK_CELULAR };
}));
ipcMain.handle('nuvem:abrirLink', () => shell.openExternal(LINK_CELULAR));
// Link do calendário (provas, trabalhos e lembretes) para assinar no app Calendário do iPhone.
ipcMain.handle('nuvem:calendario', responder(async ({ novo = false } = {}) => {
  const token = await nuvem.tokenCalendario({ novo });
  return { webcal: `${LINK_CELULAR.replace(/^https:/, 'webcal:')}/ics/${token}.ics`, https: `${LINK_CELULAR}/ics/${token}.ics` };
}));

// ---------- Ciclo de vida ----------

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  // O app não usa câmera, microfone, localização, notificações etc.: nega qualquer pedido de permissão.
  session.defaultSession.setPermissionRequestHandler((_conteudo, _permissao, responder) => responder(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  protocol.handle('anexo', servirAnexo);
  banco = new Banco(CAMINHO_BANCO);
  limparImagensNotas();
  if (lerPreferencias().bandeja || INICIAR_OCULTO) criarBandeja();
  criarJanela();
  iniciarNuvem();
  garantirAtalhoMenuIniciar();
  // Voltou para o app: busca o que foi feito no celular.
  app.on('browser-window-focus', () => nuvem?.agendar(300));

  // Avisos: confere a cada 30 s. Backup do dia: logo depois de abrir e a cada 6 h.
  setTimeout(verificarAvisos, 5000);
  setInterval(verificarAvisos, 30 * 1000);
  setTimeout(fazerBackupDiario, 15 * 1000);
  setInterval(fazerBackupDiario, 6 * 60 * 60 * 1000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) criarJanela();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('will-quit', () => {
  banco?.fechar();
});
