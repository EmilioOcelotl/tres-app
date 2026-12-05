// textos.js — los textos fijos del visor y del cuadernillo, en español y en inglés.
//
// Lo usan dos sitios: el visor (`comprimido.js`) y el PDF (`render.js`). Por eso
// vive aquí, como paneles.js y snapshot.js: si cada uno tuviera su copia, las dos
// traducciones se separarían. El texto de la tesis no va aquí: una edición en
// inglés trae su propia acta traducida (`instancia.en.json`, ver traducir-edicion.js).
//
// El inglés existe para que una edición congelada se pueda leer fuera de México
// (DAAD, diciembre de 2026). El sonido no cambia con el idioma: los rasgos se
// midieron sobre el texto en español y el acta en inglés los conserva.

export const IDIOMAS = ['es', 'en'];

const T = {
    es: {
        eyebrow:          'TRES ESTUDIOS ABIERTOS',
        sub:              'archivo comprimido · parte III',
        eyebrowPortada:   'TRES ESTUDIOS ABIERTOS · ARCHIVO COMPRIMIDO',
        sinTitulo:        'sin título',
        parte:            { p1: 'parte I', p2: 'parte II', p3: 'parte III', refs: 'referencias', root: 'raíz' },
        palabras:         n => `${n} palabras`,
        enlaces:          n => n === 1 ? '1 enlace interno' : `${n || 0} enlaces internos`,
        inicio:           'punto de partida',
        salto:            o => `salto desde: ${o}`,
        porTermino:       (t, o) => `por «${t}» desde: ${o}`,
        enlazada:         o => `enlazada desde: ${o}`,
        porEpigrafe:      t => `por «${t}»`,
        semillaFecha:     (s, f) => `semilla ${s} · ${f}`,
        irrepetible:      'instancia irrepetible',
        pasosPor:         (s, n) => `semilla ${s} · ${n} pasos por los enlaces internos`,
        regenerarNoRepite:'la caminata depende del estado del documento: regenerar no repite',
        otrasSalidas:     'las otras salidas de esta tesis —',
        visualizacion:    'visualización 3D',
        salidasPdf:       url => `${url}  (PDF · visualización 3D)`,
        recorrido:        (t, s) => `${t} — recorrido de la semilla ${s}`,
        corte:            '8< corte',
        verEnGrafo:       'ver esta nota en el grafo',
        // barra del visor
        renderizar:       'renderizar',
        regenerar:        'regenerar',
        sonido:           si => `sonido: ${si ? 'sí' : 'no'}`,
        grabar:           'grabar',
        detener:          reloj => `detener ${reloj}`,
        escribirReceta:   'escribir receta',
        tituloReceta:     'Receta',
        tituloSemilla:    'Semilla',
        tituloRenderizar: 'Renderizar con esta semilla',
        tituloRegenerar:  'Nueva instancia (semilla nueva)',
        tituloSonido:     'Granulación sobre el snapshot del panel visible',
        tituloGrabar:     'Anota tus decisiones —qué suena, cuándo— y al detener las convierte en un mp3 de hasta 10 min',
        tituloEscribir:   'Escribe tu propia receta y descarga tu cuadernillo',
        etapa:            { materiales: 'cargando materiales', render: 'renderizando', mp3: 'codificando' },
        ajustandoNivel:   'ajustando nivel',
        partitura:        'partitura',
        tituloPartitura:  'La partitura de esta grabación (JSON): con ella se vuelve a producir el mismo audio',
        noRenderizar:     'no se pudo renderizar',
        cargando:         'cargando instancia…',
        generando:        'generando instancia…',
        error:            e => `error: ${e}`,
        otroIdioma:       'english',
        tituloOtroIdioma: 'Read this edition in English',
    },
    en: {
        eyebrow:          'TRES ESTUDIOS ABIERTOS',
        sub:              'compressed archive · part III',
        eyebrowPortada:   'TRES ESTUDIOS ABIERTOS · COMPRESSED ARCHIVE',
        sinTitulo:        'untitled',
        parte:            { p1: 'part I', p2: 'part II', p3: 'part III', refs: 'references', root: 'root' },
        palabras:         n => `${n} words`,
        enlaces:          n => n === 1 ? '1 internal link' : `${n || 0} internal links`,
        inicio:           'starting point',
        salto:            o => `jump from: ${o}`,
        porTermino:       (t, o, original) => original && original !== t
                              ? `by “${t}” (${original}) from: ${o}`
                              : `by “${t}” from: ${o}`,
        enlazada:         o => `linked from: ${o}`,
        porEpigrafe:      (t, original) => original && original !== t ? `by “${t}” (${original})` : `by “${t}”`,
        semillaFecha:     (s, f) => `seed ${s} · ${f}`,
        irrepetible:      'unrepeatable instance',
        pasosPor:         (s, n) => `seed ${s} · ${n} steps through the internal links`,
        regenerarNoRepite:'the walk depends on the state of the document: regenerating does not repeat it',
        otrasSalidas:     'the other outputs of this thesis —',
        visualizacion:    '3D visualization',
        salidasPdf:       url => `${url}  (PDF · 3D visualization)`,
        recorrido:        (t, s) => `${t} — route of seed ${s}`,
        corte:            '8< cut',
        verEnGrafo:       'see this note in the graph',
        renderizar:       'render',
        regenerar:        'regenerate',
        sonido:           si => `sound: ${si ? 'on' : 'off'}`,
        grabar:           'record',
        detener:          reloj => `stop ${reloj}`,
        escribirReceta:   'write a recipe',
        tituloReceta:     'Recipe',
        tituloSemilla:    'Seed',
        tituloRenderizar: 'Render with this seed',
        tituloRegenerar:  'New instance (new seed)',
        tituloSonido:     'Granulation over the snapshot of the visible panel',
        tituloGrabar:     'Writes down your decisions (what sounds, and when) and on stop turns them into an mp3 of up to 10 min',
        tituloEscribir:   'Write your own recipe and download your booklet (Spanish only)',
        etapa:            { materiales: 'loading materials', render: 'rendering', mp3: 'encoding' },
        ajustandoNivel:   'adjusting level',
        partitura:        'score',
        tituloPartitura:  'The score of this recording (JSON): with it the same audio can be produced again',
        noRenderizar:     'could not render',
        cargando:         'loading instance…',
        generando:        'generating instance…',
        error:            e => `error: ${e}`,
        otroIdioma:       'español',
        tituloOtroIdioma: 'Leer esta edición en español',
    }
};

export function textos(idioma) {
    return T[idioma] || T.es;
}
