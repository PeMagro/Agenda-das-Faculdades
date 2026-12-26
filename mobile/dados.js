// Dados do app do celular: mesma conta e mesma tabela (agenda_registros) que o app do computador.
// Tudo fica em memória + localStorage (abre sem internet); alterações entram numa fila e sobem quando der.
// Conflito: vence a alteração mais recente (modificado_em), igual no computador e no servidor.
const Dados = (() => {
  // agente/mensagem = chats com o Claude (quem responde é o PC: mensagens do celular vão com aguardando = 1).
  const TABELAS = ['faculdade', 'semestre', 'materia', 'projeto', 'rice', 'colecao', 'nota', 'atividade', 'lembrete', 'tarefa_rice', 'tarefa_avulsa', 'agente', 'mensagem', 'aniversario'];
  // Ao excluir um pai, o que acontece com os filhos (espelha os ON DELETE do banco do computador).
  const CASCATAS = {
    faculdade: [['semestre', 'faculdade_id', 'apagar'], ['lembrete', 'faculdade_id', 'apagar']],
    semestre: [['materia', 'semestre_id', 'apagar']],
    materia: [['atividade', 'materia_id', 'apagar'], ['lembrete', 'materia_id', 'limpar'], ['nota', 'materia_id', 'limpar']],
    projeto: [['rice', 'projeto_id', 'apagar']],
    rice: [['tarefa_rice', 'rice_id', 'apagar'], ['nota', 'rice_id', 'limpar']],
    colecao: [['nota', 'colecao_id', 'apagar']],
    nota: [['atividade', 'nota_id', 'limpar'], ['tarefa_rice', 'nota_id', 'limpar'], ['tarefa_avulsa', 'nota_id', 'limpar']],
    agente: [['mensagem', 'agente_id', 'apagar']],
  };
  const BUCKET = 'agenda-imagens';
  const SOBREPOSICAO_MS = 15000;
  const PAGINA = 1000;

  let sb = null;
  let usuario = null;
  const R = Object.fromEntries(TABELAS.map((t) => [t, new Map()]));
  let cursor = null;
  let fila = new Map(); // "tabela:uid" -> registro a enviar
  let ouvintes = [];
  let statusSync = { sincronizando: false, erro: null, ultimo: null };
  let timerEnvio = null;
  let rodando = null;
  const urls = new Map(); // caminho da imagem -> { url, expira }

  const TRADUCOES = [
    [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
    [/email not confirmed/i, 'Confirme seu e-mail pelo link enviado e tente de novo.'],
    [/rate limit/i, 'Muitas tentativas. Espere um pouco e tente de novo.'],
    [/agenda_calendario|agenda_push|agenda_avisos/i, 'Falta ativar avisos e calendário no Supabase (rodar supabase/agenda-avisos.sql).'],
    [/agenda_registros|Could not find the table/i, 'A Agenda ainda não foi ativada no Supabase (falta rodar supabase/agenda.sql).'],
    [/failed to fetch|load failed|network|fetch/i, 'Sem conexão com a internet.'],
  ];
  const traduzir = (e) => {
    const msg = e?.message || String(e);
    return TRADUCOES.find(([re]) => re.test(msg))?.[1] ?? msg;
  };
  const instante = (s) => (s ? Date.parse(s) : 0);
  const avisar = (tipo) => ouvintes.forEach((fn) => fn(tipo));

  // ---------- Cache local ----------
  const chaveCache = () => `ag-cache-${usuario.id}`;
  const chaveFila = () => `ag-fila-${usuario.id}`;

  function carregarCache() {
    TABELAS.forEach((t) => R[t].clear());
    try {
      const c = JSON.parse(localStorage.getItem(chaveCache()) || 'null');
      if (c) {
        cursor = c.cursor ?? null;
        statusSync.ultimo = c.ultimo ?? null;
        for (const [t, uid, reg] of c.registros) R[t]?.set(uid, reg);
      } else cursor = null;
      fila = new Map(JSON.parse(localStorage.getItem(chaveFila()) || '[]'));
    } catch {
      cursor = null;
      fila = new Map();
    }
  }
  let timerCache = null;
  function salvarCache() {
    clearTimeout(timerCache);
    timerCache = setTimeout(() => {
      if (!usuario) return;
      const registros = [];
      for (const t of TABELAS) for (const [uid, reg] of R[t]) registros.push([t, uid, reg]);
      try {
        localStorage.setItem(chaveCache(), JSON.stringify({ cursor, ultimo: statusSync.ultimo, registros }));
      } catch (e) { console.warn('Cache cheio:', e); }
    }, 300);
  }
  function salvarFila() {
    if (usuario) localStorage.setItem(chaveFila(), JSON.stringify([...fila]));
  }

  // ---------- Conta ----------
  async function iniciar() {
    sb = supabase.createClient(window.CONFIG.SUPABASE_URL, window.CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'agenda-auth' },
    });
    const { data } = await sb.auth.getSession();
    usuario = data.session?.user ?? null;
    if (usuario) carregarCache();
    return usuario;
  }
  async function entrar(email, senha) {
    const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
    if (error) throw new Error(traduzir(error));
    usuario = data.user;
    carregarCache();
    return usuario;
  }
  async function sair() {
    await sb.auth.signOut().catch(() => {});
    usuario = null;
    TABELAS.forEach((t) => R[t].clear());
    fila = new Map();
  }

  // ---------- Leitura ----------
  const lista = (t) => [...R[t].values()];
  const obter = (t, uid) => (uid ? R[t].get(uid) ?? null : null);
  const filhos = (t, campo, uid) => lista(t).filter((r) => r[campo] === uid);

  // ---------- Escrita ----------
  function agoraLocal() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  function enfileirar(t, uid, excluido) {
    const reg = R[t].get(uid);
    const dados = {};
    if (!excluido) for (const [k, v] of Object.entries(reg)) if (k !== 'uid' && k !== 'modificado_em') dados[k] = v;
    fila.set(`${t}:${uid}`, { tabela: t, uid, dados, modificado_em: excluido ? new Date().toISOString() : reg.modificado_em, excluido });
  }

  // Cria (sem uid) ou altera um registro. Devolve o uid.
  function salvar(t, uid, campos) {
    const novo = !uid;
    const id = uid ?? crypto.randomUUID();
    const atual = R[t].get(id) ?? {};
    const reg = { ...atual, ...campos, uid: id, modificado_em: new Date().toISOString() };
    if (novo) {
      const campoCriacao = { atividade: 'criada_em', tarefa_rice: 'criada_em', tarefa_avulsa: 'criada_em', colecao: 'criada_em', nota: 'criada_em', lembrete: 'criado_em', projeto: 'criado_em', rice: 'criado_em', agente: 'criado_em', mensagem: 'criada_em', aniversario: 'criado_em' }[t];
      if (campoCriacao && !reg[campoCriacao]) reg[campoCriacao] = agoraLocal();
    }
    if (t === 'nota') reg.atualizada_em = agoraLocal();
    R[t].set(id, reg);
    enfileirar(t, id, false);
    depoisDeAlterar();
    return id;
  }

  // Exclui (com as cascatas) e devolve o que foi apagado/desligado, para poder desfazer com restaurar().
  function excluir(t, uid, foto = { apagados: [], desligados: [] }) {
    if (!R[t].has(uid)) return foto;
    for (const [filho, campo, acao] of CASCATAS[t] ?? []) {
      for (const f of filhos(filho, campo, uid)) {
        if (acao === 'apagar') excluir(filho, f.uid, foto);
        else {
          foto.desligados.push([filho, f.uid, campo, uid]);
          salvar(filho, f.uid, { [campo]: null });
        }
      }
    }
    foto.apagados.push([t, { ...R[t].get(uid) }]);
    R[t].delete(uid);
    enfileirar(t, uid, true);
    depoisDeAlterar();
    return foto;
  }

  // Desfaz uma exclusão: recria os registros (mesmo uid, data de alteração nova) e religa os filhos.
  function restaurar(foto) {
    const agora = new Date().toISOString();
    for (const [t, reg] of [...foto.apagados].reverse()) {
      R[t].set(reg.uid, { ...reg, modificado_em: agora });
      enfileirar(t, reg.uid, false);
    }
    for (const [t, uid, campo, valor] of foto.desligados) if (R[t].has(uid)) salvar(t, uid, { [campo]: valor });
    depoisDeAlterar();
  }

  function depoisDeAlterar() {
    salvarFila();
    salvarCache();
    avisar('local');
    clearTimeout(timerEnvio);
    timerEnvio = setTimeout(() => sincronizar(), 1200);
  }

  // ---------- Sincronização ----------
  function sincronizar() {
    if (!usuario) return Promise.resolve();
    if (rodando) return rodando;
    rodando = (async () => {
      statusSync = { ...statusSync, sincronizando: true };
      avisar('status');
      try {
        await enviar();
        const mudou = await receber();
        statusSync = { sincronizando: false, erro: null, ultimo: new Date().toISOString() };
        salvarCache();
        if (mudou) avisar('remoto');
      } catch (e) {
        statusSync = { ...statusSync, sincronizando: false, erro: traduzir(e) };
      }
      avisar('status');
    })().finally(() => { rodando = null; });
    return rodando;
  }

  async function enviar() {
    // Chats entraram na sincronização depois: se o servidor ainda recusa essas tabelas, elas esperam na fila
    // sem travar o resto.
    const novas = ['agente', 'mensagem', 'aniversario'];
    let pular = [];
    for (;;) {
      const lote = [...fila.entries()].filter(([, r]) => !pular.includes(r.tabela)).slice(0, 200);
      if (!lote.length) return;
      const { error } = await sb.from('agenda_registros').upsert(lote.map(([, r]) => r), { onConflict: 'user_id,tabela,uid' });
      if (error?.code === '23514' && !pular.length && lote.some(([, r]) => novas.includes(r.tabela))) { pular = novas; continue; }
      if (error) throw error;
      // Só remove se não mudou de novo enquanto enviava.
      for (const [chave, r] of lote) if (fila.get(chave) === r) fila.delete(chave);
      salvarFila();
    }
  }

  async function receber() {
    const desde = cursor ? new Date(instante(cursor) - SOBREPOSICAO_MS).toISOString() : '1970-01-01T00:00:00Z';
    const chegou = [];
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await sb.from('agenda_registros')
        .select('tabela, uid, dados, modificado_em, excluido, atualizado_em')
        .gt('atualizado_em', desde).order('atualizado_em').order('uid')
        .range(de, de + PAGINA - 1);
      if (error) throw error;
      chegou.push(...data);
      if (data.length < PAGINA) break;
    }
    let mudou = false;
    for (const r of chegou) {
      if (!R[r.tabela]) continue;
      if (fila.has(`${r.tabela}:${r.uid}`)) continue; // mudança local ainda não enviada vence
      const local = R[r.tabela].get(r.uid);
      if (r.excluido) {
        if (local) { R[r.tabela].delete(r.uid); mudou = true; }
        continue;
      }
      if (local && instante(local.modificado_em) >= instante(r.modificado_em)) continue;
      R[r.tabela].set(r.uid, { ...r.dados, uid: r.uid, modificado_em: r.modificado_em });
      mudou = true;
    }
    for (const r of chegou) if (instante(r.atualizado_em) > instante(cursor)) cursor = r.atualizado_em;
    return mudou;
  }

  // ---------- Avisos (push) e calendário ----------
  async function salvarInscricaoPush(inscricao, aparelho) {
    const j = inscricao.toJSON();
    const { error } = await sb.from('agenda_push').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparelho }, { onConflict: 'endpoint' });
    if (error) throw new Error(traduzir(error));
  }
  async function removerInscricaoPush(endpoint) {
    const { error } = await sb.from('agenda_push').delete().eq('endpoint', endpoint);
    if (error) throw new Error(traduzir(error));
  }
  async function configAvisos() {
    const { data, error } = await sb.from('agenda_avisos_config').select('ligado, antecedencia, resumo, resumo_hora').maybeSingle();
    if (error) throw new Error(traduzir(error));
    return data ?? { ligado: true, antecedencia: 30, resumo: true, resumo_hora: '07:00' };
  }
  async function salvarConfigAvisos(cfg) {
    const { error } = await sb.from('agenda_avisos_config').upsert({ ...cfg, user_id: usuario.id, atualizado_em: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw new Error(traduzir(error));
  }
  async function tokenCalendario({ novo = false } = {}) {
    if (novo) {
      const { error } = await sb.from('agenda_calendario').delete().eq('user_id', usuario.id);
      if (error) throw new Error(traduzir(error));
    }
    let { data, error } = await sb.from('agenda_calendario').select('token').maybeSingle();
    if (error) throw new Error(traduzir(error));
    if (!data) {
      ({ data, error } = await sb.from('agenda_calendario').insert({}).select('token').single());
      if (error) throw new Error(traduzir(error));
    }
    return data.token;
  }

  // ---------- Imagens das notas ----------
  async function urlImagem(notaUid, arquivo) {
    const caminho = `${usuario.id}/${notaUid}/${arquivo}`;
    const c = urls.get(caminho);
    if (c && c.expira > Date.now()) return c.url;
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(caminho, 3600);
    if (error) throw error;
    urls.set(caminho, { url: data.signedUrl, expira: Date.now() + 50 * 60 * 1000 });
    return data.signedUrl;
  }

  // Reduz fotos grandes (câmera do iPhone) antes de enviar: até 1600 px, JPEG.
  async function prepararImagem(arquivo) {
    const tipo = arquivo.type;
    if (tipo === 'image/gif' || (arquivo.size < 900 * 1024 && ['image/png', 'image/jpeg', 'image/webp'].includes(tipo))) {
      return { blob: arquivo, ext: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[tipo], tipo };
    }
    const bmp = await createImageBitmap(arquivo);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * escala);
    c.height = Math.round(bmp.height * escala);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    return { blob, ext: 'jpg', tipo: 'image/jpeg', largura: c.width };
  }

  async function enviarImagem(notaUid, arquivo) {
    const { blob, ext, tipo, largura } = await prepararImagem(arquivo);
    const nome = `${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(`${usuario.id}/${notaUid}/${nome}`, blob, { contentType: tipo, upsert: true });
    if (error) throw new Error(traduzir(error));
    let w = largura;
    if (!w) { try { const b = await createImageBitmap(blob); w = b.width; b.close?.(); } catch { w = 560; } }
    return { nome, largura: Math.min(w, 560) };
  }

  return {
    iniciar, entrar, sair, sincronizar, lista, obter, filhos, salvar, excluir, restaurar, urlImagem, enviarImagem,
    salvarInscricaoPush, removerInscricaoPush, configAvisos, salvarConfigAvisos, tokenCalendario,
    get usuario() { return usuario; },
    get status() { return { ...statusSync, pendentes: fila.size }; },
    temDados: () => TABELAS.some((t) => R[t].size),
    aoMudar: (fn) => { ouvintes.push(fn); },
  };
})();
