// Sincronização com a nuvem (Supabase), para o app do iPhone ver e mexer nos mesmos dados.
//
// O banco local continua sendo o do app: tudo funciona sem internet. Quando há conta conectada:
//  - enviar(): manda as linhas da fila sync_fila (preenchida por gatilhos em db.js) para agenda_registros;
//  - receber(): busca o que mudou na nuvem desde o último cursor e aplica no banco local.
// Cada registro tem um uid igual em todos os aparelhos; chaves estrangeiras viajam como uid do pai.
// Conflito: vence a alteração mais recente (modificado_em), aqui e no servidor.
const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@supabase/supabase-js');
const { TABELAS_SYNC, FKS_SYNC } = require('./db');

const BUCKET = 'agenda-imagens';
const RE_IMAGEM = /^!\[img\]\(([0-9a-f-]{36}\.(?:png|jpg|gif|webp))(?: \d{1,4})?\)$/gm;
const TIPOS_IMAGEM = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const SOBREPOSICAO_MS = 15000; // relê um pouco antes do cursor: gravações simultâneas no servidor não se perdem
const PAGINA = 1000;
const COLUNAS_INTERNAS = new Set(['id', 'uid', 'modificado_em']);
// Nome único (UNIQUE) local: se a nuvem trouxer o "mesmo" registro com outro uid, adota o uid da nuvem.
const CHAVES_NATURAIS = { faculdade: ['nome'], semestre: ['faculdade_id', 'numero'] };

const TRADUCOES = [
  [/agenda_calendario|agenda_push|agenda_avisos/i, 'Falta ativar avisos e calendário no Supabase: rode o arquivo supabase/agenda-avisos.sql no SQL Editor.'],
  [/invalid login credentials/i, 'E-mail ou senha incorretos.'],
  [/email not confirmed/i, 'Confirme seu e-mail pelo link enviado e tente de novo.'],
  [/rate limit/i, 'Muitas tentativas. Espere um pouco e tente de novo.'],
  [/agenda_registros.*(does not exist|not find)|relation .*agenda_registros|Could not find the table/i, 'A tabela da Agenda ainda não existe no Supabase: rode o arquivo supabase/agenda.sql no SQL Editor.'],
  [/bucket not found/i, 'A pasta de imagens ainda não existe no Supabase: rode o arquivo supabase/agenda.sql.'],
  [/failed to fetch|fetch failed|network|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i, 'Sem conexão com a internet.'],
];
function traduzir(e) {
  const msg = e?.message || String(e);
  const t = TRADUCOES.find(([re]) => re.test(msg));
  return t ? t[1] : msg;
}
const instante = (s) => (s ? Date.parse(s) : 0);

// Entraram na sincronização depois (v1.4): se o Supabase ainda tiver a lista antiga de tabelas, esperam na fila.
const TABELAS_NOVAS_SERVIDOR = ['agente', 'mensagem', 'aniversario'];

class Nuvem {
  /**
   * @param {{ banco, url: string, chave: string, armazenamento, pastaImagens: string, aoMudarDados?: () => void, aoMudarStatus?: (s) => void }} o
   */
  constructor({ banco, url, chave, armazenamento, pastaImagens, aoMudarDados, aoMudarStatus }) {
    this.banco = banco;
    this.db = banco.db;
    this.pastaImagens = pastaImagens;
    this.aoMudarDados = aoMudarDados ?? (() => {});
    this.aoMudarStatus = aoMudarStatus ?? (() => {});
    this.sb = createClient(url, chave, {
      auth: { storage: armazenamento, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    this.estado = { sincronizando: false, ultimo: null, erro: null, email: null };
    this._timer = null;
    this._rodando = null;
    this._colunas = new Map();
  }

  // ---------- Conta ----------

  _lerEstado(chave) {
    return this.db.prepare('SELECT valor FROM sync_estado WHERE chave = ?').get(chave)?.valor ?? null;
  }
  _gravarEstado(chave, valor) {
    this.db.prepare('INSERT OR REPLACE INTO sync_estado (chave, valor) VALUES (?, ?)').run(chave, valor);
  }

  async usuario() {
    const { data } = await this.sb.auth.getSession();
    return data.session?.user ?? null;
  }

  async entrar({ email, senha } = {}) {
    if (!email || !senha) throw new Error('Informe e-mail e senha.');
    const { data, error } = await this.sb.auth.signInWithPassword({ email: String(email).trim(), password: String(senha) });
    if (error) throw new Error(traduzir(error));
    // Os dados deste computador ficam presos à primeira conta conectada, para não misturar contas.
    const conta = this._lerEstado('conta');
    if (conta && conta !== data.user.id) {
      await this.sb.auth.signOut();
      throw new Error(`Este computador já sincroniza com outra conta (${this._lerEstado('email') ?? 'desconhecida'}). Entre com ela.`);
    }
    this._gravarEstado('conta', data.user.id);
    this._gravarEstado('email', data.user.email);
    this.estado.email = data.user.email;
    this.estado.erro = null;
    await this.sincronizar();
    return this.status();
  }

  async sair() {
    await this.sb.auth.signOut().catch(() => {});
    this.estado = { sincronizando: false, ultimo: null, erro: null, email: null };
    this._avisarStatus();
    return this.status();
  }

  async status() {
    const user = await this.usuario().catch(() => null);
    return {
      conectado: Boolean(user),
      email: user?.email ?? this._lerEstado('email'),
      pendentes: this.db.prepare('SELECT COUNT(*) AS n FROM sync_fila').get().n,
      sincronizando: this.estado.sincronizando,
      ultimo: this.estado.ultimo ?? this._lerEstado('ultimo'),
      erro: this.estado.erro,
    };
  }

  async _avisarStatus() {
    try { this.aoMudarStatus(await this.status()); } catch { /* janela fechada */ }
  }

  // Depois de restaurar um backup o banco local é outro arquivo.
  trocarBanco(banco) {
    this.banco = banco;
    this.db = banco.db;
    this._colunas.clear();
  }

  // Faz a nuvem ficar igual ao banco local (usado ao restaurar um backup): todas as linhas daqui
  // sobem com data nova (vencem a versão da nuvem) e o que só existe na nuvem é marcado como excluído.
  async reconciliarComLocal() {
    const user = await this.usuario().catch(() => null);
    if (!user) return false;
    const naNuvem = [];
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await this.sb.from('agenda_registros').select('tabela, uid')
        .eq('excluido', false).order('tabela').order('uid').range(de, de + PAGINA - 1);
      if (error) throw error;
      naNuvem.push(...data);
      if (data.length < PAGINA) break;
    }
    this.db.exec('BEGIN');
    try {
      const enfileirar = this.db.prepare('INSERT OR REPLACE INTO sync_fila (tabela, uid) VALUES (?, ?)');
      for (const { tabela, uid } of naNuvem) {
        if (!TABELAS_SYNC.includes(tabela)) continue;
        if (!this.db.prepare(`SELECT 1 FROM ${tabela} WHERE uid = ?`).get(uid)) enfileirar.run(tabela, uid);
      }
      // O gatilho de alteração atualiza modificado_em e põe cada linha na fila.
      for (const tabela of TABELAS_SYNC) this.db.exec(`UPDATE ${tabela} SET modificado_em = modificado_em`);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    await this.sincronizar();
    return true;
  }

  // Token secreto do link do calendário (webcal) desta conta; novo = troca o link (o antigo para de funcionar).
  async tokenCalendario({ novo = false } = {}) {
    const user = await this.usuario().catch(() => null);
    if (!user) throw new Error('Conecte a conta (botão "Conectar ao celular") para gerar o link do calendário.');
    if (novo) {
      const { error } = await this.sb.from('agenda_calendario').delete().eq('user_id', user.id);
      if (error) throw new Error(traduzir(error));
    }
    let { data, error } = await this.sb.from('agenda_calendario').select('token').maybeSingle();
    if (error) throw new Error(traduzir(error));
    if (!data) {
      ({ data, error } = await this.sb.from('agenda_calendario').insert({}).select('token').single());
      if (error) throw new Error(traduzir(error));
    }
    return data.token;
  }

  // ---------- Ciclo ----------

  agendar(ms = 2500) {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.sincronizar().catch(() => {}), ms);
  }

  // Uma sincronização por vez; quem chamar durante uma em andamento espera ela terminar.
  sincronizar() {
    if (this._rodando) return this._rodando;
    this._rodando = this._sincronizar().finally(() => { this._rodando = null; });
    return this._rodando;
  }

  async _sincronizar() {
    const user = await this.usuario().catch(() => null);
    if (!user) return false;
    this.estado.sincronizando = true;
    this._avisarStatus();
    let mudou = false;
    try {
      // Primeira vez nesta conta: recebe antes de enviar, para adotar os registros que já existem na nuvem
      // (ex.: as faculdades iniciais criadas nos dois aparelhos) em vez de duplicá-los.
      if (this._lerEstado('cursor')) await this._enviar(user.id);
      mudou = await this._receber(user.id);
      await this._enviar(user.id); // o que foi alterado enquanto recebia
      this.estado.ultimo = new Date().toISOString();
      this._gravarEstado('ultimo', this.estado.ultimo);
      this.estado.erro = null;
    } catch (e) {
      this.estado.erro = traduzir(e);
      console.error('Sincronização:', this.estado.erro);
    } finally {
      this.estado.sincronizando = false;
      this._avisarStatus();
    }
    if (mudou) this.aoMudarDados();
    return mudou;
  }

  // ---------- Envio ----------

  _colunasDe(tabela) {
    if (!this._colunas.has(tabela)) {
      this._colunas.set(tabela, this.db.prepare(`PRAGMA table_info(${tabela})`).all().filter((c) => !COLUNAS_INTERNAS.has(c.name)));
    }
    return this._colunas.get(tabela);
  }

  _uidDe(tabela, id) {
    return this.db.prepare(`SELECT uid FROM ${tabela} WHERE id = ?`).get(id)?.uid ?? null;
  }
  _idDe(tabela, uid) {
    return this.db.prepare(`SELECT id FROM ${tabela} WHERE uid = ?`).get(uid)?.id ?? null;
  }

  _registroLocal({ tabela, uid }) {
    const linha = this.db.prepare(`SELECT * FROM ${tabela} WHERE uid = ?`).get(uid);
    if (!linha) return { tabela, uid, dados: {}, modificado_em: new Date().toISOString(), excluido: true };
    const dados = {};
    for (const { name } of this._colunasDe(tabela)) {
      const pai = FKS_SYNC[tabela]?.[name];
      dados[name] = pai && linha[name] != null ? this._uidDe(pai, linha[name]) : linha[name];
    }
    return { tabela, uid, dados, modificado_em: linha.modificado_em ?? new Date().toISOString(), excluido: false, _id: linha.id };
  }

  async _enviar(userId) {
    // Tabelas que o servidor ainda não aceita (SQL novo ainda não rodado no Supabase): ficam esperando na fila
    // sem travar o resto da sincronização.
    let pular = [];
    for (;;) {
      const filtro = pular.length ? `WHERE tabela NOT IN (${pular.map(() => '?').join(',')})` : '';
      const fila = this.db.prepare(`SELECT seq, tabela, uid FROM sync_fila ${filtro} ORDER BY seq LIMIT 200`).all(...pular);
      if (!fila.length) return;
      const registros = fila.filter((f) => TABELAS_SYNC.includes(f.tabela) && f.uid).map((f) => this._registroLocal(f));
      for (const r of registros) {
        if (r.tabela === 'nota' && !r.excluido) await this._enviarImagens(userId, r);
      }
      if (registros.length) {
        const { error } = await this.sb.from('agenda_registros').upsert(
          registros.map(({ tabela, uid, dados, modificado_em, excluido }) => ({ tabela, uid, dados, modificado_em, excluido })),
          { onConflict: 'user_id,tabela,uid' },
        );
        if (error?.code === '23514' && !pular.length && registros.some((r) => TABELAS_NOVAS_SERVIDOR.includes(r.tabela))) {
          pular = TABELAS_NOVAS_SERVIDOR;
          continue;
        }
        if (error) throw error;
      }
      // Só sai da fila o que foi enviado; se mudou durante o envio, ganhou outro seq e vai na próxima.
      this.db.prepare(`DELETE FROM sync_fila WHERE seq IN (${fila.map((f) => Number(f.seq)).join(',')})`).run();
    }
  }

  async _enviarImagens(userId, nota) {
    const arquivos = [...String(nota.dados.conteudo ?? '').matchAll(RE_IMAGEM)].map((m) => m[1]);
    for (const arquivo of arquivos) {
      if (this.db.prepare('SELECT 1 FROM sync_imagens WHERE nota_uid = ? AND arquivo = ?').get(nota.uid, arquivo)) continue;
      const caminho = path.join(this.pastaImagens, String(nota._id), arquivo);
      if (!fs.existsSync(caminho)) continue;
      const { error } = await this.sb.storage.from(BUCKET).upload(`${userId}/${nota.uid}/${arquivo}`, await fs.promises.readFile(caminho), {
        contentType: TIPOS_IMAGEM[arquivo.split('.').pop()], upsert: true,
      });
      if (error) throw error;
      this.db.prepare('INSERT OR IGNORE INTO sync_imagens (nota_uid, arquivo) VALUES (?, ?)').run(nota.uid, arquivo);
    }
  }

  // ---------- Recebimento ----------

  async _receber(userId) {
    const cursor = this._lerEstado('cursor');
    const desde = cursor ? new Date(instante(cursor) - SOBREPOSICAO_MS).toISOString() : '1970-01-01T00:00:00Z';
    const registros = [];
    for (let de = 0; ; de += PAGINA) {
      const { data, error } = await this.sb.from('agenda_registros')
        .select('tabela, uid, dados, modificado_em, excluido, atualizado_em')
        .gt('atualizado_em', desde)
        .order('atualizado_em').order('uid')
        .range(de, de + PAGINA - 1);
      if (error) throw error;
      registros.push(...data);
      if (data.length < PAGINA) break;
    }
    if (!registros.length) return false;

    const { mudou, notas } = this._aplicar(registros);
    await this._baixarImagens(userId, notas);
    const maior = registros.reduce((m, r) => (instante(r.atualizado_em) > instante(m) ? r.atualizado_em : m), cursor ?? registros[0].atualizado_em);
    this._gravarEstado('cursor', maior);
    return mudou;
  }

  _aplicar(registros) {
    const ordem = (t) => TABELAS_SYNC.indexOf(t);
    const lista = registros.filter((r) => ordem(r.tabela) >= 0)
      .sort((a, b) => (a.excluido - b.excluido) || ordem(a.tabela) - ordem(b.tabela));
    // Exclusões: filhos antes dos pais (as cascatas locais cuidam do resto).
    const exclusoes = lista.filter((r) => r.excluido).sort((a, b) => ordem(b.tabela) - ordem(a.tabela));
    const gravacoes = lista.filter((r) => !r.excluido);
    const pendentes = new Set(this.db.prepare('SELECT tabela, uid FROM sync_fila').all().map((f) => `${f.tabela}:${f.uid}`));
    let mudou = false;
    const notas = [];

    this.db.exec('BEGIN');
    this.db.exec('UPDATE sync_controle SET aplicando = 1');
    try {
      for (const r of exclusoes) {
        if (pendentes.has(`${r.tabela}:${r.uid}`)) continue;
        const res = this.db.prepare(`DELETE FROM ${r.tabela} WHERE uid = ?`).run(r.uid);
        if (res.changes) mudou = true;
      }
      let restantes = gravacoes;
      // Um registro pode chegar antes do pai (ex.: nota criada no celular junto com a coleção): tenta de novo.
      for (let rodada = 0; restantes.length && rodada < 4; rodada++) {
        const adiados = [];
        for (const r of restantes) {
          const resultado = this._gravarRegistro(r, pendentes);
          if (resultado === 'adiar') adiados.push(r);
          else if (resultado === 'gravado') {
            mudou = true;
            if (r.tabela === 'nota') notas.push(r);
          }
        }
        if (adiados.length === restantes.length) break;
        restantes = adiados;
      }
      this.db.exec('UPDATE sync_controle SET aplicando = 0');
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      this.db.exec('UPDATE sync_controle SET aplicando = 0');
      throw e;
    }
    return { mudou, notas };
  }

  _gravarRegistro(r, pendentes) {
    const local = this.db.prepare(`SELECT id, modificado_em FROM ${r.tabela} WHERE uid = ?`).get(r.uid);
    if (local && instante(local.modificado_em) >= instante(r.modificado_em)) return 'igual'; // já temos esta versão ou uma mais nova
    if (pendentes.has(`${r.tabela}:${r.uid}`) && !local) return 'igual'; // apagado aqui, a exclusão vai subir

    const valores = {};
    for (const { name, notnull } of this._colunasDe(r.tabela)) {
      if (!(name in r.dados)) continue;
      const pai = FKS_SYNC[r.tabela]?.[name];
      let v = r.dados[name];
      if (pai && v != null) {
        v = this._idDe(pai, v);
        if (v == null && notnull) return 'adiar';
      }
      valores[name] = v ?? null;
    }
    const cols = Object.keys(valores);
    try {
      if (local) {
        this.db.prepare(`UPDATE ${r.tabela} SET ${cols.map((c) => `${c} = ?`).join(', ')}, modificado_em = ? WHERE id = ?`)
          .run(...cols.map((c) => valores[c]), r.modificado_em, local.id);
      } else {
        this.db.prepare(`INSERT INTO ${r.tabela} (${[...cols, 'uid', 'modificado_em'].join(', ')}) VALUES (${[...cols, 'uid', 'modificado_em'].map(() => '?').join(', ')})`)
          .run(...cols.map((c) => valores[c]), r.uid, r.modificado_em);
      }
      return 'gravado';
    } catch (e) {
      if (!local && /UNIQUE/.test(e.message) && CHAVES_NATURAIS[r.tabela]) return this._adotar(r, valores);
      console.error(`Sincronização: registro ${r.tabela}/${r.uid} ignorado:`, e.message);
      return 'erro';
    }
  }

  // Mesmo registro criado nos dois lados com uids diferentes (ex.: faculdades iniciais): fica o uid da nuvem.
  _adotar(r, valores) {
    const chaves = CHAVES_NATURAIS[r.tabela];
    const existente = this.db.prepare(`SELECT id, uid FROM ${r.tabela} WHERE ${chaves.map((c) => `${c} = ?`).join(' AND ')}`)
      .get(...chaves.map((c) => valores[c]));
    if (!existente) return 'erro';
    const cols = Object.keys(valores);
    this.db.prepare(`UPDATE ${r.tabela} SET ${cols.map((c) => `${c} = ?`).join(', ')}, uid = ?, modificado_em = ? WHERE id = ?`)
      .run(...cols.map((c) => valores[c]), r.uid, r.modificado_em, existente.id);
    this.db.prepare('INSERT OR REPLACE INTO sync_fila (tabela, uid) VALUES (?, ?)').run(r.tabela, existente.uid); // apaga a cópia antiga na nuvem
    return 'gravado';
  }

  async _baixarImagens(userId, notas) {
    for (const nota of notas) {
      const id = this._idDe('nota', nota.uid);
      if (!id) continue;
      for (const [, arquivo] of String(nota.dados.conteudo ?? '').matchAll(RE_IMAGEM)) {
        const pasta = path.join(this.pastaImagens, String(id));
        const caminho = path.join(pasta, arquivo);
        if (fs.existsSync(caminho)) continue;
        const { data, error } = await this.sb.storage.from(BUCKET).download(`${userId}/${nota.uid}/${arquivo}`);
        if (error || !data) { console.error('Imagem da nota não baixada:', arquivo, error?.message); continue; }
        await fs.promises.mkdir(pasta, { recursive: true });
        await fs.promises.writeFile(caminho, Buffer.from(await data.arrayBuffer()));
        this.db.prepare('INSERT OR IGNORE INTO sync_imagens (nota_uid, arquivo) VALUES (?, ?)').run(nota.uid, arquivo);
      }
    }
  }
}

module.exports = { Nuvem, traduzir };
