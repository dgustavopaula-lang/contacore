const router = require('express').Router();
const PDFDocument = require('pdfkit');
const { query } = require('../db');

const brl = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

router.get('/', async (req, res) => {
  const { competencia, status, tipo, cliente_id } = req.query;
  const cond = [];
  const args = [];
  if (competencia) { args.push(competencia); cond.push(`l.competencia = $${args.length}`); }
  if (status) { args.push(status); cond.push(`l.status = $${args.length}`); }
  if (tipo) { args.push(tipo); cond.push(`l.tipo = $${args.length}`); }
  if (cliente_id) { args.push(cliente_id); cond.push(`l.cliente_id = $${args.length}`); }
  const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';

  const { rows } = await query(
    `SELECT l.*, c.razao_social, c.whatsapp, c.responsavel
       FROM lancamentos l
       LEFT JOIN clientes c ON c.id = l.cliente_id
       ${where}
      ORDER BY l.vencimento DESC LIMIT 500`,
    args
  );
  res.json(rows);
});

router.post('/', async (req, res) => {
  const { cliente_id, descricao, tipo, categoria, competencia, valor, vencimento, observacoes } = req.body || {};
  if (!descricao || !vencimento) return res.status(400).json({ erro: 'Informe a descricao e o vencimento.' });
  const { rows } = await query(
    `INSERT INTO lancamentos (cliente_id, descricao, tipo, categoria, competencia, valor, vencimento, observacoes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [cliente_id || null, descricao, tipo || 'receita', categoria || 'Honorarios', competencia || null, valor || 0, vencimento, observacoes || null]
  );
  res.status(201).json(rows[0]);
});

router.patch('/:id', async (req, res) => {
  const { status, pagamento, forma_pagamento, valor, vencimento } = req.body || {};
  const dataPagto = status === 'pago' ? pagamento || new Date().toISOString().slice(0, 10) : pagamento || null;
  const { rows } = await query(
    `UPDATE lancamentos SET
        status          = COALESCE($1, status),
        pagamento       = COALESCE($2, pagamento),
        forma_pagamento = COALESCE($3, forma_pagamento),
        valor           = COALESCE($4, valor),
        vencimento      = COALESCE($5, vencimento)
      WHERE id = $6 RETURNING *`,
    [status || null, dataPagto, forma_pagamento || null, valor ?? null, vencimento || null, req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ erro: 'Lancamento nao encontrado.' });
  res.json(rows[0]);
});

router.delete('/:id', async (req, res) => {
  const { rowCount } = await query('DELETE FROM lancamentos WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ erro: 'Lancamento nao encontrado.' });
  res.json({ ok: true });
});

/** Gera a cobranca de honorarios do mes para toda a carteira ativa. */
router.post('/gerar-honorarios', async (req, res) => {
  const { competencia } = req.body || {};
  if (!/^\d{4}-\d{2}$/.test(competencia || '')) {
    return res.status(400).json({ erro: 'Informe a competencia no formato AAAA-MM.' });
  }
  const [ano, mes] = competencia.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();

  const { rows: clientes } = await query(
    `SELECT * FROM clientes WHERE status = 'ativo' AND honorario_mensal > 0`
  );

  let criados = 0;
  for (const c of clientes) {
    const ja = await query(
      `SELECT id FROM lancamentos WHERE cliente_id = $1 AND competencia = $2 AND categoria = 'Honorarios'`,
      [c.id, competencia]
    );
    if (ja.rowCount) continue;
    const dia = Math.min(c.dia_vencimento || 10, ultimoDia);
    const venc = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    await query(
      `INSERT INTO lancamentos (cliente_id, descricao, tipo, categoria, competencia, valor, vencimento)
       VALUES ($1,$2,'receita','Honorarios',$3,$4,$5)`,
      [c.id, `Honorarios contabeis ${competencia}`, competencia, c.honorario_mensal, venc]
    );
    criados++;
  }
  res.json({ ok: true, competencia, criados, carteira: clientes.length });
});

router.get('/resumo', async (req, res) => {
  const competencia = req.query.competencia || new Date().toISOString().slice(0, 7);
  const [entrada, mensal, inadimplentes] = await Promise.all([
    query(
      `SELECT tipo, status, COALESCE(SUM(valor),0) AS total, COUNT(*)::int AS qtd
         FROM lancamentos WHERE competencia = $1 GROUP BY tipo, status`,
      [competencia]
    ),
    query(
      `SELECT competencia,
              COALESCE(SUM(valor) FILTER (WHERE tipo='receita'),0) AS receita,
              COALESCE(SUM(valor) FILTER (WHERE tipo='despesa'),0) AS despesa
         FROM lancamentos
        WHERE competencia IS NOT NULL
        GROUP BY competencia ORDER BY competencia DESC LIMIT 12`
    ),
    query(
      `SELECT l.*, c.razao_social, c.whatsapp, c.responsavel,
              (CURRENT_DATE - l.vencimento) AS dias_atraso
         FROM lancamentos l JOIN clientes c ON c.id = l.cliente_id
        WHERE l.status = 'aberto' AND l.tipo = 'receita' AND l.vencimento < CURRENT_DATE
        ORDER BY l.vencimento ASC`
    ),
  ]);
  res.json({
    competencia,
    porStatus: entrada.rows,
    historico: mensal.rows.reverse(),
    inadimplentes: inadimplentes.rows,
  });
});

/** Recibo de honorarios em PDF. */
router.get('/:id/recibo.pdf', async (req, res) => {
  const { rows } = await query(
    `SELECT l.*, c.razao_social, c.cnpj_cpf, c.cidade, c.uf
       FROM lancamentos l LEFT JOIN clientes c ON c.id = l.cliente_id
      WHERE l.id = $1`,
    [req.params.id]
  );
  const l = rows[0];
  if (!l) return res.status(404).json({ erro: 'Lancamento nao encontrado.' });

  const esc = {
    nome: process.env.ESCRITORIO_NOME || 'Escritorio Contabil',
    cnpj: process.env.ESCRITORIO_CNPJ || '',
    crc: process.env.ESCRITORIO_CRC || '',
    endereco: process.env.ESCRITORIO_ENDERECO || '',
    email: process.env.ESCRITORIO_EMAIL || '',
    telefone: process.env.ESCRITORIO_TELEFONE || '',
  };

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="recibo-${l.id}.pdf"`);

  const doc = new PDFDocument({ size: 'A4', margin: 56 });
  doc.pipe(res);

  doc.fillColor('#0f172a').fontSize(18).text(esc.nome, { align: 'left' });
  doc.fontSize(9).fillColor('#475569')
    .text([esc.cnpj, esc.crc].filter(Boolean).join('  |  '))
    .text([esc.endereco, esc.telefone, esc.email].filter(Boolean).join('  |  '));

  doc.moveDown(1.2);
  doc.strokeColor('#10b981').lineWidth(2)
    .moveTo(56, doc.y).lineTo(539, doc.y).stroke();
  doc.moveDown(1.2);

  doc.fillColor('#0f172a').fontSize(15).text('RECIBO DE HONORARIOS CONTABEIS');
  doc.moveDown(0.3);
  doc.fontSize(20).fillColor('#10b981').text(brl(l.valor));
  doc.moveDown(1);

  doc.fontSize(11).fillColor('#1e293b').text(
    `Recebemos de ${l.razao_social || 'cliente'}` +
    (l.cnpj_cpf ? `, inscrito(a) sob o n. ${l.cnpj_cpf}` : '') +
    `, a importancia de ${brl(l.valor)} referente a ${l.descricao}` +
    (l.competencia ? `, competencia ${l.competencia}` : '') +
    `, dando plena e geral quitacao do valor.`,
    { align: 'justify', lineGap: 3 }
  );

  doc.moveDown(1.5);
  const linha = (rot, val) => {
    doc.fontSize(9).fillColor('#64748b').text(rot, { continued: true });
    doc.fillColor('#0f172a').text('  ' + (val || '-'));
  };
  linha('Vencimento:', l.vencimento ? new Date(l.vencimento).toLocaleDateString('pt-BR') : '-');
  linha('Pagamento:', l.pagamento ? new Date(l.pagamento).toLocaleDateString('pt-BR') : 'em aberto');
  linha('Forma:', l.forma_pagamento);
  linha('Situacao:', l.status);
  linha('Documento n.:', String(l.id).padStart(6, '0'));

  doc.moveDown(3);
  const local = [l.cidade, l.uf].filter(Boolean).join('/') || 'Goias';
  doc.fontSize(10).fillColor('#1e293b')
    .text(`${local}, ${new Date().toLocaleDateString('pt-BR')}`, { align: 'right' });

  doc.moveDown(3);
  doc.strokeColor('#94a3b8').lineWidth(0.7)
    .moveTo(180, doc.y).lineTo(415, doc.y).stroke();
  doc.moveDown(0.4);
  doc.fontSize(9).fillColor('#475569').text(esc.nome, { align: 'center' });
  if (esc.crc) doc.text(esc.crc, { align: 'center' });

  doc.end();
});

module.exports = router;
