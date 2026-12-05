// traducir-edicion.js — la gemela en inglés de una edición congelada.
//
// Una edición publicada (publicar.js) es un acta en español: la caminata, los
// fragmentos y el sonido de cada panel. Su versión en inglés no se vuelve a
// caminar ni a medir. Se copia el acta y se cambia sólo el texto, que sale de
// un archivo de traducción escrito y revisado a mano, `traduccion.en.json`, en
// la carpeta de la edición. Así la gemela lee igual y suena igual: los rasgos y
// el material de cada panel se midieron sobre el español y se quedan.
//
// Uso:
//   npm run traducir -- <slug> --plantilla   escribe traduccion.en.json con el español, para llenarlo
//   npm run traducir -- <slug>               escribe instancia.en.json y cuadernillo.en.pdf
//
// Formato de traduccion.en.json:
//   { "titulo": "...",
//     "epigrafe": { "texto": "...", "atribucion": "...", "termino": "..." },   (si la edición lo trae)
//     "narrativa": { "portada": ["..."], "general": ["..."] },                (si la edición la trae)
//     "notas": { "<noteId>": { "title": "...", "frag": "...", "termino": "..." } } }
//
// `termino` es la palabra compartida que justificó el paso. En inglés se imprime
// la traducida y, entre paréntesis, la original: la caminata se decidió sobre el
// español. El script avisa si el término traducido no aparece en el fragmento,
// porque el lector tiene que poder encontrarlo en los dos paneles.
// Los fragmentos de código no se traducen: se imprime el código como se escribió.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderizarPDF } from './render.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const edicionesDir = path.join(__dirname, 'ediciones');

function plantilla(acta) {
  const t = { titulo: acta.params.titulo || '' };
  if (acta.epigrafe) {
    t.epigrafe = { texto: acta.epigrafe.texto, atribucion: acta.epigrafe.atribucion };
    if (acta.epigrafe.termino) t.epigrafe.termino = acta.epigrafe.termino;
  }
  if (acta.narrativa?.portada?.length || acta.narrativa?.general?.length) t.narrativa = acta.narrativa;
  t.notas = {};
  for (const p of acta.pasos) {
    const n = { title: p.title };
    if (!p.esCodigo) n.frag = p.frag;
    if (p.termino) n.termino = p.termino;
    t.notas[p.id] = n;
  }
  return t;
}

const contiene = (texto, palabra) =>
  texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
       .includes(palabra.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''));

function traducir(acta, tr) {
  const avisos = [];
  const en = structuredClone(acta);
  en.idioma = 'en';
  en.original = 'instancia.json';
  en.params.titulo = tr.titulo || acta.params.titulo;

  if (acta.epigrafe) {
    if (!tr.epigrafe) avisos.push('el epígrafe se queda en español');
    else {
      en.epigrafe = { ...acta.epigrafe, ...tr.epigrafe };
      if (acta.epigrafe.termino && tr.epigrafe.termino) en.epigrafe.terminoOriginal = acta.epigrafe.termino;
    }
  }
  if (tr.narrativa) en.narrativa = { ...acta.narrativa, ...tr.narrativa };
  else if (acta.narrativa?.portada?.length) avisos.push('la narrativa de portada se queda en español');

  const tituloEn = new Map();
  for (const p of acta.pasos) tituloEn.set(p.title, tr.notas?.[p.id]?.title || p.title);

  en.pasos = acta.pasos.map((p, i) => {
    const n = tr.notas?.[p.id];
    if (!n) { avisos.push(`paso ${i + 1} (${p.id}): sin traducción`); return p; }
    const q = { ...p, title: n.title || p.title };
    if (!p.esCodigo) {
      if (n.frag) q.frag = n.frag;
      else avisos.push(`paso ${i + 1} (${p.id}): fragmento sin traducir`);
    }
    if (p.origen) q.origen = tituloEn.get(p.origen) || p.origen;
    if (p.termino) {
      if (n.termino) {
        q.termino = n.termino;
        q.terminoOriginal = p.termino;
      } else avisos.push(`paso ${i + 1}: término «${p.termino}» sin traducir`);
    }
    // El término justifica el paso: tiene que leerse en este fragmento y en el
    // del paso de donde viene.
    if (q.termino && !p.esCodigo && !contiene(q.frag, q.termino)) {
      avisos.push(`paso ${i + 1}: «${q.termino}» no aparece en su fragmento`);
    }
    return q;
  });
  en.pasos.forEach((q, i) => {
    if (!q.termino || i === 0) return;
    const prev = en.pasos[i - 1];
    if (!prev.esCodigo && !contiene(prev.frag, q.termino)) {
      avisos.push(`paso ${i + 1}: «${q.termino}» no aparece en el fragmento anterior (${prev.title})`);
    }
  });
  return { en, avisos };
}

async function main() {
  const args = process.argv.slice(2);
  const slug = args.find(a => !a.startsWith('--'));
  if (!slug || !/^[a-z0-9-]+-s\d+$/i.test(slug)) {
    console.error('Uso: npm run traducir -- <slug> [--plantilla]');
    process.exit(1);
  }
  const dir = path.join(edicionesDir, slug);
  const acta = JSON.parse(fs.readFileSync(path.join(dir, 'instancia.json'), 'utf8'));
  const rutaTr = path.join(dir, 'traduccion.en.json');

  if (args.includes('--plantilla')) {
    if (fs.existsSync(rutaTr)) {
      console.error(`Ya existe ${path.relative(process.cwd(), rutaTr)}; no se sobrescribe.`);
      process.exit(1);
    }
    fs.writeFileSync(rutaTr, JSON.stringify(plantilla(acta), null, 2) + '\n');
    console.log(`Plantilla: ${path.relative(process.cwd(), rutaTr)}`);
    return;
  }

  const tr = JSON.parse(fs.readFileSync(rutaTr, 'utf8'));
  const { en, avisos } = traducir(acta, tr);
  fs.writeFileSync(path.join(dir, 'instancia.en.json'), JSON.stringify(en, null, 2));
  const { pdf } = await renderizarPDF(en, 'en');
  fs.writeFileSync(path.join(dir, 'cuadernillo.en.pdf'), pdf);
  console.log(`${slug}: instancia.en.json y cuadernillo.en.pdf`);
  avisos.forEach(a => console.warn(`  aviso: ${a}`));
}

main().catch(err => { console.error(err); process.exit(1); });
