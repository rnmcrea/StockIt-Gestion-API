const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const usuarioSchema = new mongoose.Schema({
  nombre: { type: String, required: true },
  correo: { type: String, required: true, unique: true },
  password: { type: String, required: true },

  // Rol del usuario: 'tecnico' (por defecto) o 'admin' (supervisor de solo lectura)
  rol: { type: String, enum: ['tecnico', 'admin'], default: 'tecnico' },

  // Campos para recuperaciÃ³n de contraseÃ±a
  resetPasswordToken: { 
    type: String, 
    default: undefined 
  },
  resetPasswordExpires: { 
    type: Date, 
    default: undefined 
  },
}, {
  timestamps: true // Agrega createdAt y updatedAt automÃ¡ticamente
});

// El nombre define de quién es el stock y los usos, así que no puede repetirse.
// strength: 1 => "José Pérez" y "jose perez" cuentan como el mismo nombre.
const IGUALDAD_NOMBRE = { locale: 'es', strength: 1 };
usuarioSchema.index({ nombre: 1 }, { unique: true, collation: IGUALDAD_NOMBRE });

usuarioSchema.statics.buscarPorNombre = function (nombre) {
  return this.findOne({ nombre }).collation(IGUALDAD_NOMBRE);
};

// Encriptar la contraseÃ±a antes de guardar
usuarioSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

// MÃ©todo para comparar contraseÃ±a ingresada
usuarioSchema.methods.compararPassword = function (pass) {
  return bcrypt.compare(pass, this.password);
};

// MÃ©todo para limpiar tokens de reset expirados
usuarioSchema.methods.limpiarTokenReset = function () {
  this.resetPasswordToken = undefined;
  this.resetPasswordExpires = undefined;
  return this.save();
};

// MÃ©todo estÃ¡tico para limpiar tokens expirados de todos los usuarios
usuarioSchema.statics.limpiarTokensExpirados = function () {
  return this.updateMany(
    { resetPasswordExpires: { $lt: new Date() } },
    { 
      $unset: { 
        resetPasswordToken: 1, 
        resetPasswordExpires: 1 
      } 
    }
  );
};

const Usuario = mongoose.model('Usuario', usuarioSchema);

// Si ya hay nombres repetidos, MongoDB no puede crear el índice único: avisar en el log.
Usuario.on('index', (err) => {
  if (err) console.error('⚠️  No se pudo crear el índice único de usuarios. Revisa si hay nombres repetidos:', err.message);
});

module.exports = Usuario;
