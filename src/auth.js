const jwt = require('jsonwebtoken');

const SEGREDO = () => process.env.JWT_SECRET || 'contacore-dev-secret';

function assinar(usuario) {
  return jwt.sign(
    { id: usuario.id, nome: usuario.nome, email: usuario.email, papel: usuario.papel },
    SEGREDO(),
    { expiresIn: process.env.JWT_EXPIRES || '8h' }
  );
}

function exigirLogin(req, res, next) {
  const header = req.headers.authorization || '';
  // o query ?t= existe para downloads abertos em nova aba (PDF), onde o
  // navegador nao envia cabecalho Authorization
  const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.t || null;
  if (!token) return res.status(401).json({ erro: 'Sessao nao encontrada. Entre novamente.' });
  try {
    req.usuario = jwt.verify(token, SEGREDO());
    next();
  } catch {
    res.status(401).json({ erro: 'Sessao expirada. Entre novamente.' });
  }
}

module.exports = { assinar, exigirLogin };
