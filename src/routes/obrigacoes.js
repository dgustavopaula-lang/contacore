const router = require('express').Router();
const { query } = require('../db');
const { gerarParaCliente, REGRAS } = require('../services/calendario-fiscal');

router.get('/regras', (_req, res) => res.json(REGRAS));

router.get('/', async (req, res) => {
  const { competencia, status, cliente_id, ate, esfera } = req.query;
  const cond = [];
  const args = [];
  if (competencia) { args.push(competencia); cond.push(`o.competencia = $${args.length}`); }
  if (status) { args.push(status); cond.push(`o.status = $${args.length}`); }
  if (esfera) { args.push(esfera); cond.push(`o.esfera = $${args.length}`); }
  if (cliente_id) { args.push(cliente_id); cond.push(`o.cliente_id = $${args.length}`); }
  if (ate) { args.push(ate); cond.push(`o.vencimento <= $${args.length}`); }
  const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';

  const { rows } = await query(
    `SELECT o.*, c.razao_social, c.nome_fantasia, c.whatsapp, c.responsavel
       FROM obrigacoes o
       JOIN clientes c ON c.id = o.cliente_id
       ${where}
      ORDER BY o.vencimento ASC, c.razao_social ASC
      LIMIT 500`,
    args
  );
  res.json(rows);
});

/**
 * Gera as obrigacoes da competencia para um cliente ou para toda a carteira.
 * Body: { competencia: "2026-08", cliente_id?: 3 }
 */
router.post('/gerar', async (req, res) => {
  const { competencia, cliente_id } = req.body || {};
  if (!/^\d{4}-\d{2}$/.test(competencia || '')) {
    return res.status(400).json({ erro: 'Informe a competencia no formato AAAA-MM.' });
  }

  const alvo = cliente_id
    ? await query('SELECT * FROM clientes WHERE id = $1 AND status = $2', [cliente_id, 'ativo'])
    : await query('SELECT * FROM clientes WHERE status = $1', ['ativo']);

  if (!alvo.rows.length) return res.status(400).json({ erro: 'Nenhum cliente ativo para gerar obrigacoes.' });

  let criadas = 0;
  let existentes = 0;
  for (const cliente of alvo.rows) {
    for (const o of gerarParaCliente(competencia, cliente)) {
      const r = await query(
        `INSERT INTO obrigacoes (cliente_id, codigo, titulo, esfera, competencia, vencimento)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (cliente_id, codigo, competencia) DO NOTHING
         RETURNING id`,
        [cliente.id, o.codigo, o.titulo, o.esfera, o.competencia, o.vencimento]
      );
      r.rowCount ? criadas++ : existentes++;
    }
  }
  res.json({ ok: true, competencia, clientes: alvo.rows.length, criadas, ja_existiam: existentes });
});

/** Previa sem gravar - util para conferir antes de gerar. */
router.post('/previa', async (req, res) => {
  const { competencia, cliente_id } = req.body || {};
  const { rows } = await query('SELECT * FROM clientes WHERE id = $1', [cliente_id]);
  if (!rows[0]) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
  res.json(gerarParaCliente(competencia, rows[0]));
});

router.post('/', async (req, res) => {
  const { cliente_id, titulo, competencia, vencimento, codigo, esfera, valor, responsavel, observacoes } = req.body || {};
  if (!cliente_id || !titulo || !competencia || !vencimento) {
    return res.status(400).json({ erro: 'Informe cliente, titulo, competencia e vencimento.' });
  }
  const { rows } = await query(
    `INSERT INTO obrigacoes (cliente_id, codigo, titulo, esfera, competencia, vencimento, valor, responsavel, observacoes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [cliente_id, codigo || null, titulo, esfera || 'Federal', competencia, vencimento, valor || null, responsavel || null, observacoes || null]
  );
  res.status(201).json(rows[0]);
});

router.patch('/:id', async (req, res) => {
  const { status, protocolo, valor, observacoes, responsavel, vencimento } = req.body || {};
  const entregue = status === 'entregue';
  const { rows } = await query(
    `UPDATE obrigacoes SET
        status      = COALESCE($1, status),
        protocolo   = COALESCE($2, protocolo),
        valor       = COALESCE($3, valor),
        observacoes = COALESCE($4, observacoes),
        responsavel = COALESCE($5, responsavel),
        vencimento  = COALESCE($6, vencimento),
        entregue_em = CASE WHEN $7 THEN NOW() ELSE entregue_em END
      WHERE id = $8 RETURNING *`,
    [status || null, protocolo || null, valor ?? null, observacoes || null, responsavel || null, vencimento || null, entregue, req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ erro: 'Obrigacao nao encontrada.' });
  res.json(rows[0]);
});

router.delete('/:id', async (req, res) => {
  const { rowCount } = await query('DELETE FROM obrigacoes WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ erro: 'Obrigacao nao encontrada.' });
  res.json({ ok: true });
});

/** Marca como atrasada tudo que passou do vencimento e continua pendente. */
router.post('/reprocessar-atrasos', async (_req, res) => {
  const { rowCount } = await query(
    `UPDATE obrigacoes SET status = 'atrasada'
      WHERE status = 'pendente' AND vencimento < CURRENT_DATE`
  );
  res.json({ ok: true, marcadas: rowCount });
});

module.exports = router;
