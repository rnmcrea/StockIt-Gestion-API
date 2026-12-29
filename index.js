// Hora de Chile para todo el servidor (Render suele usar UTC).
// Debe ir primero: define a qué día pertenece cada uso en los reportes.
process.env.TZ = 'America/Santiago';

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Rutas de la API
app.use('/api/correo', require('./routes/correo'));
app.use('/api/usos', require('./routes/usos'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/protegida', require('./routes/protegida'));
app.use('/api/stock', require('./routes/stock'));
app.use('/api/codigos', require('./routes/codigosRepuesto'));
app.use('/api/usuarios', require('./routes/usuarios'));
app.use('/api/admin', require('./routes/admin'));

// Ruta básica
app.get('/', (req, res) => {
  res.json({
    mensaje: 'API funcionando correctamente',
    endpoints: {
      correo: '/api/correo',
      usos: '/api/usos',
      auth: '/api/auth',
      stock: '/api/stock'
    }
  });
});

// Primero la base de datos y después el servidor: así nunca recibe pedidos sin base.
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    // Mirar esta línea al probar en el computador: debe decir stockit_dev
    console.log(`✅ Conectado a MongoDB. Base de datos: ${mongoose.connection.name}`);

    app.listen(PORT, (err) => {
      if (err) {
        console.error(`❌ No se pudo usar el puerto ${PORT}:`, err.message);
        process.exit(1);
      }
      console.log(`🚀 Servidor corriendo en puerto ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ Error conectando a MongoDB:', err.message);
    process.exit(1);
  });
