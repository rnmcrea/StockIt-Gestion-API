const express = require('express');
const router = express.Router();
const { enviarCorreo } = require('../utils/correoResend');
const generarCSV = require('../utils/generarCSV');
const Uso = require('../models/Uso');
const Usuario = require('../models/Usuario');
const autenticar = require('../middleware/auth');

// POST /personal - Enviar reporte personal del usuario

router.post('/personal', autenticar, async (req, res) => {
  try {
    const { destinatario, usuario, tipoConsumo } = req.body;
    
    console.log(`📊 Solicitud de reporte personal para ${usuario}${tipoConsumo ? ` - Tipo: ${tipoConsumo}` : ''}`);
    
    // Verificar que el usuario solo pueda solicitar su propio reporte
    if (req.usuario.nombre !== usuario) {
      return res.status(403).json({ error: 'No puedes solicitar reportes de otros usuarios' });
    }

    // Usar variables de entorno para destinatarios
    const emailPrincipal = process.env.REPORT_EMAIL_PRINCIPAL || 'rnm.crea@gmail.com';
    const emailsCopia = process.env.REPORT_EMAIL_COPIA 
      ? process.env.REPORT_EMAIL_COPIA.split(',').map(email => email.trim())
      : [];
    
    const emailsBCC = process.env.REPORT_EMAIL_BCC 
    ? process.env.REPORT_EMAIL_BCC.split(',').map(email => email.trim())
    : [];

      console.log('🔍 Variables de entorno RAW:');
      console.log('   REPORT_EMAIL_PRINCIPAL:', process.env.REPORT_EMAIL_PRINCIPAL);
      console.log('   REPORT_EMAIL_COPIA:', process.env.REPORT_EMAIL_COPIA);
      console.log('🔍 Variables procesadas:');
      console.log('   emailPrincipal:', emailPrincipal);
      console.log('   emailsCopia:', emailsCopia);
      console.log('   Cantidad de copias:', emailsCopia.length);
      
      console.log(`📤 Generando reporte de ${usuario} para ${emailPrincipal}`);
    
    console.log(`📤 Generando reporte de ${usuario} para ${emailPrincipal}`);
    if (emailsCopia.length > 0) {
      console.log(`📧 Copias a: ${emailsCopia.join(', ')}`);
    }


    // Construir filtro: usuario + tipo (opcional) + NO enviados manualmente
    let filtro = { 
      usuario: usuario,
      enviadoManual: { $ne: true }
    };
    
    if (tipoConsumo) {
      filtro.tipoConsumo = tipoConsumo;
    }

    // Obtener usos NO enviados del usuario específico
    const usos = await Uso.find(filtro)
      .sort({ fecha: -1 })
      .lean();

    console.log(`📋 Registros encontrados para ${usuario}${tipoConsumo ? ` (${tipoConsumo})` : ''}: ${usos.length}`);

    if (usos.length === 0) {
      const mensaje = tipoConsumo 
        ? `No tienes registros nuevos de tipo "${tipoConsumo}" para reportar`
        : 'No tienes registros nuevos para reportar (todos ya fueron enviados)';
      
      return res.json({ 
        mensaje: mensaje,
        registros: 0
      });
    }

    // Generar archivo CSV
    console.log('📄 Generando archivo CSV...');
    const rutaCSV = generarCSV(usos, tipoConsumo);

    // Verificar que el archivo se generó correctamente
    if (!rutaCSV) {
      throw new Error('La función generarCSV no retornó una ruta válida');
    }
    
    if (!require('fs').existsSync(rutaCSV)) {
      throw new Error(`El archivo CSV generado no existe en la ruta: ${rutaCSV}`);
    }

    const nombreArchivo = require('path').basename(rutaCSV);
    const stats = require('fs').statSync(rutaCSV);
    
    console.log(`✅ CSV generado exitosamente:`);
    console.log(`   📄 Archivo: ${nombreArchivo}`);
    console.log(`   📏 Tamaño: ${(stats.size / 1024).toFixed(2)} KB`);
    console.log(`   📁 Ruta: ${rutaCSV}`);

    // Construir asunto y mensaje
    let asunto;
    if (tipoConsumo === 'Facturable') {
      asunto = `Solicitud Traspaso a FPM`;
    } else {
      const tipoTexto = tipoConsumo ? ` ${tipoConsumo}` : '';
      asunto = `Solicitud de${tipoTexto}`;
    }
    
    const cuerpoMensaje = `
📊 **REPORTE PERSONAL DE USUARIO**

👤 **Usuario:** ${usuario}
📂 **Tipo de consumo:** ${tipoConsumo || 'Todos los tipos'}
📅 **Fecha de generación:** ${new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })}

📈 **RESUMEN:**
• **Total de registros nuevos:** ${usos.length}
• **Último uso registrado:** ${usos[0] ? new Date(usos[0].fecha).toLocaleDateString('es-CL') : 'N/A'}
• **Archivo generado:** ${nombreArchivo}
    `.trim();

    console.log(`📤 Enviando reporte con archivo adjunto...`);

    // Buscar usuario completo con correo para el reply-to
    const usuarioCompleto = await Usuario.findOne({ nombre: usuario }, 'nombre correo');

    // Incluir en copia el correo corporativo de quien envía el reporte
    // (evitando duplicados con el destinatario principal y las copias fijas)
    const copiasFinales = [...emailsCopia];
    if (
      usuarioCompleto?.correo &&
      usuarioCompleto.correo !== emailPrincipal &&
      !copiasFinales.includes(usuarioCompleto.correo)
    ) {
      copiasFinales.push(usuarioCompleto.correo);
      console.log(`📧 Copia al correo del solicitante: ${usuarioCompleto.correo}`);
    }

    // Enviar correo con archivo CSV adjunto usando variables de entorno
    await enviarCorreo(emailPrincipal, asunto, cuerpoMensaje, rutaCSV, copiasFinales, usuarioCompleto, emailsBCC);

    // Marcar los registros enviados como procesados
    const idsEnviados = usos.map(uso => uso._id);
    await Uso.updateMany(
      { _id: { $in: idsEnviados } },
      { 
        enviadoManual: true,
        fechaEnvioManual: new Date()
      }
    );

    console.log(`✅ Reporte enviado exitosamente y ${idsEnviados.length} registros marcados como enviados`);

    const mensajeRespuesta = tipoConsumo 
      ? `Reporte de ${tipoConsumo} enviado correctamente (${usos.length} registros nuevos)`
      : `Reporte personal enviado correctamente (${usos.length} registros nuevos)`;

    res.json({ 
      mensaje: mensajeRespuesta,
      destinatario: emailPrincipal,
      copias: emailsCopia,
      totalDestinatarios: 1 + emailsCopia.length,
      usuario: usuario,
      tipoConsumo: tipoConsumo || 'Todos',
      registros: usos.length,
      archivo: {
        nombre: nombreArchivo,
        tamaño: `${(stats.size / 1024).toFixed(2)} KB`,
        tipo: 'CSV'
      },
      registrosNuevos: true,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('❌ Error enviando reporte personal:', error);
    res.status(500).json({ 
      error: 'Error al enviar el reporte personal',
      detalles: process.env.NODE_ENV === 'development' ? error.message : undefined,
      timestamp: new Date().toISOString()
    });
  }
});

module.exports = router;