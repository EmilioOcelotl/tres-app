// comprimido.js — visor web de archivos comprimidos (Parte III).
// La otra cara del cuadernillo impreso: la misma instancia (receta + semilla
// + estado de la BD) como página navegable solo arriba o abajo. La web
// regenera: REGENERAR pide una instancia con semilla nueva al servidor.
// Audio: capa de granulación (GrainEngine + SnapToGrains en dos voces que se
// cruzan, igual que el grafo 3D — ver voces.js) modulada por el panel visible:
// el scroll es el modulador.

import { generateSyntheticPixels } from './snapshot.js';
import { cargarCatalogo, usarCatalogo, catalogo, conTermino, materialParaNota, urlDeMaterial } from './corpus.js';
import { Voces, OPCIONES_VISOR } from './voces.js';
import { Grabador, DURACION_MAXIMA, duracionLegible } from './partitura.js';
import { renderizarPartitura, masterizar, codificarMp3 } from './render-partitura.js';
import { ponerIconos, rotular } from './iconos.js';
import { snapPortada, hayInterludio, snapInterludio, snapContraportada } from './paneles.js';
import { textos } from './textos.js';

const RECETA_DEFAULT  = 'primera-caminata';
const SEMILLA_DEFAULT = 9;

// Bajo /comprimidos/<receta>-s<semilla> el visor sirve una edición congelada:
// lee el acta publicada en vez de pedir una caminata nueva, y toma las imágenes
// del pozo congelado en vez de la base viva (que se vacía si se borra la nota).
// Es lo que hace que el enlace impreso en la tesis siga diciendo lo mismo.
const EDICION = (() => {
    const m = window.location.pathname.match(/^\/comprimidos\/([a-z0-9-]+-s\d+)\/?$/i);
    return m ? m[1] : null;
})();

// `?lang=en` sólo dentro de una edición congelada: lee el acta traducida
// (instancia.en.json) y pone en inglés los textos fijos. El visor vivo regenera
// sobre la base en español, así que ahí no hay inglés que mostrar.
const IDIOMA = EDICION && new URLSearchParams(window.location.search).get('lang') === 'en' ? 'en' : 'es';
const TX = textos(IDIOMA);

// Paletas por Parte sobre papel: mismas tintas que el PDF de render.js,
// índice 0 = tinta plena → 3 = papel (espejo del (3−v)/3 del impreso)
const SNAPSHOT_PALETTES = {
    p1:   [[0,151,178],[85,186,204],[170,220,229],[255,255,255]],
    p2:   [[214,0,127],[228,85,170],[241,170,212],[255,255,255]],
    p3:   [[109,77,224],[158,136,234],[206,196,245],[255,255,255]],
    refs: [[91,99,119],[146,151,164],[200,203,210],[255,255,255]],
    root: [[17,17,17],[96,96,96],[176,176,176],[255,255,255]]
};

const AppState = {
    instancia: null,
    panelActivo: null,
    observer: null,
};

const AudioSystem = {
    initialized:  false,
    grainEnabled: false,
    ctx:   null,
    voces: null,   // dos motores que se cruzan, ver voces.js
    grabador: null, // la partitura de la sesión, ver partitura.js
};

// El instrumento (OPCIONES_VISOR, en voces.js): lo usan las voces en vivo, el
// render de la partitura y la caminata simulada, que tienen que sonar con lo mismo.
const OPCIONES_VOCES = OPCIONES_VISOR;

// ------------------------------------------------- snapshot sintético (port)

const SNAP_W = 80, SNAP_H = 80;


function crearCanvasDither(node, part) {
    const canvas = document.createElement('canvas');
    canvas.className = 'dither';
    canvas.width = SNAP_W;
    canvas.height = SNAP_H;
    const pixels  = generateSyntheticPixels(node, SNAP_W, SNAP_H);
    const palette = SNAPSHOT_PALETTES[part] || SNAPSHOT_PALETTES.root;
    const img  = new ImageData(SNAP_W, SNAP_H);
    for (let i = 0; i < pixels.length; i++) {
        const c = palette[pixels[i]];
        img.data[i * 4]     = c[0];
        img.data[i * 4 + 1] = c[1];
        img.data[i * 4 + 2] = c[2];
        img.data[i * 4 + 3] = 255;
    }
    canvas.getContext('2d').putImageData(img, 0, 0);
    return canvas;
}

// ------------------------------------------------------------ audio (grains)

async function initAudio() {
    if (AudioSystem.initialized) return;
    try {
        AudioSystem.ctx = new (window.AudioContext || window.webkitAudioContext)();

        // Igual que el grafo: el material lo trae el pool cuando se sabe qué panel
        // suena, así que los motores arrancan sin buffer (ver corpus.js). Una edición
        // con el sonido congelado no mira el catálogo vivo: el pool sólo conoce los
        // materiales del acta, servidos desde el pozo de la edición.
        const congelado = sonidoCongelado();
        if (congelado) {
            usarCatalogo({ materiales: Object.entries(congelado.materiales).map(([id, m]) => ({
                ...m, id, url: `/comprimidos/${EDICION}/snd/${m.archivo}`
            })) });
        } else {
            await cargarCatalogo();
        }

        AudioSystem.voces = new Voces(AudioSystem.ctx, OPCIONES_VOCES);
        AudioSystem.grabador = new Grabador(AudioSystem.ctx);
        AudioSystem.voces.connect(AudioSystem.ctx.destination);

        AudioSystem.initialized = true;
        console.log(congelado
            ? `Audio listo — sonido congelado el ${congelado.congelado}: ${catalogo().length} materiales del acta`
            : `Audio listo — ${catalogo().length} materiales, ${conTermino()} con término declarado`);
    } catch (err) {
        console.error('Error iniciando audio:', err);
    }
}

// El acta de una edición publicada trae el material de cada panel (ver
// publicar.js). Sólo cuenta dentro de la edición: REGENERAR sale al visor vivo.
function sonidoCongelado() {
    return EDICION ? AppState.instancia?.sonido || null : null;
}

// QUÉ suena en este panel: lo que dice el acta si la edición lo congeló; si no,
// la regla viva de corpus.js contra el catálogo de hoy. Las ediciones publicadas
// antes del 2026-09-28 no traen `sonido` y siguen sonando por la regla viva.
function materialDelPanel(node) {
    const congelado = sonidoCongelado();
    if (congelado) return congelado.porPanel[node.id] || null;
    return materialParaNota(node);
}

function activateGrains(node) {
    if (!AudioSystem.initialized || !AudioSystem.grainEnabled) return;

    const pixels   = generateSyntheticPixels(node, SNAP_W, SNAP_H);
    const analysis = AudioSystem.voces.analizar(pixels);
    if (!analysis) return;

    const material = materialDelPanel(node);
    AudioSystem.voces.sonar(analysis, material);
    AudioSystem.grabador.sonar(node, analysis, material, urlDeMaterial(material));
}

function deactivateGrains() {
    if (!AudioSystem.initialized) return;
    AudioSystem.voces.apagar();
    AudioSystem.grabador.apagar();
}

// ------------------------------------------------------------- grabación
//
// Grabar no graba sonido: anota una partitura (partitura.js) y al detener la
// renderiza fuera de tiempo real (render-partitura.js). Más de 10 min se
// reparten proporcionalmente en 10. Se descargan el mp3 y la partitura (JSON),
// que es el acta: con ella el mismo audio se puede volver a producir.

function anotarInstancia(instancia) {
    if (!AudioSystem.grabador || !instancia) return;
    const { params } = instancia;
    AudioSystem.grabador.instancia({
        receta:  params.receta || 'visitante',
        semilla: params.semilla,
        titulo:  params.titulo || null,
        edicion: EDICION
    });
}

function relojGrabacion(seg) {
    const s = Math.floor(seg);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(r).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function nombreGrabacion(partitura) {
    const inst = partitura.eventos.find(e => e.tipo === 'instancia');
    const base = inst ? `${inst.receta}-s${inst.semilla}` : 'archivo-comprimido';
    const T = partitura.duracion;
    return T > DURACION_MAXIMA
        ? `${base}_${duracionLegible(T)}-a-${duracionLegible(DURACION_MAXIMA)}`
        : `${base}_${duracionLegible(T)}`;
}

let intervaloGrabacion = null;

async function alternarGrabacion() {
    const btn = document.getElementById('btn-grabar');
    const estado = document.getElementById('grabar-estado');

    if (!AudioSystem.grabador?.grabando) {
        await initAudio();   // el click satisface la restricción del navegador
        if (!AudioSystem.initialized) return;
        const g = AudioSystem.grabador;
        g.iniciar();
        anotarInstancia(AppState.instancia);
        // Si ya suena algo, la partitura empieza con eso.
        if (AudioSystem.grainEnabled && AppState.panelActivo) {
            const node = AppState.panelActivo._snap;
            const analysis = AudioSystem.voces.analizar(generateSyntheticPixels(node, SNAP_W, SNAP_H));
            const material = materialDelPanel(node);
            if (analysis) g.sonar(node, analysis, material, urlDeMaterial(material));
        }
        btn.classList.add('activo');
        estado.textContent = '';
        const pintar = () => rotular(btn, 'detener', TX.detener(relojGrabacion(g.transcurrido)), { parpadea: true });
        pintar();
        intervaloGrabacion = setInterval(pintar, 500);
        return;
    }

    clearInterval(intervaloGrabacion);
    const partitura = AudioSystem.grabador.detener();
    const nombre = nombreGrabacion(partitura);
    btn.classList.remove('activo');
    btn.disabled = true;

    const avance = (etapa, x) => rotular(btn, 'progreso', `${TX.etapa[etapa]} ${Math.round(x * 100)}%`, { progreso: x });
    try {
        const audio = await renderizarPartitura(partitura, OPCIONES_VOCES, avance);
        rotular(btn, 'progreso', TX.ajustandoNivel, { progreso: 1 });
        await new Promise(r => setTimeout(r, 0));
        partitura.master = masterizar(audio);
        const mp3 = await codificarMp3(audio, avance);
        descargar(mp3, `${nombre}.mp3`);
        // La partitura va como enlace y no como segunda descarga automática,
        // que el navegador frena con un permiso.
        const json = new Blob([JSON.stringify(partitura, null, 1)], { type: 'application/json' });
        estado.innerHTML = '';
        const a = el('a');
        rotular(a, 'descargar', TX.partitura);
        a.href = URL.createObjectURL(json);
        a.download = `${nombre}.json`;
        a.title = TX.tituloPartitura;
        estado.appendChild(a);
    } catch (err) {
        console.error('Error renderizando la partitura:', err);
        estado.textContent = TX.noRenderizar;
    } finally {
        btn.disabled = false;
        rotular(btn, 'grabar', TX.grabar);
    }
}

// -------------------------------------------------------------- construcción

function el(tag, className, texto) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

// Cada panel lleva la identidad de su snapshot (la misma que usa el PDF),
// que alimenta tanto el dither visible como los parámetros de granulación.
function panelConSnap(clase, snapNode, part) {
    const panel = el('section', `panel ${clase}`);
    // El nodo entero queda colgado del elemento, no volcado a data-*. Antes el
    // panel guardaba sólo id/level/childCount y el audio se reconstruía de ahí, así
    // que perdía los `rasgos` que sí le llegaban al dither: desde el 2026-09-21 el
    // mismo panel se dibujaba por el texto y sonaba por su lugar en el árbol. Es la
    // misma clase de deriva que unificó snapshot.js, una capa más abajo — la
    // fórmula era una sola, el sitio donde se llama no.
    panel._snap = snapNode;
    panel.dataset.snapId = snapNode.id;   // sigue aquí para inspeccionar en el DOM
    panel.dataset.part = part;
    return panel;
}

// Parte de la instancia → token de tinta (tokens.css).
const TINTA_PARTE = { p1: '--parte-1', p2: '--parte-2', p3: '--parte-3', refs: '--refs', root: '--tinta' };

function construirTira(instancia) {
    const { params, narrativa, pasos, fecha } = instancia;
    const tira = document.getElementById('tira');
    tira.innerHTML = '';

    // portada
    const portadaSnap = snapPortada(params);
    const portada = panelConSnap('panel-portada', portadaSnap, 'p2');
    portada.appendChild(el('div', 'eyebrow', TX.eyebrowPortada));
    portada.appendChild(el('h1', null, params.titulo || TX.sinTitulo));
    portada.appendChild(crearCanvasDither(portadaSnap, 'p2'));
    if (narrativa.portada?.length) {
        portada.appendChild(el('div', 'epigrafe', narrativa.portada.join(' ')));
    } else if (instancia.epigrafe) {
        // Portada automática (cue `epigrafe:`): frase, atribución aparte y, si
        // salió por afinidad con la caminata, el término — igual que el PDF.
        const ep = instancia.epigrafe;
        const bloque = el('div', 'epigrafe', ep.texto);
        bloque.appendChild(document.createElement('br'));
        bloque.appendChild(document.createTextNode(ep.atribucion));
        if (ep.termino) {
            bloque.appendChild(document.createElement('br'));
            bloque.appendChild(el('span', 'epigrafe-termino', TX.porEpigrafe(ep.termino, ep.terminoOriginal)));
        }
        portada.appendChild(bloque);
    }
    portada.appendChild(el('div', 'epigrafe', TX.semillaFecha(params.semilla, fecha)));
    tira.appendChild(portada);

    // fragmentos
    pasos.forEach((paso, i) => {
        const panel = panelConSnap('panel-fragmento', paso, paso.part);
        // sin número de página: el id de la nota y sus datos relacionales, como
        // en el pliego. La secuencia no jerarquiza.
        // El id lleva a la misma nota en el grafo: el puente por nota de vuelta.
        const id = el('a', 'noteid', paso.id);
        id.href = `/?nota=${encodeURIComponent(paso.id)}`;
        id.title = TX.verEnGrafo;
        id.style.color = `var(${TINTA_PARTE[paso.part] || '--tinta'})`;
        panel.appendChild(id);
        panel.appendChild(el('h2', null, paso.title));

        panel.appendChild(el('div', 'via',
            `${TX.parte[paso.part] || ''} · ${TX.palabras(paso.wc)} · ${TX.enlaces(paso.grado)}`));

        // Con `afinidad: termino` el paso se justifica por la palabra que comparten
        // las dos notas, y esa palabra se imprime: el criterio de selección es
        // material de la pieza, no un `via` mudo. El recorte se sesga para que el
        // término se vea en los dos paneles, así el lector puede comprobarlo.
        const via = paso.via === 'inicio' ? TX.inicio
                  : paso.via === 'salto' ? TX.salto(paso.origen)
                  : paso.via === 'palabra' && paso.termino
                    ? TX.porTermino(paso.termino, paso.origen, paso.terminoOriginal)
                  : TX.enlazada(paso.origen);
        panel.appendChild(el('div', 'via', via));

        if (paso.esCodigo && paso.fragHtml) {
            // colorizado en el back con el mismo espejo del overlay 3D
            // (.code-line con sangría francesa + spans tok-*)
            const cont = el('div', 'frag frag-codigo');
            cont.innerHTML = paso.fragHtml;
            panel.appendChild(cont);
        } else if (paso.esCodigo) {
            panel.appendChild(el('pre', 'frag', paso.frag));
        } else {
            panel.appendChild(el('p', 'frag', paso.frag));
        }

        // imágenes reales de la nota, ya separadas a dos tintas y tramadas por el
        // back (`?riso`): en el visor se ve lo que va a salir impreso
        if (paso.imagenes?.length) {
            const cont = el('div', 'imagenes');
            paso.imagenes.forEach(im => {
                const img = document.createElement('img');
                img.src = EDICION
                    ? `/comprimidos/${EDICION}/img/${im.attachmentId}.png`
                    : `/api/comprimidos/attachment/${im.attachmentId}?riso`;
                img.alt = im.nombre;
                img.loading = 'lazy';
                cont.appendChild(img);
                cont.appendChild(el('div', 'pie-img', im.nombre));
            });
            panel.appendChild(cont);
        } else {
            panel.appendChild(crearCanvasDither(paso, paso.part));
        }

        tira.appendChild(panel);

        // interludio sintético cada dos fragmentos (la mezcla: dither entre notas)
        if (hayInterludio(i, pasos.length)) {
            const interSnap = snapInterludio(params, i);
            const inter = panelConSnap('panel-interludio', interSnap, 'p1');
            inter.appendChild(crearCanvasDither(interSnap, 'p1'));
            tira.appendChild(inter);
        }
    });

    // contraportada
    const contraSnap = snapContraportada(params, pasos.length);
    const contra = panelConSnap('panel-contraportada', contraSnap, 'root');
    contra.innerHTML = `
        <div class="fuerte">${TX.irrepetible}</div>
        <div>${TX.pasosPor(params.semilla, pasos.length)}</div>
        <div>${TX.regenerarNoRepite}</div>
        <br>
        <div>${TX.otrasSalidas}</div>
        <div><a href="/">${TX.visualizacion}</a> · <a href="/pdf">PDF</a></div>
    `;
    tira.appendChild(contra);

    // Anclas por panel (deep-link: comprimido.html?...#panel-2)
    tira.querySelectorAll('.panel').forEach((p, i) => { p.id = `panel-${i}`; });

    observarPaneles();
}

// El scroll como modulador: el panel que ocupa más pantalla define los granos.
//
// Hasta el 2026-12-19 se elegía el más visible *de los que acababan de avisar*,
// con umbrales en 0.4 y 0.6. Pero el observer sólo avisa de los paneles que
// cruzaron un umbral, y un panel que baja del 60 % sigue contando como visible:
// al bajar, el panel nuevo entraba al 40 % y 195 px después el anterior, solo en
// su aviso, volvía a ganar. Mientras se leía un panel sonaba el de antes (al
// subir, el de después). Medido en Chromium a 1920×1080 sobre primera-caminata.
//
// Ahora se guarda lo visible de cada panel y gana el que ocupa más alto de
// pantalla (píxeles, no proporción: un panel más alto que la ventana nunca
// llega a 1). Umbrales cada 1 %, unos 9 px. Sin margen (decisión del autor
// 2026-12-19): el cambio cae cuando la frontera entre dos paneles cruza el
// centro de la pantalla, y ahí un movimiento mínimo de la rueda cambia la nota.
// La frontera se puede tocar.
const UMBRALES = Array.from({ length: 101 }, (_, i) => i / 100);

function observarPaneles() {
    if (AppState.observer) AppState.observer.disconnect();
    const visible = new Map();   // panel → alto visible en px
    AppState.observer = new IntersectionObserver(entries => {
        for (const e of entries) {
            visible.set(e.target, e.isIntersecting ? e.intersectionRect.height : 0);
        }
        let panel = null, mayor = 0;
        for (const [p, alto] of visible) {
            if (alto > mayor) { mayor = alto; panel = p; }
        }
        if (!panel || panel === AppState.panelActivo) return;
        AppState.panelActivo = panel;
        activateGrains(panel._snap);
    }, { threshold: UMBRALES });

    document.querySelectorAll('.panel').forEach(p => AppState.observer.observe(p));
}

// --------------------------------------------------------------- instancias

async function cargarInstancia(receta, semilla) {
    const tira = document.getElementById('tira');
    tira.innerHTML = `<div id="estado">${TX.generando}</div>`;
    AppState.panelActivo = null;

    const q = semilla != null ? `&semilla=${semilla}` : '';
    const res = EDICION
        ? await fetch(`/comprimidos/${EDICION}/instancia${IDIOMA === 'en' ? '.en' : ''}.json`)
        : await fetch(`/api/comprimidos/instancia?receta=${encodeURIComponent(receta)}${q}`);
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        tira.innerHTML = `<div id="estado">${TX.error(err.error || res.status)}</div>`;
        return;
    }
    const instancia = await res.json();
    AppState.instancia = instancia;
    anotarInstancia(instancia);

    document.getElementById('inp-semilla').value = instancia.params.semilla;
    // El menú lista las recetas con su título en español; en la edición traducida,
    // la receta que se está leyendo se nombra como en su portada.
    if (IDIOMA !== 'es' && instancia.params.titulo) {
        const opcion = document.getElementById('sel-receta').selectedOptions[0];
        if (opcion) opcion.textContent = instancia.params.titulo;
    }
    if (!EDICION) {
        const url = new URL(window.location);
        url.searchParams.set('receta', receta);
        url.searchParams.set('semilla', instancia.params.semilla);
        history.replaceState(null, '', url);
    }

    construirTira(instancia);
    if (window.location.hash) {
        document.querySelector(window.location.hash)?.scrollIntoView();
    } else {
        window.scrollTo({ top: 0 });
    }
}

async function cargarRecetas() {
    const sel = document.getElementById('sel-receta');
    const res = await fetch('/api/comprimidos/recetas');
    const { recetas } = await res.json();
    sel.innerHTML = '';
    for (const r of recetas) {
        const opt = document.createElement('option');
        opt.value = r.archivo;
        opt.textContent = r.titulo || r.archivo;
        sel.appendChild(opt);
    }
    return recetas;
}

// ------------------------------------------------------ receta de visitante
//
// Los controles escriben una receta en el mismo formato que las del autor
// (cues `clave: valor` + `## Portada`); el texto se muestra, no se edita
// (decisión del autor 2026-09-28), y es lo que se manda. El servidor la pasa por
// el mismo traductor. Nada se publica ni se guarda: VER la muestra en la tira,
// DESCARGAR PDF la imprime.

const Receta = {
    notas: [],           // arranques posibles, de /api/comprimidos/notas
};

const $ = id => document.getElementById(id);
const valorRadio = nombre => document.querySelector(`input[name="${nombre}"]:checked`)?.value;

// ---------------------------------------------- vista previa de la nota

const PREVIA_PALABRAS = 45;
const PREVIA_LINEAS   = 8;     // notas de código: primeras líneas, con sangría
const cachePrevia = new Map();
let turnoPrevia = 0;

async function mostrarPrevia() {
    const cont = $('r-previa');
    const nota = Receta.notas.find(n => n.id === $('r-desde').value);
    if (!nota) { cont.innerHTML = ''; return; }
    const turno = ++turnoPrevia;

    cont.dataset.part = nota.part;
    cont.innerHTML = '';
    const meta = el('div', 'previa-meta',
        `${nota.ruta.concat(nota.title).join(' › ')} · ${nota.wc} palabras`);
    cont.appendChild(meta);
    const cuerpo = el('div', 'previa-cuerpo', '…');
    cont.appendChild(cuerpo);
    const ver = el('a', 'previa-grafo', 'ver en el grafo');
    ver.href = `/?nota=${encodeURIComponent(nota.id)}`;
    cont.appendChild(ver);

    try {
        if (!cachePrevia.has(nota.id)) {
            const res = await fetch(`/api/3d/note/${encodeURIComponent(nota.id)}/content`);
            if (!res.ok) throw new Error(res.status);
            const { data } = await res.json();
            cachePrevia.set(nota.id, data.content?.plain || '');
        }
        if (turno !== turnoPrevia) return;   // se eligió otra mientras cargaba
        const texto = cachePrevia.get(nota.id);
        if (nota.esCodigo) {
            const lineas = texto.split('\n');
            const pre = el('pre', 'previa-cuerpo previa-codigo',
                lineas.slice(0, PREVIA_LINEAS).join('\n') + (lineas.length > PREVIA_LINEAS ? '\n…' : ''));
            cuerpo.replaceWith(pre);
        } else {
            const palabras = texto.split(/\s+/).filter(Boolean);
            cuerpo.textContent = palabras.slice(0, PREVIA_PALABRAS).join(' ')
                + (palabras.length > PREVIA_PALABRAS ? ' …' : '');
        }
    } catch {
        if (turno === turnoPrevia) cuerpo.textContent = 'no se pudo cargar la nota';
    }
}

async function cargarNotasDeArranque(preferida = null) {
    const res = await fetch('/api/comprimidos/notas');
    const { notas } = await res.json();
    Receta.notas = notas;
    const sel = $('r-desde');
    sel.innerHTML = '';
    // Agrupadas por Parte, con la ruta en el árbol: hay cuatro «Léeme».
    const grupos = new Map();
    for (const n of notas) {
        const parte = n.ruta[0] || 'Tres Estudios Abiertos';
        if (!grupos.has(parte)) grupos.set(parte, []);
        grupos.get(parte).push(n);
    }
    for (const [parte, lista] of grupos) {
        const og = document.createElement('optgroup');
        og.label = parte;
        for (const n of lista) {
            const opt = document.createElement('option');
            opt.value = n.id;
            const camino = n.ruta.slice(1).concat(n.title).join(' › ');
            opt.textContent = `${camino} (${n.wc}w${n.esCodigo ? ', código' : ''})`;
            og.appendChild(opt);
        }
        sel.appendChild(og);
    }
    const inicial = notas.find(n => n.id === preferida)
                 || notas.find(n => n.title === 'Aprendizaje de Máquinas');
    if (inicial) sel.value = inicial.id;
    return !preferida || inicial?.id === preferida;
}

function recetaDesdeControles() {
    const titulo  = $('r-titulo').value.trim() || 'Mi caminata';
    const desde   = $('r-desde').value;
    const nota    = Receta.notas.find(n => n.id === desde);
    const epigrafe = valorRadio('r-epigrafe');
    const cobertura = [...document.querySelectorAll('input[name="r-cobertura"]:checked')].map(c => c.value);
    const semilla = $('r-semilla').value.trim();

    const lineas = [
        `# Receta: ${titulo}`,
        '',
        `formato: ${$('r-formato').value}`,
        `desde: ${desde}`,
        `pasos: ${$('r-pasos').value}`,
        `recorte: ${$('r-recorte').value}`,
        `afinidad: ${valorRadio('r-afinidad')}`,
        `codigo: ${valorRadio('r-codigo')}`,
    ];
    if (cobertura.length) lineas.push(`cobertura: ${cobertura.join(', ')}`);
    if (semilla) lineas.push(`semilla: ${semilla}`);
    if (epigrafe === 'anti') lineas.push('epigrafe: anti');
    if (nota) lineas.push('', `(arranca en ${nota.ruta.concat(nota.title).join(' › ')})`);
    const propio = $('r-portada').value.trim();
    if (epigrafe === 'propio' && propio) lineas.push('', '## Portada', '', propio);
    return lineas.join('\n') + '\n';
}

function actualizarTexto() {
    $('r-portada').hidden = valorRadio('r-epigrafe') !== 'propio';
    $('r-texto').value = recetaDesdeControles();
}

function estadoReceta(html, error = false) {
    const e = $('r-estado');
    e.innerHTML = html;
    e.classList.toggle('error', error);
}

function ocupado(si) {
    $('r-ver').disabled = si;
    $('r-pdf').disabled = si;
}

// La semilla que se manda: la del campo si hay; si no, el servidor sortea y la
// devuelve, y se escribe en el campo para que el PDF repita la vista previa.
function cuerpoReceta() {
    const s = parseInt($('r-semilla').value, 10);
    return JSON.stringify({ receta: $('r-texto').value, semilla: Number.isFinite(s) ? s : undefined });
}

async function errorDe(res) {
    const err = await res.json().catch(() => ({}));
    return err.error || `error ${res.status}`;
}

async function verReceta() {
    ocupado(true);
    estadoReceta('generando la caminata<span class="puntos"></span>');
    try {
        const res = await fetch('/api/comprimidos/receta/instancia', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpoReceta()
        });
        if (!res.ok) return estadoReceta(await errorDe(res), true);
        const instancia = await res.json();
        AppState.instancia = instancia;
        anotarInstancia(instancia);
        AppState.panelActivo = null;
        $('r-semilla').value = instancia.params.semilla;
        actualizarTexto();
        construirTira(instancia);
        window.scrollTo({ top: 0 });
        estadoReceta(`semilla ${instancia.params.semilla} · ${instancia.pasos.length} pasos`);
    } catch (err) {
        estadoReceta('no se pudo conectar con el servidor', true);
    } finally {
        ocupado(false);
    }
}

async function descargarReceta() {
    ocupado(true);
    // Con imágenes, la separación a dos tintas tarda unos segundos.
    estadoReceta('imprimiendo el cuadernillo — puede tardar unos segundos<span class="puntos"></span>');
    try {
        const res = await fetch('/api/comprimidos/receta/pdf', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpoReceta()
        });
        if (!res.ok) return estadoReceta(await errorDe(res), true);
        const blob = await res.blob();
        const nombre = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'cuadernillo.pdf';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        estadoReceta(`listo: ${nombre}`);
    } catch (err) {
        estadoReceta('no se pudo conectar con el servidor', true);
    } finally {
        ocupado(false);
    }
}

// `desde`: noteId que llega del grafo («caminar desde aquí»). Devuelve false
// si esa nota no puede arrancar una caminata.
async function abrirReceta(desde = null) {
    const panel = $('receta');
    panel.style.top = `${$('barra').offsetHeight}px`;
    panel.hidden = false;
    $('btn-receta').classList.add('activo');
    if (!Receta.notas.length) {
        let encontrada;
        try {
            encontrada = await cargarNotasDeArranque(desde);
        } catch {
            estadoReceta('no se pudo cargar la lista de notas', true);
            return false;
        }
        actualizarTexto();
        mostrarPrevia();
        if (!encontrada) {
            estadoReceta('esa nota es muy corta para empezar una caminata', true);
            return false;
        }
    }
    return true;
}

function cerrarReceta() {
    $('receta').hidden = true;
    $('btn-receta').classList.remove('activo');
}

function prepararReceta() {
    $('btn-receta').addEventListener('click', () => {
        // Dentro de una edición congelada, la receta propia vive en el visor vivo:
        // la edición es el archivo y no se sobrescribe en sitio.
        if (EDICION) { window.location.href = '/comprimido.html?escribir'; return; }
        if ($('receta').hidden) abrirReceta(); else cerrarReceta();
    });
    $('receta-cerrar').addEventListener('click', cerrarReceta);

    const controles = document.querySelectorAll('#receta input:not(#r-semilla), #receta select, #r-portada');
    controles.forEach(c => c.addEventListener('input', actualizarTexto));
    controles.forEach(c => c.addEventListener('change', actualizarTexto));
    $('r-desde').addEventListener('change', mostrarPrevia);
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !$('receta').hidden) cerrarReceta();
    });
    $('r-semilla').addEventListener('input', actualizarTexto);

    $('r-ver').addEventListener('click', verReceta);
    $('r-pdf').addEventListener('click', descargarReceta);
}

// --------------------------------------------------------------------- init

// Los textos fijos del HTML están en español; en inglés se reescriben antes de
// que ponerIconos los convierta en rótulos. Dentro de una edición, un enlace
// lleva a la misma edición en el otro idioma.
function aplicarIdioma() {
    if (IDIOMA !== 'es') {
        document.documentElement.lang = IDIOMA;
        document.title = `Tres Estudios Abiertos — ${TX.sub}`;
        const poner = (id, texto, titulo) => {
            const e = document.getElementById(id);
            if (!e) return;
            if (texto != null) e.textContent = texto;
            if (titulo != null) e.title = titulo;
        };
        document.querySelector('#barra-titulo .sub').textContent = TX.sub;
        poner('sel-receta', null, TX.tituloReceta);
        poner('inp-semilla', null, TX.tituloSemilla);
        poner('btn-render', TX.renderizar, TX.tituloRenderizar);
        poner('btn-regenerar', TX.regenerar, TX.tituloRegenerar);
        poner('btn-audio', TX.sonido(false), TX.tituloSonido);
        poner('btn-grabar', TX.grabar, TX.tituloGrabar);
        poner('btn-receta', TX.escribirReceta, TX.tituloEscribir);
        const estado = document.getElementById('estado');
        if (estado) estado.textContent = TX.cargando;
    }
    if (!EDICION) return;
    const enlazar = () => {
        const a = el('a', 'otro-idioma', TX.otroIdioma);
        const url = new URL(window.location);
        if (IDIOMA === 'en') url.searchParams.delete('lang'); else url.searchParams.set('lang', 'en');
        a.href = url.pathname + url.search + url.hash;
        a.title = TX.tituloOtroIdioma;
        a.hreflang = IDIOMA === 'en' ? 'es' : 'en';
        document.getElementById('barra-controles').appendChild(a);
    };
    // En español, el enlace sólo aparece si la edición tiene su acta en inglés.
    if (IDIOMA === 'en') enlazar();
    else fetch(`/comprimidos/${EDICION}/instancia.en.json`, { method: 'HEAD' })
        .then(r => { if (r.ok) enlazar(); }).catch(() => {});
}

async function init() {
    aplicarIdioma();
    ponerIconos();
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('flat')) document.body.classList.add('flat');
    const receta  = urlParams.get('receta') || RECETA_DEFAULT;
    // Sin `semilla` se usa el default (la instancia de referencia). Con
    // `semilla=nueva` se pide una sorteada por el servidor — es lo que manda
    // REGENERAR desde una edición congelada, donde "sin semilla" no basta
    // porque el default volvería a fijarla.
    const semillaParam = urlParams.get('semilla');
    const semilla = semillaParam === null ? SEMILLA_DEFAULT
                  : semillaParam === 'nueva' ? null
                  : parseInt(semillaParam, 10);

    await cargarRecetas();
    const sel = document.getElementById('sel-receta');
    if ([...sel.options].some(o => o.value === receta)) sel.value = receta;

    // En una edición congelada los controles no re-sortean en sitio: llevan al
    // visor vivo. La edición es el archivo (citable); /comprimido.html es la
    // máquina (explorable). El salto entre los dos es explícito y va en la URL.
    const irAVivo = (receta, semilla) => {
        const q = new URLSearchParams({ receta, semilla: semilla != null ? String(semilla) : 'nueva' });
        window.location.href = `/comprimido.html?${q}`;
    };

    document.getElementById('btn-render').addEventListener('click', () => {
        const s = parseInt(document.getElementById('inp-semilla').value, 10);
        const semilla = Number.isNaN(s) ? null : s;
        if (EDICION) irAVivo(sel.value, semilla);
        else cargarInstancia(sel.value, semilla);
    });

    document.getElementById('btn-regenerar').addEventListener('click', () => {
        if (EDICION) irAVivo(sel.value, null);
        else cargarInstancia(sel.value, null);   // el servidor elige semilla nueva
    });

    sel.addEventListener('change', () => {
        if (EDICION) irAVivo(sel.value, null);
        else cargarInstancia(sel.value, null);
    });

    const btnAudio = document.getElementById('btn-audio');
    btnAudio.addEventListener('click', async () => {
        await initAudio();   // el click satisface la restricción del navegador
        AudioSystem.grainEnabled = !AudioSystem.grainEnabled;
        rotular(btnAudio, AudioSystem.grainEnabled ? 'sonido-si' : 'sonido-no', TX.sonido(AudioSystem.grainEnabled));
        btnAudio.classList.toggle('activo', AudioSystem.grainEnabled);
        if (AudioSystem.grainEnabled && AppState.panelActivo) {
            activateGrains(AppState.panelActivo._snap);
        } else if (!AudioSystem.grainEnabled) {
            deactivateGrains();
        }
    });

    document.getElementById('btn-grabar').addEventListener('click', alternarGrabacion);

    prepararReceta();

    // Llegada desde el grafo («caminar desde aquí»): la receta abre con esa
    // nota y la caminata se muestra de una vez, en vez de la instancia default.
    const desde = urlParams.get('desde');
    if (desde && !EDICION) {
        if (await abrirReceta(desde)) {
            await verReceta();
            return;
        }
    } else if (urlParams.has('escribir')) {
        abrirReceta();
    }

    await cargarInstancia(sel.value, semilla);

    // Ya con el acta cargada, el selector refleja la receta de la edición.
    if (EDICION && AppState.instancia) {
        const r = AppState.instancia.params.receta;
        if (r && [...sel.options].some(o => o.value === r)) sel.value = r;
    }
}

init();
