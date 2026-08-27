/* Camada de acesso a API + utilitarios de interface */

const Sessao = {
  get token() { return sessionStorage.getItem('cc_token'); },
  set token(v) { v ? sessionStorage.setItem('cc_token', v) : sessionStorage.removeItem('cc_token'); },
  get usuario() { try { return JSON.parse(sessionStorage.getItem('cc_usuario')); } catch { return null; } },
  set usuario(v) { v ? sessionStorage.setItem('cc_usuario', JSON.stringify(v)) : sessionStorage.removeItem('cc_usuario'); },
  limpar() { sessionStorage.removeItem('cc_token'); sessionStorage.removeItem('cc_usuario'); },
};

async function api(caminho, opcoes = {}) {
  const cfg = { headers: {}, ...opcoes };
  if (Sessao.token) cfg.headers.Authorization = `Bearer ${Sessao.token}`;
  if (cfg.body && !(cfg.body instanceof FormData)) {
    cfg.headers['Content-Type'] = 'application/json';
    cfg.body = JSON.stringify(cfg.body);
  }
  const resp = await fetch(`/api${caminho}`, cfg);
  if (resp.status === 401) {
    Sessao.limpar();
    location.reload();
    throw new Error('Sessao expirada.');
  }
  const texto = await resp.text();
  const dados = texto ? JSON.parse(texto) : null;
  if (!resp.ok) throw new Error(dados?.erro || `Falha na requisicao (${resp.status}).`);
  return dados;
}

/* ---------- formatacao ---------- */
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v) => Number(v || 0).toLocaleString('pt-BR');

function dataBR(d) {
  if (!d) return '—';
  const s = String(d).slice(0, 10);
  const [a, m, dia] = s.split('-');
  return dia ? `${dia}/${m}/${a}` : s;
}

function competenciaAtual() { return new Date().toISOString().slice(0, 7); }

function competenciaBR(c) {
  if (!c) return '—';
  const [a, m] = c.split('-');
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${meses[Number(m) - 1] || m}/${a}`;
}

function diasAte(dataStr) {
  if (!dataStr) return null;
  const alvo = new Date(String(dataStr).slice(0, 10) + 'T00:00:00');
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  return Math.round((alvo - hoje) / 86400000);
}

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- avisos ---------- */
function aviso(texto, tipo = 'ok') {
  const caixa = document.getElementById('avisos');
  const el = document.createElement('div');
  el.className = 'aviso' + (tipo === 'erro' ? ' erro' : '');
  el.textContent = texto;
  caixa.appendChild(el);
  setTimeout(() => el.remove(), 4600);
}

/* ---------- modal ---------- */
const Modal = {
  abrir(titulo, html) {
    document.getElementById('modal-titulo').textContent = titulo;
    document.getElementById('modal-corpo').innerHTML = html;
    document.getElementById('modal').classList.remove('oculto');
  },
  fechar() { document.getElementById('modal').classList.add('oculto'); },
};

document.addEventListener('click', (e) => {
  if (e.target.id === 'modal' || e.target.id === 'modal-fechar') Modal.fechar();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') Modal.fechar(); });

/* ---------- etiquetas de status ---------- */
function etiquetaObrigacao(status, vencimento) {
  if (status === 'entregue') return '<span class="etq etq-verde">entregue</span>';
  const d = diasAte(vencimento);
  if (status === 'atrasada' || d < 0) return `<span class="etq etq-vermelha">atrasada ${Math.abs(d)}d</span>`;
  if (d === 0) return '<span class="etq etq-ambar">vence hoje</span>';
  if (d <= 3) return `<span class="etq etq-ambar">em ${d}d</span>`;
  return `<span class="etq etq-neutra">em ${d}d</span>`;
}

function etiquetaFinanceiro(status, vencimento) {
  if (status === 'pago') return '<span class="etq etq-verde">pago</span>';
  if (status === 'cancelado') return '<span class="etq etq-neutra">cancelado</span>';
  const d = diasAte(vencimento);
  if (d < 0) return `<span class="etq etq-vermelha">vencido ${Math.abs(d)}d</span>`;
  return `<span class="etq etq-ambar">aberto</span>`;
}
