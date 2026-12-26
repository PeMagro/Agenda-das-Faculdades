// Botão "Celular" da lateral e janela de sincronização com a nuvem (login, status, link do app do iPhone).
// Carregado depois de app.js e notas.js (usa abrirModal, fecharModal, esc, mostrarToast, renderizar).

const botaoNuvem = document.getElementById('btn-nuvem');
let statusNuvem = null;

function quandoFoi(iso) {
  if (!iso) return 'nunca';
  const seg = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (seg < 60) return 'agora há pouco';
  if (seg < 3600) return `há ${Math.round(seg / 60)} min`;
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

function desenharBotaoNuvem(s) {
  statusNuvem = s;
  const texto = document.getElementById('nuvem-texto');
  let estado = 'desconectado';
  let rotulo = 'Conectar ao celular';
  if (s?.conectado) {
    if (s.sincronizando) { estado = 'sincronizando'; rotulo = 'Sincronizando…'; }
    else if (s.erro) { estado = 'erro'; rotulo = /internet/i.test(s.erro) ? 'Sem internet' : 'Erro ao sincronizar'; }
    else { estado = 'ok'; rotulo = `Sincronizado · ${quandoFoi(s.ultimo)}`; }
  }
  botaoNuvem.dataset.estado = estado;
  texto.textContent = rotulo;
  botaoNuvem.title = s?.erro ? `Sincronização: ${s.erro}` : 'Sincronizar com o app do celular';
  const janela = document.querySelector('.nuvem-janela[data-conectado="1"]');
  if (janela && s?.conectado) janela.querySelector('.nuvem-status').outerHTML = htmlStatusNuvem(s);
}

function htmlStatusNuvem(s) {
  return `
    <dl class="nuvem-status">
      <dt>Conta</dt><dd>${esc(s.email ?? '')}</dd>
      <dt>Situação</dt><dd class="${s.erro ? 'erro' : ''}">${s.sincronizando ? 'Sincronizando…' : s.erro ? esc(s.erro) : '✓ Em dia'}</dd>
      <dt>Última vez</dt><dd>${esc(quandoFoi(s.ultimo))}</dd>
      <dt>Esperando envio</dt><dd>${s.pendentes} alteração(ões)</dd>
    </dl>`;
}

async function abrirJanelaNuvem() {
  const s = await window.api.nuvem.status().catch((e) => ({ conectado: false, erro: e.message }));
  desenharBotaoNuvem(s);
  if (!s.conectado) {
    abrirModal(`
      <div class="nuvem-janela" data-conectado="0">
        <h2>📱 Conectar ao celular</h2>
        <p>Entre com a <b>mesma conta do Minhas Finanças</b> (e-mail e senha). Suas faculdades, tarefas, lembretes, projetos e notas passam a ficar também na sua conta na nuvem, e o app do iPhone mostra e altera os mesmos dados.</p>
        <p>Os chats com o Claude continuam só neste computador. O app segue funcionando sem internet: as mudanças sobem quando a conexão voltar.</p>
        <form data-form="nuvem-login">
          <label>E-mail <input type="email" name="email" required autocomplete="email" value="${esc(s.email ?? '')}"></label>
          <label>Senha <input type="password" name="senha" required minlength="6" autocomplete="current-password"></label>
          <div class="modal-acoes"><span class="espaco"></span><button type="button" class="btn" data-fechar>Agora não</button><button class="btn btn-primario">Entrar e sincronizar</button></div>
        </form>
      </div>`);
    return;
  }
  abrirModal(`
    <div class="nuvem-janela" data-conectado="1">
      <h2>📱 Sincronização com o celular</h2>
      ${htmlStatusNuvem(s)}
      <p><b>App do iPhone:</b> abra este link no Safari, entre com a mesma conta e toque em Compartilhar → "Adicionar à Tela de Início".</p>
      <div class="nuvem-link"><code>${esc(s.link)}</code><button type="button" class="btn btn-pequeno" data-nuvem-copiar>Copiar</button><button type="button" class="btn btn-pequeno" data-nuvem-abrir>Abrir</button></div>
      <p><b>Calendário do iPhone:</b> provas, trabalhos e lembretes aparecendo no app Calendário (atualiza sozinho). O jeito mais fácil é pelo próprio iPhone: no app da Agenda, Mais &gt; Calendário do iPhone.</p>
      <div class="nuvem-link" id="nuvem-calendario"><button type="button" class="btn btn-pequeno" data-calendario-gerar>Mostrar o link do calendário</button></div>
      <div class="modal-acoes">
        <button type="button" class="btn btn-perigo" data-nuvem-sair>Desconectar</button>
        <span class="espaco"></span>
        <button type="button" class="btn" data-fechar>Fechar</button>
        <button type="button" class="btn btn-primario" data-nuvem-sincronizar>Sincronizar agora</button>
      </div>
    </div>`);
}

botaoNuvem.addEventListener('click', abrirJanelaNuvem);

// Captura: trata o login antes do envio genérico de formulários do app.js.
modalCaixa.addEventListener('submit', async (e) => {
  if (e.target.dataset.form !== 'nuvem-login') return;
  e.preventDefault();
  e.stopPropagation();
  const botao = e.target.querySelector('.btn-primario');
  botao.disabled = true;
  botao.textContent = 'Entrando e sincronizando…';
  try {
    const dados = Object.fromEntries(new FormData(e.target));
    const s = await window.api.nuvem.entrar(dados);
    desenharBotaoNuvem(s);
    mostrarToast(s.erro ? `Conectado, mas: ${s.erro}` : 'Conectado! Seus dados estão na nuvem.', s.erro ? 'aviso' : 'ok');
    abrirJanelaNuvem();
    renderizar();
  } catch (erro) {
    mostrarToast(erro.message);
    botao.disabled = false;
    botao.textContent = 'Entrar e sincronizar';
  }
}, true);

modalCaixa.addEventListener('click', async (e) => {
  const alvo = e.target;
  if (alvo.closest('[data-nuvem-sincronizar]')) {
    const s = await window.api.nuvem.sincronizar().catch((erro) => mostrarToast(erro.message));
    if (s) { desenharBotaoNuvem(s); mostrarToast(s.erro ? s.erro : 'Sincronizado.', s.erro ? 'erro' : 'ok'); }
  }
  if (alvo.closest('[data-nuvem-copiar]')) {
    const link = document.querySelector('.nuvem-link code').textContent;
    const area = document.createElement('textarea');
    area.value = link;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    mostrarToast('Link copiado.', 'ok');
  }
  if (alvo.closest('[data-nuvem-abrir]')) window.api.nuvem.abrirLink();
  const gerar = alvo.closest('[data-calendario-gerar], [data-calendario-novo]');
  if (gerar) {
    const novo = 'calendarioNovo' in gerar.dataset;
    if (novo && !confirm('Gerar um link novo? O link antigo para de funcionar e o calendário precisa ser assinado de novo no iPhone.')) return;
    try {
      const c = await window.api.nuvem.calendario({ novo });
      document.getElementById('nuvem-calendario').innerHTML = `<code>${esc(c.webcal)}</code><button type="button" class="btn btn-pequeno" data-copiar-texto="${esc(c.webcal)}">Copiar</button><button type="button" class="btn btn-pequeno btn-leve" data-calendario-novo title="Invalida o link atual (use se ele vazou)">Trocar link</button>`;
    } catch (erro) { mostrarToast(erro.message); }
  }
  const copiarTexto = alvo.closest('[data-copiar-texto]');
  if (copiarTexto) {
    const area = Object.assign(document.createElement('textarea'), { value: copiarTexto.dataset.copiarTexto });
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    mostrarToast('Link copiado. Ele é secreto: quem tiver o link vê suas provas e lembretes.', 'ok');
  }
  if (alvo.closest('[data-nuvem-sair]')) {
    if (!confirm('Desconectar deste computador? Os dados continuam aqui e na nuvem; só param de sincronizar.')) return;
    desenharBotaoNuvem(await window.api.nuvem.sair());
    fecharModal();
  }
});

// Chegaram mudanças do celular: redesenha a tela, mas sem atrapalhar quem está digitando.
let redesenhoPendente = false;
function redesenharSePuder() {
  const editandoNota = document.activeElement?.closest?.('.nota-folha') || (typeof N !== 'undefined' && N.sujo);
  const modalAberto = !modal.classList.contains('oculto');
  const escrevendoChat = estado.chatEnviando || !!document.querySelector('.chat-envio textarea')?.value.trim() || estado.chatImagens.length > 0;
  if (editandoNota || modalAberto || escrevendoChat) {
    redesenhoPendente = true;
    return;
  }
  redesenhoPendente = false;
  renderizar();
}
setInterval(() => { if (redesenhoPendente) redesenharSePuder(); }, 4000);

window.api.nuvem.aoMudarDados(redesenharSePuder);
window.api.nuvem.aoMudarStatus(desenharBotaoNuvem);
window.api.nuvem.status().then(desenharBotaoNuvem).catch(() => {});
setInterval(() => statusNuvem && desenharBotaoNuvem(statusNuvem), 30 * 1000); // atualiza o "há X min"
