const router = require('express').Router();
const { query } = require('../db');

const CAMPOS = [
  'razao_social', 'nome_fantasia', 'cnpj_cpf', 'tipo', 'regime_tributario', 'cnae',
  'inscricao_estadual', 'email', 'telefone', 'whatsapp', 'responsavel', 'cidade', 'uf',
  'honorario_mensal', 'dia_vencimento', 'possui_funcionarios', 'status', 'data_entrada', 'observacoes',
];

function extrair(corpo) {
  const dados = {};
  for (const c of CAMPOS) if (corpo[c] !== undefined) dados[c] = corpo[c] === '' ? null : corpo[c];
  return dados;
}

router.get('/', async (req, res) => {
  const { busca, status, regime } = req.query;
  const cond = [];
  const args = [];
  if (busca) {
    args.push(`%${busca}%`);
    cond.push(`(razao_social ILIKE $${args.length} OR nome_fantasia ILIKE $${args.length} OR cnpj_cpf ILIKE $${args.length})`);
  }
  if (status) { args.push(status); cond.push(`status = $${args.length}`); }
  if (regime) { args.push(regime); cond.push(`regime_tributario = $${args.length}`); }
  const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const { rows } = await query(`SELECT * FROM clientes ${where} ORDER BY razao_social`, args);
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const { rows } = await query('SELECT * FROM clientes WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ erro: 'Cliente nao encontrado.' });

  const [obrig, lanc, docs] = await Promise.all([
    query('SELECT * FROM obrigacoes WHERE cliente_id = $1 ORDER BY vencimento DESC LIMIT 40', [req.params.id]),
    query('SELECT * FROM lancamentos WHERE cliente_id = $1 ORDER BY vencimento DESC LIMIT 40', [req.params.id]),
    query('SELECT * FROM documentos WHERE cliente_id = $1 ORDER BY criado_em DESC LIMIT 40', [req.params.id]),
  ]);
  res.json({ ...rows[0], obrigacoes: obrig.rows, lancamentos: lanc.rows, documentos: docs.rows });
});

router.post('/', async (req, res) => {
  const dados = extrair(req.body || {});
  if (!dados.razao_social) return res.status(400).json({ erro: 'A razao social e obrigatoria.' });
  const chaves = Object.keys(dados);
  const marc = chaves.map((_, i) => `$${i + 1}`).join(',');
  const { rows } = await query(
    `INSERT INTO clientes (${chaves.join(',')}) VALUES (${marc}) RETURNING *`,
    Object.values(dados)
  );
  res.status(201).json(rows[0]);
});

router.put('/:id', async (req, res) => {
  const dados = extrair(req.body || {});
  const chaves = Object.keys(dados);
  if (!chaves.length) return res.status(400).json({ erro: 'Nenhum campo enviado para alteracao.' });
  const sets = chaves.map((c, i) => `${c} = $${i + 1}`).join(', ');
  const { rows } = await query(
    `UPDATE clientes SET ${sets} WHERE id = $${chaves.length + 1} RETURNING *`,
    [...Object.values(dados), req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
  res.json(rows[0]);
});

router.delete('/:id', async (req, res) => {
  const { rowCount } = await query('DELETE FROM clientes WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
  res.json({ ok: true });
});

module.exports = router;
