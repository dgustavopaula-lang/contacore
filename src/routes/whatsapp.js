const router = require('express').Router();
const { query } = require('../db');
const wa = require('../services/whatsapp');

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
const ESCRITORIO = () => process.env.ESCRITORIO_NOME || 'seu escritorio contabil';

router.get('/config', (_req, res) =>
  res.json({
    provedor: (process.env.WHATSAPP_PROVIDER || 'link').toLowerCase(),
    automatico: ['evolution', 'cloud'].includes((process.env.WHATSAPP_PROVIDER || 'link').toLowerCase()),
  })
);

router.get('/templates', async (_req, res) => {
  const { rows } = await query('SELECT * FROM templates_msg ORDER BY titulo');
  res.json(rows);
});

router.put('/templates/:chave', async (req, res) => {
  const { titulo, corpo, ativo } = req.body || {};
  const { rows } = await query(
    `UPDATE templates_msg SET titulo = COALESCE($1,titulo), corpo = COALESCE($2,corpo),
        ativo = COALESCE($3,ativo) WHERE chave = $4 RETURNING *`,
    [titulo || null, corpo || null, ativo ?? null, req.params.chave]
  );
  if (!rows[0]) return res.status(404).json({ erro: 'Template nao encontrado.' });
  res.json(rows[0]);
});

router.get('/mensagens', async (_req, res) => {
  const { rows } = await query(
    `SELECT m.*, c.razao_social FROM mensagens m
       LEFT JOIN clientes c ON c.id = m.cliente_id
      ORDER BY m.criado_em DESC LIMIT 200`
  );
  res.json(rows);
});

async function registrar(cliente, texto, template) {
  let resultado;
  let erro = null;
  try {
    resultado = await wa.enviar(cliente.whatsapp, texto);
  } catch (e) {
    erro = e.message;
    resultado = { status: 'erro', link: null, provedor: 'n/d' };
  }
  const { rows } = await query(
    `INSERT INTO mensagens (cliente_id, telefone, template, conteudo, status, link, erro, enviado_em)
     VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $5='enviado' THEN NOW() ELSE NULL END)
     RETURNING *`,
    [cliente.id, cliente.whatsapp, template, texto, resultado.status, resultado.link || null, erro]
  );
  return { ...rows[0], razao_social: cliente.razao_social };
}

/** Envio avulso. Body: { cliente_id, template?, texto?, variaveis? } */
router.post('/enviar', async (req, res) => {
  const { cliente_id, template, texto, variaveis } = req.body || {};
  const { rows } = await query('SELECT * FROM clientes WHERE id = $1', [cliente_id]);
  const cliente = rows[0];
  if (!cliente) return res.status(404).json({ erro: 'Cliente nao encontrado.' });
  if (!cliente.whatsapp) return res.status(400).json({ erro: 'Este cliente nao tem WhatsApp cadastrado.' });

  let corpo = texto;
  if (!corpo && template) {
    const t = await query('SELECT corpo FROM templates_msg WHERE chave = $1', [template]);
    if (!t.rows[0]) return res.status(404).json({ erro: 'Template nao encontrado.' });
    corpo = wa.aplicarVariaveis(t.rows[0].corpo, {
      escritorio: ESCRITORIO(),
      cliente: cliente.razao_social,
      responsavel: cliente.responsavel || cliente.nome_fantasia || cliente.razao_social,
      ...(variaveis || {}),
    });
  }
  if (!corpo) return res.status(400).json({ erro: 'Escreva a mensagem ou escolha um template.' });

  res.json(await registrar(cliente, corpo, template || 'avulso'));
});

/**
 * Disparo em lote.
 * Body: { tipo: 'obrigacoes_a_vencer' | 'honorarios_a_vencer' | 'honorarios_atrasados' | 'documentos_do_mes',
 *         dias?: 5, competencia?: '2026-08' }
 */
router.post('/disparo', async (req, res) => {
  const { tipo, dias = 5, competencia } = req.body || {};
  const comp = competencia || new Date().toISOString().slice(0, 7);
  const templates = Object.fromEntries(
    (await query('SELECT chave, corpo FROM templates_msg WHERE ativo = TRUE')).rows.map((t) => [t.chave, t.corpo])
  );
  const resultados = [];

  if (tipo === 'obrigacoes_a_vencer') {
    const { rows } = await query(
      `SELECT o.*, c.id AS cid, c.razao_social, c.whatsapp, c.responsavel, c.nome_fantasia
         FROM obrigacoes o JOIN clientes c ON c.id = o.cliente_id
        WHERE o.status = 'pendente' AND c.whatsapp IS NOT NULL
          AND o.vencimento BETWEEN CURRENT_DATE AND CURRENT_DATE + ($1::text || ' days')::interval
        ORDER BY o.vencimento`,
      [String(dias)]
    );
    for (const r of rows) {
      const texto = wa.aplicarVariaveis(templates.lembrete_obrigacao || '', {
        escritorio: ESCRITORIO(),
        cliente: r.razao_social,
        responsavel: r.responsavel || r.nome_fantasia || r.razao_social,
        obrigacao: r.titulo,
        competencia: r.competencia,
        vencimento: data(r.vencimento),
      });
      resultados.push(await registrar({ id: r.cid, whatsapp: r.whatsapp, razao_social: r.razao_social }, texto, 'lembrete_obrigacao'));
    }
  } else if (tipo === 'honorarios_a_vencer' || tipo === 'honorarios_atrasados') {
    const atraso = tipo === 'honorarios_atrasados';
    const { rows } = await query(
      atraso
        ? `SELECT l.*, c.id AS cid, c.razao_social, c.whatsapp, c.responsavel, c.nome_fantasia
             FROM lancamentos l JOIN clientes c ON c.id = l.cliente_id
            WHERE l.status='aberto' AND l.tipo='receita' AND l.vencimento < CURRENT_DATE
              AND c.whatsapp IS NOT NULL ORDER BY l.vencimento`
        : `SELECT l.*, c.id AS cid, c.razao_social, c.whatsapp, c.responsavel, c.nome_fantasia
             FROM lancamentos l JOIN clientes c ON c.id = l.cliente_id
            WHERE l.status='aberto' AND l.tipo='receita' AND c.whatsapp IS NOT NULL
              AND l.vencimento BETWEEN CURRENT_DATE AND CURRENT_DATE + ($1::text || ' days')::interval
            ORDER BY l.vencimento`,
      atraso ? [] : [String(dias)]
    );
    for (const r of rows) {
      const texto = wa.aplicarVariaveis(templates[atraso ? 'cobranca_atraso' : 'cobranca_honorario'] || '', {
        escritorio: ESCRITORIO(),
        cliente: r.razao_social,
        responsavel: r.responsavel || r.nome_fantasia || r.razao_social,
        competencia: r.competencia || comp,
        valor: brl(r.valor),
        vencimento: data(r.vencimento),
      });
      resultados.push(await registrar({ id: r.cid, whatsapp: r.whatsapp, razao_social: r.razao_social }, texto, atraso ? 'cobranca_atraso' : 'cobranca_honorario'));
    }
  } else if (tipo === 'documentos_do_mes') {
    const { rows } = await query(
      `SELECT * FROM clientes WHERE status='ativo' AND whatsapp IS NOT NULL ORDER BY razao_social`
    );
    for (const c of rows) {
      const texto = wa.aplicarVariaveis(templates.solicitacao_documentos || '', {
        escritorio: ESCRITORIO(),
        cliente: c.razao_social,
        responsavel: c.responsavel || c.nome_fantasia || c.razao_social,
        competencia: comp,
      });
      resultados.push(await registrar(c, texto, 'solicitacao_documentos'));
    }
  } else {
    return res.status(400).json({ erro: 'Tipo de disparo desconhecido.' });
  }

  res.json({
    tipo,
    total: resultados.length,
    enviados: resultados.filter((r) => r.status === 'enviado').length,
    prontos: resultados.filter((r) => r.status === 'pronto').length,
    erros: resultados.filter((r) => r.status === 'erro').length,
    mensagens: resultados,
  });
});

router.patch('/mensagens/:id', async (req, res) => {
  const { rows } = await query(
    `UPDATE mensagens SET status = $1, enviado_em = CASE WHEN $1='enviado' THEN NOW() ELSE enviado_em END
      WHERE id = $2 RETURNING *`,
    [req.body?.status || 'enviado', req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ erro: 'Mensagem nao encontrada.' });
  res.json(rows[0]);
});

module.exports = router;
