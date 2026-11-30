require('dotenv').config();
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const Transaction = require('./models/Transaction');

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const DEFAULT_CATEGORIES = ['Salario', 'Freelance', 'Alimentación', 'Transporte', 'Vivienda', 'Ocio', 'Salud', 'Otros'];

// Solo se aceptan estos campos del cliente (evita inyectar campos extra)
const pick = (b = {}) => ({ type: b.type, amount: b.amount, category: b.category, date: b.date, description: b.description });
const validId = (req, res, next) =>
  mongoose.isValidObjectId(req.params.id) ? next() : res.status(400).json({ error: 'ID inválido' });
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- READ: listado con filtros ----------
app.get('/api/transactions', wrap(async (req, res) => {
  const { type, category, q } = req.query;
  const filter = {};
  if (['ingreso', 'gasto'].includes(type)) filter.type = type;
  if (category) filter.category = String(category);
  if (q) filter.$or = [
    { description: new RegExp(escapeRegex(String(q)), 'i') },
    { category: new RegExp(escapeRegex(String(q)), 'i') },
  ];
  res.json(await Transaction.find(filter).sort({ date: -1, createdAt: -1 }).limit(500));
}));

// ---------- READ: balance y desglose (calculado en MongoDB) ----------
app.get('/api/summary', wrap(async (_req, res) => {
  const [totals, byCategory] = await Promise.all([
    Transaction.aggregate([{ $group: { _id: '$type', total: { $sum: '$amount' } } }]),
    Transaction.aggregate([
      { $match: { type: 'gasto' } },
      { $group: { _id: '$category', total: { $sum: '$amount' } } },
      { $sort: { total: -1 } },
    ]),
  ]);
  const get = (t) => (totals.find((x) => x._id === t) || { total: 0 }).total;
  const income = get('ingreso'), expense = get('gasto');
  res.json({ income, expense, balance: income - expense, expensesByCategory: byCategory.map((c) => ({ category: c._id, total: c.total })) });
}));

// ---------- Categorías: las predeterminadas + las que el usuario haya creado ----------
app.get('/api/categories', wrap(async (_req, res) => {
  const used = await Transaction.distinct('category');
  res.json([...new Set([...DEFAULT_CATEGORIES, ...used])].sort((a, b) => a.localeCompare(b, 'es')));
}));

// ---------- CREATE ----------
app.post('/api/transactions', wrap(async (req, res) => {
  res.status(201).json(await Transaction.create(pick(req.body)));
}));

// ---------- UPDATE ----------
app.put('/api/transactions/:id', validId, wrap(async (req, res) => {
  const doc = await Transaction.findByIdAndUpdate(req.params.id, pick(req.body), { new: true, runValidators: true });
  doc ? res.json(doc) : res.status(404).json({ error: 'Movimiento no encontrado' });
}));

// ---------- DELETE ----------
app.delete('/api/transactions/:id', validId, wrap(async (req, res) => {
  const doc = await Transaction.findByIdAndDelete(req.params.id);
  doc ? res.json({ ok: true }) : res.status(404).json({ error: 'Movimiento no encontrado' });
}));

// ---------- Datos de ejemplo (solo si la colección está vacía) ----------
app.post('/api/seed', wrap(async (_req, res) => {
  if (await Transaction.estimatedDocumentCount()) return res.status(409).json({ error: 'La base de datos ya tiene movimientos' });
  const d = (back) => new Date(Date.now() - back * 864e5);
  const items = [
    ['ingreso', 18500, 'Salario', 28, 'Pago quincenal'], ['ingreso', 4200, 'Freelance', 20, 'Diseño de logotipo'],
    ['gasto', 5200, 'Vivienda', 26, 'Renta del mes'], ['gasto', 1450.5, 'Alimentación', 18, 'Súper semanal'],
    ['gasto', 380, 'Transporte', 14, 'Gasolina'], ['gasto', 620, 'Ocio', 9, 'Cine y cena'],
    ['gasto', 850, 'Salud', 6, 'Consulta médica'], ['ingreso', 18500, 'Salario', 3, 'Pago quincenal'],
    ['gasto', 910.75, 'Alimentación', 2, 'Mercado y verduras'],
  ].map(([type, amount, category, back, description]) => ({ type, amount, category, description, date: d(back) }));
  res.status(201).json({ inserted: (await Transaction.insertMany(items)).length });
}));

// ---------- Manejo centralizado de errores ----------
app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
app.use((err, _req, res, _next) => {
  if (err.name === 'ValidationError')
    return res.status(400).json({ error: Object.values(err.errors).map((e) => e.message).join('. ') });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Dato con formato inválido' });
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

// ---------- Conexión segura a MongoDB Atlas y arranque ----------
const { MONGODB_URI, PORT = 3000 } = process.env;
if (!MONGODB_URI) { console.error('❌ Falta MONGODB_URI en el archivo .env'); process.exit(1); }

mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 })
  .then(() => {
    console.log('✅ Conectado a MongoDB Atlas');
    app.listen(PORT, () => console.log(`🚀 MoneyTrack en http://localhost:${PORT}`));
  })
  .catch((e) => { console.error('❌ No se pudo conectar a MongoDB Atlas:', e.message); process.exit(1); });

process.on('SIGINT', async () => { await mongoose.disconnect(); process.exit(0); });
