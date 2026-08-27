/* ContaCore — aplicação de página única */

const Estado = { clientes: [], competencia: competenciaAtual() };
const conteudo = () => document.getElementById('conteudo');

/* =======================  LOGIN  ======================= */

async function entrar() {
  const email = document.getElementById('login-email').value.trim();
  const senha = document.getElementById('login-senha').value;
  const erro = document.getElementById('login-erro');
  erro.textContent = '';
  try {
    const r = await api('/auth/login', { method: 'POST', body: { email, senha } });
    Sessao.token = r.token;
    Sessao.usuario = r.usuario;
    iniciarApp();
  } catch (e) {
    erro.textContent = e.message;
  }
}

document.getElementById('btn-entrar').onclick = entrar;
document.getElementById('login-senha').addEventListener('keydown', (e) => e.key === 'Enter' && entrar());
document.getElementById('btn-sair').onclick = () => { Sessao.limpar(); location.reload(); };
document.getElementById('btn-menu').onclick = () => document.getElementById('nav').classList.toggle('aberto');

async function iniciarApp() {
  document.getElementById('tela-login').classList.add('oculto');
  document.getElementById('app').classList.remove('oculto');
  const u = Sessao.usuario || {};
  document.getElementById('usuario-nome').textContent = u.nome || '';
  document.getElementById('usuario-papel').textContent = u.papel || '';
  await carregarClientes();
  if (!location.hash) location.hash = '#/painel';
  rotear();
}

async function carregarClientes() {
  try { Estado.clientes = await api('/clientes'); } catch { Estado.clientes = []; }
}

const opcoesClientes = (sel) =>
  Estado.clientes.map((c) => `<option value="${c.id}" ${String(sel) === String(c.id) ? 'selected' : ''}>${esc(c.razao_social)}</option>`).join('');

/* =======================  ROTEADOR  ======================= */

const ROTAS = {
  painel: telaPainel,
  clientes: telaClientes,
  obrigacoes: telaObrigacoes,
  financeiro: telaFinanceiro,
  documentos: telaDocumentos,
  whatsapp: telaWhatsapp,
  ia: telaIA,
};

function rotear() {
  const rota = (location.hash.replace('#/', '') || 'painel').split('?')[0];
  document.querySelectorAll('#nav a').forEach((a) =>
    a.classList.toggle('ativo', a.dataset.rota === rota));
  document.getElementById('nav').classList.remove('aberto');
  conteudo().innerHTML = '<div class="carregando">Carregando…</div>';
  (ROTAS[rota] || telaPainel)().catch((e) => {
    conteudo().innerHTML = `<div class="vazio"><strong>Não foi possível carregar esta tela</strong>${esc(e.message)}</div>`;
  });
}

window.addEventListener('hashchange', rotear);

/* =======================  PAINEL  ======================= */

async function telaPainel() {
  const d = await api(`/dashboard?competencia=${Estado.competencia}`);

  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div>
        <h2>Painel do escritório</h2>
        <p>Competência ${competenciaBR(d.competencia)} · ${d.carteira.ativos} clientes ativos</p>
      </div>
      <div class="acoes">
        <input type="month" id="painel-comp" value="${Estado.competencia}" style="width:150px">
        <button class="btn btn-secundario" id="btn-gerar-obrig">Gerar obrigações do mês</button>
        <button class="btn btn-primario" id="btn-gerar-hon">Gerar honorários</button>
      </div>
    </div>

    <div class="grade-kpi">
      <div class="kpi destaque">
        <div class="kpi-rotulo">Honorários recorrentes</div>
        <div class="kpi-valor">${brl(d.carteira.mrr)}</div>
        <div class="kpi-nota">${d.carteira.ativos} contratos ativos</div>
      </div>
      <div class="kpi">
        <div class="kpi-rotulo">Recebido no mês</div>
        <div class="kpi-valor">${brl(d.financeiro.recebido_mes)}</div>
        <div class="kpi-nota">${brl(d.financeiro.a_receber)} ainda em aberto</div>
      </div>
      <div class="kpi ${d.financeiro.em_atraso > 0 ? 'alerta' : ''}">
        <div class="kpi-rotulo">Inadimplência</div>
        <div class="kpi-valor">${brl(d.financeiro.em_atraso)}</div>
        <div class="kpi-nota">${d.financeiro.em_atraso_qtd} cobranças vencidas</div>
      </div>
      <div class="kpi ${d.obrigacoes.atrasadas > 0 ? 'atencao' : ''}">
        <div class="kpi-rotulo">Obrigações vencidas</div>
        <div class="kpi-valor">${num(d.obrigacoes.atrasadas)}</div>
        <div class="kpi-nota">${d.obrigacoes.entregues} entregues na competência</div>
      </div>
    </div>

    <div class="cartao trilho">
      <div class="cartao-titulo">Trilho de prazos
        <span class="mudo" style="font-weight:400;font-size:12px">próximos 30 dias</span>
      </div>
      <div class="cartao-sub">Cada haste é um dia. A altura é a quantidade de entregas que caem nele.</div>
      ${montarTrilho(d.trilho)}
      <div class="trilho-legenda">
        <span><i style="background:var(--destaque)"></i>no prazo</span>
        <span><i style="background:var(--atencao)"></i>vence em até 3 dias</span>
        <span><i style="background:var(--alerta)"></i>já vencido</span>
      </div>
    </div>

    <div class="colunas">
      <div class="cartao">
        <div class="cartao-titulo">Fila de entregas</div>
        <div class="cartao-sub">Pendências com vencimento nos próximos 15 dias.</div>
        ${d.proximas.length ? `
        <div class="tabela-caixa">
          <table>
            <thead><tr><th>Cliente</th><th>Obrigação</th><th>Vence</th><th>Situação</th><th></th></tr></thead>
            <tbody>
              ${d.proximas.map((o) => `
                <tr>
                  <td><div class="titulo-linha">${esc(o.razao_social)}</div>
                      <div class="sub-linha">${esc(o.esfera || '')}</div></td>
                  <td>${esc(o.titulo)}<div class="sub-linha">${competenciaBR(o.competencia)}</div></td>
                  <td class="num">${dataBR(o.vencimento)}</td>
                  <td>${etiquetaObrigacao(o.status, o.vencimento)}</td>
                  <td class="acoes-celula">
                    <button class="btn btn-secundario btn-mini" onclick="marcarEntregue(${o.id})">Marcar entregue</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '<div class="vazio"><strong>Nada vencendo nos próximos 15 dias</strong>Gere as obrigações da competência para popular a fila.</div>'}
      </div>

      <div>
        <div class="cartao">
          <div class="cartao-titulo">Receita por competência</div>
          <div class="cartao-sub">Últimos 6 meses lançados.</div>
          ${montarBarras(d.historico)}
        </div>
        <div class="cartao">
          <div class="cartao-titulo">Composição da carteira</div>
          <div class="cartao-sub">Clientes ativos por regime.</div>
          ${d.regimes.map((r) => `
            <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid rgba(47,63,86,.5)">
              <span>${esc(r.regime)}</span><span class="mono">${r.qtd}</span>
            </div>`).join('') || '<p class="mudo">Nenhum cliente cadastrado ainda.</p>'}
        </div>
      </div>
    </div>`;

  document.getElementById('painel-comp').onchange = (e) => {
    Estado.competencia = e.target.value;
    telaPainel();
  };
  document.getElementById('btn-gerar-obrig').onclick = async function () {
    this.disabled = true;
    try {
      const r = await api('/obrigacoes/gerar', { method: 'POST', body: { competencia: Estado.competencia } });
      aviso(`${r.criadas} obrigações criadas para ${r.clientes} clientes.`);
      telaPainel();
    } catch (e) { aviso(e.message, 'erro'); this.disabled = false; }
  };
  document.getElementById('btn-gerar-hon').onclick = async function () {
    this.disabled = true;
    try {
      const r = await api('/financeiro/gerar-honorarios', { method: 'POST', body: { competencia: Estado.competencia } });
      aviso(`${r.criados} cobranças geradas.`);
      telaPainel();
    } catch (e) { aviso(e.message, 'erro'); this.disabled = false; }
  };
}

/** Elemento assinatura: densidade de prazos dia a dia. */
function montarTrilho(dados) {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const mapa = Object.fromEntries((dados || []).map((d) => [String(d.dia).slice(0, 10), d]));
  const dias = [];
  for (let i = -4; i <= 30; i++) {
    const d = new Date(hoje.getTime() + i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    dias.push({ iso, offset: i, dia: d.getDate(), registro: mapa[iso] });
  }
  const maximo = Math.max(1, ...dias.map((d) => d.registro?.qtd || 0));

  const hastes = dias.map((d) => {
    const qtd = d.registro?.qtd || 0;
    const altura = qtd ? Math.max(8, Math.round((qtd / maximo) * 78)) : 2;
    const classe = qtd === 0 ? 'vazia' : d.offset < 0 ? 'alerta' : d.offset <= 3 ? 'atencao' : '';
    return `<div class="trilho-dia ${d.offset === 0 ? 'hoje' : ''}" title="${dataBR(d.iso)} — ${qtd} entrega(s)">
      ${qtd ? `<span class="trilho-qtd">${qtd}</span>` : ''}
      <div class="trilho-barra ${classe}" style="height:${altura}px"></div>
    </div>`;
  }).join('');

  const eixo = dias.map((d) =>
    `<div class="trilho-rotulo ${d.offset === 0 ? 'hoje' : ''}">${d.offset === 0 ? 'hoje' : (d.dia % 5 === 0 || d.dia === 1 ? d.dia : '')}</div>`
  ).join('');

  return `<div class="trilho-pista">${hastes}</div><div class="trilho-eixo">${eixo}</div>`;
}

function montarBarras(historico) {
  if (!historico?.length) return '<p class="mudo">Sem lançamentos ainda.</p>';
  const max = Math.max(1, ...historico.map((h) => Number(h.receita)));
  return `<div class="barras">${historico.map((h) => `
    <div class="barras-item">
      <span class="barras-val">${Number(h.receita) >= 1000 ? (Number(h.receita) / 1000).toFixed(1) + 'k' : Math.round(h.receita)}</span>
      <div class="barras-haste" style="height:${Math.max(3, (Number(h.receita) / max) * 92)}%"></div>
      <span class="barras-rot">${competenciaBR(h.competencia)}</span>
    </div>`).join('')}</div>`;
}

async function marcarEntregue(id) {
  const protocolo = prompt('Número do protocolo (opcional):') || null;
  try {
    await api(`/obrigacoes/${id}`, { method: 'PATCH', body: { status: 'entregue', protocolo } });
    aviso('Obrigação marcada como entregue.');
    rotear();
  } catch (e) { aviso(e.message, 'erro'); }
}

/* =======================  CLIENTES  ======================= */

async function telaClientes() {
  await carregarClientes();
  const lista = Estado.clientes;

  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div><h2>Clientes</h2><p>${lista.length} cadastrados · ${lista.filter(c => c.status === 'ativo').length} ativos</p></div>
      <div class="acoes"><button class="btn btn-primario" onclick="formCliente()">Novo cliente</button></div>
    </div>

    <div class="filtros">
      <div class="campo largo"><label>Buscar</label>
        <input id="f-busca" placeholder="Razão social, fantasia ou CNPJ"></div>
      <div class="campo"><label>Regime</label>
        <select id="f-regime"><option value="">Todos</option>
          ${['Simples Nacional','MEI','Lucro Presumido','Lucro Real','Terceiro Setor'].map(r => `<option>${r}</option>`).join('')}
        </select></div>
      <div class="campo"><label>Situação</label>
        <select id="f-status"><option value="">Todas</option><option value="ativo">Ativo</option><option value="inativo">Inativo</option></select></div>
    </div>

    <div id="lista-clientes"></div>`;

  const desenhar = () => {
    const busca = document.getElementById('f-busca').value.toLowerCase();
    const regime = document.getElementById('f-regime').value;
    const status = document.getElementById('f-status').value;
    const f = lista.filter((c) =>
      (!busca || `${c.razao_social} ${c.nome_fantasia || ''} ${c.cnpj_cpf || ''}`.toLowerCase().includes(busca)) &&
      (!regime || c.regime_tributario === regime) &&
      (!status || c.status === status));

    document.getElementById('lista-clientes').innerHTML = f.length ? `
      <div class="tabela-caixa"><table>
        <thead><tr><th>Cliente</th><th>CNPJ / CPF</th><th>Regime</th><th>Honorário</th><th>Venc.</th><th>Situação</th><th></th></tr></thead>
        <tbody>${f.map((c) => `
          <tr>
            <td><div class="titulo-linha">${esc(c.razao_social)}</div>
                <div class="sub-linha">${esc(c.nome_fantasia || c.cidade || '')}${c.uf ? ' · ' + esc(c.uf) : ''}</div></td>
            <td class="num">${esc(c.cnpj_cpf || '—')}</td>
            <td>${esc(c.regime_tributario)}${c.possui_funcionarios ? '<div class="sub-linha">com folha</div>' : ''}</td>
            <td class="num">${brl(c.honorario_mensal)}</td>
            <td class="num">dia ${c.dia_vencimento}</td>
            <td><span class="etq ${c.status === 'ativo' ? 'etq-verde' : 'etq-neutra'}">${esc(c.status)}</span></td>
            <td class="acoes-celula">
              <button class="btn btn-secundario btn-mini" onclick="formCliente(${c.id})">Editar</button>
              <button class="btn btn-perigo btn-mini" onclick="excluirCliente(${c.id})">Excluir</button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>` :
      '<div class="vazio"><strong>Nenhum cliente encontrado</strong>Ajuste os filtros ou cadastre o primeiro cliente.</div>';
  };

  ['f-busca', 'f-regime', 'f-status'].forEach((id) =>
    document.getElementById(id).addEventListener('input', desenhar));
  desenhar();
}

function formCliente(id) {
  const c = Estado.clientes.find((x) => x.id === id) || {};
  const campo = (nome, rot, tipo = 'text', extra = '') =>
    `<div class="campo"><label>${rot}</label><input name="${nome}" type="${tipo}" value="${esc(c[nome] ?? '')}" ${extra}></div>`;

  Modal.abrir(id ? 'Editar cliente' : 'Novo cliente', `
    <form id="form-cliente">
      <div class="form-grade">
        <div class="campo completo"><label>Razão social *</label>
          <input name="razao_social" required value="${esc(c.razao_social || '')}"></div>
        ${campo('nome_fantasia', 'Nome fantasia')}
        ${campo('cnpj_cpf', 'CNPJ / CPF')}
        <div class="campo"><label>Regime tributário</label>
          <select name="regime_tributario">
            ${['Simples Nacional','MEI','Lucro Presumido','Lucro Real','Terceiro Setor']
              .map(r => `<option ${c.regime_tributario === r ? 'selected' : ''}>${r}</option>`).join('')}
          </select></div>
        <div class="campo"><label>Tipo</label>
          <select name="tipo">${['PJ','PF'].map(t => `<option ${c.tipo === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${campo('cnae', 'CNAE principal')}
        ${campo('inscricao_estadual', 'Inscrição estadual')}
        ${campo('responsavel', 'Pessoa de contato')}
        ${campo('whatsapp', 'WhatsApp', 'text', 'placeholder="62 90000-0000"')}
        ${campo('email', 'E-mail', 'email')}
        ${campo('telefone', 'Telefone')}
        ${campo('cidade', 'Cidade')}
        ${campo('uf', 'UF', 'text', 'maxlength="2"')}
        ${campo('honorario_mensal', 'Honorário mensal (R$)', 'number', 'step="0.01"')}
        ${campo('dia_vencimento', 'Dia de vencimento', 'number', 'min="1" max="28"')}
        <div class="campo"><label>Situação</label>
          <select name="status">${['ativo','inativo'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
        <div class="campo completo linha-check">
          <input type="checkbox" name="possui_funcionarios" id="chk-func" ${c.possui_funcionarios ? 'checked' : ''}>
          <label for="chk-func" style="text-transform:none;letter-spacing:0;font-size:13px;color:var(--texto)">
            Tem funcionários (gera eSocial, FGTS e INSS no calendário)</label>
        </div>
        <div class="campo completo"><label>Observações</label>
          <textarea name="observacoes">${esc(c.observacoes || '')}</textarea></div>
      </div>
      <div class="form-rodape">
        <button type="button" class="btn btn-fantasma" onclick="Modal.fechar()">Cancelar</button>
        <button type="submit" class="btn btn-primario">${id ? 'Salvar alterações' : 'Cadastrar cliente'}</button>
      </div>
    </form>`);

  document.getElementById('form-cliente').onsubmit = async (e) => {
    e.preventDefault();
    const dados = Object.fromEntries(new FormData(e.target));
    dados.possui_funcionarios = e.target.possui_funcionarios.checked;
    dados.honorario_mensal = Number(dados.honorario_mensal || 0);
    dados.dia_vencimento = Number(dados.dia_vencimento || 10);
    try {
      await api(id ? `/clientes/${id}` : '/clientes', { method: id ? 'PUT' : 'POST', body: dados });
      Modal.fechar();
      aviso(id ? 'Cliente atualizado.' : 'Cliente cadastrado.');
      telaClientes();
    } catch (err) { aviso(err.message, 'erro'); }
  };
}

async function excluirCliente(id) {
  if (!confirm('Excluir este cliente apaga também suas obrigações, documentos e cobranças. Continuar?')) return;
  try { await api(`/clientes/${id}`, { method: 'DELETE' }); aviso('Cliente excluído.'); telaClientes(); }
  catch (e) { aviso(e.message, 'erro'); }
}

/* =======================  OBRIGAÇÕES  ======================= */

async function telaObrigacoes() {
  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div><h2>Obrigações acessórias</h2><p>Calendário fiscal gerado a partir do regime de cada cliente.</p></div>
      <div class="acoes">
        <button class="btn btn-secundario" id="btn-atrasos">Reprocessar atrasos</button>
        <button class="btn btn-primario" id="btn-gerar">Gerar competência</button>
      </div>
    </div>

    <div class="filtros">
      <div class="campo"><label>Competência</label><input type="month" id="o-comp" value="${Estado.competencia}"></div>
      <div class="campo"><label>Situação</label>
        <select id="o-status"><option value="">Todas</option>
          <option value="pendente">Pendente</option><option value="atrasada">Atrasada</option><option value="entregue">Entregue</option>
        </select></div>
      <div class="campo largo"><label>Cliente</label>
        <select id="o-cliente"><option value="">Todos</option>${opcoesClientes()}</select></div>
    </div>
    <div id="lista-obrig"></div>`;

  const buscar = async () => {
    const params = new URLSearchParams();
    const comp = document.getElementById('o-comp').value;
    const st = document.getElementById('o-status').value;
    const cli = document.getElementById('o-cliente').value;
    if (comp) params.set('competencia', comp);
    if (st) params.set('status', st);
    if (cli) params.set('cliente_id', cli);

    const lista = await api(`/obrigacoes?${params}`);
    document.getElementById('lista-obrig').innerHTML = lista.length ? `
      <div class="tabela-caixa"><table>
        <thead><tr><th>Vence</th><th>Cliente</th><th>Obrigação</th><th>Esfera</th><th>Situação</th><th>Protocolo</th><th></th></tr></thead>
        <tbody>${lista.map((o) => `
          <tr>
            <td class="num">${dataBR(o.vencimento)}</td>
            <td>${esc(o.razao_social)}</td>
            <td><div class="titulo-linha">${esc(o.titulo)}</div>
                <div class="sub-linha">${esc(o.codigo || '')} · ${competenciaBR(o.competencia)}</div></td>
            <td class="mudo">${esc(o.esfera || '')}</td>
            <td>${etiquetaObrigacao(o.status, o.vencimento)}</td>
            <td class="num mudo">${esc(o.protocolo || '—')}</td>
            <td class="acoes-celula">
              ${o.status !== 'entregue' ? `<button class="btn btn-secundario btn-mini" onclick="marcarEntregue(${o.id})">Entregar</button>` : ''}
              ${o.whatsapp ? `<button class="btn btn-fantasma btn-mini" onclick="lembrarObrigacao(${o.cliente_id},'${esc(o.titulo)}','${o.competencia}','${dataBR(o.vencimento)}')">Avisar</button>` : ''}
            </td>
          </tr>`).join('')}</tbody>
      </table></div>` :
      '<div class="vazio"><strong>Nenhuma obrigação nesta competência</strong>Use “Gerar competência” para montar o calendário de todos os clientes ativos.</div>';
  };

  ['o-comp', 'o-status', 'o-cliente'].forEach((id) =>
    document.getElementById(id).addEventListener('change', buscar));

  document.getElementById('btn-gerar').onclick = async function () {
    const comp = document.getElementById('o-comp').value;
    this.disabled = true;
    try {
      const r = await api('/obrigacoes/gerar', { method: 'POST', body: { competencia: comp } });
      aviso(`${r.criadas} criadas · ${r.ja_existiam} já existiam.`);
      buscar();
    } catch (e) { aviso(e.message, 'erro'); }
    this.disabled = false;
  };
  document.getElementById('btn-atrasos').onclick = async () => {
    const r = await api('/obrigacoes/reprocessar-atrasos', { method: 'POST' });
    aviso(`${r.marcadas} obrigações marcadas como atrasadas.`);
    buscar();
  };
  buscar();
}

async function lembrarObrigacao(clienteId, titulo, competencia, vencimento) {
  try {
    const r = await api('/whatsapp/enviar', {
      method: 'POST',
      body: { cliente_id: clienteId, template: 'lembrete_obrigacao', variaveis: { obrigacao: titulo, competencia, vencimento } },
    });
    tratarEnvio(r);
  } catch (e) { aviso(e.message, 'erro'); }
}

function tratarEnvio(m) {
  if (m.status === 'enviado') return aviso('Mensagem enviada pelo WhatsApp.');
  if (m.status === 'pronto' && m.link) { window.open(m.link, '_blank'); return aviso('WhatsApp aberto com a mensagem pronta.'); }
  aviso(m.erro || 'Não foi possível preparar a mensagem.', 'erro');
}

/* =======================  HONORÁRIOS  ======================= */

async function telaFinanceiro() {
  const resumo = await api(`/financeiro/resumo?competencia=${Estado.competencia}`);

  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div><h2>Honorários</h2><p>Cobranças, recebimentos e inadimplência da carteira.</p></div>
      <div class="acoes">
        <input type="month" id="fin-comp" value="${Estado.competencia}" style="width:150px">
        <button class="btn btn-secundario" id="btn-hon">Gerar cobranças do mês</button>
        <button class="btn btn-primario" onclick="formLancamento()">Novo lançamento</button>
      </div>
    </div>

    <div class="grade-kpi">
      ${['aberto','pago'].map((st) => {
        const linha = resumo.porStatus.find((r) => r.tipo === 'receita' && r.status === st);
        return `<div class="kpi ${st === 'pago' ? 'destaque' : ''}">
          <div class="kpi-rotulo">${st === 'pago' ? 'Recebido' : 'A receber'} · ${competenciaBR(resumo.competencia)}</div>
          <div class="kpi-valor">${brl(linha?.total)}</div>
          <div class="kpi-nota">${linha?.qtd || 0} lançamentos</div></div>`;
      }).join('')}
      <div class="kpi ${resumo.inadimplentes.length ? 'alerta' : ''}">
        <div class="kpi-rotulo">Vencidos</div>
        <div class="kpi-valor">${brl(resumo.inadimplentes.reduce((s, i) => s + Number(i.valor), 0))}</div>
        <div class="kpi-nota">${resumo.inadimplentes.length} cobranças</div>
      </div>
      <div class="kpi">
        <div class="kpi-rotulo">Despesas do mês</div>
        <div class="kpi-valor">${brl(resumo.porStatus.filter(r => r.tipo === 'despesa').reduce((s, r) => s + Number(r.total), 0))}</div>
        <div class="kpi-nota">custo do escritório</div>
      </div>
    </div>

    ${resumo.inadimplentes.length ? `
    <div class="cartao">
      <div class="cartao-titulo">Em atraso
        <button class="btn btn-secundario btn-mini" id="btn-cobrar-todos">Cobrar todos no WhatsApp</button>
      </div>
      <div class="cartao-sub">Cobranças de honorário que passaram do vencimento.</div>
      <div class="tabela-caixa"><table>
        <thead><tr><th>Cliente</th><th>Competência</th><th>Venceu</th><th>Atraso</th><th>Valor</th><th></th></tr></thead>
        <tbody>${resumo.inadimplentes.map((i) => `
          <tr>
            <td class="titulo-linha">${esc(i.razao_social)}</td>
            <td>${competenciaBR(i.competencia)}</td>
            <td class="num">${dataBR(i.vencimento)}</td>
            <td class="num" style="color:var(--alerta)">${i.dias_atraso} dias</td>
            <td class="num">${brl(i.valor)}</td>
            <td class="acoes-celula">
              <button class="btn btn-secundario btn-mini" onclick="baixarLancamento(${i.id})">Dar baixa</button>
              <button class="btn btn-fantasma btn-mini" onclick="cobrar(${i.cliente_id},'${i.competencia}','${brl(i.valor)}','${dataBR(i.vencimento)}')">Cobrar</button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>
    </div>` : ''}

    <div id="lista-lanc"></div>`;

  const listar = async () => {
    const comp = document.getElementById('fin-comp').value;
    const lista = await api(`/financeiro?competencia=${comp}`);
    document.getElementById('lista-lanc').innerHTML = `
      <div class="cartao-titulo" style="margin-bottom:10px">Lançamentos de ${competenciaBR(comp)}</div>
      ${lista.length ? `<div class="tabela-caixa"><table>
        <thead><tr><th>Vencimento</th><th>Cliente</th><th>Descrição</th><th>Tipo</th><th>Valor</th><th>Situação</th><th></th></tr></thead>
        <tbody>${lista.map((l) => `
          <tr>
            <td class="num">${dataBR(l.vencimento)}</td>
            <td>${esc(l.razao_social || '—')}</td>
            <td>${esc(l.descricao)}<div class="sub-linha">${esc(l.categoria || '')}</div></td>
            <td><span class="etq ${l.tipo === 'receita' ? 'etq-verde' : 'etq-neutra'}">${esc(l.tipo)}</span></td>
            <td class="num">${brl(l.valor)}</td>
            <td>${etiquetaFinanceiro(l.status, l.vencimento)}</td>
            <td class="acoes-celula">
              ${l.status !== 'pago' ? `<button class="btn btn-secundario btn-mini" onclick="baixarLancamento(${l.id})">Dar baixa</button>` : ''}
              <a class="btn btn-fantasma btn-mini" href="/api/financeiro/${l.id}/recibo.pdf?t=${encodeURIComponent(Sessao.token)}" target="_blank">Recibo</a>
              <button class="btn btn-perigo btn-mini" onclick="excluirLancamento(${l.id})">Excluir</button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>` : '<div class="vazio"><strong>Sem lançamentos nesta competência</strong>Gere as cobranças do mês ou lance manualmente.</div>'}`;
  };

  document.getElementById('fin-comp').onchange = (e) => { Estado.competencia = e.target.value; telaFinanceiro(); };
  document.getElementById('btn-hon').onclick = async function () {
    this.disabled = true;
    try {
      const r = await api('/financeiro/gerar-honorarios', { method: 'POST', body: { competencia: document.getElementById('fin-comp').value } });
      aviso(`${r.criados} cobranças geradas.`); telaFinanceiro();
    } catch (e) { aviso(e.message, 'erro'); this.disabled = false; }
  };
  const btnCobrar = document.getElementById('btn-cobrar-todos');
  if (btnCobrar) btnCobrar.onclick = async () => {
    const r = await api('/whatsapp/disparo', { method: 'POST', body: { tipo: 'honorarios_atrasados' } });
    aviso(`${r.total} mensagens preparadas. Veja em WhatsApp › Fila.`);
  };
  listar();
}

async function baixarLancamento(id) {
  const forma = prompt('Forma de pagamento (Pix, transferência, boleto…):', 'Pix');
  if (forma === null) return;
  try {
    await api(`/financeiro/${id}`, { method: 'PATCH', body: { status: 'pago', forma_pagamento: forma } });
    aviso('Baixa registrada.'); telaFinanceiro();
  } catch (e) { aviso(e.message, 'erro'); }
}

async function excluirLancamento(id) {
  if (!confirm('Excluir este lançamento?')) return;
  await api(`/financeiro/${id}`, { method: 'DELETE' });
  aviso('Lançamento excluído.'); telaFinanceiro();
}

async function cobrar(clienteId, competencia, valor, vencimento) {
  try {
    const r = await api('/whatsapp/enviar', {
      method: 'POST',
      body: { cliente_id: clienteId, template: 'cobranca_atraso', variaveis: { competencia, valor, vencimento } },
    });
    tratarEnvio(r);
  } catch (e) { aviso(e.message, 'erro'); }
}

function formLancamento() {
  Modal.abrir('Novo lançamento', `
    <form id="form-lanc">
      <div class="form-grade">
        <div class="campo completo"><label>Cliente</label>
          <select name="cliente_id"><option value="">Sem vínculo (despesa do escritório)</option>${opcoesClientes()}</select></div>
        <div class="campo completo"><label>Descrição *</label><input name="descricao" required></div>
        <div class="campo"><label>Tipo</label>
          <select name="tipo"><option value="receita">Receita</option><option value="despesa">Despesa</option></select></div>
        <div class="campo"><label>Categoria</label>
          <select name="categoria">${['Honorarios','Servico avulso','Abertura de empresa','Imposto','Software','Aluguel','Pessoal','Outros'].map(c => `<option>${c}</option>`).join('')}</select></div>
        <div class="campo"><label>Valor (R$) *</label><input name="valor" type="number" step="0.01" required></div>
        <div class="campo"><label>Vencimento *</label><input name="vencimento" type="date" required value="${new Date().toISOString().slice(0,10)}"></div>
        <div class="campo"><label>Competência</label><input name="competencia" type="month" value="${Estado.competencia}"></div>
        <div class="campo completo"><label>Observações</label><textarea name="observacoes"></textarea></div>
      </div>
      <div class="form-rodape">
        <button type="button" class="btn btn-fantasma" onclick="Modal.fechar()">Cancelar</button>
        <button type="submit" class="btn btn-primario">Lançar</button>
      </div>
    </form>`);

  document.getElementById('form-lanc').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    d.valor = Number(d.valor);
    try { await api('/financeiro', { method: 'POST', body: d }); Modal.fechar(); aviso('Lançamento criado.'); telaFinanceiro(); }
    catch (err) { aviso(err.message, 'erro'); }
  };
}

/* =======================  DOCUMENTOS  ======================= */

async function telaDocumentos() {
  const categorias = await api('/documentos/categorias');

  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div><h2>Documentos</h2><p>Dossiê digital por cliente e competência.</p></div>
      <div class="acoes">
        <button class="btn btn-secundario" id="btn-pedir-docs">Pedir documentos do mês</button>
        <button class="btn btn-primario" onclick="formDocumento()">Anexar documento</button>
      </div>
    </div>

    <div class="filtros">
      <div class="campo largo"><label>Cliente</label>
        <select id="d-cliente"><option value="">Todos</option>${opcoesClientes()}</select></div>
      <div class="campo"><label>Categoria</label>
        <select id="d-cat"><option value="">Todas</option>${categorias.map(c => `<option>${c}</option>`).join('')}</select></div>
      <div class="campo"><label>Competência</label><input type="month" id="d-comp"></div>
    </div>
    <div id="lista-docs"></div>`;

  const listar = async () => {
    const p = new URLSearchParams();
    const cli = document.getElementById('d-cliente').value;
    const cat = document.getElementById('d-cat').value;
    const comp = document.getElementById('d-comp').value;
    if (cli) p.set('cliente_id', cli);
    if (cat) p.set('categoria', cat);
    if (comp) p.set('competencia', comp);

    const lista = await api(`/documentos?${p}`);
    document.getElementById('lista-docs').innerHTML = lista.length ? `
      <div class="tabela-caixa"><table>
        <thead><tr><th>Documento</th><th>Cliente</th><th>Categoria</th><th>Competência</th><th>Situação</th><th>Recebido</th><th></th></tr></thead>
        <tbody>${lista.map((d) => `
          <tr>
            <td><div class="titulo-linha">${esc(d.titulo)}</div>
                <div class="sub-linha">${d.tamanho ? (d.tamanho / 1024).toFixed(0) + ' KB' : 'sem arquivo'}</div></td>
            <td>${esc(d.razao_social || '—')}</td>
            <td>${esc(d.categoria)}</td>
            <td>${competenciaBR(d.competencia)}</td>
            <td><span class="etq ${d.status === 'recebido' ? 'etq-verde' : d.status === 'solicitado' ? 'etq-ambar' : 'etq-neutra'}">${esc(d.status)}</span></td>
            <td class="num mudo">${dataBR(d.criado_em)}</td>
            <td class="acoes-celula">
              ${d.arquivo_path ? `<a class="btn btn-secundario btn-mini" href="/api/documentos/${d.id}/arquivo" onclick="return baixarComToken(event, ${d.id})">Baixar</a>` : ''}
              <button class="btn btn-perigo btn-mini" onclick="excluirDocumento(${d.id})">Excluir</button>
            </td>
          </tr>`).join('')}</tbody>
      </table></div>` :
      '<div class="vazio"><strong>Nenhum documento arquivado</strong>Anexe notas, extratos e guias para montar o dossiê do cliente.</div>';
  };

  ['d-cliente', 'd-cat', 'd-comp'].forEach((id) => document.getElementById(id).addEventListener('change', listar));
  document.getElementById('btn-pedir-docs').onclick = async () => {
    if (!confirm('Preparar a solicitação de documentos para todos os clientes ativos com WhatsApp?')) return;
    const r = await api('/whatsapp/disparo', { method: 'POST', body: { tipo: 'documentos_do_mes', competencia: Estado.competencia } });
    aviso(`${r.total} mensagens preparadas. Veja em WhatsApp › Fila.`);
  };
  listar();
}

/* download precisa do cabeçalho de autorização */
async function baixarComToken(ev, id) {
  ev.preventDefault();
  try {
    const resp = await fetch(`/api/documentos/${id}/arquivo`, { headers: { Authorization: `Bearer ${Sessao.token}` } });
    if (!resp.ok) throw new Error('Arquivo indisponível.');
    const blob = await resp.blob();
    const nome = (resp.headers.get('content-disposition') || '').match(/filename="?([^"]+)"?/)?.[1] || 'documento';
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: nome });
    a.click(); URL.revokeObjectURL(url);
  } catch (e) { aviso(e.message, 'erro'); }
  return false;
}

function formDocumento() {
  Modal.abrir('Anexar documento', `
    <form id="form-doc">
      <div class="form-grade">
        <div class="campo completo"><label>Cliente</label>
          <select name="cliente_id">${opcoesClientes()}</select></div>
        <div class="campo completo"><label>Título</label><input name="titulo" placeholder="Ex.: Extrato Banco do Brasil — agosto"></div>
        <div class="campo"><label>Categoria</label>
          <select name="categoria">${['Nota fiscal','Extrato bancario','Comprovante','Guia paga','Contrato social','Folha de pagamento','Balancete','Declaracao','Procuracao','Outros'].map(c => `<option>${c}</option>`).join('')}</select></div>
        <div class="campo"><label>Competência</label><input name="competencia" type="month" value="${Estado.competencia}"></div>
        <div class="campo completo"><label>Arquivo (PDF, imagem, XML, planilha — até 25 MB)</label>
          <input name="arquivo" type="file"></div>
      </div>
      <div class="form-rodape">
        <button type="button" class="btn btn-fantasma" onclick="Modal.fechar()">Cancelar</button>
        <button type="submit" class="btn btn-primario">Arquivar</button>
      </div>
    </form>`);

  document.getElementById('form-doc').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/documentos', { method: 'POST', body: new FormData(e.target) });
      Modal.fechar(); aviso('Documento arquivado.'); telaDocumentos();
    } catch (err) { aviso(err.message, 'erro'); }
  };
}

async function excluirDocumento(id) {
  if (!confirm('Excluir este documento?')) return;
  await api(`/documentos/${id}`, { method: 'DELETE' });
  aviso('Documento excluído.'); telaDocumentos();
}

/* =======================  WHATSAPP  ======================= */

async function telaWhatsapp() {
  const [cfg, templates, mensagens] = await Promise.all([
    api('/whatsapp/config'), api('/whatsapp/templates'), api('/whatsapp/mensagens'),
  ]);

  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div><h2>WhatsApp</h2>
        <p>Modo <strong>${cfg.provedor}</strong> — ${cfg.automatico
          ? 'as mensagens saem automaticamente.'
          : 'as mensagens são preparadas e abertas no WhatsApp com um clique.'}</p></div>
    </div>

    <div class="cartao">
      <div class="cartao-titulo">Disparos</div>
      <div class="cartao-sub">Cada disparo monta a mensagem com os dados reais de cada cliente.</div>
      <div class="acoes">
        <button class="btn btn-primario" onclick="disparar('obrigacoes_a_vencer')">Lembrar obrigações (5 dias)</button>
        <button class="btn btn-secundario" onclick="disparar('honorarios_a_vencer')">Avisar honorários a vencer</button>
        <button class="btn btn-secundario" onclick="disparar('honorarios_atrasados')">Cobrar atrasados</button>
        <button class="btn btn-secundario" onclick="disparar('documentos_do_mes')">Pedir documentos do mês</button>
      </div>
    </div>

    <div class="colunas">
      <div class="cartao">
        <div class="cartao-titulo">Fila de mensagens</div>
        <div class="cartao-sub">Últimas 200. “Pronta” significa que falta só o clique de envio.</div>
        ${mensagens.length ? `<div class="tabela-caixa"><table>
          <thead><tr><th>Cliente</th><th>Template</th><th>Situação</th><th></th></tr></thead>
          <tbody>${mensagens.map((m) => `
            <tr>
              <td><div class="titulo-linha">${esc(m.razao_social || '—')}</div>
                  <div class="sub-linha num">${esc(m.telefone || '')}</div></td>
              <td class="mudo">${esc(m.template || '')}</td>
              <td><span class="etq ${m.status === 'enviado' ? 'etq-verde' : m.status === 'erro' ? 'etq-vermelha' : 'etq-ambar'}">${esc(m.status)}</span></td>
              <td class="acoes-celula">
                <button class="btn btn-fantasma btn-mini" onclick="verMensagem(${m.id})">Ver</button>
                ${m.link ? `<a class="btn btn-secundario btn-mini" href="${esc(m.link)}" target="_blank" onclick="marcarEnviada(${m.id})">Abrir</a>` : ''}
              </td>
            </tr>`).join('')}</tbody>
        </table></div>` : '<div class="vazio"><strong>Fila vazia</strong>Use um dos disparos acima para começar.</div>'}
      </div>

      <div class="cartao">
        <div class="cartao-titulo">Modelos de mensagem</div>
        <div class="cartao-sub">Variáveis disponíveis: {{escritorio}} {{cliente}} {{responsavel}} {{competencia}} {{vencimento}} {{valor}} {{obrigacao}} {{protocolo}}</div>
        ${templates.map((t) => `
          <div style="padding:10px 0;border-bottom:1px solid rgba(47,63,86,.5)">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <strong style="font-size:13px">${esc(t.titulo)}</strong>
              <button class="btn btn-fantasma btn-mini" onclick="editarTemplate('${t.chave}')">Editar</button>
            </div>
            <p class="sub-linha" style="margin-top:4px">${esc(t.corpo.slice(0, 110))}…</p>
          </div>`).join('')}
      </div>
    </div>`;

  window.__templates = templates;
  window.__mensagens = mensagens;
}

async function disparar(tipo) {
  try {
    const r = await api('/whatsapp/disparo', { method: 'POST', body: { tipo, dias: 5, competencia: Estado.competencia } });
    aviso(`${r.total} mensagens · ${r.enviados} enviadas · ${r.prontos} prontas · ${r.erros} com erro.`);
    telaWhatsapp();
  } catch (e) { aviso(e.message, 'erro'); }
}

function verMensagem(id) {
  const m = (window.__mensagens || []).find((x) => x.id === id);
  if (!m) return;
  Modal.abrir(`Mensagem para ${m.razao_social || 'cliente'}`, `
    <pre style="white-space:pre-wrap;font-family:var(--corpo);font-size:13.5px;line-height:1.65">${esc(m.conteudo)}</pre>
    ${m.erro ? `<p class="erro-inline" style="margin-top:12px">${esc(m.erro)}</p>` : ''}
    <div class="form-rodape">
      ${m.link ? `<a class="btn btn-primario" href="${esc(m.link)}" target="_blank">Abrir no WhatsApp</a>` : ''}
      <button class="btn btn-fantasma" onclick="Modal.fechar()">Fechar</button>
    </div>`);
}

async function marcarEnviada(id) {
  try { await api(`/whatsapp/mensagens/${id}`, { method: 'PATCH', body: { status: 'enviado' } }); } catch {}
}

function editarTemplate(chave) {
  const t = (window.__templates || []).find((x) => x.chave === chave);
  if (!t) return;
  Modal.abrir(`Editar: ${t.titulo}`, `
    <form id="form-tpl">
      <div class="campo"><label>Título</label><input name="titulo" value="${esc(t.titulo)}"></div>
      <div class="campo" style="margin-top:12px"><label>Corpo</label>
        <textarea name="corpo" style="min-height:200px">${esc(t.corpo)}</textarea></div>
      <div class="form-rodape">
        <button type="button" class="btn btn-fantasma" onclick="Modal.fechar()">Cancelar</button>
        <button type="submit" class="btn btn-primario">Salvar modelo</button>
      </div>
    </form>`);
  document.getElementById('form-tpl').onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    await api(`/whatsapp/templates/${chave}`, { method: 'PUT', body: d });
    Modal.fechar(); aviso('Modelo salvo.'); telaWhatsapp();
  };
}

/* =======================  CONTA IA  ======================= */

async function telaIA() {
  const [tarefas, status] = await Promise.all([api('/ia/tarefas'), api('/ia/status')]);

  conteudo().innerHTML = `
    <div class="pagina-topo">
      <div><h2>ContaIA</h2>
        <p>${status.configurada
          ? `Assistente técnico do escritório · modelo ${esc(status.modelo)}`
          : 'Sem chave configurada. Adicione ANTHROPIC_API_KEY no arquivo .env e reinicie o servidor.'}</p></div>
      <div class="acoes">
        <button class="btn btn-secundario" id="btn-analisar" ${status.configurada ? '' : 'disabled'}>Analisar minha carteira</button>
      </div>
    </div>

    <div class="cartao">
      <div class="filtros" style="margin-bottom:12px">
        <div class="campo"><label>Tarefa</label>
          <select id="ia-tarefa">${tarefas.map(t => `<option value="${t.chave}">${esc(t.titulo)}</option>`).join('')}</select></div>
        <div class="campo largo"><label>Cliente em análise (opcional)</label>
          <select id="ia-cliente"><option value="">Nenhum</option>${opcoesClientes()}</select></div>
      </div>

      <div class="ia-fluxo" id="ia-fluxo">
        <div class="ia-balao maquina">
          <div class="ia-autor">ContaIA</div>Escolha a tarefa, opcionalmente vincule um cliente e escreva sua pergunta. Quando você vincula um cliente, eu recebo o regime, o CNAE e a situação de folha dele junto com a pergunta.</div>
      </div>

      <div style="display:flex;gap:10px;margin-top:16px;align-items:flex-end">
        <textarea id="ia-pergunta" placeholder="Ex.: cliente do Simples, anexo III, faturou 480 mil no ano. Compensa migrar para Lucro Presumido?" style="min-height:80px" ${status.configurada ? '' : 'disabled'}></textarea>
        <button class="btn btn-primario" id="btn-perguntar" ${status.configurada ? '' : 'disabled'} style="height:44px">Perguntar</button>
      </div>
      <p class="mudo" style="font-size:11.5px;margin-top:10px">
        A resposta é apoio à decisão. Confira prazos e alíquotas na fonte oficial antes de aplicar — a responsabilidade técnica continua sendo do contador.</p>
    </div>`;

  const historico = [];

  const perguntar = async () => {
    const campo = document.getElementById('ia-pergunta');
    const pergunta = campo.value.trim();
    if (!pergunta) return;
    const fluxo = document.getElementById('ia-fluxo');

    fluxo.insertAdjacentHTML('beforeend',
      `<div class="ia-balao usuario"><div class="ia-autor">Você</div>${esc(pergunta)}</div>`);
    campo.value = '';
    fluxo.insertAdjacentHTML('beforeend',
      `<div class="ia-balao maquina" id="ia-esperando"><div class="ia-autor">ContaIA</div>Consultando…</div>`);
    fluxo.scrollTop = fluxo.scrollHeight;

    try {
      const r = await api('/ia/chat', {
        method: 'POST',
        body: {
          tarefa: document.getElementById('ia-tarefa').value,
          cliente_id: document.getElementById('ia-cliente').value || null,
          pergunta, historico,
        },
      });
      historico.push({ role: 'user', content: pergunta }, { role: 'assistant', content: r.resposta });
      document.getElementById('ia-esperando').outerHTML =
        `<div class="ia-balao maquina"><div class="ia-autor">ContaIA · ${esc(r.tarefa)}</div>${esc(r.resposta)}</div>`;
    } catch (e) {
      document.getElementById('ia-esperando').outerHTML =
        `<div class="ia-balao maquina" style="border-color:rgba(239,68,68,.35)"><div class="ia-autor">Falhou</div>${esc(e.message)}</div>`;
    }
    fluxo.scrollTop = fluxo.scrollHeight;
  };

  document.getElementById('btn-perguntar').onclick = perguntar;
  document.getElementById('ia-pergunta').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) perguntar();
  });

  document.getElementById('btn-analisar').onclick = async function () {
    this.disabled = true; this.textContent = 'Analisando…';
    const fluxo = document.getElementById('ia-fluxo');
    try {
      const r = await api('/ia/analisar-carteira', { method: 'POST', body: { competencia: Estado.competencia } });
      fluxo.insertAdjacentHTML('beforeend',
        `<div class="ia-balao maquina"><div class="ia-autor">Plano da semana · ${competenciaBR(r.competencia)}</div>${esc(r.resposta)}</div>`);
      fluxo.scrollTop = fluxo.scrollHeight;
    } catch (e) { aviso(e.message, 'erro'); }
    this.disabled = false; this.textContent = 'Analisar minha carteira';
  };
}

/* =======================  BOOT  ======================= */

if (Sessao.token) {
  api('/auth/eu').then(iniciarApp).catch(() => Sessao.limpar());
}
