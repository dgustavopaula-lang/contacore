require('dotenv').config();

const path = require('path');
const express = require('express');
const cors = require('cors');

const { migrate, seedAdmin } = require('./src/db');
const { exigirLogin } = require('./src/auth');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/saude', (_req, res) =>
  res.json({ ok: true, servico: 'ContaCore', hora: new Date().toISOString() })
);

app.use('/api/auth', require('./src/routes/auth'));

// tudo daqui para baixo exige sessao
app.use('/api/dashboard', exigirLogin, require('./src/routes/dashboard'));
app.use('/api/clientes', exigirLogin, require('./src/routes/clientes'));
app.use('/api/obrigacoes', exigirLogin, require('./src/routes/obrigacoes'));
app.use('/api/financeiro', exigirLogin, require('./src/routes/financeiro'));
app.use('/api/documentos', exigirLogin, require('./src/routes/documentos'));
app.use('/api/ia', exigirLogin, require('./src/routes/ia'));
app.use('/api/whatsapp', exigirLogin, require('./src/routes/whatsapp'));

app.use('/api', (_req, res) => res.status(404).json({ erro: 'Rota nao encontrada.' }));

// SPA fallback
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[erro]', err.message);
  res.status(err.status || 500).json({ erro: err.message || 'Falha inesperada no servidor.' });
});

(async () => {
  try {
    await migrate();
    await seedAdmin();
    app.listen(PORT, () => {
      console.log(`\n  ContaCore no ar em http://localhost:${PORT}`);
      console.log(`  Entrar com: ${(process.env.ADMIN_EMAIL || 'admin@contacore.local')}\n`);
    });
  } catch (e) {
    console.error('[boot] falhou ao iniciar:', e.message);
    process.exit(1);
  }
})();
