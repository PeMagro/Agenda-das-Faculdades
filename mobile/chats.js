// Celular: Chats com o Claude. Quem responde é o Claude Code do PC: a mensagem sobe com aguardando = 1,
// o app do computador (aberto) responde e a resposta volta pela sincronização.
const Chats = (() => {
  const MODELOS = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
  const st = { aberto: null, timer: null };
  const mensagensDe = (uid) => Dados.filhos('mensagem', 'agente_id', uid)
    .sort((a, b) => String(a.criada_em).localeCompare(String(b.criada_em)) || (a.papel === 'user' ? -1 : 1));
  const dataHora = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '');

  // ---------- Lista ----------
  function render() {
    pararEspera();
    const agentes = Dados.lista('agente').map((a) => {
      const ms = mensagensDe(a.uid);
      return { a, qtd: ms.length, ultima: ms.at(-1)?.criada_em ?? null, aguardando: ms.some((m) => m.aguardando) };
    }).sort((x, y) => String(y.ultima ?? y.a.criado_em).localeCompare(String(x.ultima ?? x.a.criado_em)));
    conteudo.innerHTML = `
      ${cabecalhoSubtela('Chats com o Claude', { acao: '<button class="acao" data-novo-chat>+ Novo</button>' })}
      <p class="sub">As respostas vêm do Claude Code do seu computador: com o app do PC aberto, elas chegam em alguns segundos.</p>
      ${agentes.length ? `<div class="chats-lista">${agentes.map(({ a, qtd, ultima, aguardando }) => `
        <button class="chat-cartao" data-abrir-chat="${a.uid}">
          <span class="cc-topo"><b>${esc(a.tema)}</b><span class="modelo">${esc(MODELOS[a.modelo] ?? a.modelo)}</span></span>
          <span class="cc-desc">${esc(a.descricao)}</span>
          <span class="cc-meta">${aguardando ? '<b class="aguardando">⏳ aguardando o PC</b> · ' : ''}${qtd} mensagem(ns)${ultima ? ` · ${esc(dataHora(ultima))}` : ''}</span>
        </button>`).join('')}</div>`
        : '<div class="vazio"><b>💬</b>Nenhum chat ainda.<br>Crie um com o tema e uma descrição: isso vira o contexto de um agente especialista.</div>'}`;
  }

  // ---------- Conversa ----------
  function abrir(uid) {
    st.aberto = uid;
    irPara('chat');
  }

  function renderConversa() {
    const a = Dados.obter('agente', st.aberto);
    if (!a) { st.aberto = null; return irPara('chats'); }
    const ms = mensagensDe(a.uid);
    const lista = document.querySelector('.conversa-mensagens');
    const noFim = !lista || window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
    const esperando = ms.some((m) => m.aguardando);
    const htmlMensagens = `
        <details class="conversa-contexto"><summary>Contexto do agente</summary><p>${esc(a.descricao)}</p></details>
        ${ms.length ? ms.map(bolha).join('') : `<div class="conversa-vazia">Esse agente é especialista em <b>${esc(a.tema)}</b>. Mande a primeira mensagem.</div>`}
        ${esperando ? `<div class="msg-cel assistant pensando"><span class="pontinhos"><i></i><i></i><i></i></span>${textoEspera(ms)}</div>` : ''}`;
    // Já está nesta conversa: troca só as mensagens (não fecha o teclado nem perde o que está sendo digitado).
    if (lista && document.getElementById('formChat')?.dataset.uid === a.uid) {
      const contextoAberto = lista.querySelector('.conversa-contexto')?.open;
      lista.innerHTML = htmlMensagens;
      if (contextoAberto) lista.querySelector('.conversa-contexto').open = true;
      document.querySelector('.ct-titulo b').textContent = a.tema;
      if (noFim) requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
      if (esperando) esperarResposta(); else pararEspera();
      return;
    }
    conteudo.innerHTML = `
      <div class="conversa-topo">
        <button class="voltar" data-ir="chats">${ico('voltar')}Chats</button>
        <div class="ct-titulo"><b>${esc(a.tema)}</b><small>${esc(MODELOS[a.modelo] ?? a.modelo)} · responde pelo PC</small></div>
        <button class="ct-opcoes" data-opcoes-chat="${a.uid}" aria-label="Opções do chat">${ico('opcoes')}</button>
      </div>
      <div class="conversa-mensagens">${htmlMensagens}</div>
      <form id="formChat" class="conversa-envio" data-uid="${a.uid}">
        <textarea name="mensagem" rows="1" placeholder="Mensagem" maxlength="20000"></textarea>
        <button type="submit" aria-label="Enviar">${ico('enviar')}</button>
      </form>`;
    ajustarAltura(conteudo.querySelector('#formChat textarea'));
    if (noFim) requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
    if (esperando) esperarResposta(); else pararEspera();
  }

  // Mensagem esperando há mais de 1 min: provavelmente o app do PC está fechado.
  function textoEspera(ms) {
    const m = ms.find((x) => x.aguardando);
    const desde = m?.criada_em ? new Date(m.criada_em.replace(' ', 'T')) : new Date();
    return Date.now() - desde > 60 * 1000
      ? 'Aguardando o computador… A resposta chega quando o app estiver aberto no PC.'
      : 'Aguardando o computador responder…';
  }

  function bolha(m) {
    const imagens = m.anexos ? (() => { try { return JSON.parse(m.anexos).length; } catch { return 0; } })() : 0;
    const anexo = imagens ? `<div class="msg-anexo">🖼️ ${imagens} imagem(ns) — veja no computador</div>` : '';
    const corpo = m.papel === 'assistant' ? markdown(m.conteudo) : `<p>${esc(m.conteudo).replace(/\n/g, '<br>')}</p>`;
    const erro = m.erro ? `<div class="msg-cel erro">Não deu para responder: ${esc(m.erro)} <button data-reenviar="${m.uid}">Tentar de novo</button></div>` : '';
    return `<div class="msg-cel ${m.papel}">${anexo}${corpo}<small>${esc(String(m.criada_em ?? '').slice(11, 16))}</small></div>${erro}`;
  }

  // Markdown simples e seguro (o texto é escapado antes): títulos, listas, código, negrito, itálico.
  function markdown(txt) {
    const blocos = String(txt ?? '').replace(/\r\n/g, '\n').split(/```/);
    return blocos.map((b, i) => {
      if (i % 2) return `<pre><code>${esc(b.replace(/^[\w+-]*\n/, ''))}</code></pre>`;
      const linhas = b.split('\n');
      let html = '';
      let lista = null;
      const fecharLista = () => { if (lista) { html += `</${lista}>`; lista = null; } };
      const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
      for (const l of linhas) {
        let m;
        if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (lista !== 'ul') { fecharLista(); html += '<ul>'; lista = 'ul'; } html += `<li>${inline(m[1])}</li>`; continue; }
        if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (lista !== 'ol') { fecharLista(); html += '<ol>'; lista = 'ol'; } html += `<li>${inline(m[1])}</li>`; continue; }
        fecharLista();
        if ((m = l.match(/^(#{1,4})\s+(.*)/))) html += `<p class="md-titulo">${inline(m[2])}</p>`;
        else if (l.trim()) html += `<p>${inline(l)}</p>`;
      }
      fecharLista();
      return html;
    }).join('');
  }

  // Enquanto há mensagem aguardando, sincroniza a cada 4 s para a resposta aparecer logo.
  function esperarResposta() {
    if (st.timer) return;
    st.timer = setInterval(() => {
      if (estado.aba !== 'chat' || document.hidden) return;
      Dados.sincronizar();
    }, 4000);
  }
  function pararEspera() { clearInterval(st.timer); st.timer = null; }

  function ajustarAltura(t) {
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }

  function enviar(form) {
    const texto = form.mensagem.value.trim();
    if (!texto) return;
    Dados.salvar('mensagem', null, { agente_id: form.dataset.uid, papel: 'user', conteudo: texto, aguardando: 1, erro: null });
    form.mensagem.value = '';
    ajustarAltura(form.mensagem);
    renderConversa();
    window.scrollTo(0, document.body.scrollHeight);
  }

  // ---------- Criar / editar ----------
  function formChat(uid) {
    const a = uid ? Dados.obter('agente', uid) : { tema: '', descricao: '', modelo: 'sonnet' };
    abrirSheet(`
      <form id="formAgente" data-uid="${uid ?? ''}">
        <div class="sheet-topo"><button type="button" data-fechar>Cancelar</button><b>${uid ? 'Editar contexto' : 'Novo chat'}</b><button type="submit" style="font-weight:700">Salvar</button></div>
        <input class="seletor-texto" name="tema" placeholder="Tema (ex.: Cálculo I)" maxlength="120" required value="${esc(a.tema)}">
        <textarea class="seletor-texto" name="descricao" rows="6" placeholder="Descrição / contexto: o que o agente deve saber e como deve ajudar" maxlength="20000" required>${esc(a.descricao)}</textarea>
        <div class="rotulo">Modelo</div>
        <input type="hidden" name="modelo" value="${esc(a.modelo)}">
        <div class="seg">${Object.entries(MODELOS).map(([k, r]) => `<button type="button" data-modelo-chat="${k}" class="${a.modelo === k ? 'on' : ''}">${r}</button>`).join('')}</div>
        <p class="nota-rodape" style="margin-top:-6px">Opus é o mais capaz (gasta mais do limite do plano); Haiku é o mais rápido.${uid ? ' Mudar o contexto começa uma sessão nova no Claude, com o histórico salvo.' : ''}</p>
        <button class="botao" type="submit">${uid ? 'Salvar' : 'Criar chat'}</button>
      </form>`, { cheia: true });
  }

  function salvarChat(form) {
    const uid = form.dataset.uid || null;
    const tema = form.tema.value.trim();
    const descricao = form.descricao.value.trim();
    if (!tema || !descricao) return toast('Preencha o tema e a descrição.', { erro: true });
    const campos = { tema, descricao, modelo: form.modelo.value };
    if (uid) campos.sessao_id = null; // contexto novo = sessão nova (igual ao computador)
    const novo = Dados.salvar('agente', uid, campos);
    fecharSheet();
    if (uid) { toast('Contexto salvo.'); renderizar(); } else abrir(novo);
  }

  function opcoes(uid) {
    abrirSheet(`
      <div class="sheet-topo"><button data-fechar>Fechar</button><b>Opções do chat</b><span></span></div>
      <div class="lista-sheet">
        <button data-editar-chat="${uid}">Editar contexto e modelo</button>
        <button data-limpar-chat="${uid}">Limpar conversa</button>
        <button data-excluir-chat="${uid}" class="vermelho">Excluir chat</button>
      </div>`);
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if ('novoChat' in d) return formChat(null);
    if (d.abrirChat) return abrir(d.abrirChat);
    if (d.opcoesChat) return opcoes(d.opcoesChat);
    if (d.editarChat) return formChat(d.editarChat);
    if (d.modeloChat) {
      t.form.modelo.value = d.modeloChat;
      t.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === t));
      return;
    }
    if (d.limparChat) {
      if (!confirm('Apagar todas as mensagens deste chat? O contexto do agente continua.')) return;
      for (const m of Dados.filhos('mensagem', 'agente_id', d.limparChat)) Dados.excluir('mensagem', m.uid);
      Dados.salvar('agente', d.limparChat, { sessao_id: null });
      fecharSheet();
      toast('Conversa apagada.');
      return renderizar();
    }
    if (d.excluirChat) {
      fecharSheet();
      st.aberto = null;
      excluirComDesfazer('agente', d.excluirChat, 'Chat excluído.');
      return irPara('chats');
    }
    if (d.reenviar) {
      Dados.salvar('mensagem', d.reenviar, { aguardando: 1, erro: null });
      return renderConversa();
    }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'formChat') { e.preventDefault(); enviar(e.target); }
    if (e.target.id === 'formAgente') { e.preventDefault(); salvarChat(e.target); }
  });
  document.addEventListener('input', (e) => { if (e.target.matches?.('#formChat textarea')) ajustarAltura(e.target); });

  return { render, renderConversa, abrir };
})();
