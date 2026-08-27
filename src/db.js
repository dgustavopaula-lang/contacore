const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  console.error('\n[ContaCore] DATABASE_URL nao definida. Copie .env.example para .env e preencha a conexao do Postgres.\n');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
  max: 8,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => console.error('[db] erro no pool:', err.message));

const query = (text, params) => pool.query(text, params);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id            SERIAL PRIMARY KEY,
  nome          TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  senha_hash    TEXT NOT NULL,
  papel         TEXT NOT NULL DEFAULT 'contador',
  ativo         BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clientes (
  id                SERIAL PRIMARY KEY,
  razao_social      TEXT NOT NULL,
  nome_fantasia     TEXT,
  cnpj_cpf          TEXT,
  tipo              TEXT NOT NULL DEFAULT 'PJ',
  regime_tributario TEXT NOT NULL DEFAULT 'Simples Nacional',
  cnae              TEXT,
  inscricao_estadual TEXT,
  email             TEXT,
  telefone          TEXT,
  whatsapp          TEXT,
  responsavel       TEXT,
  cidade            TEXT,
  uf                TEXT,
  honorario_mensal  NUMERIC(12,2) NOT NULL DEFAULT 0,
  dia_vencimento    INTEGER NOT NULL DEFAULT 10,
  possui_funcionarios BOOLEAN NOT NULL DEFAULT FALSE,
  status            TEXT NOT NULL DEFAULT 'ativo',
  data_entrada      DATE DEFAULT CURRENT_DATE,
  observacoes       TEXT,
  criado_em         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS obrigacoes (
  id            SERIAL PRIMARY KEY,
  cliente_id    INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  codigo        TEXT,
  titulo        TEXT NOT NULL,
  esfera        TEXT DEFAULT 'Federal',
  competencia   TEXT NOT NULL,
  vencimento    DATE NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pendente',
  valor         NUMERIC(12,2),
  responsavel   TEXT,
  protocolo     TEXT,
  observacoes   TEXT,
  entregue_em   TIMESTAMPTZ,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cliente_id, codigo, competencia)
);

CREATE TABLE IF NOT EXISTS documentos (
  id            SERIAL PRIMARY KEY,
  cliente_id    INTEGER REFERENCES clientes(id) ON DELETE CASCADE,
  titulo        TEXT NOT NULL,
  categoria     TEXT NOT NULL DEFAULT 'Outros',
  competencia   TEXT,
  arquivo_nome  TEXT,
  arquivo_path  TEXT,
  mime          TEXT,
  tamanho       INTEGER,
  status        TEXT NOT NULL DEFAULT 'recebido',
  origem        TEXT DEFAULT 'escritorio',
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lancamentos (
  id            SERIAL PRIMARY KEY,
  cliente_id    INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
  descricao     TEXT NOT NULL,
  tipo          TEXT NOT NULL DEFAULT 'receita',
  categoria     TEXT DEFAULT 'Honorarios',
  competencia   TEXT,
  valor         NUMERIC(12,2) NOT NULL DEFAULT 0,
  vencimento    DATE NOT NULL,
  pagamento     DATE,
  status        TEXT NOT NULL DEFAULT 'aberto',
  forma_pagamento TEXT,
  observacoes   TEXT,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mensagens (
  id            SERIAL PRIMARY KEY,
  cliente_id    INTEGER REFERENCES clientes(id) ON DELETE CASCADE,
  telefone      TEXT,
  template      TEXT,
  conteudo      TEXT NOT NULL,
  canal         TEXT NOT NULL DEFAULT 'whatsapp',
  status        TEXT NOT NULL DEFAULT 'fila',
  link          TEXT,
  erro          TEXT,
  enviado_em    TIMESTAMPTZ,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS templates_msg (
  id       SERIAL PRIMARY KEY,
  chave    TEXT UNIQUE NOT NULL,
  titulo   TEXT NOT NULL,
  corpo    TEXT NOT NULL,
  ativo    BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_obrig_venc   ON obrigacoes (vencimento, status);
CREATE INDEX IF NOT EXISTS idx_obrig_cli    ON obrigacoes (cliente_id);
CREATE INDEX IF NOT EXISTS idx_lanc_venc    ON lancamentos (vencimento, status);
CREATE INDEX IF NOT EXISTS idx_doc_cli      ON documentos (cliente_id);
`;

const TEMPLATES_PADRAO = [
  {
    chave: 'lembrete_obrigacao',
    titulo: 'Lembrete de obrigacao a vencer',
    corpo:
      'Ola, {{responsavel}}! Aqui e o {{escritorio}}.\n\n' +
      'Passando para lembrar que a obrigacao *{{obrigacao}}* da competencia {{competencia}} vence em *{{vencimento}}*.\n\n' +
      'Se ainda faltar algum documento do seu lado, e so responder por aqui que a gente resolve.',
  },
  {
    chave: 'cobranca_honorario',
    titulo: 'Cobranca de honorarios',
    corpo:
      'Ola, {{responsavel}}! Aqui e o {{escritorio}}.\n\n' +
      'O honorario de {{competencia}} referente a *{{cliente}}* vence em *{{vencimento}}*, no valor de *{{valor}}*.\n\n' +
      'Qualquer duvida sobre o lancamento, me chama aqui.',
  },
  {
    chave: 'cobranca_atraso',
    titulo: 'Cobranca em atraso',
    corpo:
      'Ola, {{responsavel}}! Aqui e o {{escritorio}}.\n\n' +
      'Consta em aberto o honorario de {{competencia}} no valor de *{{valor}}*, com vencimento em {{vencimento}}.\n\n' +
      'Se ja tiver pago, me envia o comprovante que eu baixo aqui no sistema.',
  },
  {
    chave: 'solicitacao_documentos',
    titulo: 'Solicitacao de documentos do mes',
    corpo:
      'Ola, {{responsavel}}! Aqui e o {{escritorio}}.\n\n' +
      'Estamos fechando a competencia {{competencia}} da *{{cliente}}*. Preciso dos seguintes documentos:\n\n' +
      '- Extratos bancarios do mes\n- Notas de entrada e saida\n- Comprovantes de despesa\n- Folha e ponto (se houver movimento)\n\n' +
      'Pode mandar aqui mesmo, em PDF ou foto.',
  },
  {
    chave: 'obrigacao_entregue',
    titulo: 'Confirmacao de entrega',
    corpo:
      'Ola, {{responsavel}}! Aqui e o {{escritorio}}.\n\n' +
      'A obrigacao *{{obrigacao}}* da competencia {{competencia}} foi transmitida com sucesso.\n' +
      'Protocolo: {{protocolo}}\n\nO comprovante ja esta arquivado no seu dossie.',
  },
];

async function migrate() {
  await pool.query(SCHEMA);
  for (const t of TEMPLATES_PADRAO) {
    await pool.query(
      `INSERT INTO templates_msg (chave, titulo, corpo) VALUES ($1,$2,$3)
       ON CONFLICT (chave) DO NOTHING`,
      [t.chave, t.titulo, t.corpo]
    );
  }
  console.log('[db] schema verificado');
}

async function seedAdmin() {
  const bcrypt = require('bcryptjs');
  const email = (process.env.ADMIN_EMAIL || 'admin@contacore.local').toLowerCase();
  const { rows } = await pool.query('SELECT id FROM usuarios WHERE email = $1', [email]);
  if (rows.length) return;
  const hash = await bcrypt.hash(process.env.ADMIN_SENHA || 'mude@123', 10);
  await pool.query(
    'INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ($1,$2,$3,$4)',
    [process.env.ADMIN_NOME || 'Administrador', email, hash, 'admin']
  );
  console.log(`[db] usuario administrador criado: ${email}`);
}

module.exports = { pool, query, migrate, seedAdmin };
