const router = require('express').Router();
const { query } = require('../db');

router.get('/', async (req, res) => {
  const competencia = req.query.competencia || new Date().toISOString().slice(0, 7);

  const [
    carteira, regimes, obrigMes, obrigAtrasadas, proximas,
    receitaMes, aReceber, atrasoFinanceiro, historico, docsPendentes, trilho,
  ] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE status='ativo')::int AS ativos,
                  COALESCE(SUM(honorario_mensal) FILTER (WHERE status='ativo'),0) AS mrr
             FROM clientes`),
    query(`SELECT regime_tributario AS regime, COUNT(*)::int AS qtd
             FROM clientes WHERE status='ativo' GROUP BY regime_tributario ORDER BY qtd DESC`),
    query(`SELECT status, COUNT(*)::int AS qtd FROM obrigacoes
            WHERE competencia = $1 GROUP BY status`, [competencia]),
    query(`SELECT COUNT(*)::int AS qtd FROM obrigacoes
            WHERE status IN ('pendente','atrasada') AND vencimento < CURRENT_DATE`),
    query(`SELECT o.id, o.titulo, o.codigo, o.competencia, o.vencimento, o.status, o.esfera,
                  c.id AS cliente_id, c.razao_social, c.whatsapp, c.responsavel,
                  (o.vencimento - CURRENT_DATE) AS dias
             FROM obrigacoes o JOIN clientes c ON c.id = o.cliente_id
            WHERE o.status IN ('pendente','atrasada')
              AND o.vencimento <= CURRENT_DATE + INTERVAL '15 days'
            ORDER BY o.vencimento ASC LIMIT 25`),
    query(`SELECT COALESCE(SUM(valor),0) AS total FROM lancamentos
            WHERE tipo='receita' AND status='pago' AND competencia = $1`, [competencia]),
    query(`SELECT COALESCE(SUM(valor),0) AS total, COUNT(*)::int AS qtd FROM lancamentos
            WHERE tipo='receita' AND status='aberto'`),
    query(`SELECT COALESCE(SUM(valor),0) AS total, COUNT(*)::int AS qtd FROM lancamentos
            WHERE tipo='receita' AND status='aberto' AND vencimento < CURRENT_DATE`),
    query(`SELECT competencia,
                  COALESCE(SUM(valor) FILTER (WHERE tipo='receita'),0) AS receita,
                  COALESCE(SUM(valor) FILTER (WHERE tipo='despesa'),0) AS despesa
             FROM lancamentos WHERE competencia IS NOT NULL
            GROUP BY competencia ORDER BY competencia DESC LIMIT 6`),
    query(`SELECT COUNT(*)::int AS qtd FROM documentos WHERE status='solicitado'`),
    // trilho de prazos: densidade de obrigacoes por dia nos proximos 30 dias
    query(`SELECT o.vencimento::text AS dia,
                  COUNT(*)::int AS qtd,
                  COUNT(*) FILTER (WHERE o.status='atrasada')::int AS atrasadas
             FROM obrigacoes o
            WHERE o.status IN ('pendente','atrasada')
              AND o.vencimento BETWEEN CURRENT_DATE - INTERVAL '5 days'
                                   AND CURRENT_DATE + INTERVAL '30 days'
            GROUP BY o.vencimento ORDER BY o.vencimento`),
  ]);

  const mapStatus = Object.fromEntries(obrigMes.rows.map((r) => [r.status, r.qtd]));

  res.json({
    competencia,
    carteira: carteira.rows[0],
    regimes: regimes.rows,
    obrigacoes: {
      pendentes: mapStatus.pendente || 0,
      entregues: mapStatus.entregue || 0,
      atrasadas: obrigAtrasadas.rows[0].qtd,
      total: Object.values(mapStatus).reduce((a, b) => a + b, 0),
    },
    financeiro: {
      recebido_mes: Number(receitaMes.rows[0].total),
      a_receber: Number(aReceber.rows[0].total),
      a_receber_qtd: aReceber.rows[0].qtd,
      em_atraso: Number(atrasoFinanceiro.rows[0].total),
      em_atraso_qtd: atrasoFinanceiro.rows[0].qtd,
    },
    documentos_pendentes: docsPendentes.rows[0].qtd,
    proximas: proximas.rows,
    historico: historico.rows.reverse(),
    trilho: trilho.rows,
  });
});

module.exports = router;
