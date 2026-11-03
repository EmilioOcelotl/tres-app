// revisar-nota.mjs — sólo lectura: qué tiene Trilium (el servidor).
//
//   node back/escribir/revisar-nota.mjs <noteId> …        resumen de esas notas
//   node back/escribir/revisar-nota.mjs --desde <ISO> <carpeta>
//        lista las notas del árbol modificadas en el servidor después de <ISO>
//        y guarda su HTML en <carpeta>/<noteId>.html para compararlo
//
// Abre el túnel como la máquina de escribir y no escribe nada en el servidor.

import fs from 'fs';
import path from 'path';
import { cargarConfig } from './config.js';
import { clienteEtapi } from './etapi.js';
import { abrirTunel } from './tunel.js';

const args = process.argv.slice(2);
const iDesde = args.indexOf('--desde');
const desde = iDesde >= 0 ? args[iDesde + 1] : null;
const carpeta = iDesde >= 0 ? args[iDesde + 2] : null;
const ids = iDesde >= 0 ? [] : args;
if (!ids.length && !(desde && carpeta)) {
  console.log('Uso: revisar-nota.mjs <noteId> …  |  revisar-nota.mjs --desde <ISO> <carpeta>');
  process.exit(1);
}

const resumen = (n, html) => {
  const texto = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  console.log(`\n== ${n.title} (${n.noteId})`);
  console.log(`   blobId ${n.blobId} · modificada ${n.utcDateModified} · ${texto.split(' ').length} palabras`);
  console.log(`   empieza: «${texto.slice(0, 140)}…»`);
};

const cfg = cargarConfig();
const tunel = await abrirTunel(cfg.ssh);
try {
  const api = clienteEtapi({ base: `http://127.0.0.1:${cfg.ssh.puertoLocal}`, token: cfg.token });
  if (desde) {
    fs.mkdirSync(carpeta, { recursive: true });
    const limite = desde.replace('T', ' ');
    const arbol = await api.arbol(cfg.raices);
    const cambiadas = arbol.filter(({ nota }) => (nota.utcDateModified || '') > limite);
    console.log(`${arbol.length} notas en el árbol · ${cambiadas.length} modificadas después de ${desde}`);
    for (const { nota } of cambiadas) {
      const html = await api.contenido(nota.noteId);
      fs.writeFileSync(path.join(carpeta, `${nota.noteId}.html`), html);
      fs.writeFileSync(path.join(carpeta, `${nota.noteId}.json`), JSON.stringify(nota, null, 1));
      resumen(nota, html);
    }
  } else {
    for (const id of ids) resumen(await api.nota(id), await api.contenido(id));
  }
} finally {
  tunel.cerrar();
}
