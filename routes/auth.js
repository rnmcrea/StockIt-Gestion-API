const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const Usuario = require('../models/Usuario');
const autenticar = require('../middleware/auth');
const soloAdmin = require('../middleware/soloAdmin');

const router = express.Router();

// Solo aceptamos texto. Si llegara un objeto (ej: { "$ne": null }), MongoDB lo
// interpretaría como una condición de búsqueda y no como un valor.
const esTexto = (valor) => typeof valor === 'string' && valor.trim() !== '';

// POST /api/auth/registro - Crear una cuenta de técnico (solo el administrador)
router.post('/registro', autenticar, soloAdmin, async (req, res) => {
  const { nombre, correo, password } = req.body || {};

  if (!esTexto(nombre) || !esTexto(correo) || !esTexto(password)) {
    return res.status(400).json({ error: 'Todos los campos son requeridos' });
  }

  // El login de la app quita los espacios de los extremos: aquí hacemos lo mismo
  const nombreLimpio = nombre.trim().replace(/\s+/g, ' ');
  const correoLimpio = correo.trim().toLowerCase();
  const passwordLimpia = password.trim();

  if (passwordLimpia.length < 6) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  }

  try {
    if (await Usuario.findOne({ correo: correoLimpio })) {
      return res.status(400).json({ error: 'El correo ya está registrado' });
    }

    // El nombre define de quién es el stock: no puede repetirse
    if (await Usuario.buscarPorNombre(nombreLimpio)) {
      return res.status(400).json({ error: 'Ya existe un usuario con ese nombre' });
    }

    const usuario = new Usuario({
      nombre: nombreLimpio,
      correo: correoLimpio,
      password: passwordLimpia
    });
    await usuario.save();

    console.log('✅ Usuario registrado:', correoLimpio);
    res.status(201).json({
      mensaje: 'Usuario registrado exitosamente',
      usuario: { id: usuario._id, nombre: usuario.nombre, correo: usuario.correo }
    });
  } catch (err) {
    // 11000 = la base rechazó un correo o nombre repetido
    if (err.code === 11000) {
      return res.status(400).json({ error: 'Ya existe un usuario con ese nombre o correo' });
    }
    console.error('❌ Error en registro:', err.message);
    res.status(500).json({ error: 'No se pudo registrar el usuario' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { correo, password } = req.body || {};

  if (!esTexto(correo) || !esTexto(password)) {
    return res.status(400).json({ error: 'Correo y contraseña son requeridos' });
  }

  try {
    const usuario = await Usuario.findOne({ correo });
    if (!usuario) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const valido = await usuario.compararPassword(password);
    if (!valido) return res.status(401).json({ error: 'Contraseña incorrecta' });

    const rol = usuario.rol || 'tecnico';
    const token = jwt.sign({ id: usuario._id, nombre: usuario.nombre, rol }, process.env.JWT_SECRET, { expiresIn: '7d' });

    console.log('✅ Login exitoso para:', usuario.nombre, '| rol:', rol);
    res.json({
      token,
      usuario: {
        id: usuario._id,
        nombre: usuario.nombre,
        correo: usuario.correo,
        rol
      }
    });
  } catch (err) {
    console.error('❌ Error en login:', err);
    res.status(500).json({ error: 'Error al iniciar sesión' });
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res) => {
  const { correo } = req.body || {};

  if (!esTexto(correo)) {
    return res.status(400).json({ error: 'El correo es requerido' });
  }

  try {
    const usuario = await Usuario.findOne({ correo });
    if (!usuario) {
      // Por seguridad, no revelamos si el email existe o no
      return res.json({ mensaje: 'Si el correo existe, recibirás instrucciones de recuperación' });
    }

    // Generar token de recuperación (válido por 1 hora). Nunca se escribe en los logs.
    const resetToken = crypto.randomBytes(32).toString('hex');
    usuario.resetPasswordToken = resetToken;
    usuario.resetPasswordExpires = Date.now() + 3600000;
    await usuario.save();

    // TODO: Implementar envío de email real. Mientras tanto, el administrador
    // cambia las contraseñas desde la app (PUT /api/admin/usuarios/:id/password).

    res.json({
      mensaje: 'Si el correo existe, recibirás instrucciones de recuperación',
      // Solo en desarrollo, para poder probar
      ...(process.env.NODE_ENV === 'development' && { resetToken })
    });

  } catch (err) {
    console.error('❌ Error en recuperación:', err);
    res.status(500).json({ error: 'Error al procesar la solicitud' });
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  const { token, password } = req.body || {};

  if (!esTexto(token) || !esTexto(password)) {
    return res.status(400).json({ error: 'Token y nueva contraseña son requeridos' });
  }

  const passwordLimpia = password.trim();
  if (passwordLimpia.length < 6) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
  }

  try {
    const usuario = await Usuario.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: Date.now() }
    });

    if (!usuario) {
      return res.status(400).json({ error: 'Token inválido o expirado' });
    }

    // Actualizar contraseña
    usuario.password = passwordLimpia;
    usuario.resetPasswordToken = undefined;
    usuario.resetPasswordExpires = undefined;
    await usuario.save();

    console.log('✅ Contraseña actualizada para:', usuario.correo);
    res.json({ mensaje: 'Contraseña actualizada exitosamente' });

  } catch (err) {
    console.error('❌ Error en reset:', err);
    res.status(500).json({ error: 'Error al actualizar la contraseña' });
  }
});

// POST /api/auth/promover-admin
// Bootstrap para asignar rol 'admin' a una cuenta existente.
// Requiere la clave ADMIN_SETUP_KEY (definida en variables de entorno de Render).
// Si ADMIN_SETUP_KEY no está configurada, el endpoint queda deshabilitado.
router.post('/promover-admin', async (req, res) => {
  const { correo, clave, rol } = req.body || {};

  if (!process.env.ADMIN_SETUP_KEY) {
    return res.status(404).json({ error: 'Función no disponible' });
  }

  if (!clave || clave !== process.env.ADMIN_SETUP_KEY) {
    return res.status(403).json({ error: 'Clave de configuración inválida' });
  }

  if (!esTexto(correo)) {
    return res.status(400).json({ error: 'El correo es requerido' });
  }

  const rolFinal = rol === 'tecnico' ? 'tecnico' : 'admin';

  try {
    const usuario = await Usuario.findOne({ correo: correo.trim().toLowerCase() });
    if (!usuario) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    usuario.rol = rolFinal;
    await usuario.save();

    console.log(`✅ Rol actualizado: ${usuario.correo} → ${rolFinal}`);
    res.json({
      mensaje: `Rol actualizado a "${rolFinal}"`,
      usuario: { nombre: usuario.nombre, correo: usuario.correo, rol: usuario.rol }
    });
  } catch (err) {
    console.error('❌ Error al promover usuario:', err);
    res.status(500).json({ error: 'No se pudo actualizar el rol' });
  }
});

module.exports = router;
