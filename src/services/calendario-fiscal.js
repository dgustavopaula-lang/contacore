/**
 * Calendario fiscal - regras de geracao de obrigacoes acessorias.
 *
 * Cada regra descreve UMA obrigacao recorrente. O gerador combina as regras
 * aplicaveis ao regime do cliente com a competencia escolhida e devolve as
 * obrigacoes ja com a data de vencimento calculada.
 *
 * IMPORTANTE: as datas abaixo seguem a regra geral publicada pela RFB e sao
 * um ponto de partida operacional. Prazos mudam por instrucao normativa,
 * prorrogacao e calendario estadual/municipal. Revise a tabela a cada virada
 * de ano antes de usar em producao.
 *
 * dia          -> dia do mes de vencimento
 * mesOffset    -> quantos meses depois da competencia (1 = mes seguinte)
 * periodicidade-> mensal | trimestral | anual
 * mesesAnual   -> para anual/trimestral: meses (1-12) em que a obrigacao vence
 */

const REGRAS = [
  // ---------- Simples Nacional ----------
  { codigo: 'DAS', titulo: 'DAS - Simples Nacional', esfera: 'Federal', regimes: ['Simples Nacional', 'MEI'], dia: 20, mesOffset: 1, periodicidade: 'mensal' },
  { codigo: 'PGDAS-D', titulo: 'PGDAS-D - Declaracao mensal', esfera: 'Federal', regimes: ['Simples Nacional'], dia: 20, mesOffset: 1, periodicidade: 'mensal' },
  { codigo: 'DEFIS', titulo: 'DEFIS - Declaracao de Informacoes Socioeconomicas', esfera: 'Federal', regimes: ['Simples Nacional'], dia: 31, mesOffset: 0, periodicidade: 'anual', mesesAnual: [3] },
  { codigo: 'DASN-SIMEI', titulo: 'DASN-SIMEI - Declaracao anual do MEI', esfera: 'Federal', regimes: ['MEI'], dia: 31, mesOffset: 0, periodicidade: 'anual', mesesAnual: [5] },

  // ---------- Lucro Presumido / Lucro Real ----------
  { codigo: 'DARF-PIS', titulo: 'DARF PIS', esfera: 'Federal', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 25, mesOffset: 1, periodicidade: 'mensal' },
  { codigo: 'DARF-COFINS', titulo: 'DARF COFINS', esfera: 'Federal', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 25, mesOffset: 1, periodicidade: 'mensal' },
  { codigo: 'EFD-CONTRIB', titulo: 'EFD-Contribuicoes', esfera: 'Federal', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 10, mesOffset: 2, periodicidade: 'mensal' },
  { codigo: 'DCTFWEB', titulo: 'DCTFWeb', esfera: 'Federal', regimes: ['Lucro Presumido', 'Lucro Real', 'Simples Nacional'], dia: 15, mesOffset: 1, periodicidade: 'mensal' },
  { codigo: 'IRPJ-CSLL', titulo: 'IRPJ / CSLL - apuracao trimestral', esfera: 'Federal', regimes: ['Lucro Presumido'], dia: 31, mesOffset: 0, periodicidade: 'trimestral', mesesAnual: [1, 4, 7, 10] },
  { codigo: 'ECD', titulo: 'ECD - Escrituracao Contabil Digital', esfera: 'Federal', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 31, mesOffset: 0, periodicidade: 'anual', mesesAnual: [5] },
  { codigo: 'ECF', titulo: 'ECF - Escrituracao Contabil Fiscal', esfera: 'Federal', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 31, mesOffset: 0, periodicidade: 'anual', mesesAnual: [7] },

  // ---------- Estadual ----------
  { codigo: 'SPED-FISCAL', titulo: 'SPED Fiscal - EFD ICMS/IPI', esfera: 'Estadual', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 15, mesOffset: 1, periodicidade: 'mensal' },
  { codigo: 'GIA-ICMS', titulo: 'GIA / Apuracao de ICMS', esfera: 'Estadual', regimes: ['Lucro Presumido', 'Lucro Real'], dia: 10, mesOffset: 1, periodicidade: 'mensal' },

  // ---------- Folha (so para quem tem funcionarios) ----------
  { codigo: 'ESOCIAL', titulo: 'eSocial - folha mensal', esfera: 'Federal', regimes: ['*'], dia: 15, mesOffset: 1, periodicidade: 'mensal', exigeFuncionarios: true },
  { codigo: 'FGTS', titulo: 'FGTS Digital', esfera: 'Federal', regimes: ['*'], dia: 20, mesOffset: 1, periodicidade: 'mensal', exigeFuncionarios: true },
  { codigo: 'DARF-INSS', titulo: 'DARF INSS - contribuicao previdenciaria', esfera: 'Federal', regimes: ['*'], dia: 20, mesOffset: 1, periodicidade: 'mensal', exigeFuncionarios: true },
  { codigo: 'RAIS-ESOCIAL', titulo: 'RAIS via eSocial', esfera: 'Federal', regimes: ['*'], dia: 31, mesOffset: 0, periodicidade: 'anual', mesesAnual: [3], exigeFuncionarios: true },
  { codigo: 'DIRF-COMPROV', titulo: 'Comprovantes de rendimento (IRPF)', esfera: 'Federal', regimes: ['*'], dia: 28, mesOffset: 0, periodicidade: 'anual', mesesAnual: [2], exigeFuncionarios: true },
];

const FERIADOS_FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25'];

/** Antecipa para o ultimo dia util anterior quando cai em fim de semana ou feriado fixo. */
function ajustarDiaUtil(data) {
  const d = new Date(data.getTime());
  for (let i = 0; i < 10; i++) {
    const diaSemana = d.getUTCDay();
    const mmdd = String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
    if (diaSemana !== 0 && diaSemana !== 6 && !FERIADOS_FIXOS.includes(mmdd)) return d;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return d;
}

function ultimoDiaDoMes(ano, mes) {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/**
 * @param {string} competencia  formato "AAAA-MM"
 * @param {object} cliente      { regime_tributario, possui_funcionarios }
 * @returns {Array} obrigacoes previstas
 */
function gerarParaCliente(competencia, cliente) {
  const [ano, mes] = competencia.split('-').map(Number);
  if (!ano || !mes) throw new Error('Competencia invalida. Use o formato AAAA-MM.');

  const regime = cliente.regime_tributario || 'Simples Nacional';
  const temFuncionarios = !!cliente.possui_funcionarios;
  const saida = [];

  for (const r of REGRAS) {
    const regimeAplica = r.regimes.includes('*') || r.regimes.includes(regime);
    if (!regimeAplica) continue;
    if (r.exigeFuncionarios && !temFuncionarios) continue;

    if (r.periodicidade === 'anual' || r.periodicidade === 'trimestral') {
      // obrigacao anual/trimestral: so entra quando a competencia bate no mes de vencimento
      if (!r.mesesAnual.includes(mes)) continue;
      const dia = Math.min(r.dia, ultimoDiaDoMes(ano, mes));
      const venc = ajustarDiaUtil(new Date(Date.UTC(ano, mes - 1, dia)));
      saida.push(montar(r, competencia, venc));
    } else {
      const alvoMes = mes + (r.mesOffset || 0);
      const anoAlvo = ano + Math.floor((alvoMes - 1) / 12);
      const mesAlvo = ((alvoMes - 1) % 12) + 1;
      const dia = Math.min(r.dia, ultimoDiaDoMes(anoAlvo, mesAlvo));
      const venc = ajustarDiaUtil(new Date(Date.UTC(anoAlvo, mesAlvo - 1, dia)));
      saida.push(montar(r, competencia, venc));
    }
  }
  return saida;
}

function montar(regra, competencia, venc) {
  return {
    codigo: regra.codigo,
    titulo: regra.titulo,
    esfera: regra.esfera,
    competencia,
    vencimento: venc.toISOString().slice(0, 10),
  };
}

module.exports = { REGRAS, gerarParaCliente, ajustarDiaUtil };
