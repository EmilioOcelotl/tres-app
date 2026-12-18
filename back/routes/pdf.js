// routes/pdf.js
import express from 'express';
import PDFDocument from 'pdfkit';
import turndown from 'turndown';
import path from 'path';
import { fileURLToPath } from 'url';
import { NoteService } from '../services/noteService.js';
import { tokenizarLineaCodigo, envolverLineaTokens } from '../utils/tokensCodigo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();
const noteService = new NoteService();
const fontsPath = path.join(__dirname, '..', '..', 'assets', 'fonts');

// Paleta
const COLOR_ACCENT = '#000000';
const COLOR_TEXT   = '#111111';
const COLOR_DIM    = '#888888';

// ── Carátula ─────────────────────────────────────────────────────────────────
// Título y subtítulo decididos por el autor el 2026-12-04 («Tres Sistemas
// Abiertos»; antes «Tres Estudios Abiertos»). Las entidades de adscripción del
// comité están pendientes: las confirma el autor.
const CARATULA = {
  titulo: 'TRES SISTEMAS ABIERTOS',
  subtitulo: 'Escritura, sonido y archivo en una investigación artística basada en código',
  grado: 'Doctor en Música (Tecnología Musical)',
  autor: 'Emilio Ocelotl Reyes',
  comite: [
    { nombre: 'Hugo Solís',         rol: 'tutor principal', entidad: 'entidad de adscripción' },
    { nombre: 'Iracema de Andrade', rol: '',                entidad: 'entidad de adscripción' },
    { nombre: 'Fernando Monreal',   rol: '',                entidad: 'entidad de adscripción' },
  ],
  lugarFecha: 'Ciudad de México, 2027',
};
const ESCUDO_UNAM = path.join(__dirname, '..', '..', 'assets', 'img', 'escudo-unam.png');
// Texto literal de la plantilla oficial (caratula-tesis-o-tesina.docx).
const DECLARACION_ETICA =
  'Declaro conocer el Código de Ética de la Universidad Nacional Autónoma de México, ' +
  'plasmado en la Legislación Universitaria. Con base en las definiciones de integridad ' +
  'y honestidad ahí especificadas, aseguro mediante mi firma al calce que el presente ' +
  'trabajo es original y enteramente de mi autoría. Todas las citas de obras elaboradas ' +
  'por otros autores, o sus referencias, aparecen aquí debida y adecuadamente señaladas, ' +
  'así como acreditadas mediante las convenciones editoriales correspondientes.';
const OBLICUO_CURSIVA = 12; // grados: la itálica simulada de Space Grotesk

// Notas de código (type=code en Trilium): tipografía y paleta de sintaxis
const FUENTE_MONO      = path.join(fontsPath, 'SpaceMono-Regular.ttf');
const FUENTE_MONO_BOLD = path.join(fontsPath, 'SpaceMono-Bold.ttf');
const COLOR_CODE_COMMENT = '#1a7f37'; // lenguaje natural dentro del formal
const COLOR_CODE_KEYWORD = '#cf222e';
const COLOR_CODE_NUMBER  = '#0550ae';
const COLOR_CODE_STRING  = '#0a3069';
const CODE_BG   = '#f4f4f0';
const CODE_SIZE = 8;
const CODE_GAP  = 3.2;  // interlineado adicional
const CODE_PAD  = 9;    // padding interno del bloque

// Geometría de página
const PAGE_W  = 595;
const PAGE_H  = 595;
const MARGIN  = 72;   // laterales: fijan la medida de la línea
const MARGIN_V = 56;  // superior e inferior
const LINE_GAP = 3;   // interlineado adicional del cuerpo
const PARRAFO_GAP = 0.25; // entre párrafos, en líneas (moveDown)
const CUERPO = 11;        // tamaño del texto corrido (antes 10.5)
const ALTO_FIG_MIN = 240; // una figura no se encoge por debajo de esto
const LIMITE_INF = PAGE_H - MARGIN_V - 18; // 18pt de zona de footer

// Mantener un título con lo que le sigue: cuánto espacio pide el arranque del
// contenido (tres líneas de texto, dos de código o una figura a su tamaño mínimo).
function espacioArranque(doc, nodo) {
  const html = nodo?.content
    ? (Buffer.isBuffer(nodo.content) ? nodo.content.toString('utf8') : nodo.content)
    : '';
  if (!html.trim()) return CUERPO * 4;                        // contenedor: el título del hijo
  if (nodo.type === 'code') return CODE_PAD + (CODE_SIZE + CODE_GAP) * 3 + 10;
  const inicio = html.replace(/^(\s|<p>(\s|&nbsp;|<br>)*<\/p>)+/, '');
  if (/^<figure\b/.test(inicio)) return ALTO_FIG_MIN + 40;  // figura + pie
  if (/^<h[1-6]\b/.test(inicio)) return 11.5 * 2.5 + (CUERPO + LINE_GAP + 3) * 3; // subtítulo + tres líneas
  return (CUERPO + LINE_GAP + 3) * 3;                         // tres líneas de cuerpo
}

// Regla horizontal fina
function reglaTenue(doc, y, color = '#dddddd', grosor = 0.4) {
  doc.save()
     .moveTo(MARGIN, y)
     .lineTo(PAGE_W - MARGIN, y)
     .strokeColor(color)
     .lineWidth(grosor)
     .stroke()
     .restore();
}

// Hoja en blanco sin folio: insertarFooters la salta
function hojaEnBlanco(doc) {
  doc.addPage();
  doc.paginasEnBlanco ??= new Set();
  doc.paginasEnBlanco.add(doc.bufferedPageRange().count - 1);
}

// Footers con número de página — se llama antes de doc.end()
function insertarFooters(doc, fontPath, primeraPaginaContenido) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    if (i < primeraPaginaContenido) continue;
    // Convención de libro: una hoja en blanco no lleva folio (sí cuenta)
    if (doc.paginasEnBlanco?.has(range.start + i)) continue;
    doc.switchToPage(range.start + i);

    // Suspender el margen inferior para poder dibujar en esa zona
    // Sin esto, doc.text() detecta y > maxY y abre una página nueva en blanco
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    const pageNum = i - primeraPaginaContenido + 1;
    const ruleY   = PAGE_H - savedBottom + 8;
    const numY    = ruleY + 6;

    reglaTenue(doc, ruleY, '#e0e0e0', 0.3);
    doc.fillColor(COLOR_DIM)
       .font(fontPath)
       .fontSize(8)
       .text(String(pageNum), MARGIN, numY, {
         width: PAGE_W - MARGIN * 2,
         align: 'center',
         lineBreak: false
       });

    doc.page.margins.bottom = savedBottom;
  }
}

// Insertar imagen con caption — lista para capturas de pantalla
function insertarImagen(doc, rutaImagen, caption, fontPath, figNum) {
  const maxWidth = PAGE_W - MARGIN * 2;
  const espacioMin = 180;

  if (doc.y + espacioMin > PAGE_H - MARGIN_V) {
    doc.addPage();
  }

  doc.moveDown(0.8);

  try {
    doc.image(rutaImagen, MARGIN, doc.y, { fit: [maxWidth, 260], align: 'center' });
  } catch (e) {
    doc.fillColor(COLOR_DIM)
       .font(fontPath)
       .fontSize(8)
       .text(`[imagen: ${rutaImagen}]`);
  }

  doc.moveDown(0.5);

  if (caption) {
    const label = figNum ? `Fig. ${figNum}  ` : '—  ';
    doc.fillColor(COLOR_ACCENT).font(fontPath).fontSize(8.5).text(label, { continued: true });
    doc.fillColor(COLOR_DIM).fontSize(8.5).text(caption, { lineGap: 2 });
  }

  doc.moveDown(1.2);
}

// ── Numeración de capítulos y secciones ──────────────────────────────────────
// Sólo se numera la Parte I, en arábigos: capítulos (1, 2…) y sus hijos un
// nivel más (2.1). Más profundo no se numera. El romano queda en el título de
// cada Parte. Las Partes II (glosario, en orden alfabético) y III van sin
// número. Agradecimientos y Referencias quedan exentos por convención académica.
const TITULOS_SIN_NUMERO = new Set(['agradecimientos', 'referencias']);

function asignarNumeracion(root) {
  for (const parte of root.children || []) {
    const romano = parte.title?.match(/parte\s+([ivx]+)/i)?.[1]?.toUpperCase();
    if (romano !== 'I') continue;
    let nCap = 0;
    for (const capitulo of parte.children || []) {
      if (TITULOS_SIN_NUMERO.has(capitulo.title?.trim().toLowerCase())) continue;
      capitulo.numero = `${++nCap}`;
      let nSec = 0;
      for (const seccion of capitulo.children || []) {
        seccion.numero = `${capitulo.numero}.${++nSec}`;
      }
    }
  }
}

function tituloConNumero(nodo) {
  return nodo.numero ? `${nodo.numero}  ${nodo.title}` : nodo.title;
}

// Recolectar entradas del índice desde el árbol (sin página, solo estructura)
function recolectarEntradasToc(nodo, nivel, omitirTitulo, resultado) {
  if (!nodo) return;
  if (!omitirTitulo && !nodo.title?.toLowerCase().includes('tres estudios')) {
    resultado.push({ title: tituloConNumero(nodo), nivel, pageIndex: 0 });
  }
  if (nodo.children) {
    const esReferencias = nodo.title?.trim().toLowerCase() === 'referencias';
    const omitirHijos = omitirTitulo || esReferencias;
    for (const hijo of nodo.children) {
      recolectarEntradasToc(hijo, nivel + 1, omitirHijos, resultado);
    }
  }
}

// Pre-renderizar el índice a stream nulo para contar cuántas páginas necesita
async function contarPaginasIndice(entradas, fontPath) {
  const { Writable } = await import('stream');
  const nullStream = new Writable({ write(chunk, enc, cb) { cb(); } });
  const tempDoc = new PDFDocument({
    size: [PAGE_W, PAGE_H],
    margins: { top: MARGIN_V, bottom: MARGIN_V, left: MARGIN, right: MARGIN },
    bufferPages: true
  });
  tempDoc.pipe(nullStream);

  tempDoc.fillColor(COLOR_ACCENT)
         .font(fontPath).fontSize(11)
         .text('ÍNDICE', { align: 'left', characterSpacing: 3 })
         .moveDown(0.5);
  tempDoc.moveDown(1);

  const colWidth    = PAGE_W - MARGIN * 2;
  const pageCol     = 28;
  const bottomLimit = PAGE_H - MARGIN_V - 18;

  for (const entry of entradas) {
    // Mismo salto manual que insertarIndiceConPaginas: si se deja que pdfkit
    // pagine solo, el texto con y explícita abre páginas de más y el índice
    // reserva hojas que luego quedan en blanco.
    const alturaEst = (entry.nivel === 0 ? 11 : entry.nivel === 1 ? 10 : 9) * 2;
    if (tempDoc.y + alturaEst > bottomLimit) {
      tempDoc.addPage();
      tempDoc.y = MARGIN_V;
    }
    const indent    = entry.nivel * 16;
    const textWidth = colWidth - indent - pageCol;
    const fontSize  = entry.nivel === 0 ? 11 : entry.nivel === 1 ? 10 : 9;
    const y = tempDoc.y;
    tempDoc.font(fontPath).fontSize(fontSize)
           .text(entry.title, MARGIN + indent, y, { width: textWidth, lineBreak: false });
    tempDoc.fillColor(COLOR_DIM)
           .text('–', MARGIN + indent + textWidth, y, { width: pageCol, align: 'right', lineBreak: false });
    tempDoc.fillColor(COLOR_TEXT).moveDown(entry.nivel === 0 ? 0.4 : 0.2);
  }

  const count = tempDoc.bufferedPageRange().count;
  tempDoc.end();
  return count;
}

function insertarIndiceConPaginas(doc, tocCtx, fontPath, paginasNoNumeradas, indicePageStart, indicePagesCount) {
  const colWidth    = PAGE_W - MARGIN * 2;
  const pageCol     = 28;
  const bottomLimit = PAGE_H - MARGIN_V - 18; // 18pt reservados para footer

  let paginaActual = 0;

  const irAPagina = (offset) => {
    paginaActual = offset;
    doc.switchToPage(indicePageStart + offset);
    doc.y = MARGIN_V;
  };

  irAPagina(0);

  doc.fillColor(COLOR_ACCENT)
     .font(fontPath)
     .fontSize(11)
     .text('ÍNDICE', { align: 'left', characterSpacing: 3 })
     .moveDown(0.5);

  reglaTenue(doc, doc.y, COLOR_ACCENT, 0.5);
  doc.moveDown(1);

  for (const entry of tocCtx) {
    const fontSize  = entry.nivel === 0 ? 11 : entry.nivel === 1 ? 10 : 9;
    const alturaEst = fontSize * 2; // estimación conservadora por entrada

    // Salto manual de página si no cabe la entrada
    if (doc.y + alturaEst > bottomLimit && paginaActual < indicePagesCount - 1) {
      irAPagina(paginaActual + 1);
    }

    const indent    = entry.nivel * 16;
    const textWidth = colWidth - indent - pageCol;
    const pageNum   = entry.pageIndex - paginasNoNumeradas + 1;
    const y         = doc.y;

    doc.fillColor(entry.nivel === 0 ? COLOR_ACCENT : COLOR_TEXT)
       .font(fontPath)
       .fontSize(fontSize)
       .text(entry.title, MARGIN + indent, y, {
         width: textWidth,
         lineBreak: false,
         goTo: entry.noteId || null
       });

    doc.fillColor(COLOR_DIM)
       .fontSize(fontSize)
       .text(String(pageNum), MARGIN + indent + textWidth, y, {
         width: pageCol,
         align: 'right',
         lineBreak: false
       });

    doc.moveDown(entry.nivel === 0 ? 0.4 : 0.2);
  }
}

// Renderizar segmentos de texto e imagen en el doc
// ── Render de markdown de contenido ──────────────────────────────────────────
// El contenido de una nota llega como markdown (vía turndown). Aquí se
// interpretan encabezados internos y negritas; el resto se imprime como cuerpo.
// Los enlaces [texto](url) quedan pendientes de tratamiento propio.

// turndown escapa caracteres literales (\* \# \[ ...) para que no se lean como
// markdown; se limpian al imprimir, después de detectar la estructura.
function desescaparMarkdown(texto) {
  return texto.replace(/\\([\\`*_{}[\]()#+\-.!>~=|])/g, '$1');
}

function renderizarEncabezadoInterno(doc, texto, nivelMd, fontPath) {
  // Encabezado dentro del contenido de una nota: siempre por debajo del
  // título del nodo que lo contiene (los títulos estructurales van de 18 a 10pt).
  const fontSize = nivelMd <= 2 ? 11.5 : 10.5;
  // el encabezado y al menos tres líneas de lo que sigue
  if (doc.y + fontSize * 2.5 + (CUERPO + LINE_GAP + 3) * 3 > LIMITE_INF) doc.addPage();

  // En un encabezado el enlace se reduce a su texto (sin anotación)
  const textoPlano = desescaparMarkdown(texto.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'));

  doc.moveDown(0.6);
  doc.fillColor(COLOR_TEXT)
     .strokeColor(COLOR_TEXT)
     .lineWidth(0.3)
     .font(fontPath)
     .fontSize(fontSize)
     .text(textoPlano, {
       fill: true,
       stroke: true,
       characterSpacing: 0.5,
       paragraphGap: 4
     });
  doc.moveDown(0.15);
}

// Un enlace interno de Trilium tiene la forma #root/<id>/.../<idDestino>;
// el último segmento es el noteId de la nota referenciada.
function extraerNoteIdDeEnlace(url) {
  if (!url.startsWith('#root/')) return null;
  const segmentos = url.split('/').filter(Boolean);
  return segmentos[segmentos.length - 1];
}

function renderizarParrafo(doc, texto, fontPath, linkCtx, estilo = null) {
  // Cada párrafo (separado por línea en blanco) es una cadena `continued`
  // independiente: si la cadena cruza el salto de párrafo, pdfkit arrastra
  // la posición X del último fragmento y desplaza la primera línea siguiente.
  const parrafos = texto.split(/\n[ \t]*\n+/).map(p => p.trim()).filter(p => p.length > 0);

  parrafos.forEach((parrafo, idx) => {
    // Un salto simple (<br> en Trilium) parte la cadena por la misma razón:
    // cada renglón es su propia cadena, sin espacio de párrafo entre ellos.
    const renglones = parrafo.split('\n').map(r => r.trim()).filter(r => r.length > 0);
    renglones.forEach((renglon, j) => {
      const ultimo = j === renglones.length - 1;
      renderizarSegmentosInline(doc, renglon, fontPath, linkCtx,
        ultimo ? estilo : { ...estilo, paragraphGap: 0 });
    });
    if (idx < parrafos.length - 1) doc.moveDown(PARRAFO_GAP);
  });
}

// Cita en bloque (`> ` en el markdown, <blockquote> en Trilium): sangrada a
// la izquierda y un punto más chica, sin el `>`. La referencia va dentro del
// bloque, al final, como en APA.
const SANGRIA_CITA = 28;
const ESTILO_CITA = { sangria: SANGRIA_CITA, tamano: 10 };

function renderizarCita(doc, texto, fontPath, linkCtx) {
  doc.moveDown(0.3);
  renderizarParrafo(doc, texto, fontPath, linkCtx, ESTILO_CITA);
  doc.x = MARGIN;
  doc.moveDown(0.6);
}

// Listas (<ul>/<ol> en Trilium; turndown las deja como `-   item` o `1.  item`).
// Cada item es una cadena propia: la viñeta va colgada y el texto en sangría
// francesa. Sin esto la lista entera era un solo párrafo con saltos simples
// y los enlaces al inicio de un renglón caían encima del texto.
const SANGRIA_LISTA = 16;   // de la viñeta al texto
const SANGRIA_NIVEL = 16;   // por nivel de anidación
const RE_ITEM_LISTA = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;

function renderizarLista(doc, items, fontPath, linkCtx) {
  doc.moveDown(0.3);
  for (const item of items) {
    const base = item.nivel * SANGRIA_NIVEL;
    doc.font(fontPath).fontSize(CUERPO);
    if (doc.y + doc.currentLineHeight(true) + 4 > PAGE_H - MARGIN_V) doc.addPage();

    const y = doc.y;
    const marcador = /^\d+\.$/.test(item.marcador) ? item.marcador : '•';
    doc.fillColor(COLOR_TEXT)
       .text(marcador, MARGIN + base, y, { lineBreak: false, continued: false, lineGap: 4 });
    doc.x = MARGIN;
    doc.y = y;

    renderizarSegmentosInline(doc, item.texto.trim(), fontPath, linkCtx,
      { sangria: base + SANGRIA_LISTA, tamano: CUERPO, paragraphGap: 4 });
    doc.x = MARGIN;
  }
  doc.moveDown(0.4);
}

// ── Puntuación pegada a enlaces, cursivas y negritas (2026-11-03) ────────────
// Cada segmento de renderizarSegmentosInline es una llamada aparte a pdfkit
// (`continued: true`), y para pdfkit el límite entre dos llamadas siempre es
// un punto de corte de línea, aunque no haya espacio. Si un enlace termina
// justo en el margen, el punto que lo sigue bajaba solo al renglón siguiente.
// Solución: el signo que sigue (con su espacio) viaja en la misma llamada que
// el segmento, así pdfkit lo trata como parte de la palabra. En los enlaces,
// el subrayado y el área de clic se dibujan aparte y se recortan antes del
// signo, para que el punto no quede subrayado ni sea clicable.
//
// ⚠ FRÁGIL — depende de internos de pdfkit (probado con 0.13.0):
//   - intercepta `doc._fragment(text, x, y, options)`, método privado que
//     pdfkit llama una vez por renglón dibujado;
//   - copia de ahí la fórmula del ancho (`textWidth + wordSpacing·(wordCount−1)
//     + characterSpacing·(len−1)`) y la del subrayado (grosor 0.5 bajo 10 pt,
//     si no floor(tamaño/10); a `currentLineHeight() − grosor`);
//   - asume `bufferPages: true` para volver a la página donde quedó un renglón
//     si el enlace se partió entre dos páginas.
// Si se cambia la versión de pdfkit (la raíz pide ^0.13.0 y back/ ^0.14.0) o
// se toca este archivo cerca de aquí, revisar: líneas que empiecen con
// puntuación o con espacio, subrayados que se pasen o se queden cortos, y que
// los GoTo sigan sin romperse. Prueba aislada y análisis en la memoria del
// proyecto (project_pdf_style.md, «Puntuación pegada»).
const PUNTUACION_PEGADA = /^[.,;:)\]?!»”’]+\s*/;

function instalarRegistroDeRenglones(doc) {
  if (doc._registroDeRenglones) return;
  doc._registroDeRenglones = true;
  const original = doc._fragment.bind(doc);
  doc._fragment = function (text, x, y, options) {
    if (doc._renglonesEnlace) {
      const ws = options.wordSpacing || 0;
      const cs = options.characterSpacing || 0;
      const rango = doc.bufferedPageRange();
      doc._renglonesEnlace.push({
        x, y,
        ancho: options.textWidth + ws * ((options.wordCount || 1) - 1) + cs * (`${text}`.length - 1),
        pagina: rango.start + rango.count - 1
      });
    }
    return original(text, x, y, options);
  };
}

// Dibuja `texto + cola` en una sola llamada; subrayado y destino van aparte,
// renglón por renglón, y el último se recorta al ancho de la cola.
function textoEnlazadoConCola(doc, texto, cola, opciones) {
  instalarRegistroDeRenglones(doc);
  const { underline, goTo, link } = opciones;
  const renglones = [];
  doc._renglonesEnlace = renglones;
  try {
    doc.text(texto + cola, { ...opciones, underline: false, goTo: null, link: null });
  } finally {
    doc._renglonesEnlace = null;
  }
  const alto = doc.currentLineHeight();
  const grosor = doc._fontSize < 10 ? 0.5 : Math.floor(doc._fontSize / 10);
  const anchoCola = doc.widthOfString(cola);
  const rango = doc.bufferedPageRange();
  const paginaActual = rango.start + rango.count - 1;
  renglones.forEach((r, k) => {
    const ancho = k === renglones.length - 1 ? r.ancho - anchoCola : r.ancho;
    if (ancho <= 0) return;
    if (r.pagina !== paginaActual) doc.switchToPage(r.pagina);
    if (goTo) doc.goTo(r.x, r.y, ancho, alto, goTo);
    if (link) doc.link(r.x, r.y, ancho, alto, link);
    if (underline) {
      const yLinea = r.y + alto - grosor;
      doc.save().strokeColor(COLOR_TEXT).lineWidth(grosor)
         .moveTo(r.x, yLinea).lineTo(r.x + ancho, yLinea).stroke().restore();
    }
    if (r.pagina !== paginaActual) doc.switchToPage(paginaActual);
  });
}

function renderizarSegmentosInline(doc, texto, fontPath, linkCtx, estilo = null) {
  // Además de negritas y enlaces markdown, las URLs sueltas (Referencias las
  // traen como texto con href vacío) se anotan como enlace URI.
  // Las cursivas (<em>) llegan de turndown como _texto_; un guion bajo
  // literal llega escapado (\_), así que el delimitador no se confunde.
  const crudos = texto
    .split(/(\*\*[\s\S]+?\*\*|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s<>()[\]"]+[^\s<>()[\]".,;:]|(?<![\\\w])_(?=\S)(?:\\.|[^_\\])+?(?<=[^\s\\])_(?!\w))/g)
    .filter(s => s && s.length > 0);

  // La puntuación que sigue a un segmento con formato se le pega (ver arriba).
  const conFormato = (s) => /^\[[^\]]+\]\([^)]+\)$/.test(s) || /^https?:\/\//.test(s) ||
    (s.startsWith('**') && s.endsWith('**') && s.length > 4) || (/^_[\s\S]+_$/.test(s) && s.length > 2);
  const piezas = [];
  for (const seg of crudos) {
    const previa = piezas[piezas.length - 1];
    if (previa && !previa.cola && conFormato(previa.seg) && !conFormato(seg)) {
      const m = seg.match(PUNTUACION_PEGADA);
      if (m) {
        previa.cola = m[0];
        if (seg.length > m[0].length) piezas.push({ seg: seg.slice(m[0].length), cola: '' });
        continue;
      }
    }
    piezas.push({ seg, cola: '' });
  }
  const segmentos = piezas.map(p => p.seg);

  doc.font(fontPath).fontSize(estilo?.tamano ?? CUERPO);
  if (estilo?.sangria) doc.x = MARGIN + estilo.sangria;

  segmentos.forEach((seg, i) => {
    const cola = desescaparMarkdown(piezas[i].cola);
    // En texto `continued`, pdfkit hereda las opciones de la llamada anterior:
    // stroke/underline/goTo/link se fijan explícitamente en cada segmento.
    const opciones = {
      continued: i < segmentos.length - 1,
      fill: true,
      stroke: false,
      underline: false,
      goTo: null,
      link: null,
      oblique: false,
      paragraphGap: estilo?.paragraphGap ?? 6,
      lineGap: LINE_GAP
    };
    if (estilo?.sangria) opciones.width = PAGE_W - MARGIN * 2 - estilo.sangria;

    const mEnlace = seg.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (mEnlace) {
      const textoEnlace = desescaparMarkdown(mEnlace[1].replace(/\*\*/g, ''));
      const url         = mEnlace[2];
      const idDestino   = extraerNoteIdDeEnlace(url);

      if (idDestino && linkCtx && linkCtx.ids.has(idDestino)) {
        opciones.goTo      = idDestino;
        opciones.underline = true;
      } else if (/^https?:/.test(url)) {
        opciones.link      = url;
        opciones.underline = true;
      }
      // Enlace interno a una nota fuera del árbol renderizado: queda solo el texto.

      doc.fillColor(COLOR_TEXT)
         .strokeColor(COLOR_TEXT)
         .lineWidth(0.3);
      if (cola && opciones.underline) textoEnlazadoConCola(doc, textoEnlace, cola, opciones);
      else doc.text(textoEnlace + cola, opciones);
      return;
    }

    if (/^https?:\/\//.test(seg)) {
      const url = desescaparMarkdown(seg);
      opciones.link      = url;
      opciones.underline = true;
      doc.fillColor(COLOR_TEXT)
         .strokeColor(COLOR_TEXT)
         .lineWidth(0.3);
      if (cola) textoEnlazadoConCola(doc, url, cola, opciones);
      else doc.text(url, opciones);
      return;
    }

    const negrita = seg.startsWith('**') && seg.endsWith('**') && seg.length > 4;
    // Space Grotesk no tiene itálica: se simula inclinando el trazo
    // (decisión del autor 2026-11-01). Un enlace dentro de la cursiva
    // conserva sólo su texto.
    const cursiva = !negrita && /^_[\s\S]+_$/.test(seg) && seg.length > 2;
    opciones.stroke = negrita;
    if (cursiva) opciones.oblique = OBLICUO_CURSIVA;

    let visible = negrita ? seg.slice(2, -2) : cursiva ? seg.slice(1, -1) : seg;
    if (cursiva) visible = visible.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

    doc.fillColor(COLOR_TEXT)
       .strokeColor(COLOR_TEXT)
       .lineWidth(0.3)
       .text(desescaparMarkdown(visible) + cola, opciones);
  });
}

// ── Render de notas de código ─────────────────────────────────────────────────
// Las notas type=code de Trilium guardan texto plano (no HTML): pasan directo
// al PDF sin turndown, en monoespaciada, con la indentación intacta y un
// resaltado mínimo pensado para el pseudocódigo de la tesis: comentarios //,
// encabezados de sección en MAYÚSCULAS, palabras clave, números y cadenas.
// La tokenización vive en utils/tokensCodigo.js (compartida con el
// renderizador de archivos comprimidos); aquí solo se mapea tipo → color.

const COLOR_POR_TIPO = {
  comentario: COLOR_CODE_COMMENT,
  keyword:    COLOR_CODE_KEYWORD,
  numero:     COLOR_CODE_NUMBER,
  cadena:     COLOR_CODE_STRING,
  encabezado: COLOR_TEXT,
  texto:      COLOR_TEXT,
};

function renderizarBloqueCodigo(doc, codigo, fontMono, fontMonoBold) {
  const lineasLogicas = codigo.replace(/\r\n/g, '\n').replace(/\t/g, '  ').split('\n');
  while (lineasLogicas.length && !lineasLogicas[0].trim()) lineasLogicas.shift();
  while (lineasLogicas.length && !lineasLogicas[lineasLogicas.length - 1].trim()) lineasLogicas.pop();
  if (!lineasLogicas.length) return null;

  doc.font(fontMono).fontSize(CODE_SIZE);
  const charW     = doc.widthOfString('M'); // monoespaciada: todo glifo mide igual
  const anchoCaja = PAGE_W - MARGIN * 2;
  const maxChars  = Math.floor((anchoCaja - CODE_PAD * 2) / charW);
  const lineH     = CODE_SIZE + CODE_GAP;
  const maxY      = PAGE_H - MARGIN_V - 18; // 18pt de zona de footer

  const visuales = [];
  for (const linea of lineasLogicas) {
    if (!linea.trim()) { visuales.push([]); continue; }
    for (const v of envolverLineaTokens(tokenizarLineaCodigo(linea), maxChars)) visuales.push(v);
  }

  // 0.5pt de solape para que las franjas no dejen costuras al rasterizar
  const fondo = (y, h) => doc.save().rect(MARGIN, y, anchoCaja, h + 0.5).fill(CODE_BG).restore();

  doc.moveDown(0.6);
  if (doc.y + CODE_PAD + lineH * 2 > maxY) doc.addPage();

  // Página donde arranca el bloque (para el índice de notas de código)
  const paginaInicio = doc.bufferedPageRange().count - 1;

  let y = doc.y;
  fondo(y, CODE_PAD);
  y += CODE_PAD;

  for (const [i, tokens] of visuales.entries()) {
    // Un encabezado (MAYÚSCULAS) no cierra la página: si no caben él y dos
    // líneas más, pasa entero a la siguiente.
    const esEncabezado = tokens.some(t => t.tipo === 'encabezado') && i > 0;
    const reserva = esEncabezado ? lineH * 3 : lineH;
    if (y + reserva + CODE_PAD > maxY) {
      fondo(y, CODE_PAD); // cierre inferior del bloque en esta página
      doc.addPage();
      y = doc.y;
      fondo(y, CODE_PAD);
      y += CODE_PAD;
    }
    fondo(y, lineH);
    let x = MARGIN + CODE_PAD;
    for (const t of tokens) {
      doc.font(t.tipo === 'encabezado' ? fontMonoBold : fontMono)
         .fontSize(CODE_SIZE)
         .fillColor(COLOR_POR_TIPO[t.tipo] || COLOR_TEXT)
         .text(t.texto, x, y + CODE_GAP / 2, { lineBreak: false });
      x += t.texto.length * charW;
    }
    y += lineH;
  }

  fondo(y, CODE_PAD);
  y += CODE_PAD;

  doc.x = MARGIN;
  doc.y = y;
  doc.fillColor(COLOR_TEXT);

  return paginaInicio;
}

function renderizarBloqueMarkdown(doc, markdown, fontPath, linkCtx) {
  const lineas = markdown.split('\n');
  let parrafo = [];

  const vaciarParrafo = () => {
    const texto = parrafo.join('\n').trim();
    if (texto) renderizarParrafo(doc, texto, fontPath, linkCtx);
    parrafo = [];
  };

  let cita = [];
  const vaciarCita = () => {
    const texto = cita.join('\n').trim();
    if (texto) renderizarCita(doc, texto, fontPath, linkCtx);
    cita = [];
  };

  let lista = [];
  let blancoEnLista = false;
  const vaciarLista = () => {
    if (lista.length) renderizarLista(doc, lista, fontPath, linkCtx);
    lista = [];
    blancoEnLista = false;
  };

  for (const linea of lineas) {
    const encabezado = linea.match(/^(#{1,6})\s+(.+)$/);
    const enCita = linea.match(/^>\s?(.*)$/);
    const item = linea.match(RE_ITEM_LISTA);

    if (item) {
      vaciarCita();
      vaciarParrafo();
      lista.push({ nivel: Math.floor(item[1].replace(/\t/g, '    ').length / 4), marcador: item[2], texto: item[3] });
      blancoEnLista = false;
      continue;
    }
    if (lista.length) {
      if (linea.trim() === '') { blancoEnLista = true; continue; }
      // Continuación del item (sangrada, o pegada sin línea en blanco)
      if (/^\s{2,}\S/.test(linea) || !blancoEnLista) {
        lista[lista.length - 1].texto += ' ' + linea.trim();
        blancoEnLista = false;
        continue;
      }
      vaciarLista();
    }

    if (enCita) {
      vaciarParrafo();
      cita.push(enCita[1]);
      continue;
    }
    vaciarCita();
    if (encabezado) {
      vaciarParrafo();
      renderizarEncabezadoInterno(doc, encabezado[2], encabezado[1].length, fontPath);
    } else {
      parrafo.push(linea);
    }
  }
  vaciarLista();
  vaciarCita();
  vaciarParrafo();
}

async function renderizarConImagenes(doc, markdown, fontPath, noteService, figCtx, linkCtx) {
  const partes = markdown.split(/(\[\[IMAGEN:[^\]]+\]\])/g);

  for (const parte of partes) {
    const mImagen = parte.match(/^\[\[IMAGEN:([^|\]]+)(?:\|([^\]]*))?\]\]$/);

    if (mImagen) {
      const attachmentId = mImagen[1];
      const caption      = mImagen[2] ? mImagen[2].trim() : '';

      figCtx.count++;
      const numFig = figCtx.count;
      const figura = { num: numFig, caption, pageIndex: doc.bufferedPageRange().count - 1 };
      figCtx.figuras.push(figura);

      try {
        const adjunto = await noteService.getAttachmentBlob(attachmentId);
        if (adjunto && adjunto.content) {
          const imgBuffer = Buffer.isBuffer(adjunto.content)
            ? adjunto.content
            : Buffer.from(adjunto.content);

          // La figura ocupa a lo sumo el ancho de la columna de texto (se alinea con
          // sus márgenes) y hasta ALTO_MAX de alto, con sitio para el pie en la misma
          // página. Abajo se decide qué pasa si no cabe en lo que queda.
          const ALTO_MAX   = 400;
          const footerBuf  = 18;
          const anchoMax   = PAGE_W - MARGIN * 2;

          const img = doc.openImage(imgBuffer);
          let escala = Math.min(anchoMax / img.width, ALTO_MAX / img.height);

          const label = `Fig. ${numFig}`;
          doc.font(fontPath).fontSize(8);
          const altoPie = doc.heightOfString(caption ? `${label}  ${caption}` : label,
            { width: PAGE_W - MARGIN * 2, lineGap: 2 });

          // Si no cabe a su tamaño pero queda al menos ALTO_FIG_MIN (el tope anterior),
          // se encoge a lo que queda: así no deja media página en blanco y nunca sale
          // más chica que antes. Con menos espacio, pasa a la página siguiente.
          const separacion = doc.currentLineHeight(true) * 1.1; // moveDown(0.5) + moveDown(0.6)
          const limite     = PAGE_H - MARGIN_V - footerBuf;
          const disponible = limite - doc.y - separacion - altoPie;
          if (img.height * escala > disponible) {
            if (disponible >= ALTO_FIG_MIN) {
              escala = Math.min(anchoMax / img.width, disponible / img.height);
            } else {
              doc.addPage();
              figura.pageIndex = doc.bufferedPageRange().count - 1;
            }
          }
          const ancho = img.width * escala;
          const alto  = img.height * escala;

          doc.moveDown(0.5);
          const yImagen = doc.y;
          doc.image(img, (PAGE_W - ancho) / 2, yImagen, { width: ancho, height: alto });
          doc.x = MARGIN;
          doc.y = yImagen + alto;
          doc.moveDown(0.6);

          // Etiqueta de figura + caption
          doc.fillColor(COLOR_ACCENT)
             .font(fontPath)
             .fontSize(8)
             .text(label, MARGIN, doc.y, { continued: !!caption, lineGap: 2 });

          if (caption) {
            doc.fillColor(COLOR_DIM)
               .fontSize(8)
               .text(`  ${caption}`, { lineGap: 2 });
          }

          doc.moveDown(1);
        }
      } catch (e) {
        console.error('Error insertando imagen adjunta:', e.message);
      }
    } else {
      const texto = parte.trim();
      if (texto) renderizarBloqueMarkdown(doc, texto, fontPath, linkCtx);
    }
  }
}

function insertarIndiceFiguras(doc, figCtx, fontPath, paginasNoNumeradas) {
  if (figCtx.figuras.length === 0) return;

  doc.addPage();

  doc.fillColor(COLOR_ACCENT)
     .font(fontPath)
     .fontSize(11)
     .text('ÍNDICE DE FIGURAS', { align: 'left', characterSpacing: 3 })
     .moveDown(0.5);

  reglaTenue(doc, doc.y, COLOR_ACCENT, 0.5);
  doc.moveDown(1);

  const colWidth = PAGE_W - MARGIN * 2;
  const numCol   = 36; // ancho reservado para "Fig. N"
  const pageCol  = 28; // ancho reservado para el número de página
  const capWidth = colWidth - numCol - pageCol;

  for (const fig of figCtx.figuras) {
    const pageNum = fig.pageIndex - paginasNoNumeradas + 1;

    // Altura real de la entrada: el caption puede envolver a varias líneas
    doc.font(fontPath).fontSize(8.5);
    const alturaCaption = doc.heightOfString(fig.caption || '—', { width: capWidth, lineGap: 2 });

    // Salto de página si la entrada completa no cabe (evita que pdfkit
    // parta el caption solo, dejando Fig./página huérfanos arriba)
    if (doc.y + alturaCaption > PAGE_H - MARGIN_V - 18) {
      doc.addPage();
    }

    const y = doc.y;

    // Número de figura
    doc.fillColor(COLOR_ACCENT)
       .text(`Fig. ${fig.num}`, MARGIN, y, { width: numCol, lineBreak: false });

    // Caption (define la altura de la entrada)
    doc.fillColor(COLOR_TEXT)
       .text(fig.caption || '—', MARGIN + numCol, y, { width: capWidth, lineGap: 2 });
    const yFinCaption = doc.y;

    // Número de página (alineado a la derecha)
    doc.fillColor(COLOR_DIM)
       .text(String(pageNum), MARGIN + numCol + capWidth, y, {
         width: pageCol,
         align: 'right',
         lineBreak: false
       });

    // La siguiente entrada arranca debajo de la línea más baja de esta
    doc.y = Math.max(doc.y, yFinCaption);
    doc.moveDown(0.5);
  }
}

function insertarIndiceNotasCodigo(doc, codeCtx, fontPath, paginasNoNumeradas) {
  if (codeCtx.notas.length === 0) return;

  doc.addPage();

  doc.fillColor(COLOR_ACCENT)
     .font(fontPath)
     .fontSize(11)
     .text('ÍNDICE DE NOTAS DE CÓDIGO', { align: 'left', characterSpacing: 3 })
     .moveDown(0.5);

  reglaTenue(doc, doc.y, COLOR_ACCENT, 0.5);
  doc.moveDown(1);

  const colWidth  = PAGE_W - MARGIN * 2;
  const pageCol   = 28; // ancho reservado para el número de página
  const tituloCol = colWidth - pageCol;

  for (const nota of codeCtx.notas) {
    const pageNum = nota.pageIndex - paginasNoNumeradas + 1;

    // Altura real de la entrada: el título puede envolver a varias líneas
    doc.font(fontPath).fontSize(8.5);
    const alturaTitulo = doc.heightOfString(nota.titulo, { width: tituloCol, lineGap: 2 });

    if (doc.y + alturaTitulo > PAGE_H - MARGIN_V - 18) {
      doc.addPage();
    }

    const y = doc.y;

    // Título de la nota (define la altura de la entrada)
    doc.fillColor(COLOR_TEXT)
       .text(nota.titulo, MARGIN, y, { width: tituloCol, lineGap: 2 });
    const yFinTitulo = doc.y;

    // Número de página (alineado a la derecha)
    doc.fillColor(COLOR_DIM)
       .text(String(pageNum), MARGIN + tituloCol, y, {
         width: pageCol,
         align: 'right',
         lineBreak: false
       });

    doc.y = Math.max(doc.y, yFinTitulo);
    doc.moveDown(0.5);
  }
}

async function procesarContenidoJerarquico(doc, nodo, turndownService, nivel = 0, contadorPaginas, fontPath, omitirTitulo = false, noteSvc = null, figCtx = null, tocCtx = null, linkCtx = null, codeCtx = null) {
  if (!nodo) return contadorPaginas;

  let fontSize, isTitle;

  // Destino nombrado para que los enlaces internos #root/... salten a esta nota.
  // Se registra una sola vez por noteId (las notas clonadas aparecen más de una vez).
  const registrarDestino = () => {
    if (nodo.noteId && linkCtx && !linkCtx.destinos.has(nodo.noteId)) {
      doc.addNamedDestination(nodo.noteId, 'XYZ', null, doc.y, null);
      linkCtx.destinos.add(nodo.noteId);
    }
  };

  if (!omitirTitulo) {
    switch (nivel) {
      case 0:
        // Convención de libro: la portada de Parte abre en página impar
        // (derecha, índice par desde 0); si no cae ahí, va una hoja en blanco.
        if (doc.bufferedPageRange().count % 2 === 1) hojaEnBlanco(doc);
        doc.addPage();
        fontSize = 18;
        isTitle  = true;

        registrarDestino();

        if (tocCtx && !nodo.title?.toLowerCase().includes('tres estudios')) {
          tocCtx.push({ title: nodo.title, nivel, pageIndex: doc.bufferedPageRange().count - 1, noteId: nodo.noteId });
        }

        {
          const titleY = (PAGE_H - fontSize) / 2;
          reglaTenue(doc, titleY - 24, COLOR_ACCENT, 0.5);
          doc.fillColor(COLOR_ACCENT)
             .font(fontPath)
             .fontSize(fontSize)
             .text(nodo.title.toUpperCase(), MARGIN, titleY, {
               width: PAGE_W - MARGIN * 2,
               align: 'center',
               characterSpacing: 1
             });
          reglaTenue(doc, titleY + fontSize * 1.6, COLOR_ACCENT, 0.5);
        }
        // El reverso de la portada de Parte queda en blanco
        hojaEnBlanco(doc);
        break;

      case 1:
        doc.addPage();
        fontSize = 14;
        isTitle  = true;

        registrarDestino();

        if (tocCtx && !nodo.title?.toLowerCase().includes('tres estudios')) {
          tocCtx.push({ title: tituloConNumero(nodo), nivel, pageIndex: doc.bufferedPageRange().count - 1, noteId: nodo.noteId });
        }

        doc.fillColor(COLOR_ACCENT)
           .font(fontPath)
           .fontSize(fontSize)
           .text(tituloConNumero(nodo).toUpperCase(), { align: 'left', paragraphGap: 6, characterSpacing: 1 })
           .moveDown(0.4);

        reglaTenue(doc, doc.y, COLOR_ACCENT, 0.5);
        doc.moveDown(1);
        break;

      case 2:
        fontSize = 12.5;
        isTitle  = true;
        if (doc.y + fontSize * 3 + espacioArranque(doc, nodo) > LIMITE_INF) doc.addPage();

        registrarDestino();

        if (tocCtx && !nodo.title?.toLowerCase().includes('tres estudios')) {
          tocCtx.push({ title: tituloConNumero(nodo), nivel, pageIndex: doc.bufferedPageRange().count - 1, noteId: nodo.noteId });
        }

        doc.moveDown(1);
        doc.fillColor(COLOR_TEXT)
           .font(fontPath)
           .fontSize(fontSize)
           .text(tituloConNumero(nodo).toUpperCase(), { characterSpacing: 2.5, paragraphGap: 4 })
           .moveDown(0.3);
        break;

      case 3:
        fontSize = 11.5;
        isTitle  = true;
        if (doc.y + fontSize * 2.5 + espacioArranque(doc, nodo) > LIMITE_INF) doc.addPage();

        registrarDestino();

        if (tocCtx && !nodo.title?.toLowerCase().includes('tres estudios')) {
          tocCtx.push({ title: nodo.title, nivel, pageIndex: doc.bufferedPageRange().count - 1, noteId: nodo.noteId });
        }

        doc.moveDown(0.8);
        doc.fillColor(COLOR_TEXT)
           .font(fontPath)
           .fontSize(fontSize)
           .text(nodo.title, { paragraphGap: 4 })
           .moveDown(0.2);
        break;

      case 4:
        fontSize = 10.5;
        isTitle  = true;
        if (doc.y + fontSize * 2.5 + espacioArranque(doc, nodo) > LIMITE_INF) doc.addPage();

        registrarDestino();

        if (tocCtx && !nodo.title?.toLowerCase().includes('tres estudios')) {
          tocCtx.push({ title: nodo.title, nivel, pageIndex: doc.bufferedPageRange().count - 1, noteId: nodo.noteId });
        }

        doc.moveDown(0.4);
        doc.fillColor(COLOR_DIM)
           .font(fontPath)
           .fontSize(fontSize)
           .text(nodo.title, { paragraphGap: 4 })
           .moveDown(0.15);
        break;

      default:
        fontSize = 9;
        isTitle  = false;
    }
  }

  // Notas sin título renderizado (nivel profundo o título omitido, p.ej. Referencias)
  registrarDestino();

  if (nodo.content && nodo.content.trim() !== '') {
    const content = Buffer.isBuffer(nodo.content) ? nodo.content.toString('utf8') : nodo.content;

    if (nodo.type === 'code') {
      // Nota de código: texto plano, directo al render monoespaciado
      const paginaBloque = renderizarBloqueCodigo(doc, content, FUENTE_MONO, FUENTE_MONO_BOLD);
      if (codeCtx && paginaBloque !== null) {
        codeCtx.notas.push({ titulo: tituloConNumero(nodo), pageIndex: paginaBloque });
      }
      doc.moveDown(0.4);
    } else {
      let markdown;
      try {
        markdown = turndownService.turndown(content);
      } catch (error) {
        console.error('Error procesando contenido:', error);
        markdown = '(error al procesar contenido)';
      }

      if (markdown.trim() !== '') {
        await renderizarConImagenes(doc, markdown, fontPath, noteSvc, figCtx, linkCtx);
        doc.moveDown(0.4);
      }
    }

    contadorPaginas++;
  }

  if (nodo.children && nodo.children.length > 0) {
    const esReferencias = nodo.title && nodo.title.trim().toLowerCase() === 'referencias';
    const omitirTituloHijos = omitirTitulo || esReferencias;
    for (const hijo of nodo.children) {
      contadorPaginas = await procesarContenidoJerarquico(
        doc, hijo, turndownService, nivel + 1, contadorPaginas, fontPath, omitirTituloHijos, noteSvc, figCtx, tocCtx, linkCtx, codeCtx
      );
    }
  }

  return contadorPaginas;
}

router.get('/', async (req, res) => {
  try {
    const fontPath = path.join(fontsPath, 'SpaceGrotesk.ttf');
    console.log('Usando fuente en:', fontPath);

    const fs = await import('fs');
    if (!fs.existsSync(fontPath)) {
      throw new Error(`No se encuentra la fuente: ${fontPath}`);
    }

    const rootFiltrado = await noteService.getCompleteTree();
    asignarNumeracion(rootFiltrado);

    const doc = new PDFDocument({
      size: [PAGE_W, PAGE_H],
      margins: { top: MARGIN_V, bottom: MARGIN_V, left: MARGIN, right: MARGIN },
      bufferPages: true
    });

    let contadorPaginas = 0;
    const figCtx  = { count: 0, figuras: [] };
    const codeCtx = { notas: [] };

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="TEA.pdf"');
    doc.pipe(res);

    const turndownService = turndown({
      headingStyle: 'atx',
      bulletListMarker: '-',
      codeBlockStyle: 'fenced'
    });

    turndownService.addRule('nbsp', {
      filter: ['nbsp'],
      replacement: () => ' '
    });

    turndownService.addRule('triliumFigure', {
      filter: (node) => {
        return node.nodeName === 'FIGURE' &&
               node.className && node.className.includes('image');
      },
      replacement: (content, node) => {
        const img = node.querySelector('img');
        if (!img) return '';
        const src = img.getAttribute('src') || '';
        const match = src.match(/api\/attachments\/([^/]+)\//);
        if (!match) return '';
        const figcaption = node.querySelector('figcaption');
        const caption = figcaption ? figcaption.textContent.trim() : '';
        return `\n\n[[IMAGEN:${match[1]}|${caption}]]\n\n`;
      }
    });

    // ── PORTADA ──────────────────────────────────────────────────────────────
    // Contenido de la carátula oficial del Posgrado en Música (plantilla
    // caratula-tesis-o-tesina.docx): escudo, entidades, título, «Tesis», grado,
    // presenta, comité tutor con entidad de adscripción, lugar y año; en la
    // página siguiente, la declaración de ética académica. El diseño es propio
    // (pendiente de consulta con la Coordinación, 2026-12).
    {
      const x = MARGIN;
      const y0 = MARGIN_V + 4;

      // El escudo mide lo mismo que el bloque de entidades: su borde superior
      // coincide con las mayúsculas de la primera línea y el inferior con la
      // línea base de la última («Instituto de Investigaciones Antropológicas»;
      // pedido del autor 2026-12-18). Las posiciones de las líneas no dependen
      // de x, así que se calculan antes de dibujar: una línea, un moveDown(0.4)
      // y cuatro líneas más.
      doc.font(fontPath).fontSize(9);
      const lineaH = doc.currentLineHeight(true);
      const ascendente = doc._font.ascender / 1000 * 9;
      const altoMayus = doc._font.capHeight / 1000 * 9;
      const yPrimera = y0 + 2;
      const yUltima = yPrimera + lineaH * (1 + 0.4 + 3);
      const escudoY = yPrimera + ascendente - altoMayus;
      const escudoH = (yUltima + ascendente) - escudoY;
      const escudoW = escudoH * 900 / 1012;
      const textoX = x + escudoW + 14;

      // Escudo: Wikimedia Commons, «Escudo-UNAM-escalable.svg» (dominio
      // público; insignia de la UNAM). Rasterizado a 900 px desde el SVG,
      // que también está en assets/img/.
      doc.image(ESCUDO_UNAM, x, escudoY, { width: escudoW, height: escudoH });

      doc.fillColor(COLOR_DIM).font(fontPath).fontSize(9)
         .text('UNIVERSIDAD NACIONAL AUTÓNOMA DE MÉXICO', textoX, yPrimera, { align: 'left' })
         .moveDown(0.4)
         .text('Programa de Maestría y Doctorado en Música', textoX, doc.y, { align: 'left' })
         .text('Facultad de Música', { align: 'left' })
         .text('Instituto de Ciencias Aplicadas y Tecnología', { align: 'left' })
         .text('Instituto de Investigaciones Antropológicas', { align: 'left' });

      doc.y = Math.max(doc.y, escudoY + escudoH) + 16;
      doc.x = x;
      reglaTenue(doc, doc.y, '#cccccc', 0.4);
      doc.y += 20;

      doc.fillColor(COLOR_ACCENT).font(fontPath).fontSize(18)
         .text(CARATULA.titulo, x, doc.y, { align: 'left', characterSpacing: 1 })
         .moveDown(0.4);

      doc.fillColor(COLOR_DIM).font(fontPath).fontSize(9)
         .text(CARATULA.subtitulo, { align: 'left', lineGap: 4 })
         .moveDown(1.4);

      doc.fillColor(COLOR_TEXT).font(fontPath).fontSize(10.5)
         .text('Tesis', { align: 'left' })
         .moveDown(0.5);

      doc.fillColor(COLOR_DIM).font(fontPath).fontSize(9)
         .text('Que, para optar por el grado de', { align: 'left' })
         .moveDown(0.4);

      doc.fillColor(COLOR_TEXT).font(fontPath).fontSize(10.5)
         .text(CARATULA.grado, { align: 'left' })
         .moveDown(0.9);

      doc.fillColor(COLOR_DIM).font(fontPath).fontSize(9)
         .text('Presenta', { align: 'left' })
         .moveDown(0.4);

      doc.fillColor(COLOR_TEXT).font(fontPath).fontSize(12)
         .text(CARATULA.autor, { align: 'left' })
         .moveDown(1.2);

      doc.fillColor(COLOR_DIM).font(fontPath).fontSize(9)
         .text('Miembros del comité tutor', { align: 'left' })
         .moveDown(0.4);
      doc.fillColor(COLOR_TEXT).font(fontPath).fontSize(9);
      for (const m of CARATULA.comite) {
        doc.text(`${m.nombre}${m.rol ? `, ${m.rol}` : ''} (${m.entidad})`, { align: 'left', lineGap: 2 });
      }

      // Lugar y año, al pie de la portada.
      doc.fillColor(COLOR_DIM).font(fontPath).fontSize(9)
         .text(CARATULA.lugarFecha, x, PAGE_H - MARGIN_V - 12, { align: 'left', lineBreak: false });
    }

    // ── DECLARACIÓN DE ÉTICA ACADÉMICA (página 1) ───────────────────────────
    // La plantilla oficial la pide en la página siguiente a la carátula, con
    // firma al calce. Texto literal de la plantilla. Va en la mitad inferior
    // de la página, que antes quedaba en blanco.
    doc.addPage();
    {
      const x = MARGIN;
      const ancho = PAGE_W - 2 * MARGIN;
      doc.font(fontPath).fontSize(9);
      const altoTexto = doc.heightOfString(DECLARACION_ETICA, { width: ancho, align: 'left', lineGap: 3 });
      const altoBloque = 14 + altoTexto + 56 + 12;
      let y = PAGE_H - MARGIN_V - altoBloque;

      doc.fillColor(COLOR_DIM).text('Declaración de ética académica', x, y, { align: 'left' });
      y += 14;
      doc.fillColor(COLOR_TEXT)
         .text(DECLARACION_ETICA, x, y, { width: ancho, align: 'left', lineGap: 3 });
      y += altoTexto + 44;

      // Firma al calce
      doc.moveTo(x, y).lineTo(x + 170, y).lineWidth(0.5).strokeColor(COLOR_DIM).stroke();
      doc.fillColor(COLOR_DIM).fontSize(9)
         .text(CARATULA.autor, x, y + 5, { align: 'left', lineBreak: false });
    }
    // (El índice agrega sus páginas a partir de aquí: empieza en la página 2.)

    // ── CAPÍTULOS ─────────────────────────────────────────────────────────────
    const aclaracionesChapter = rootFiltrado.children?.find(ch =>
      ch.title && ch.title.trim().toLowerCase().includes('aclaraciones')
    );
    const remainingChapters = rootFiltrado.children?.filter(
      ch => ch !== aclaracionesChapter && ch.title && ch.title.toLowerCase() !== 'referencias'
    ) || [];
    const referencesNode = rootFiltrado.children?.find(
      ch => ch.title && ch.title.toLowerCase() === 'referencias'
    );

    // Pre-calcular páginas que necesita el índice
    const entradasTocVacio = [];
    if (aclaracionesChapter) recolectarEntradasToc(aclaracionesChapter, 0, false, entradasTocVacio);
    for (const cap of remainingChapters) recolectarEntradasToc(cap, 0, false, entradasTocVacio);
    if (referencesNode) recolectarEntradasToc(referencesNode, 0, false, entradasTocVacio);

    const indicePagesCount = await contarPaginasIndice(entradasTocVacio, fontPath);
    console.log(`Índice necesita ${indicePagesCount} páginas`);

    // Reservar exactamente esas páginas como placeholder
    const indicePageIndex = 2;
    for (let i = 0; i < indicePagesCount; i++) doc.addPage();

    // La Parte I abre en impar: si el índice ocupa un número impar de hojas,
    // va una en blanco detrás. Se reserva aquí y no en la regla de paridad de
    // las Partes para que el folio 1 siga siendo la portada de la Parte I.
    const blancaTrasIndice = indicePagesCount % 2 === 1;

    // Página 0: portada / Página 1: en blanco / Páginas 2..(2+N-1): índice
    const PAGINAS_NO_NUMERADAS = 2 + indicePagesCount + (blancaTrasIndice ? 1 : 0);

    const tocCtx = [];

    // Enlaces internos #root/...: ids de las notas que entran al PDF
    // (los enlaces a notas fuera del árbol se imprimen como texto plano)
    const idsNotas = new Set();
    (function recolectarIds(n) {
      if (!n) return;
      if (n.noteId) idsNotas.add(n.noteId);
      (n.children || []).forEach(recolectarIds);
    })({ children: rootFiltrado.children });
    const linkCtx = { ids: idsNotas, destinos: new Set() };

    if (aclaracionesChapter) {
      contadorPaginas = await procesarContenidoJerarquico(
        doc, aclaracionesChapter, turndownService, 0, contadorPaginas, fontPath, false, noteService, figCtx, tocCtx, linkCtx, codeCtx
      );
    }

    for (const capitulo of remainingChapters) {
      contadorPaginas = await procesarContenidoJerarquico(
        doc, capitulo, turndownService, 0, contadorPaginas, fontPath, false, noteService, figCtx, tocCtx, linkCtx, codeCtx
      );
    }

    if (referencesNode) {
      contadorPaginas = await procesarContenidoJerarquico(
        doc, referencesNode, turndownService, 0, contadorPaginas, fontPath, false, noteService, figCtx, tocCtx, linkCtx, codeCtx
      );
    }

    // ── ÍNDICE (volver a las páginas placeholder y rellenar) ──────────────────
    insertarIndiceConPaginas(doc, tocCtx, fontPath, PAGINAS_NO_NUMERADAS, indicePageIndex, indicePagesCount);

    // Volver a la última página para continuar
    const lastPage = doc.bufferedPageRange().start + doc.bufferedPageRange().count - 1;
    doc.switchToPage(lastPage);

    // ── ÍNDICE DE FIGURAS ─────────────────────────────────────────────────────
    insertarIndiceFiguras(doc, figCtx, fontPath, PAGINAS_NO_NUMERADAS);

    // ── ÍNDICE DE NOTAS DE CÓDIGO ─────────────────────────────────────────────
    insertarIndiceNotasCodigo(doc, codeCtx, fontPath, PAGINAS_NO_NUMERADAS);

    // ── FOOTERS ───────────────────────────────────────────────────────────────
    insertarFooters(doc, fontPath, PAGINAS_NO_NUMERADAS);

    doc.end();
    console.log('PDF generado exitosamente');

  } catch (err) {
    console.error('Error generando PDF:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'Error al generar el PDF',
        details: err.message
      });
    }
  }
});

export default router;
