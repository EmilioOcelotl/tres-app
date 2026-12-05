// caminata.js — una caminata simulada por una edición congelada, vuelta audio.
//
// GRABAR (comprimido.js) anota lo que hace una persona en el visor: qué panel
// suena y cuándo. Esta página escribe esa misma partitura sin persona: recorre
// los paneles de la edición en orden, de la portada a la contraportada, y se
// queda en cada uno el tiempo que toma leerlo. Después la partitura pasa por
// el mismo render (render-partitura.js) y el mismo instrumento (OPCIONES_VISOR).
// El resultado es la caminata escuchada como pieza electroacústica, la lectura
// que propuso el tutor de las salidas de la Parte III.
//
// Uso: /caminata.html?edicion=<slug>[&duracion=600][&pausa=2][&semilla=N]
//   duracion  segundos de la pieza (tope: DURACION_MAXIMA, 10 min)
//   pausa     silencio entre panel y panel, en segundos (0 = cruces de 4 s)
//   semilla   azar del grano; por omisión, la de la edición
//
// El tiempo de cada panel es proporcional a lo que hay que leer en él: las
// palabras del fragmento (en el acta en español, que es la que se midió), las
// líneas de un fragmento de código, el título y el epígrafe en la portada. Los
// interludios y la contraportada no tienen texto que leer y llevan un piso fijo.

import { generateSyntheticPixels } from './snapshot.js';
import { Voces, OPCIONES_VISOR } from './voces.js';
import { DURACION_MAXIMA, duracionLegible } from './partitura.js';
import { renderizarPartitura, masterizar, codificarMp3 } from './render-partitura.js';
import { snapsDePaneles } from './paneles.js';

const SNAP = 80;                 // el mismo lado que el visor
const PISO_PALABRAS = 30;        // interludios y contraportada: un respiro
const PALABRAS_POR_LINEA = 6;    // una línea de código se lee como seis palabras

const $ = id => document.getElementById(id);
const log = texto => { $('log').textContent += texto + '\n'; };

const palabras = texto => (texto || '').split(/\s+/).filter(Boolean).length;

function pesoDe(snap, acta) {
    const paso = acta.pasos.find(p => p.id === snap.id);
    if (paso) {
        return paso.esCodigo
            ? Math.max(PISO_PALABRAS, paso.frag.split('\n').filter(l => l.trim()).length * PALABRAS_POR_LINEA)
            : Math.max(PISO_PALABRAS, palabras(paso.title) + palabras(paso.frag));
    }
    if (snap.id.startsWith('portada-')) {
        const ep = acta.epigrafe;
        return Math.max(PISO_PALABRAS, palabras(acta.params.titulo)
            + palabras(ep ? `${ep.texto} ${ep.atribucion}` : (acta.narrativa?.portada || []).join(' ')));
    }
    return PISO_PALABRAS;
}

// La partitura, con la misma forma que Grabador.detener() (partitura.js).
export function escribirPartitura(acta, slug, analizar, { duracion, pausa, semilla }) {
    const sonido = acta.sonido;
    if (!sonido) throw new Error('la edición no congeló su sonido (publicada antes del 2026-09-28)');

    const snaps = snapsDePaneles(acta.params, acta.pasos);
    const pesos = snaps.map(s => pesoDe(s, acta));
    const total = pesos.reduce((a, b) => a + b, 0);
    const util = duracion - pausa * (snaps.length - 1);
    if (util <= snaps.length * 8) throw new Error('la pausa no deja tiempo para los paneles');

    const materiales = {};
    const eventos = [{ t: 0, tipo: 'instancia', receta: acta.params.receta, semilla: acta.params.semilla,
                       titulo: acta.params.titulo, edicion: slug, simulada: true }];
    let t = 0;
    const tabla = [];
    snaps.forEach((snap, i) => {
        const material = sonido.porPanel[snap.id] || null;
        if (material && sonido.materiales[material]) {
            materiales[material] = `/comprimidos/${slug}/snd/${sonido.materiales[material].archivo}`;
        }
        const paso = acta.pasos.find(p => p.id === snap.id);
        const nodo = paso || snap;
        const analisis = analizar(generateSyntheticPixels(nodo, SNAP, SNAP));
        const { brightness, contrast, complexity, colorDistribution } = analisis;
        eventos.push({ t: r3(t), tipo: 'sonar', id: snap.id, titulo: paso?.title || snap.id,
                       analisis: { brightness, contrast, complexity, colorDistribution }, material });
        const dura = util * pesos[i] / total;
        tabla.push({ panel: paso?.title || snap.id, material, inicio: t, dura });
        t += dura;
        if (pausa > 0 && i < snaps.length - 1) {
            eventos.push({ t: r3(t), tipo: 'apagar' });
            t += pausa;
        }
    });
    eventos.push({ t: r3(t), tipo: 'fin' });

    return {
        partitura: {
            partitura: 1,
            inicio: new Date().toISOString(),
            duracion: r3(t),
            semilla,
            simulada: { pesos: 'tiempo de lectura', pausa, edicion: slug },
            eventos,
            materiales
        },
        tabla
    };
}

const r3 = x => Math.round(x * 1000) / 1000;

const reloj = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function caminar() {
    const q = new URLSearchParams(window.location.search);
    const slug = q.get('edicion');
    if (!slug) { log('falta ?edicion=<slug>'); return; }
    const duracion = Math.min(parseFloat(q.get('duracion') || DURACION_MAXIMA), DURACION_MAXIMA);
    const pausa = parseFloat(q.get('pausa') ?? '2');

    const res = await fetch(`/comprimidos/${slug}/instancia.json`);
    if (!res.ok) { log(`no hay edición ${slug}`); return; }
    const acta = await res.json();
    const semilla = parseInt(q.get('semilla') || acta.params.semilla, 10);

    // Sólo para medir el snapshot: el analizador es el de la voz, no suena.
    const mudo = new OfflineAudioContext(1, 128, 44100);
    const voces = new Voces(mudo, OPCIONES_VISOR, { fijar: () => {}, relojExterno: true });
    const { partitura, tabla } = escribirPartitura(acta, slug, px => voces.analizar(px), { duracion, pausa, semilla });

    log(`${acta.params.titulo} · ${slug} · ${duracionLegible(partitura.duracion)} · pausa ${pausa} s · semilla ${semilla}`);
    tabla.forEach(f => log(`  ${reloj(f.inicio)}  ${f.dura.toFixed(1).padStart(5)} s  ${(f.material || '—').padEnd(20)} ${f.panel}`));

    const audio = await renderizarPartitura(partitura, OPCIONES_VISOR, (etapa, x) => {
        $('avance').textContent = `${etapa} ${Math.round(x * 100)}%`;
    });
    partitura.master = masterizar(audio);
    const mp3 = await codificarMp3(audio, (etapa, x) => { $('avance').textContent = `${etapa} ${Math.round(x * 100)}%`; });
    $('avance').textContent = 'listo';

    const nombre = `${slug}_caminata_${duracionLegible(partitura.duracion)}`;
    const enlace = (blob, archivo, texto) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = archivo;
        a.textContent = texto;
        $('salidas').appendChild(a);
    };
    enlace(mp3, `${nombre}.mp3`, `${nombre}.mp3`);
    enlace(new Blob([JSON.stringify(partitura, null, 1)], { type: 'application/json' }), `${nombre}.json`, 'partitura');

    // Para quien la corre sin pantalla (puppeteer): el mp3 en base64 y la partitura.
    const b = new Uint8Array(await mp3.arrayBuffer());
    let bin = '';
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
    window.resultado = { nombre, mp3: btoa(bin), partitura };
}

$('btn-caminar').addEventListener('click', () => {
    $('btn-caminar').disabled = true;
    caminar().catch(err => { log(`error: ${err.message}`); console.error(err); window.resultado = { error: err.message }; });
});
