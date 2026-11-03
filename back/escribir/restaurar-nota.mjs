// restaurar-nota.mjs — devuelve a Trilium el HTML guardado de una nota.
//
//   node back/escribir/restaurar-nota.mjs <noteId> <blobIdEsperado> <archivo.html>
//
// Sólo escribe si el servidor todavía tiene <blobIdEsperado> (la versión que se quiere
// reemplazar). Si alguien la cambió mientras tanto, no toca nada y avisa.
// Después de restaurar, correr `npm run escribir -- bajar` para poner al día la copia local.

import fs from 'fs';
import { cargarConfig } from './config.js';
import { clienteEtapi } from './etapi.js';
import { abrirTunel } from './tunel.js';

const [id, esperado, archivo] = process.argv.slice(2);
if (!id || !esperado || !archivo) {
  console.log('Uso: restaurar-nota.mjs <noteId> <blobIdEsperado> <archivo.html>');
  process.exit(1);
}
const html = fs.readFileSync(archivo, 'utf8');

const cfg = cargarConfig();
const tunel = await abrirTunel(cfg.ssh);
try {
  const api = clienteEtapi({ base: `http://127.0.0.1:${cfg.ssh.puertoLocal}`, token: cfg.token });
  const antes = await api.nota(id);
  if (antes.blobId !== esperado) {
    console.log(`✗ ${antes.title}: el servidor tiene ${antes.blobId}, no ${esperado}. No se toca nada.`);
    process.exit(2);
  }
  await api.subirContenido(id, html);
  const despues = await api.nota(id);
  const vuelta = await api.contenido(id);
  console.log(`✓ ${despues.title} restaurada · blobId ${despues.blobId} · ${despues.utcDateModified}`);
  console.log(`  contenido idéntico al archivo: ${vuelta === html ? 'sí' : 'no (Trilium lo normalizó; revisar)'}`);
} finally {
  tunel.cerrar();
}
