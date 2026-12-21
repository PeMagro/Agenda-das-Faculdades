const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS faculdade (
  id    INTEGER PRIMARY KEY,
  nome  TEXT NOT NULL UNIQUE,
  cor   TEXT NOT NULL DEFAULT '#2563eb'
);

CREATE TABLE IF NOT EXISTS semestre (
  id            INTEGER PRIMARY KEY,
  faculdade_id  INTEGER NOT NULL REFERENCES faculdade(id) ON DELETE CASCADE,
  numero        INTEGER NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pendente'
                CHECK (status IN ('pendente', 'cursando', 'concluido')),
  UNIQUE (faculdade_id, numero)
);

CREATE TABLE IF NOT EXISTS materia (
  id           INTEGER PRIMARY KEY,
  semestre_id  INTEGER NOT NULL REFERENCES semestre(id) ON DELETE CASCADE,
  nome         TEXT NOT NULL,
  professor    TEXT,
  status       TEXT NOT NULL DEFAULT 'cursando'
               CHECK (status IN ('pendente', 'cursando', 'concluido'))
);

CREATE TABLE IF NOT EXISTS atividade (
  id          INTEGER PRIMARY KEY,
  materia_id  INTEGER NOT NULL REFERENCES materia(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL CHECK (tipo IN ('tarefa', 'trabalho', 'prova')),
  titulo      TEXT NOT NULL,
  descricao   TEXT,
  data        TEXT NOT NULL,
  hora        TEXT,
  status      TEXT NOT NULL DEFAULT 'pendente'
              CHECK (status IN ('pendente', 'concluida')),
  criada_em   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_atividade_data ON atividade(data);
CREATE INDEX IF NOT EXISTS idx_atividade_materia ON atividade(materia_id);
CREATE INDEX IF NOT EXISTS idx_materia_semestre ON materia(semestre_id);

CREATE TABLE IF NOT EXISTS lembrete (
  id            INTEGER PRIMARY KEY,
  faculdade_id  INTEGER NOT NULL REFERENCES faculdade(id) ON DELETE CASCADE,
  materia_id    INTEGER REFERENCES materia(id) ON DELETE SET NULL,
  titulo        TEXT NOT NULL,
  descricao     TEXT,
  data          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pendente'
                CHECK (status IN ('pendente', 'concluida')),
  criado_em     TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_lembrete_data ON lembrete(data);
CREATE INDEX IF NOT EXISTS idx_lembrete_faculdade ON lembrete(faculdade_id);
CREATE INDEX IF NOT EXISTS idx_lembrete_materia ON lembrete(materia_id);

CREATE TABLE IF NOT EXISTS agente (
  id             INTEGER PRIMARY KEY,
  tema           TEXT NOT NULL,
  descricao      TEXT NOT NULL,
  modelo         TEXT NOT NULL DEFAULT 'opus',
  sessao_id      TEXT,
  criado_em      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  atualizado_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS mensagem (
  id         INTEGER PRIMARY KEY,
  agente_id  INTEGER NOT NULL REFERENCES agente(id) ON DELETE CASCADE,
  papel      TEXT NOT NULL CHECK (papel IN ('user', 'assistant')),
  conteudo   TEXT NOT NULL,
  criada_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_mensagem_agente ON mensagem(agente_id);

CREATE TABLE IF NOT EXISTS projeto (
  id         INTEGER PRIMARY KEY,
  nome       TEXT NOT NULL,
  cor        TEXT NOT NULL DEFAULT '#ea580c',
  status     TEXT CHECK (status IN ('atual', 'passado')),
  criado_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS rice (
  id          INTEGER PRIMARY KEY,
  projeto_id  INTEGER NOT NULL REFERENCES projeto(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,
  tipo        TEXT CHECK (tipo IN ('rpt', 'int', 'cnv', 'ext')),
  status      TEXT CHECK (status IN ('on_hold', 'in_progress', 'blocked', 'review', 'completed')),
  descricao   TEXT,
  due_date    TEXT,
  criado_em   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_rice_projeto ON rice(projeto_id);
CREATE INDEX IF NOT EXISTS idx_rice_due ON rice(due_date);

CREATE TABLE IF NOT EXISTS tarefa_rice (
  id          INTEGER PRIMARY KEY,
  rice_id     INTEGER NOT NULL REFERENCES rice(id) ON DELETE CASCADE,
  titulo      TEXT NOT NULL,
  descricao   TEXT,
  data        TEXT NOT NULL,
  hora        TEXT,
  status      TEXT NOT NULL DEFAULT 'pendente'
              CHECK (status IN ('pendente', 'concluida')),
  criada_em   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_tarefa_rice_data ON tarefa_rice(data);
CREATE INDEX IF NOT EXISTS idx_tarefa_rice_rice ON tarefa_rice(rice_id);

CREATE TABLE IF NOT EXISTS colecao (
  id         INTEGER PRIMARY KEY,
  nome       TEXT NOT NULL,
  emoji      TEXT,
  criada_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS nota (
  id            INTEGER PRIMARY KEY,
  colecao_id    INTEGER NOT NULL REFERENCES colecao(id) ON DELETE CASCADE,
  titulo        TEXT NOT NULL,
  conteudo      TEXT NOT NULL DEFAULT '',
  materia_id    INTEGER REFERENCES materia(id) ON DELETE SET NULL,
  rice_id       INTEGER REFERENCES rice(id) ON DELETE SET NULL,
  fixada        INTEGER NOT NULL DEFAULT 0,
  criada_em     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  atualizada_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  CHECK (materia_id IS NULL OR rice_id IS NULL)
);

CREATE INDEX IF NOT EXISTS idx_nota_colecao ON nota(colecao_id);
CREATE INDEX IF NOT EXISTS idx_nota_materia ON nota(materia_id);
CREATE INDEX IF NOT EXISTS idx_nota_rice ON nota(rice_id);

-- Tarefa avulsa: sem matéria nem RICE, opcionalmente ligada a uma nota.
CREATE TABLE IF NOT EXISTS tarefa_avulsa (
  id         INTEGER PRIMARY KEY,
  titulo     TEXT NOT NULL,
  descricao  TEXT,
  data       TEXT NOT NULL,
  hora       TEXT,
  status     TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'concluida')),
  nota_id    INTEGER REFERENCES nota(id) ON DELETE SET NULL,
  criada_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_tarefa_avulsa_data ON tarefa_avulsa(data);
CREATE INDEX IF NOT EXISTS idx_tarefa_avulsa_nota ON tarefa_avulsa(nota_id);
`;

const TIPOS = new Set(['tarefa', 'trabalho', 'prova']);
const STATUS_CURSO = new Set(['pendente', 'cursando', 'concluido']);
const STATUS_ATIVIDADE = new Set(['pendente', 'concluida']);
const MODELOS = new Set(['opus', 'sonnet', 'haiku']);
const PAPEIS = new Set(['user', 'assistant']);
const STATUS_PROJETO = new Set(['atual', 'passado']);
const STATUS_RICE = new Set(['on_hold', 'in_progress', 'blocked', 'review', 'completed']);
const TIPOS_RICE = new Set(['rpt', 'int', 'cnv', 'ext']);
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^\d{2}:\d{2}$/;
const RE_COR = /^#[0-9a-fA-F]{6}$/;

// Tabelas que vão para a nuvem, na ordem em que podem ser criadas (pais antes dos filhos).
// Chats com o Claude (agente, mensagem) ficam só no computador.
const TABELAS_SYNC = ['faculdade', 'semestre', 'materia', 'projeto', 'rice', 'colecao', 'nota', 'atividade', 'lembrete', 'tarefa_rice', 'tarefa_avulsa'];
// Colunas que apontam para outra tabela: na nuvem guardam o uid do pai em vez do id local.
const FKS_SYNC = {
  semestre: { faculdade_id: 'faculdade' },
  materia: { semestre_id: 'semestre' },
  rice: { projeto_id: 'projeto' },
  nota: { colecao_id: 'colecao', materia_id: 'materia', rice_id: 'rice' },
  atividade: { materia_id: 'materia', nota_id: 'nota' },
  lembrete: { faculdade_id: 'faculdade', materia_id: 'materia' },
  tarefa_rice: { rice_id: 'rice', nota_id: 'nota' },
  tarefa_avulsa: { nota_id: 'nota' },
};

function texto(valor, campo, { obrigatorio = true, max = 200 } = {}) {
  const limpo = typeof valor === 'string' ? valor.trim() : '';
  if (!limpo && obrigatorio) throw new Error(`${campo} é obrigatório.`);
  if (limpo.length > max) throw new Error(`${campo} deve ter no máximo ${max} caracteres.`);
  return limpo || null;
}

function inteiro(valor, campo) {
  const n = Number(valor);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`${campo} inválido.`);
  return n;
}

function emConjunto(valor, conjunto, campo) {
  if (!conjunto.has(valor)) throw new Error(`${campo} inválido.`);
  return valor;
}

// Campo opcional: vazio vira NULL; preenchido precisa estar no conjunto.
function opcionalEm(valor, conjunto, campo) {
  return valor == null || valor === '' ? null : emConjunto(valor, conjunto, campo);
}

function dataOpcional(valor, campo) {
  const limpo = typeof valor === 'string' ? valor.trim() : '';
  if (!limpo) return null;
  if (!RE_DATA.test(limpo)) throw new Error(`${campo} inválida.`);
  return limpo;
}

class Banco {
  constructor(caminho) {
    this.db = new DatabaseSync(caminho);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA foreign_keys = ON');
    this._migrarProjetosV2(); // antes do SCHEMA: os índices novos usam colunas que a v1.1 não tinha
    this.db.exec(SCHEMA);
    this._migrar();
    this._semear();
    this._migrarSync();
  }

  fechar() {
    try { this.db.exec('PRAGMA optimize'); } catch { /* só otimização */ }
    this.db.close();
  }

  // ---------- Sincronização com a nuvem (ver src/nuvem.js) ----------
  // Cada tabela sincronizada ganha uid (igual em todos os aparelhos) e modificado_em.
  // Gatilhos põem cada alteração local na fila sync_fila; enquanto a nuvem aplica mudanças
  // (sync_controle.aplicando = 1) os gatilhos ficam quietos para não reenviar o que acabou de chegar.
  _migrarSync() {
    const uuid = "lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-'||substr('89ab',abs(random())%4+1,1)||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6)))";
    const agora = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sync_controle (id INTEGER PRIMARY KEY CHECK (id = 1), aplicando INTEGER NOT NULL DEFAULT 0);
      INSERT OR IGNORE INTO sync_controle (id, aplicando) VALUES (1, 0);
      UPDATE sync_controle SET aplicando = 0;
      CREATE TABLE IF NOT EXISTS sync_fila (seq INTEGER PRIMARY KEY AUTOINCREMENT, tabela TEXT NOT NULL, uid TEXT NOT NULL, UNIQUE (tabela, uid));
      CREATE TABLE IF NOT EXISTS sync_estado (chave TEXT PRIMARY KEY, valor TEXT);
      CREATE TABLE IF NOT EXISTS sync_imagens (nota_uid TEXT NOT NULL, arquivo TEXT NOT NULL, PRIMARY KEY (nota_uid, arquivo));
    `);
    for (const tabela of TABELAS_SYNC) {
      const cols = this.db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name);
      if (!cols.includes('uid')) this.db.exec(`ALTER TABLE ${tabela} ADD COLUMN uid TEXT`);
      if (!cols.includes('modificado_em')) this.db.exec(`ALTER TABLE ${tabela} ADD COLUMN modificado_em TEXT`);
      this.db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${tabela}_uid ON ${tabela}(uid)`);
      // Linhas que ainda não têm uid (dados de antes da sincronização) ganham um e entram na fila.
      const semUid = this.db.prepare(`SELECT id FROM ${tabela} WHERE uid IS NULL`).all();
      if (semUid.length) {
        this.db.exec('UPDATE sync_controle SET aplicando = 1');
        this.db.exec(`UPDATE ${tabela} SET uid = ${uuid}, modificado_em = ${agora} WHERE uid IS NULL`);
        this.db.exec(`INSERT OR REPLACE INTO sync_fila (tabela, uid) SELECT '${tabela}', uid FROM ${tabela} WHERE id IN (${semUid.map((r) => r.id).join(',')})`);
        this.db.exec('UPDATE sync_controle SET aplicando = 0');
      }
      const quieto = 'WHEN (SELECT aplicando FROM sync_controle) = 0';
      this.db.exec(`
        CREATE TRIGGER IF NOT EXISTS sync_${tabela}_inserir AFTER INSERT ON ${tabela} ${quieto} BEGIN
          UPDATE ${tabela} SET uid = COALESCE(NEW.uid, ${uuid}), modificado_em = ${agora} WHERE id = NEW.id;
          INSERT OR REPLACE INTO sync_fila (tabela, uid) VALUES ('${tabela}', (SELECT uid FROM ${tabela} WHERE id = NEW.id));
        END;
        CREATE TRIGGER IF NOT EXISTS sync_${tabela}_alterar AFTER UPDATE ON ${tabela} ${quieto} BEGIN
          UPDATE ${tabela} SET modificado_em = ${agora} WHERE id = NEW.id;
          INSERT OR REPLACE INTO sync_fila (tabela, uid) VALUES ('${tabela}', NEW.uid);
        END;
        CREATE TRIGGER IF NOT EXISTS sync_${tabela}_excluir AFTER DELETE ON ${tabela} ${quieto} BEGIN
          INSERT OR REPLACE INTO sync_fila (tabela, uid) VALUES ('${tabela}', OLD.uid);
        END;
      `);
    }
  }

  _transacao(fn) {
    this.db.exec('BEGIN');
    try {
      const resultado = fn();
      this.db.exec('COMMIT');
      return resultado;
    } catch (erro) {
      this.db.exec('ROLLBACK');
      throw erro;
    }
  }

  _migrar() {
    const colunas = this.db.prepare('PRAGMA table_info(mensagem)').all().map((c) => c.name);
    if (!colunas.includes('anexos')) this.db.exec('ALTER TABLE mensagem ADD COLUMN anexos TEXT');

    // Tarefas criadas a partir de uma nota guardam a nota de origem (painel "Tarefas desta nota").
    for (const tabela of ['atividade', 'tarefa_rice']) {
      const cols = this.db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name);
      if (!cols.includes('nota_id')) {
        this.db.exec(`ALTER TABLE ${tabela} ADD COLUMN nota_id INTEGER REFERENCES nota(id) ON DELETE SET NULL`);
      }
      this.db.exec(`CREATE INDEX IF NOT EXISTS idx_${tabela}_nota ON ${tabela}(nota_id)`);
    }
  }

  // v1.1 tinha projeto (trabalhando/futuro/finalizado) e rice (em_progresso/concluido/block, comentario).
  // A v1.2 troca os status, adiciona tipo e due date. CHECK não muda com ALTER, então reconstrói as tabelas.
  _migrarProjetosV2() {
    const { sql } = this.db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'projeto'").get() ?? {};
    if (!sql || !sql.includes("'trabalhando'")) return;
    this.db.exec('PRAGMA foreign_keys = OFF');
    try {
      this._transacao(() => {
        this.db.exec(`
          CREATE TABLE projeto_v2 (
            id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cor TEXT NOT NULL DEFAULT '#ea580c',
            status TEXT CHECK (status IN ('atual', 'passado')),
            criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
          INSERT INTO projeto_v2 (id, nome, cor, status, criado_em)
            SELECT id, nome, cor, CASE status WHEN 'finalizado' THEN 'passado' ELSE 'atual' END, criado_em FROM projeto;

          CREATE TABLE rice_v2 (
            id INTEGER PRIMARY KEY,
            projeto_id INTEGER NOT NULL REFERENCES projeto_v2(id) ON DELETE CASCADE,
            nome TEXT NOT NULL,
            tipo TEXT CHECK (tipo IN ('rpt', 'int', 'cnv', 'ext')),
            status TEXT CHECK (status IN ('on_hold', 'in_progress', 'blocked', 'review', 'completed')),
            descricao TEXT, due_date TEXT,
            criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
          INSERT INTO rice_v2 (id, projeto_id, nome, tipo, status, descricao, due_date, criado_em)
            SELECT id, projeto_id, nome,
                   CASE WHEN upper(substr(trim(nome), 1, 3)) IN ('RPT', 'INT', 'CNV', 'EXT')
                         AND substr(trim(nome), 4, 1) IN ('-', ' ', '_', '')
                        THEN lower(substr(trim(nome), 1, 3)) END,
                   CASE status WHEN 'concluido' THEN 'completed' WHEN 'block' THEN 'blocked' ELSE 'in_progress' END,
                   comentario, NULL, criado_em
            FROM rice;

          CREATE TABLE tarefa_rice_v2 (
            id INTEGER PRIMARY KEY,
            rice_id INTEGER NOT NULL REFERENCES rice_v2(id) ON DELETE CASCADE,
            titulo TEXT NOT NULL, descricao TEXT, data TEXT NOT NULL, hora TEXT,
            status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'concluida')),
            criada_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')));
          INSERT INTO tarefa_rice_v2 SELECT id, rice_id, titulo, descricao, data, hora, status, criada_em FROM tarefa_rice;

          DROP TABLE tarefa_rice;
          DROP TABLE rice;
          DROP TABLE projeto;
          ALTER TABLE projeto_v2 RENAME TO projeto;
          ALTER TABLE rice_v2 RENAME TO rice;
          ALTER TABLE tarefa_rice_v2 RENAME TO tarefa_rice;
        `);
        const ruins = this.db.prepare('PRAGMA foreign_key_check').all();
        if (ruins.length) throw new Error('Migração de projetos falhou na checagem de chaves.');
      });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON');
    }
  }

  _semear() {
    const { n } = this.db.prepare('SELECT COUNT(*) AS n FROM faculdade').get();
    if (n > 0) return;
    this.criarFaculdade({ nome: 'Unicid', cor: '#2563eb', qtdSemestres: 4 });
    this.criarFaculdade({ nome: 'Univesp', cor: '#059669', qtdSemestres: 8 });
  }

  // ---------- Faculdades ----------

  listarEstrutura() {
    const faculdades = this.db.prepare('SELECT * FROM faculdade ORDER BY nome').all();
    const semestres = this.db.prepare('SELECT * FROM semestre ORDER BY numero').all();
    const materias = this.db.prepare(`
      SELECT m.*, COUNT(a.id) AS qtd_atividades,
             SUM(CASE WHEN a.status = 'pendente' THEN 1 ELSE 0 END) AS qtd_pendentes
      FROM materia m
      LEFT JOIN atividade a ON a.materia_id = m.id
      GROUP BY m.id
      ORDER BY m.nome COLLATE NOCASE
    `).all();

    const materiasPorSemestre = new Map();
    for (const m of materias) {
      if (!materiasPorSemestre.has(m.semestre_id)) materiasPorSemestre.set(m.semestre_id, []);
      materiasPorSemestre.get(m.semestre_id).push(m);
    }
    const semestresPorFaculdade = new Map();
    for (const s of semestres) {
      s.materias = materiasPorSemestre.get(s.id) ?? [];
      if (!semestresPorFaculdade.has(s.faculdade_id)) semestresPorFaculdade.set(s.faculdade_id, []);
      semestresPorFaculdade.get(s.faculdade_id).push(s);
    }
    for (const f of faculdades) f.semestres = semestresPorFaculdade.get(f.id) ?? [];
    return faculdades;
  }

  listarFaculdades() {
    return this.db.prepare('SELECT * FROM faculdade ORDER BY nome').all();
  }

  criarFaculdade({ nome, cor, qtdSemestres }) {
    const nomeLimpo = texto(nome, 'Nome da faculdade', { max: 80 });
    const corLimpa = RE_COR.test(cor ?? '') ? cor : '#2563eb';
    const qtd = Math.min(Math.max(Number(qtdSemestres) || 0, 0), 20);
    return this._transacao(() => {
      const { lastInsertRowid } = this.db
        .prepare('INSERT INTO faculdade (nome, cor) VALUES (?, ?)')
        .run(nomeLimpo, corLimpa);
      const inserir = this.db.prepare('INSERT INTO semestre (faculdade_id, numero) VALUES (?, ?)');
      for (let i = 1; i <= qtd; i++) inserir.run(lastInsertRowid, i);
      return Number(lastInsertRowid);
    });
  }

  atualizarFaculdade({ id, nome, cor }) {
    const nomeLimpo = texto(nome, 'Nome da faculdade', { max: 80 });
    const corLimpa = RE_COR.test(cor ?? '') ? cor : '#2563eb';
    this.db.prepare('UPDATE faculdade SET nome = ?, cor = ? WHERE id = ?')
      .run(nomeLimpo, corLimpa, inteiro(id, 'Faculdade'));
  }

  excluirFaculdade(id) {
    this.db.prepare('DELETE FROM faculdade WHERE id = ?').run(inteiro(id, 'Faculdade'));
  }

  // ---------- Semestres ----------

  criarSemestre({ faculdadeId }) {
    const fid = inteiro(faculdadeId, 'Faculdade');
    const { proximo } = this.db
      .prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS proximo FROM semestre WHERE faculdade_id = ?')
      .get(fid);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO semestre (faculdade_id, numero) VALUES (?, ?)')
      .run(fid, proximo);
    return Number(lastInsertRowid);
  }

  definirStatusSemestre({ id, status }) {
    this.db.prepare('UPDATE semestre SET status = ? WHERE id = ?')
      .run(emConjunto(status, STATUS_CURSO, 'Status'), inteiro(id, 'Semestre'));
  }

  excluirSemestre(id) {
    this.db.prepare('DELETE FROM semestre WHERE id = ?').run(inteiro(id, 'Semestre'));
  }

  // ---------- Matérias ----------

  listarMateriasParaSelecao() {
    return this.db.prepare(`
      SELECT m.id, m.nome, m.professor, m.status,
             s.id AS semestre_id, s.numero AS semestre_numero, s.status AS semestre_status,
             f.id AS faculdade_id, f.nome AS faculdade_nome, f.cor AS faculdade_cor
      FROM materia m
      JOIN semestre s ON s.id = m.semestre_id
      JOIN faculdade f ON f.id = s.faculdade_id
      ORDER BY f.nome, s.numero, m.nome COLLATE NOCASE
    `).all();
  }

  criarMateria({ semestreId, nome, professor }) {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO materia (semestre_id, nome, professor) VALUES (?, ?, ?)')
      .run(
        inteiro(semestreId, 'Semestre'),
        texto(nome, 'Nome da matéria', { max: 120 }),
        texto(professor, 'Professor', { obrigatorio: false, max: 120 }),
      );
    return Number(lastInsertRowid);
  }

  atualizarMateria({ id, nome, professor, status }) {
    this.db.prepare('UPDATE materia SET nome = ?, professor = ?, status = ? WHERE id = ?').run(
      texto(nome, 'Nome da matéria', { max: 120 }),
      texto(professor, 'Professor', { obrigatorio: false, max: 120 }),
      emConjunto(status, STATUS_CURSO, 'Status'),
      inteiro(id, 'Matéria'),
    );
  }

  definirStatusMateria({ id, status }) {
    this.db.prepare('UPDATE materia SET status = ? WHERE id = ?')
      .run(emConjunto(status, STATUS_CURSO, 'Status'), inteiro(id, 'Matéria'));
  }

  excluirMateria(id) {
    this.db.prepare('DELETE FROM materia WHERE id = ?').run(inteiro(id, 'Matéria'));
  }

  // ---------- Atividades ----------

  _selectAtividade() {
    return `
      SELECT a.*,
             m.nome AS materia_nome, m.professor AS materia_professor,
             s.numero AS semestre_numero,
             f.id AS faculdade_id, f.nome AS faculdade_nome, f.cor AS faculdade_cor
      FROM atividade a
      JOIN materia m ON m.id = a.materia_id
      JOIN semestre s ON s.id = m.semestre_id
      JOIN faculdade f ON f.id = s.faculdade_id
    `;
  }

  listarAtividades({ inicio, fim }) {
    if (!RE_DATA.test(inicio) || !RE_DATA.test(fim)) throw new Error('Período inválido.');
    return this.db
      .prepare(`${this._selectAtividade()} WHERE a.data BETWEEN ? AND ? ORDER BY a.data, a.hora IS NULL, a.hora, a.titulo`)
      .all(inicio, fim);
  }

  listarPendentes() {
    return this.db
      .prepare(`${this._selectAtividade()} WHERE a.status = 'pendente' ORDER BY a.data, a.hora IS NULL, a.hora, a.titulo`)
      .all();
  }

  listarConcluidasRecentes({ limite = 30 } = {}) {
    return this.db
      .prepare(`${this._selectAtividade()} WHERE a.status = 'concluida' ORDER BY a.data DESC, a.titulo LIMIT ?`)
      .all(Math.min(Math.max(Number(limite) || 30, 1), 200));
  }

  obterAtividade(id) {
    const linha = this.db.prepare(`${this._selectAtividade()} WHERE a.id = ?`).get(inteiro(id, 'Atividade'));
    if (!linha) throw new Error('Atividade não encontrada.');
    return linha;
  }

  _validarAtividade({ materiaId, tipo, titulo, descricao, data, hora }) {
    if (!RE_DATA.test(data ?? '')) throw new Error('Data inválida.');
    const horaLimpa = hora ? hora.trim() : '';
    if (horaLimpa && !RE_HORA.test(horaLimpa)) throw new Error('Hora inválida.');
    return {
      materiaId: inteiro(materiaId, 'Matéria'),
      tipo: emConjunto(tipo, TIPOS, 'Tipo'),
      titulo: texto(titulo, 'Título', { max: 200 }),
      descricao: texto(descricao, 'Descrição', { obrigatorio: false, max: 5000 }),
      data,
      hora: horaLimpa || null,
    };
  }

  criarAtividade(dados) {
    const v = this._validarAtividade(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO atividade (materia_id, tipo, titulo, descricao, data, hora, nota_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(v.materiaId, v.tipo, v.titulo, v.descricao, v.data, v.hora, dados.notaId ? inteiro(dados.notaId, 'Nota') : null);
    return Number(lastInsertRowid);
  }

  atualizarAtividade(dados) {
    const v = this._validarAtividade(dados);
    this.db
      .prepare('UPDATE atividade SET materia_id = ?, tipo = ?, titulo = ?, descricao = ?, data = ?, hora = ? WHERE id = ?')
      .run(v.materiaId, v.tipo, v.titulo, v.descricao, v.data, v.hora, inteiro(dados.id, 'Atividade'));
  }

  definirStatusAtividade({ id, status }) {
    this.db.prepare('UPDATE atividade SET status = ? WHERE id = ?')
      .run(emConjunto(status, STATUS_ATIVIDADE, 'Status'), inteiro(id, 'Atividade'));
  }

  excluirAtividade(id) {
    this.db.prepare('DELETE FROM atividade WHERE id = ?').run(inteiro(id, 'Atividade'));
  }

  // ---------- Tarefas avulsas (sem vínculo ou só com uma nota) ----------

  _selectTarefaAvulsa() {
    return `
      SELECT t.*, n.titulo AS nota_titulo, c.emoji AS colecao_emoji
      FROM tarefa_avulsa t
      LEFT JOIN nota n ON n.id = t.nota_id
      LEFT JOIN colecao c ON c.id = n.colecao_id
    `;
  }

  listarTarefasAvulsas({ inicio, fim }) {
    if (!RE_DATA.test(inicio) || !RE_DATA.test(fim)) throw new Error('Período inválido.');
    return this.db.prepare(`${this._selectTarefaAvulsa()} WHERE t.data BETWEEN ? AND ? ORDER BY t.data, t.hora IS NULL, t.hora, t.titulo`).all(inicio, fim);
  }

  listarTarefasAvulsasPendentes() {
    return this.db.prepare(`${this._selectTarefaAvulsa()} WHERE t.status = 'pendente' ORDER BY t.data, t.hora IS NULL, t.hora, t.titulo`).all();
  }

  listarTarefasAvulsasConcluidasRecentes({ limite = 30 } = {}) {
    return this.db
      .prepare(`${this._selectTarefaAvulsa()} WHERE t.status = 'concluida' ORDER BY t.data DESC, t.titulo LIMIT ?`)
      .all(Math.min(Math.max(Number(limite) || 30, 1), 200));
  }

  obterTarefaAvulsa(id) {
    const linha = this.db.prepare(`${this._selectTarefaAvulsa()} WHERE t.id = ?`).get(inteiro(id, 'Tarefa'));
    if (!linha) throw new Error('Tarefa não encontrada.');
    return linha;
  }

  _validarTarefaAvulsa({ titulo, descricao, data, hora, notaId }) {
    if (!RE_DATA.test(data ?? '')) throw new Error('Data inválida.');
    const horaLimpa = hora ? hora.trim() : '';
    if (horaLimpa && !RE_HORA.test(horaLimpa)) throw new Error('Hora inválida.');
    const nota = notaId ? inteiro(notaId, 'Nota') : null;
    if (nota && !this.db.prepare('SELECT 1 FROM nota WHERE id = ?').get(nota)) throw new Error('Nota não encontrada.');
    return {
      titulo: texto(titulo, 'Título', { max: 200 }),
      descricao: texto(descricao, 'Descrição', { obrigatorio: false, max: 5000 }),
      data,
      hora: horaLimpa || null,
      notaId: nota,
    };
  }

  criarTarefaAvulsa(dados) {
    const v = this._validarTarefaAvulsa(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO tarefa_avulsa (titulo, descricao, data, hora, nota_id) VALUES (?, ?, ?, ?, ?)')
      .run(v.titulo, v.descricao, v.data, v.hora, v.notaId);
    return Number(lastInsertRowid);
  }

  atualizarTarefaAvulsa(dados) {
    const v = this._validarTarefaAvulsa(dados);
    this.db.prepare('UPDATE tarefa_avulsa SET titulo = ?, descricao = ?, data = ?, hora = ?, nota_id = ? WHERE id = ?')
      .run(v.titulo, v.descricao, v.data, v.hora, v.notaId, inteiro(dados.id, 'Tarefa'));
  }

  definirStatusTarefaAvulsa({ id, status }) {
    this.db.prepare('UPDATE tarefa_avulsa SET status = ? WHERE id = ?')
      .run(emConjunto(status, STATUS_ATIVIDADE, 'Status'), inteiro(id, 'Tarefa'));
  }

  excluirTarefaAvulsa(id) {
    this.db.prepare('DELETE FROM tarefa_avulsa WHERE id = ?').run(inteiro(id, 'Tarefa'));
  }

  // Troca o vínculo de uma tarefa (ex.: avulsa → matéria). Cada vínculo mora numa tabela,
  // então cria no destino e apaga a original numa transação, mantendo status e nota de origem.
  // origem/destino: 'atividade' | 'rice' | 'avulsa'. Devolve o id novo.
  moverTarefa({ origem, id, destino, ...dados }) {
    const tabelas = { atividade: 'atividade', rice: 'tarefa_rice', avulsa: 'tarefa_avulsa' };
    if (!tabelas[origem] || !tabelas[destino]) throw new Error('Vínculo inválido.');
    const idOrigem = inteiro(id, 'Tarefa');
    return this._transacao(() => {
      const antiga = this.db.prepare(`SELECT status, nota_id FROM ${tabelas[origem]} WHERE id = ?`).get(idOrigem);
      if (!antiga) throw new Error('Tarefa não encontrada.');
      const notaId = destino === 'avulsa' ? dados.notaId : (dados.notaId ?? antiga.nota_id);
      const criar = { atividade: 'criarAtividade', rice: 'criarTarefaRice', avulsa: 'criarTarefaAvulsa' }[destino];
      const novoId = this[criar]({ ...dados, notaId });
      this.db.prepare(`UPDATE ${tabelas[destino]} SET status = ? WHERE id = ?`).run(antiga.status, novoId);
      this.db.prepare(`DELETE FROM ${tabelas[origem]} WHERE id = ?`).run(idOrigem);
      return novoId;
    });
  }

  // ---------- Lembretes ----------

  _selectLembrete() {
    return `
      SELECT l.*,
             f.nome AS faculdade_nome, f.cor AS faculdade_cor,
             m.nome AS materia_nome
      FROM lembrete l
      JOIN faculdade f ON f.id = l.faculdade_id
      LEFT JOIN materia m ON m.id = l.materia_id
    `;
  }

  listarLembretes({ inicio, fim }) {
    if (!RE_DATA.test(inicio) || !RE_DATA.test(fim)) throw new Error('Período inválido.');
    return this.db
      .prepare(`${this._selectLembrete()} WHERE l.data BETWEEN ? AND ? ORDER BY l.data, l.titulo`)
      .all(inicio, fim);
  }

  listarLembretesPendentes() {
    return this.db
      .prepare(`${this._selectLembrete()} WHERE l.status = 'pendente' ORDER BY l.data, l.titulo`)
      .all();
  }

  obterLembrete(id) {
    const linha = this.db.prepare(`${this._selectLembrete()} WHERE l.id = ?`).get(inteiro(id, 'Lembrete'));
    if (!linha) throw new Error('Lembrete não encontrado.');
    return linha;
  }

  _validarLembrete({ faculdadeId, materiaId, titulo, descricao, data }) {
    if (!RE_DATA.test(data ?? '')) throw new Error('Data inválida.');
    const fid = inteiro(faculdadeId, 'Faculdade');
    let mid = null;
    if (materiaId) {
      mid = inteiro(materiaId, 'Matéria');
      const dono = this.db.prepare(`
        SELECT s.faculdade_id FROM materia m JOIN semestre s ON s.id = m.semestre_id WHERE m.id = ?
      `).get(mid);
      if (!dono || dono.faculdade_id !== fid) throw new Error('A matéria escolhida não pertence a essa faculdade.');
    }
    return {
      faculdadeId: fid,
      materiaId: mid,
      titulo: texto(titulo, 'Título', { max: 200 }),
      descricao: texto(descricao, 'Descrição', { obrigatorio: false, max: 5000 }),
      data,
    };
  }

  criarLembrete(dados) {
    const v = this._validarLembrete(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO lembrete (faculdade_id, materia_id, titulo, descricao, data) VALUES (?, ?, ?, ?, ?)')
      .run(v.faculdadeId, v.materiaId, v.titulo, v.descricao, v.data);
    return Number(lastInsertRowid);
  }

  atualizarLembrete(dados) {
    const v = this._validarLembrete(dados);
    this.db
      .prepare('UPDATE lembrete SET faculdade_id = ?, materia_id = ?, titulo = ?, descricao = ?, data = ? WHERE id = ?')
      .run(v.faculdadeId, v.materiaId, v.titulo, v.descricao, v.data, inteiro(dados.id, 'Lembrete'));
  }

  definirStatusLembrete({ id, status }) {
    this.db.prepare('UPDATE lembrete SET status = ? WHERE id = ?')
      .run(emConjunto(status, STATUS_ATIVIDADE, 'Status'), inteiro(id, 'Lembrete'));
  }

  excluirLembrete(id) {
    this.db.prepare('DELETE FROM lembrete WHERE id = ?').run(inteiro(id, 'Lembrete'));
  }

  // ---------- Projetos ----------

  listarEstruturaProjetos() {
    const projetos = this.db.prepare(`
      SELECT * FROM projeto
      ORDER BY CASE status WHEN 'passado' THEN 1 ELSE 0 END, nome COLLATE NOCASE
    `).all();
    const rices = this.db.prepare('SELECT * FROM rice ORDER BY tipo IS NULL, tipo, nome COLLATE NOCASE').all();
    const tarefas = this.db.prepare('SELECT * FROM tarefa_rice ORDER BY data, hora IS NULL, hora, titulo').all();

    const tarefasPorRice = new Map();
    for (const t of tarefas) {
      if (!tarefasPorRice.has(t.rice_id)) tarefasPorRice.set(t.rice_id, []);
      tarefasPorRice.get(t.rice_id).push(t);
    }
    const ricesPorProjeto = new Map();
    for (const r of rices) {
      r.tarefas = tarefasPorRice.get(r.id) ?? [];
      if (!ricesPorProjeto.has(r.projeto_id)) ricesPorProjeto.set(r.projeto_id, []);
      ricesPorProjeto.get(r.projeto_id).push(r);
    }
    for (const p of projetos) p.rices = ricesPorProjeto.get(p.id) ?? [];
    return projetos;
  }

  listarProjetos() {
    return this.db.prepare('SELECT * FROM projeto ORDER BY nome COLLATE NOCASE').all();
  }

  obterProjeto(id) {
    const linha = this.db.prepare('SELECT * FROM projeto WHERE id = ?').get(inteiro(id, 'Projeto'));
    if (!linha) throw new Error('Projeto não encontrado.');
    return linha;
  }

  _validarProjeto({ nome, cor, status }) {
    return {
      nome: texto(nome, 'Nome do projeto', { max: 120 }),
      cor: RE_COR.test(cor ?? '') ? cor : '#ea580c',
      status: opcionalEm(status, STATUS_PROJETO, 'Status'),
    };
  }

  criarProjeto(dados) {
    const v = this._validarProjeto(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO projeto (nome, cor, status) VALUES (?, ?, ?)')
      .run(v.nome, v.cor, v.status);
    return Number(lastInsertRowid);
  }

  atualizarProjeto(dados) {
    const v = this._validarProjeto(dados);
    this.db.prepare('UPDATE projeto SET nome = ?, cor = ?, status = ? WHERE id = ?')
      .run(v.nome, v.cor, v.status, inteiro(dados.id, 'Projeto'));
  }

  definirStatusProjeto({ id, status }) {
    this.db.prepare('UPDATE projeto SET status = ? WHERE id = ?')
      .run(opcionalEm(status, STATUS_PROJETO, 'Status'), inteiro(id, 'Projeto'));
  }

  excluirProjeto(id) {
    this.db.prepare('DELETE FROM projeto WHERE id = ?').run(inteiro(id, 'Projeto'));
  }

  // ---------- RICEs ----------

  listarRicesParaSelecao() {
    return this.db.prepare(`
      SELECT r.id, r.nome, r.tipo, r.status,
             p.id AS projeto_id, p.nome AS projeto_nome, p.cor AS projeto_cor, p.status AS projeto_status
      FROM rice r
      JOIN projeto p ON p.id = r.projeto_id
      ORDER BY p.nome COLLATE NOCASE, r.id
    `).all();
  }

  obterRice(id) {
    const linha = this.db.prepare('SELECT * FROM rice WHERE id = ?').get(inteiro(id, 'RICE'));
    if (!linha) throw new Error('RICE não encontrado.');
    return linha;
  }

  _validarRice({ nome, tipo, status, descricao, dueDate }) {
    return {
      nome: texto(nome, 'Nome do RICE', { max: 200 }),
      tipo: opcionalEm(tipo, TIPOS_RICE, 'Tipo'),
      status: opcionalEm(status, STATUS_RICE, 'Status'),
      descricao: texto(descricao, 'Descrição', { obrigatorio: false, max: 5000 }),
      dueDate: dataOpcional(dueDate, 'Due date'),
    };
  }

  criarRice({ projetoId, ...dados }) {
    const v = this._validarRice(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO rice (projeto_id, nome, tipo, status, descricao, due_date) VALUES (?, ?, ?, ?, ?, ?)')
      .run(inteiro(projetoId, 'Projeto'), v.nome, v.tipo, v.status, v.descricao, v.dueDate);
    return Number(lastInsertRowid);
  }

  atualizarRice({ id, ...dados }) {
    const v = this._validarRice(dados);
    this.db.prepare('UPDATE rice SET nome = ?, tipo = ?, status = ?, descricao = ?, due_date = ? WHERE id = ?')
      .run(v.nome, v.tipo, v.status, v.descricao, v.dueDate, inteiro(id, 'RICE'));
  }

  definirStatusRice({ id, status }) {
    this.db.prepare('UPDATE rice SET status = ? WHERE id = ?')
      .run(opcionalEm(status, STATUS_RICE, 'Status'), inteiro(id, 'RICE'));
  }

  // RICEs com due date, no formato que o calendário e as próximas usam (data = due_date).
  _selectRicePrazo() {
    return `
      SELECT r.*, r.due_date AS data,
             p.nome AS projeto_nome, p.cor AS projeto_cor
      FROM rice r
      JOIN projeto p ON p.id = r.projeto_id
    `;
  }

  listarRicesComPrazo({ inicio, fim }) {
    if (!RE_DATA.test(inicio) || !RE_DATA.test(fim)) throw new Error('Período inválido.');
    return this.db
      .prepare(`${this._selectRicePrazo()} WHERE r.due_date BETWEEN ? AND ? ORDER BY r.due_date, r.nome COLLATE NOCASE`)
      .all(inicio, fim);
  }

  listarRicesPendentesComPrazo() {
    return this.db
      .prepare(`${this._selectRicePrazo()} WHERE r.due_date IS NOT NULL AND r.status IS NOT 'completed' ORDER BY r.due_date, r.nome COLLATE NOCASE`)
      .all();
  }

  listarRicesConcluidosComPrazo({ limite = 30 } = {}) {
    return this.db
      .prepare(`${this._selectRicePrazo()} WHERE r.due_date IS NOT NULL AND r.status = 'completed' ORDER BY r.due_date DESC LIMIT ?`)
      .all(Math.min(Math.max(Number(limite) || 30, 1), 200));
  }

  // Muda só a data de vários itens de uma vez (Tarefas → "Reagendar para hoje" e o "Desfazer").
  // itens: [{ origem: 'atividade' | 'lembrete' | 'rice' | 'rice-due', id, data }]
  reagendarItens(itens) {
    if (!Array.isArray(itens) || !itens.length || itens.length > 1000) throw new Error('Nada para reagendar.');
    const comandos = {
      atividade: this.db.prepare('UPDATE atividade SET data = ? WHERE id = ?'),
      lembrete: this.db.prepare('UPDATE lembrete SET data = ? WHERE id = ?'),
      rice: this.db.prepare('UPDATE tarefa_rice SET data = ? WHERE id = ?'),
      'rice-due': this.db.prepare('UPDATE rice SET due_date = ? WHERE id = ?'),
      avulsa: this.db.prepare('UPDATE tarefa_avulsa SET data = ? WHERE id = ?'),
    };
    return this._transacao(() => {
      let alterados = 0;
      for (const { origem, id, data } of itens) {
        const comando = comandos[origem];
        if (!comando) throw new Error('Item inválido.');
        if (!RE_DATA.test(data ?? '')) throw new Error('Data inválida.');
        alterados += Number(comando.run(data, inteiro(id, 'Item')).changes);
      }
      return alterados;
    });
  }

  excluirRice(id) {
    this.db.prepare('DELETE FROM rice WHERE id = ?').run(inteiro(id, 'RICE'));
  }

  // ---------- Tarefas de RICE ----------

  _selectTarefaRice() {
    return `
      SELECT t.*,
             r.nome AS rice_nome, r.tipo AS rice_tipo, r.status AS rice_status,
             p.id AS projeto_id, p.nome AS projeto_nome, p.cor AS projeto_cor
      FROM tarefa_rice t
      JOIN rice r ON r.id = t.rice_id
      JOIN projeto p ON p.id = r.projeto_id
    `;
  }

  listarTarefasRice({ inicio, fim }) {
    if (!RE_DATA.test(inicio) || !RE_DATA.test(fim)) throw new Error('Período inválido.');
    return this.db
      .prepare(`${this._selectTarefaRice()} WHERE t.data BETWEEN ? AND ? ORDER BY t.data, t.hora IS NULL, t.hora, t.titulo`)
      .all(inicio, fim);
  }

  listarTarefasRicePendentes() {
    return this.db
      .prepare(`${this._selectTarefaRice()} WHERE t.status = 'pendente' ORDER BY t.data, t.hora IS NULL, t.hora, t.titulo`)
      .all();
  }

  listarTarefasRiceConcluidasRecentes({ limite = 30 } = {}) {
    return this.db
      .prepare(`${this._selectTarefaRice()} WHERE t.status = 'concluida' ORDER BY t.data DESC, t.titulo LIMIT ?`)
      .all(Math.min(Math.max(Number(limite) || 30, 1), 200));
  }

  obterTarefaRice(id) {
    const linha = this.db.prepare(`${this._selectTarefaRice()} WHERE t.id = ?`).get(inteiro(id, 'Tarefa'));
    if (!linha) throw new Error('Tarefa não encontrada.');
    return linha;
  }

  _validarTarefaRice({ riceId, titulo, descricao, data, hora }) {
    if (!RE_DATA.test(data ?? '')) throw new Error('Data de entrega inválida.');
    const horaLimpa = hora ? hora.trim() : '';
    if (horaLimpa && !RE_HORA.test(horaLimpa)) throw new Error('Hora inválida.');
    return {
      riceId: inteiro(riceId, 'RICE'),
      titulo: texto(titulo, 'Título', { max: 200 }),
      descricao: texto(descricao, 'Descrição', { obrigatorio: false, max: 5000 }),
      data,
      hora: horaLimpa || null,
    };
  }

  criarTarefaRice(dados) {
    const v = this._validarTarefaRice(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO tarefa_rice (rice_id, titulo, descricao, data, hora, nota_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(v.riceId, v.titulo, v.descricao, v.data, v.hora, dados.notaId ? inteiro(dados.notaId, 'Nota') : null);
    return Number(lastInsertRowid);
  }

  atualizarTarefaRice(dados) {
    const v = this._validarTarefaRice(dados);
    this.db
      .prepare('UPDATE tarefa_rice SET rice_id = ?, titulo = ?, descricao = ?, data = ?, hora = ? WHERE id = ?')
      .run(v.riceId, v.titulo, v.descricao, v.data, v.hora, inteiro(dados.id, 'Tarefa'));
  }

  definirStatusTarefaRice({ id, status }) {
    this.db.prepare('UPDATE tarefa_rice SET status = ? WHERE id = ?')
      .run(emConjunto(status, STATUS_ATIVIDADE, 'Status'), inteiro(id, 'Tarefa'));
  }

  excluirTarefaRice(id) {
    this.db.prepare('DELETE FROM tarefa_rice WHERE id = ?').run(inteiro(id, 'Tarefa'));
  }

  // ---------- Notas ----------

  listarColecoes() {
    return this.db.prepare(`
      SELECT c.*, COUNT(n.id) AS qtd_notas
      FROM colecao c
      LEFT JOIN nota n ON n.colecao_id = c.id
      GROUP BY c.id
      ORDER BY c.nome COLLATE NOCASE
    `).all();
  }

  _validarColecao({ nome, emoji }) {
    return {
      nome: texto(nome, 'Nome da coleção', { max: 80 }),
      emoji: texto(emoji, 'Ícone', { obrigatorio: false, max: 16 }),
    };
  }

  criarColecao(dados) {
    const v = this._validarColecao(dados);
    const { lastInsertRowid } = this.db.prepare('INSERT INTO colecao (nome, emoji) VALUES (?, ?)').run(v.nome, v.emoji);
    return Number(lastInsertRowid);
  }

  atualizarColecao({ id, ...dados }) {
    const v = this._validarColecao(dados);
    this.db.prepare('UPDATE colecao SET nome = ?, emoji = ? WHERE id = ?').run(v.nome, v.emoji, inteiro(id, 'Coleção'));
  }

  excluirColecao(id) {
    this.db.prepare('DELETE FROM colecao WHERE id = ?').run(inteiro(id, 'Coleção'));
  }

  // Todas as notas com o que a tela precisa para filtrar, buscar e mostrar o vínculo.
  listarNotas() {
    return this.db.prepare(`
      SELECT n.*,
             c.nome AS colecao_nome, c.emoji AS colecao_emoji,
             m.nome AS materia_nome, f.nome AS faculdade_nome, f.cor AS faculdade_cor,
             r.nome AS rice_nome, r.tipo AS rice_tipo, p.nome AS projeto_nome, p.cor AS projeto_cor
      FROM nota n
      JOIN colecao c ON c.id = n.colecao_id
      LEFT JOIN materia m ON m.id = n.materia_id
      LEFT JOIN semestre s ON s.id = m.semestre_id
      LEFT JOIN faculdade f ON f.id = s.faculdade_id
      LEFT JOIN rice r ON r.id = n.rice_id
      LEFT JOIN projeto p ON p.id = r.projeto_id
      ORDER BY n.fixada DESC, n.atualizada_em DESC, n.id DESC
    `).all();
  }

  // Só id + texto, para a limpeza de imagens órfãs (privado: não fica exposto à tela).
  _conteudosNotas() {
    return this.db.prepare('SELECT id, conteudo FROM nota').all();
  }

  obterNota(id) {
    const linha = this.db.prepare('SELECT * FROM nota WHERE id = ?').get(inteiro(id, 'Nota'));
    if (!linha) throw new Error('Nota não encontrada.');
    return linha;
  }

  _validarNota({ colecaoId, titulo, conteudo, materiaId, riceId }) {
    const materia = materiaId ? inteiro(materiaId, 'Matéria') : null;
    const rice = riceId ? inteiro(riceId, 'RICE') : null;
    if (materia && rice) throw new Error('Vincule a nota a uma matéria ou a um RICE, não aos dois.');
    const corpo = typeof conteudo === 'string' ? conteudo : '';
    if (corpo.length > 200000) throw new Error('A nota passou do limite de 200 mil caracteres.');
    return {
      colecaoId: inteiro(colecaoId, 'Coleção'),
      titulo: texto(titulo, 'Título da nota', { max: 200 }),
      conteudo: corpo,
      materiaId: materia,
      riceId: rice,
    };
  }

  criarNota(dados) {
    const v = this._validarNota(dados);
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO nota (colecao_id, titulo, conteudo, materia_id, rice_id) VALUES (?, ?, ?, ?, ?)')
      .run(v.colecaoId, v.titulo, v.conteudo, v.materiaId, v.riceId);
    return Number(lastInsertRowid);
  }

  atualizarNota({ id, ...dados }) {
    const v = this._validarNota(dados);
    this.db.prepare(`
      UPDATE nota SET colecao_id = ?, titulo = ?, conteudo = ?, materia_id = ?, rice_id = ?,
                      atualizada_em = datetime('now', 'localtime')
      WHERE id = ?
    `).run(v.colecaoId, v.titulo, v.conteudo, v.materiaId, v.riceId, inteiro(id, 'Nota'));
  }

  // Atividades de matéria e tarefas de RICE criadas a partir desta nota, em ordem de data.
  listarTarefasDaNota(id) {
    const notaId = inteiro(id, 'Nota');
    const atividades = this.db.prepare(`
      SELECT a.id, a.titulo, a.data, a.hora, a.status, a.tipo, 'atividade' AS origem,
             m.nome AS vinculo_nome, f.cor AS vinculo_cor
      FROM atividade a
      JOIN materia m ON m.id = a.materia_id
      JOIN semestre s ON s.id = m.semestre_id
      JOIN faculdade f ON f.id = s.faculdade_id
      WHERE a.nota_id = ?
    `).all(notaId);
    const tarefas = this.db.prepare(`
      SELECT t.id, t.titulo, t.data, t.hora, t.status, NULL AS tipo, 'rice' AS origem,
             r.nome AS vinculo_nome, r.tipo AS rice_tipo, p.cor AS vinculo_cor
      FROM tarefa_rice t
      JOIN rice r ON r.id = t.rice_id
      JOIN projeto p ON p.id = r.projeto_id
      WHERE t.nota_id = ?
    `).all(notaId);
    const avulsas = this.db.prepare(`
      SELECT t.id, t.titulo, t.data, t.hora, t.status, NULL AS tipo, 'avulsa' AS origem,
             NULL AS vinculo_nome, NULL AS vinculo_cor
      FROM tarefa_avulsa t
      WHERE t.nota_id = ?
    `).all(notaId);
    return [...atividades, ...tarefas, ...avulsas].sort((a, b) =>
      (a.status === 'concluida') - (b.status === 'concluida') || a.data.localeCompare(b.data) || (a.hora ?? '').localeCompare(b.hora ?? ''));
  }

  // Lista leve (sem o conteúdo) para escolher uma nota no formulário de tarefa.
  listarNotasParaSelecao() {
    return this.db.prepare(`
      SELECT n.id, n.titulo, c.nome AS colecao_nome, c.emoji AS colecao_emoji
      FROM nota n JOIN colecao c ON c.id = n.colecao_id
      ORDER BY c.nome COLLATE NOCASE, n.titulo COLLATE NOCASE
    `).all();
  }

  definirFixadaNota({ id, fixada }) {
    this.db.prepare('UPDATE nota SET fixada = ? WHERE id = ?').run(fixada ? 1 : 0, inteiro(id, 'Nota'));
  }

  excluirNota(id) {
    this.db.prepare('DELETE FROM nota WHERE id = ?').run(inteiro(id, 'Nota'));
  }

  // ---------- Agentes de chat ----------

  listarAgentes() {
    return this.db.prepare(`
      SELECT a.*,
             COUNT(m.id) AS qtd_mensagens,
             MAX(m.criada_em) AS ultima_mensagem_em
      FROM agente a
      LEFT JOIN mensagem m ON m.agente_id = a.id
      GROUP BY a.id
      ORDER BY COALESCE(MAX(m.criada_em), a.criado_em) DESC
    `).all();
  }

  obterAgente(id) {
    const linha = this.db.prepare('SELECT * FROM agente WHERE id = ?').get(inteiro(id, 'Agente'));
    if (!linha) throw new Error('Chat não encontrado.');
    return linha;
  }

  criarAgente({ tema, descricao, modelo }) {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO agente (tema, descricao, modelo) VALUES (?, ?, ?)')
      .run(
        texto(tema, 'Tema', { max: 120 }),
        texto(descricao, 'Descrição', { max: 20000 }),
        emConjunto(modelo, MODELOS, 'Modelo'),
      );
    return Number(lastInsertRowid);
  }

  // Alterar o contexto invalida a sessão do Claude Code: a próxima mensagem abre uma sessão nova com o histórico salvo.
  atualizarAgente({ id, tema, descricao, modelo }) {
    this.db.prepare(`
      UPDATE agente SET tema = ?, descricao = ?, modelo = ?, sessao_id = NULL,
                        atualizado_em = datetime('now', 'localtime')
      WHERE id = ?
    `).run(
      texto(tema, 'Tema', { max: 120 }),
      texto(descricao, 'Descrição', { max: 20000 }),
      emConjunto(modelo, MODELOS, 'Modelo'),
      inteiro(id, 'Agente'),
    );
  }

  definirSessaoAgente({ id, sessaoId }) {
    this.db.prepare('UPDATE agente SET sessao_id = ? WHERE id = ?')
      .run(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(sessaoId ?? '')) ? String(sessaoId) : null, inteiro(id, 'Agente'));
  }

  excluirAgente(id) {
    this.db.prepare('DELETE FROM agente WHERE id = ?').run(inteiro(id, 'Agente'));
  }

  listarMensagens(agenteId) {
    return this.db
      .prepare('SELECT * FROM mensagem WHERE agente_id = ? ORDER BY id')
      .all(inteiro(agenteId, 'Agente'))
      .map((m) => ({ ...m, anexos: m.anexos ? JSON.parse(m.anexos) : [] }));
  }

  // anexos = nomes dos arquivos de imagem salvos pelo processo principal; com anexo o texto pode ser vazio.
  adicionarMensagem({ agenteId, papel, conteudo, anexos = [] }) {
    if (!Array.isArray(anexos) || anexos.some((a) => typeof a !== 'string')) throw new Error('Anexos inválidos.');
    const corpo = anexos.length
      ? (texto(conteudo, 'Mensagem', { obrigatorio: false, max: 200000 }) ?? '')
      : texto(conteudo, 'Mensagem', { max: 200000 });
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO mensagem (agente_id, papel, conteudo, anexos) VALUES (?, ?, ?, ?)')
      .run(inteiro(agenteId, 'Agente'), emConjunto(papel, PAPEIS, 'Papel'), corpo, anexos.length ? JSON.stringify(anexos) : null);
    return Number(lastInsertRowid);
  }

  limparMensagens(agenteId) {
    const id = inteiro(agenteId, 'Agente');
    this._transacao(() => {
      this.db.prepare('DELETE FROM mensagem WHERE agente_id = ?').run(id);
      this.db.prepare('UPDATE agente SET sessao_id = NULL WHERE id = ?').run(id);
    });
  }
}

module.exports = { Banco, TABELAS_SYNC, FKS_SYNC };
