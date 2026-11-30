const { Schema, model } = require('mongoose');

// Modelo de un movimiento financiero. El monto siempre es positivo;
// el signo lo define el campo "type" (ingreso / gasto).
const transactionSchema = new Schema(
  {
    type: {
      type: String,
      enum: { values: ['ingreso', 'gasto'], message: 'El tipo debe ser ingreso o gasto' },
      required: [true, 'El tipo es obligatorio'],
    },
    amount: {
      type: Number,
      required: [true, 'El monto es obligatorio'],
      min: [0.01, 'El monto debe ser mayor a 0'],
      max: [1e9, 'El monto es demasiado grande'],
      set: (v) => Math.round(Number(v) * 100) / 100, // evita decimales flotantes
    },
    category: {
      type: String, required: [true, 'La categoría es obligatoria'],
      trim: true, maxlength: [40, 'Máximo 40 caracteres en la categoría'],
    },
    date: { type: Date, required: [true, 'La fecha es obligatoria'], default: Date.now },
    description: { type: String, trim: true, maxlength: [200, 'Máximo 200 caracteres en la descripción'], default: '' },
  },
  { timestamps: true }
);

transactionSchema.index({ date: -1 });
module.exports = model('Transaction', transactionSchema);
