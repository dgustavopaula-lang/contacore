/**
 * Popula o banco com uma carteira de demonstracao.
 * Uso:  npm run seed
 * Apaga clientes existentes antes de inserir (nao roda em producao sem querer).
 */
require('dotenv').config();
const { query, migrate, seedAdmin, pool } = require('../src/db');
const { gerarParaCliente } = require('../src/services/calendario-fiscal');

const CLIENTES = [
  { razao_social: 'Agropecuaria Vale Verde LTDA', nome_fantasia: 'Vale Verde', cnpj_cpf: '12.345.678/0001-90', regime_tributario: 'Lucro Presumido', cnae: '0111-3/01', responsavel: 'Altair', cidade: 'Rio Verde', uf: 'GO', honorario_mensal: 1850, dia_vencimento: 10, possui_funcionarios: true },
  { razao_social: 'Mercado Sao Jorge ME', nome_fantasia: 'Mercado Sao Jorge', cnpj_cpf: '23.456.789/0001-11', regime_tributario: 'Simples Nacional', cnae: '4711-3/02', responsavel: 'Marcia', cidade: 'Goiania', uf: 'GO', honorario_mensal: 690, dia_vencimento: 5, possui_funcionarios: true },
  { razao_social: 'Studio Nexo Design LTDA', nome_fantasia: 'Nexo Design', cnpj_cpf: '34.567.890/0001-22', regime_tributario: 'Simples Nacional', cnae: '7410-2/02', responsavel: 'Camila', cidade: 'Goiania', uf: 'GO', honorario_mensal: 540, dia_vencimento: 10 },
  { razao_social: 'Transportes Cerrado Norte S/A', nome_fantasia: 'Cerrado Norte', cnpj_cpf: '45.678.901/0001-33', regime_tributario: 'Lucro Real', cnae: '4930-2/02', responsavel: 'Clarinaldo', cidade: 'Anapolis', uf: 'GO', honorario_mensal: 4200, dia_vencimento: 15, possui_funcionarios: true },
  { razao_social: 'Joao Pereira Servicos', nome_fantasia: 'JP Manutencao', cnpj_cpf: '56.789.012/0001-44', regime_tributario: 'MEI', cnae: '4321-5/00', responsavel: 'Joao', cidade: 'Jatai', uf: 'GO', honorario_mensal: 180, dia_vencimento: 10 },
  { razao_social: 'Clinica Bem Viver LTDA', nome_fantasia: 'Bem Viver', cnpj_cpf: '67.890.123/0001-55', regime_tributario: 'Lucro Presumido', cnae: '8630-5/01', responsavel: 'Dra. Renata', cidade: 'Goiania', uf: 'GO', honorario_mensal: 2100, dia_vencimento: 20, possui_funcionarios: true },
];

function competencias(n) {
  const saida = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    saida.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return saida;
}

(async () => {
  await migrate();
  await seedAdmin();

  await query('DELETE FROM clientes');
  console.log('[seed] carteira anterior removida');

  const ids = [];
  for (const c of CLIENTES) {
    const chaves = Object.keys(c);
    const { rows } = await query(
      `INSERT INTO clientes (${chaves.join(',')}) VALUES (${chaves.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
      Object.values(c)
    );
    ids.push(rows[0]);
  }
  console.log(`[seed] ${ids.length} clientes inseridos`);

  const comps = competencias(4);
  let obrig = 0;
  let lanc = 0;

  for (const cliente of ids) {
    for (const comp of comps) {
      for (const o of gerarParaCliente(comp, cliente)) {
        const passado = comp !== comps[comps.length - 1];
        const status = passado ? (Math.random() > 0.12 ? 'entregue' : 'atrasada') : 'pendente';
        await query(
          `INSERT INTO obrigacoes (cliente_id, codigo, titulo, esfera, competencia, vencimento, status, protocolo, entregue_em)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $7='entregue' THEN NOW() ELSE NULL END)
           ON CONFLICT DO NOTHING`,
          [cliente.id, o.codigo, o.titulo, o.esfera, o.competencia, o.vencimento, status,
           status === 'entregue' ? String(Math.floor(Math.random() * 9e9)).padStart(10, '0') : null]
        );
        obrig++;
      }

      const [ano, mes] = comp.split('-').map(Number);
      const dia = String(cliente.dia_vencimento).padStart(2, '0');
      const venc = `${ano}-${String(mes).padStart(2, '0')}-${dia}`;
      const ultimo = comp === comps[comps.length - 1];
      const pago = ultimo ? Math.random() > 0.55 : Math.random() > 0.15;
      await query(
        `INSERT INTO lancamentos (cliente_id, descricao, tipo, categoria, competencia, valor, vencimento, status, pagamento, forma_pagamento)
         VALUES ($1,$2,'receita','Honorarios',$3,$4,$5,$6,$7,$8)`,
        [cliente.id, `Honorarios contabeis ${comp}`, comp, cliente.honorario_mensal, venc,
         pago ? 'pago' : 'aberto', pago ? venc : null, pago ? 'Pix' : null]
      );
      lanc++;
    }
  }

  // despesas do escritorio
  for (const comp of comps) {
    const [ano, mes] = comp.split('-').map(Number);
    for (const d of [['Sistema contabil', 480], ['Aluguel da sala', 1200], ['Internet e telefonia', 260]]) {
      await query(
        `INSERT INTO lancamentos (descricao, tipo, categoria, competencia, valor, vencimento, status, pagamento)
         VALUES ($1,'despesa','Custo fixo',$2,$3,$4,'pago',$4)`,
        [d[0], comp, d[1], `${ano}-${String(mes).padStart(2, '0')}-05`]
      );
    }
  }

  console.log(`[seed] ${obrig} obrigacoes e ${lanc} honorarios gerados em ${comps.length} competencias`);
  console.log('[seed] pronto. Rode: npm start');
  await pool.end();
})().catch((e) => { console.error('[seed] falhou:', e.message); process.exit(1); });
