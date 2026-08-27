const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { query } = require('../db');

const DIR = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, DIR),
  filename: (_req, file, cb) => {
    const limpo = file.originalname.replace(/[^\w.\-]+/g, '_').slice(-80);
    cb(null, `${Date.now()}-${limpo}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /pdf|jpe?g|png|xml|csv|xlsx?|docx?|txt|zip/i.test(path.extname(file.originalname));
    cb(ok ? null : new Error('Formato nao aceito. Envie PDF, imagem, XML, planilha ou documento.'), ok);
  },
});

const CATEGORIAS = [
  'Nota fiscal', 'Extrato bancario', 'Comprovante', 'Guia paga', 'Contrato social',
  'Folha de pagamento', 'Balancete', 'Declaracao', 'Procuracao', 'Outros',
];

router.get('/categorias', (_req, res) => res.json(CATEGORIAS));

router.get('/', async (req, res) => {
  const { cliente_id, categoria, competencia, status } = req.query;
  const cond = [];
  const args = [];
  if (cliente_id) { args.push(cliente_id); cond.push(`d.cliente_id = $${args.length}`); }
  if (categoria) { args.push(categoria); cond.push(`d.categoria = $${args.length}`); }
  if (competencia) { args.push(competencia); cond.push(`d.competencia = $${args.length}`); }
  if (status) { args.push(status); cond.push(`d.status = $${args.length}`); }
  const where = cond.length ? 'WHERE ' + cond.join(' AND ') : '';

  const { rows } = await query(
    `SELECT d.*, c.razao_social FROM documentos d
       LEFT JOIN clientes c ON c.id = d.cliente_id
       ${where} ORDER BY d.criado_em DESC LIMIT 300`,
    args
  );
  res.json(rows);
});

router.post('/', upload.single('arquivo'), async (req, res) => {
  const { cliente_id, titulo, categoria, competencia, status, origem } = req.body || {};
  const f = req.file;
  const { rows } = await query(
    `INSERT INTO documentos (cliente_id, titulo, categoria, competencia, arquivo_nome, arquivo_path, mime, tamanho, status, origem)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [
      cliente_id || null,
      titulo || (f ? f.originalname : 'Documento'),
      categoria || 'Outros',
      competencia || null,
      f ? f.originalname : null,
      f ? f.filename : null,
      f ? f.mimetype : null,
      f ? f.size : null,
      status || (f ? 'recebido' : 'solicitado'),
      origem || 'escritorio',
    ]
  );
  res.status(201).json(rows[0]);
});

router.get('/:id/arquivo', async (req, res) => {
  const { rows } = await query('SELECT * FROM documentos WHERE id = $1', [req.params.id]);
  const d = rows[0];
  if (!d || !d.arquivo_path) return res.status(404).json({ erro: 'Este registro nao tem arquivo anexado.' });
  const caminho = path.join(DIR, d.arquivo_path);
  if (!fs.existsSync(caminho)) return res.status(404).json({ erro: 'Arquivo nao encontrado no disco.' });
  res.download(caminho, d.arquivo_nome || d.arquivo_path);
});

router.patch('/:id', async (req, res) => {
  const { status, categoria, titulo, competencia } = req.body || {};
  const { rows } = await query(
    `UPDATE documentos SET
        status      = COALESCE($1, status),
        categoria   = COALESCE($2, categoria),
        titulo      = COALESCE($3, titulo),
        competencia = COALESCE($4, competencia)
      WHERE id = $5 RETURNING *`,
    [status || null, categoria || null, titulo || null, competencia || null, req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ erro: 'Documento nao encontrado.' });
  res.json(rows[0]);
});

router.delete('/:id', async (req, res) => {
  const { rows } = await query('DELETE FROM documentos WHERE id = $1 RETURNING arquivo_path', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ erro: 'Documento nao encontrado.' });
  if (rows[0].arquivo_path) {
    const caminho = path.join(DIR, rows[0].arquivo_path);
    fs.existsSync(caminho) && fs.unlinkSync(caminho);
  }
  res.json({ ok: true });
});

module.exports = router;
