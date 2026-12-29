// Llena la base de PRUEBAS con datos ficticios. Uso: npm run sembrar
// Se niega a correr si la base conectada no se llama "stockit_dev".
// Se puede repetir: no duplica datos y deja las contraseñas como están aquí.
require('dotenv').config();
const mongoose = require('mongoose');
const Usuario = require('../models/Usuario');
const CodigoRepuesto = require('../models/CodigoRepuesto');
const Stock = require('../models/Stock');

const BASE_PERMITIDA = 'stockit_dev';

// Cuentas solo para pruebas. Las direcciones @resend.dev son las que ofrece
// Resend para probar: no le llegan a ninguna persona.
const USUARIOS = [
  { nombre: 'Admin Prueba', correo: 'delivered+admin@resend.dev', password: 'prueba-admin', rol: 'admin' },
  { nombre: 'Ana Prueba', correo: 'delivered+ana@resend.dev', password: 'prueba-ana', rol: 'tecnico' },
  { nombre: 'Beto Prueba', correo: 'delivered+beto@resend.dev', password: 'prueba-beto', rol: 'tecnico' }
];

const REPUESTOS = [
  { codigo: 'TEST-001', nombre: 'Correa de prueba' },
  { codigo: 'TEST-002', nombre: 'Rodillo de prueba' },
  { codigo: 'TEST-003', nombre: 'Sensor de prueba' },
  { codigo: 'TEST-004', nombre: 'Placa de prueba' }
];

async function sembrar() {
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });

  const base = mongoose.connection.name;
  if (base !== BASE_PERMITIDA) {
    throw new Error(`Estás conectado a "${base}". Este script solo funciona en "${BASE_PERMITIDA}". No se escribió nada.`);
  }

  await Usuario.createIndexes();

  for (const datos of USUARIOS) {
    const usuario = (await Usuario.findOne({ correo: datos.correo })) || new Usuario();
    usuario.set(datos);
    await usuario.save();
  }

  for (const repuesto of REPUESTOS) {
    await CodigoRepuesto.updateOne({ codigo: repuesto.codigo }, repuesto, { upsert: true });
  }

  // Un poco de stock inicial para Ana, solo si no lo tiene
  for (const repuesto of REPUESTOS.slice(0, 2)) {
    await Stock.updateOne(
      { codigo: repuesto.codigo, usuario: 'Ana Prueba' },
      { $setOnInsert: { nombre: repuesto.nombre, cantidad: 10 } },
      { upsert: true }
    );
  }

  console.log(`✅ Datos de prueba listos en "${base}". Las cuentas están en scripts/sembrarDev.js`);
}

sembrar()
  .catch((err) => {
    console.error('❌', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
