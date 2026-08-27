const router = require('express').Router();
const { query } = require('../db');

/**
 * ContaIA - proxy server-side.
 * A chave da Anthropic nunca sai do servidor. O frontend so manda a pergunta
 * e a tarefa; o servidor monta o contexto real vindo do banco.
 */

const MODELO = () => process.env.IA_MODELO || 'claude-sonnet-4-6';

const PERFIL_BASE = `Voce e o assistente tecnico de um escritorio contabil brasileiro.
Responda em portugues do Brasil, com objetividade e vocabulario contabil correto.
Cite a base legal quando ela existir (lei, IN, artigo) e diga claramente quando um
prazo ou aliquota pode ter mudado e precisa de conferencia na fonte oficial.
Nunca invente numero de artigo, aliquota ou prazo: se nao tiver certeza, diga que
precisa ser confirmado. Voce apoia a decisao do contador responsavel, nao a substitui.`;

const TAREFAS = {
  duvida_tecnica: {
    titulo: 'Duvida tecnica',
    sistema: `${PERFIL_BASE}\n\nTarefa: responder duvidas tecnicas de legislacao tributaria, societaria e trabalhista. Estruture em: resposta direta, fundamento, e o que conferir antes de aplicar.`,
  },
  classificar_lancamento: {
    titulo: 'Classificacao contabil',
    sistema: `${PERFIL_BASE}\n\nTarefa: classificar lancamentos. Para cada item informado devolva: historico padronizado, conta de debito e credito sugeridas (com grupo do plano de contas), natureza (custo/despesa/receita/ativo/passivo) e o tratamento fiscal relevante. Se o documento for ambiguo, diga qual informacao falta.`,
  },
  analisar_regime: {
    titulo: 'Analise de regime tributario',
    sistema: `${PERFIL_BASE}\n\nTarefa: comparar regimes tributarios para o perfil informado. Monte o comparativo Simples Nacional x Lucro Presumido x Lucro Real com os pontos que realmente pesam no caso (faturamento, folha, margem, creditos, atividade/anexo). Apresente premissas explicitas e termine com uma recomendacao condicionada, deixando claro que os numeros precisam ser validados com a apuracao real.`,
  },
  redigir_comunicado: {
    titulo: 'Comunicado ao cliente',
    sistema: `${PERFIL_BASE}\n\nTarefa: escrever comunicados para clientes que nao sao contadores. Linguagem simples, sem jargao, tom cordial e direto. Diga o que mudou, o que o cliente precisa fazer e ate quando. No maximo 200 palavras. Nao use emoji.`,
  },
  revisar_obrigacoes: {
    titulo: 'Revisao da carteira',
    sistema: `${PERFIL_BASE}\n\nTarefa: analisar a situacao da carteira do escritorio a partir dos dados fornecidos. Aponte riscos concretos (prazos proximos, atrasos acumulados, concentracao de vencimento, inadimplencia) e sugira uma ordem de ataque para a semana. Seja especifico: cite cliente e obrigacao.`,
  },
};

router.get('/tarefas', (_req, res) =>
  res.json(
    Object.entries(TAREFAS).map(([chave, t]) => ({ chave, titulo: t.titulo }))
  )
);

router.get('/status', (_req, res) =>
  res.json({ configurada: !!process.env.ANTHROPIC_API_KEY, modelo: MODELO() })
);

async function chamarAnthropic(sistema, mensagens, maxTokens = 1600) {
  const chave = process.env.ANTHROPIC_API_KEY;
  if (!chave) {
    const e = new Error('A ContaIA ainda nao esta configurada. Adicione ANTHROPIC_API_KEY no arquivo .env e reinicie o servidor.');
    e.status = 503;
    throw e;
  }

  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': chave,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODELO(),
      max_tokens: maxTokens,
      system: sistema,
      messages: mensagens,
    }),
  });

  if (!resp.ok) {
    const detalhe = await resp.text();
    const e = new Error(`A API da IA respondeu ${resp.status}. ${detalhe.slice(0, 300)}`);
    e.status = 502;
    throw e;
  }
  const dados = await resp.json();
  return (dados.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

/**
 * Body: { tarefa, pergunta, cliente_id?, historico?: [{role, content}] }
 */
router.post('/chat', async (req, res, next) => {
  try {
    const { tarefa, pergunta, cliente_id, historico } = req.body || {};
    if (!pergunta || !String(pergunta).trim()) {
      return res.status(400).json({ erro: 'Escreva a pergunta antes de enviar.' });
    }
    const perfil = TAREFAS[tarefa] || TAREFAS.duvida_tecnica;

    let contexto = '';
    if (cliente_id) {
      const { rows } = await query(
        `SELECT razao_social, cnpj_cpf, regime_tributario, cnae, cidade, uf,
                possui_funcionarios, honorario_mensal FROM clientes WHERE id = $1`,
        [cliente_id]
      );
      if (rows[0]) {
        const c = rows[0];
        contexto =
          `\n\n[Dados do cliente em analise]\n` +
          `Razao social: ${c.razao_social}\nCNPJ/CPF: ${c.cnpj_cpf || 'nao informado'}\n` +
          `Regime: ${c.regime_tributario}\nCNAE: ${c.cnae || 'nao informado'}\n` +
          `Local: ${[c.cidade, c.uf].filter(Boolean).join('/') || 'nao informado'}\n` +
          `Possui funcionarios: ${c.possui_funcionarios ? 'sim' : 'nao'}`;
      }
    }

    const mensagens = [
      ...(Array.isArray(historico) ? historico.slice(-8) : []),
      { role: 'user', content: String(pergunta) + contexto },
    ];

    const texto = await chamarAnthropic(perfil.sistema, mensagens);
    res.json({ tarefa: perfil.titulo, resposta: texto });
  } catch (e) {
    next(e);
  }
});

/** Analise automatica da carteira, com dados reais do banco. */
router.post('/analisar-carteira', async (req, res, next) => {
  try {
    const competencia = req.body?.competencia || new Date().toISOString().slice(0, 7);
    const [obrig, fin, clientes] = await Promise.all([
      query(
        `SELECT c.razao_social, o.titulo, o.competencia, o.vencimento, o.status
           FROM obrigacoes o JOIN clientes c ON c.id = o.cliente_id
          WHERE o.status IN ('pendente','atrasada')
            AND o.vencimento <= CURRENT_DATE + INTERVAL '20 days'
          ORDER BY o.vencimento LIMIT 60`
      ),
      query(
        `SELECT c.razao_social, l.valor, l.vencimento, (CURRENT_DATE - l.vencimento) AS dias
           FROM lancamentos l JOIN clientes c ON c.id = l.cliente_id
          WHERE l.status='aberto' AND l.tipo='receita' AND l.vencimento < CURRENT_DATE
          ORDER BY l.vencimento LIMIT 40`
      ),
      query(`SELECT COUNT(*)::int AS ativos, COALESCE(SUM(honorario_mensal),0) AS mrr
               FROM clientes WHERE status='ativo'`),
    ]);

    const resumo =
      `Competencia de referencia: ${competencia}\n` +
      `Carteira ativa: ${clientes.rows[0].ativos} clientes | honorarios recorrentes: R$ ${Number(clientes.rows[0].mrr).toFixed(2)}\n\n` +
      `OBRIGACOES EM ABERTO ATE 20 DIAS (${obrig.rowCount}):\n` +
      obrig.rows.map((o) => `- ${o.razao_social} | ${o.titulo} | comp ${o.competencia} | vence ${o.vencimento?.toISOString?.().slice(0, 10) || o.vencimento} | ${o.status}`).join('\n') +
      `\n\nHONORARIOS VENCIDOS (${fin.rowCount}):\n` +
      fin.rows.map((f) => `- ${f.razao_social} | R$ ${Number(f.valor).toFixed(2)} | ${f.dias} dias de atraso`).join('\n');

    const texto = await chamarAnthropic(TAREFAS.revisar_obrigacoes.sistema, [
      { role: 'user', content: `Analise a situacao abaixo e monte o plano da semana.\n\n${resumo}` },
    ], 2000);

    res.json({ competencia, resposta: texto });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
