/**
 * Camada de envio de WhatsApp com tres modos, definidos por WHATSAPP_PROVIDER:
 *
 *   link      -> nao envia sozinho. Gera um link wa.me com a mensagem pronta.
 *                Zero configuracao, funciona no numero pessoal, envio com 1 clique.
 *   evolution -> Evolution API self-hosted. Envio automatico de verdade.
 *   cloud     -> WhatsApp Cloud API oficial da Meta (exige template aprovado
 *                para iniciar conversa fora da janela de 24h).
 */

function normalizarTelefone(numero) {
  if (!numero) return null;
  let n = String(numero).replace(/\D/g, '');
  if (n.startsWith('0')) n = n.slice(1);
  if (n.length === 10 || n.length === 11) n = '55' + n; // DDD + numero -> acrescenta pais
  return n.length >= 12 ? n : null;
}

function montarLink(telefone, texto) {
  const n = normalizarTelefone(telefone);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

/** Substitui {{variaveis}} no corpo do template. */
function aplicarVariaveis(corpo, vars = {}) {
  return corpo.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, chave) =>
    vars[chave] !== undefined && vars[chave] !== null ? String(vars[chave]) : ''
  );
}

async function enviarEvolution(telefone, texto) {
  const base = (process.env.EVOLUTION_URL || '').replace(/\/$/, '');
  const instancia = process.env.EVOLUTION_INSTANCE;
  const apikey = process.env.EVOLUTION_APIKEY;
  if (!base || !instancia || !apikey) throw new Error('Evolution API sem configuracao (EVOLUTION_URL, EVOLUTION_INSTANCE, EVOLUTION_APIKEY).');

  const resp = await fetch(`${base}/message/sendText/${instancia}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey },
    body: JSON.stringify({ number: normalizarTelefone(telefone), text: texto }),
  });
  const corpo = await resp.text();
  if (!resp.ok) throw new Error(`Evolution API respondeu ${resp.status}: ${corpo.slice(0, 200)}`);
  return { provedor: 'evolution', resposta: corpo.slice(0, 400) };
}

async function enviarCloud(telefone, texto) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  if (!token || !phoneId) throw new Error('Cloud API sem configuracao (WHATSAPP_TOKEN, WHATSAPP_PHONE_ID).');

  const resp = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: normalizarTelefone(telefone),
      type: 'text',
      text: { preview_url: false, body: texto },
    }),
  });
  const corpo = await resp.text();
  if (!resp.ok) throw new Error(`Cloud API respondeu ${resp.status}: ${corpo.slice(0, 200)}`);
  return { provedor: 'cloud', resposta: corpo.slice(0, 400) };
}

/**
 * @returns {{status:'enviado'|'pronto', link?:string, provedor:string}}
 * 'pronto' significa: mensagem gravada e link gerado, falta o clique humano.
 */
async function enviar(telefone, texto) {
  const provider = (process.env.WHATSAPP_PROVIDER || 'link').toLowerCase();
  const numero = normalizarTelefone(telefone);
  if (!numero) throw new Error('Numero de WhatsApp invalido ou ausente no cadastro do cliente.');

  if (provider === 'evolution') {
    const r = await enviarEvolution(numero, texto);
    return { status: 'enviado', provedor: r.provedor };
  }
  if (provider === 'cloud') {
    const r = await enviarCloud(numero, texto);
    return { status: 'enviado', provedor: r.provedor };
  }
  return { status: 'pronto', link: montarLink(numero, texto), provedor: 'link' };
}

module.exports = { enviar, montarLink, normalizarTelefone, aplicarVariaveis };
