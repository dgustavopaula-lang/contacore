const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { assinar, exigirLogin } = require('../auth');

router.post('/login', async (req, res) => {
  const { email, senha } = req.body || {};
  if (!email || !senha) return res.status(400).json({ erro: 'Informe email e senha.' });

  const { rows } = await query('SELECT * FROM usuarios WHERE email = $1 AND ativo = TRUE', [
    String(email).toLowerCase().trim(),
  ]);
  const usuario = rows[0];
  if (!usuario || !(await bcrypt.compare(senha, usuario.senha_hash))) {
    return res.status(401).json({ erro: 'Email ou senha nao conferem.' });
  }
  res.json({
    token: assinar(usuario),
    usuario: { id: usuario.id, nome: usuario.nome, email: usuario.email, papel: usuario.papel },
  });
});

router.get('/eu', exigirLogin, (req, res) => res.json({ usuario: req.usuario }));

router.post('/usuarios', exigirLogin, async (req, res) => {
  if (req.usuario.papel !== 'admin') return res.status(403).json({ erro: 'Somente o administrador cria usuarios.' });
  const { nome, email, senha, papel } = req.body || {};
  if (!nome || !email || !senha) return res.status(400).json({ erro: 'Informe nome, email e senha.' });
  const hash = await bcrypt.hash(senha, 10);
  try {
    const { rows } = await query(
      'INSERT INTO usuarios (nome, email, senha_hash, papel) VALUES ($1,$2,$3,$4) RETURNING id, nome, email, papel',
      [nome, String(email).toLowerCase().trim(), hash, papel || 'contador']
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ erro: 'Ja existe um usuario com esse email.' });
    throw e;
  }
});

router.get('/usuarios', exigirLogin, async (_req, res) => {
  const { rows } = await query('SELECT id, nome, email, papel, ativo, criado_em FROM usuarios ORDER BY nome');
  res.json(rows);
});

module.exports = router;
