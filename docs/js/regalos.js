// ── Regalos por presupuesto (Ailin, 9/12) ─────────────────
// Página propia (#regalos), con el mismo patrón que la de mayoreo: va en el
// flujo del documento, deja el header fijo visible arriba y oculta la landing
// mientras está abierta.
//
// Arriba, siempre visibles, Hombre / Mujer. Debajo, los rangos de precio. Cada
// rango muestra SOLO su franja (en "Menos de L 1,000" va lo de L 600 a L 1,000)
// para que nada se repita; primero los sets y abajo los productos sueltos.
// En "Menos de L 600" y "Menos de L 1,000" hay además un botón "Set de splash y
// crema": junta el splash y la crema del mismo aroma (minis en el de 600, de
// tamaño normal en el de 1,000) con el precio de los dos sumado.
//
// Todo sale del índice ligero del catálogo (llega completo de una vez): nada se
// configura a mano, y lo que Ailin agregue en Shopify aparece en su rango solo.
//
// Ruta: #regalos[/<hombre|mujer>[/<rango>[/set]]]. Cambiar de género o de rango
// reemplaza la entrada del historial (el botón atrás no recorre cada toque);
// abrir el set o un producto sí apila, para volver con atrás.
import { getState, on } from './state.js';
import { productStockTotal } from './stock.js';
import { fetchProductsIndex, fetchProductById } from './api.js';
import { addToCart, canAddNow } from './cart.js';
import { onAdded, aromaKey, nombreDeAroma } from './aroma.js';
import { tieneVariantesReales } from './catalog.js';
import { showToast } from './toast.js';
import { shareLink, siteUrl } from './share.js';

const PAGE_ID = 'regalos-page';
const POR_PAGINA = 48;

// `min` exclusivo y `max` inclusivo: lo de L 600 exacto va en "Menos de L 600".
// Emoji y frase de cada botón: los que mandó Ailin (10/12).
const RANGOS = [
  { k: '300',  t: 'Menos de L 300',   e: '🎀', sub: 'Pequeños detalles',        min: 0,    max: 300,  set: 'manos' },
  { k: '600',  t: 'Menos de L 600',   e: '🌸', sub: 'Detalles para sorprender', min: 300,  max: 600,  set: 'mini' },
  { k: '1000', t: 'Menos de L 1,000', e: '🎁', sub: 'Regalos especiales',       min: 600,  max: 1000, set: 'normal' },
  { k: '2500', t: 'Menos de L 2,500', e: '💗', sub: 'Para consentir',           min: 1000, max: 2500 },
  { k: 'mas',  t: 'Más de L 2,500',   e: '✨', sub: 'Regalos extraordinarios',  min: 2500, max: Infinity },
];

// Lo que cuenta como set de regalo: la colección de sets, sus etiquetas, o
// "Set"/"Kit"/"Calendario" en el nombre (hay sets de minis que solo dicen eso).
const ETIQUETAS_SET = ['Sets Mini', 'Sets Body Care', 'Sets de Perfume', 'Set de Lencería',
                       'Calendarios de Adviento'];
const esSet = p => (p.collectionHandles || []).includes('sets-y-regalos')
  || (p.tags || []).some(t => ETIQUETAS_SET.includes(t))
  || /\b(set|kit|calendario)\b/i.test(p.title);

// Splash y crema corporal (no la de manos, ni el antibacterial, ni el perfume).
const NO_PAR = /\b(set|kit|antibacterial|perfume|ambiental|carro|manos|afeitar|pies)\b/i;
const esSplash = p => /\b(splash|mist|bruma)\b/i.test(p.title) && !NO_PAR.test(p.title);
const esCrema = p => /\b(crema hidratante|loci[oó]n hidratante|body lotion|crema corporal)\b/i
  .test(p.title) && !NO_PAR.test(p.title);
const esMini = p => /\bmini\b/i.test(p.title) || (p.tags || []).includes('Mini Body Care');
// Gel antibacterial (no el spray, las toallitas ni el holder) y crema de manos,
// para el set de "Menos de L 300" (Ailin, 10/12).
const esGelAntibac = p => /\bgel antibacterial\b/i.test(p.title)
  && !/\b(holder|spray|toallitas|set|kit)\b/i.test(p.title);
const esCremaManos = p => /\b(crema de manos|hand cream)\b/i.test(p.title) && !/\b(set|kit)\b/i.test(p.title);

// Los sets que se arman con dos piezas del mismo aroma, según el rango.
const SETS = {
  manos:  { nombre: 'Set de gel antibacterial y crema de manos', a: esGelAntibac, b: esCremaManos,
            texto: 'El gel antibacterial y la crema de manos del mismo aroma.' },
  mini:   { nombre: 'Set de splash y crema mini', a: esSplash, b: esCrema, tam: 'mini',
            texto: 'El splash y la crema del mismo aroma.' },
  normal: { nombre: 'Set de splash y crema', a: esSplash, b: esCrema, tam: 'normal',
            texto: 'El splash y la crema del mismo aroma.',
            // Los de hombre son "Body Spray", no splash (Ailin, 10/12).
            hombre: { nombre: 'Set de body spray y crema', a: p => esBodySpray(p) || esSplash(p),
                      texto: 'El body spray y la crema del mismo aroma.' } },
};
const esHombre = p => (p.tags || []).includes('Hombre');
const esBodySpray = p => /\bbody spray\b/i.test(p.title) && !NO_PAR.test(p.title);
// El set que toca en el rango, con lo propio de hombre si lo tiene.
const setDe = (r, genero) => {
  const base = SETS[r && r.set];
  if (!base) return null;
  return genero === 'hombre' && base.hombre ? { ...base, ...base.hombre } : base;
};

let _indice = null;          // promesa del índice, si no estaba ya en el estado
let _vinoDeAdentro = false;  // se llegó tocando el menú: "Volver" usa el historial
let _vista = null;           // { genero, rango, set } que está dibujada
let _mostrar = POR_PAGINA;   // cuántos productos sueltos se ven (se cargan solos al bajar)
let _sueltos = [];           // la lista completa del rango, para ir agregando
let _io = null;              // IntersectionObserver del centinela del fondo
let _setApilado = false;     // el set se abrió con su botón (atrás vuelve al rango)
let _bajar = false;          // se tocó un rango: al dibujar, bajar a los resultados
let _forzarBajada = false;   // entrar o salir de un set: bajar aunque ya se vean

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const L = n => 'L ' + Number(n).toLocaleString('es-HN', { maximumFractionDigits: 2 });

// ── Ruta ──────────────────────────────────────────────────
function leerRuta(hash) {
  const [, g, r, s] = String(hash || '').replace(/^#/, '').split('/');
  const genero = g === 'hombre' ? 'hombre' : 'mujer';
  const rango = RANGOS.find(x => x.k === r) || null;
  return { genero, rango, set: !!(rango && rango.set && s === 'set') };
}
const rutaDe = v => '#regalos/' + v.genero + (v.rango ? '/' + v.rango.k + (v.set ? '/set' : '') : '');

export function isRegalosOpen() {
  return !!document.getElementById(PAGE_ID);
}

// Tocar "Regalos por presupuesto" en el menú: desde ahí "Volver" regresa atrás.
document.addEventListener('click', e => {
  if (e.target.closest('a[href^="#regalos"]') && !isRegalosOpen()) _vinoDeAdentro = true;
}, true);

export function openRegalos(hash) {
  const v = leerRuta(hash);
  let page = document.getElementById(PAGE_ID);
  if (!page) {
    page = document.createElement('div');
    page.id = PAGE_ID;
    page.className = 'rg-page';
    altoDelHeader(page);
    document.body.appendChild(page);
    document.body.classList.add('rg-open');
    page.addEventListener('click', onClick);
    _vista = null;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }
  // Volver de una ficha a la misma vista: se deja como estaba (y su scroll).
  if (_vista && _vista.genero === v.genero && _vista.rango === v.rango && _vista.set === v.set) {
    devolverFoco(page);
    return;
  }
  // Entrar o salir del set: directo a las opciones. Antes subía hasta arriba y
  // la clienta caía otra vez en los presupuestos, como si no hubiera pasado
  // nada (David, 29/12).
  if (_vista && _vista.set !== v.set) { _bajar = true; _forzarBajada = true; }
  if (!v.set) _setApilado = false;
  _vista = v;
  _mostrar = POR_PAGINA;
  pintar(page);
}

// El header fijo cambia de alto con el ancho (al girar el teléfono): la página
// deja libre siempre lo que mide de verdad.
function altoDelHeader(page) {
  const navEl = document.querySelector('nav');
  page.style.setProperty('--nav-h', `${navEl ? navEl.offsetHeight : 72}px`);
}
window.addEventListener('resize', () => {
  const page = document.getElementById(PAGE_ID);
  if (page) altoDelHeader(page);
});

export function closeRegalos() {
  const page = document.getElementById(PAGE_ID);
  if (!page) return;
  page.remove();
  document.body.classList.remove('rg-open');
  _vista = null;
  _setApilado = false;
  _vinoDeAdentro = false;
}

function salir() {
  if (_vinoDeAdentro && history.length > 1) {
    // Atrás hasta salir de #regalos (si se abrió un set, son dos pasos).
    history.go(_vista && _vista.set && _setApilado ? -2 : -1);
  } else {
    location.hash = 'shop';
  }
}

// Cambiar género o rango: reemplaza la entrada del historial y redibuja.
function irA(v, apilar) {
  if (apilar) { location.hash = rutaDe(v).slice(1); return; }   // hashchange la abre
  history.replaceState(null, '', rutaDe(v));
  _vista = v;
  _mostrar = POR_PAGINA;
  pintar(document.getElementById(PAGE_ID));
}

// ── Datos ─────────────────────────────────────────────────
async function catalogo() {
  const { searchIndex, mayoreo, products } = getState();
  // Una mayorista con sesión ve los regalos a sus precios: los productos de
  // mayoreo (que ya traen variantes, precio de detalle e inventario) (Ailin, 10/12).
  if (mayoreo) return (products || []).map(p => ({ ...p, stock: productStockTotal(p) }));
  if (searchIndex && searchIndex.length) return searchIndex;
  if (!_indice) _indice = fetchProductsIndex().catch(e => { _indice = null; throw e; });
  return _indice;
}

const delGenero = (ps, genero) => ps.filter(p => p.availableForSale && p.price > 0
  && (genero === 'hombre' ? esHombre(p) : !esHombre(p)));
const enRango = (precio, r) => precio > r.min && precio <= r.max;

// Los pares de splash + crema del mismo aroma, del tamaño que toca y con la
// suma dentro del rango. Si un aroma tiene dos cremas (crema y loción), va la
// más barata; a igual precio, la que dice "crema".
function paresDe(ps, r, genero) {
  const cfg = setDe(r, genero);
  if (!cfg) return [];
  const grupos = new Map();
  for (const p of ps) {
    if (cfg.tam && esMini(p) !== (cfg.tam === 'mini')) continue;
    const tipo = cfg.a(p) ? 'splash' : cfg.b(p) ? 'crema' : null;
    if (!tipo) continue;
    const k = aromaKey(p.title);
    if (!k || k.length < 3) continue;
    if (!grupos.has(k)) grupos.set(k, { splash: [], crema: [] });
    grupos.get(k)[tipo].push(p);
  }
  const mejor = lista => lista.slice().sort((a, b) =>
    a.price - b.price || (/crema/i.test(b.title) - /crema/i.test(a.title)))[0];
  const pares = [];
  for (const g of grupos.values()) {
    if (!g.splash.length || !g.crema.length) continue;
    const splash = mejor(g.splash), crema = mejor(g.crema);
    const total = Math.round((splash.price + crema.price) * 100) / 100;
    if (enRango(total, r)) pares.push({ splash, crema, total, nombre: nombreDeAroma(splash.title) });
  }
  return pares.sort((a, b) => a.total - b.total || a.nombre.localeCompare(b.nombre));
}

// ── Dibujo ────────────────────────────────────────────────
function pintar(page) {
  if (!page || !_vista) return;
  const v = _vista;
  page.innerHTML = `
    <div class="rg-shell">
      <div class="rg-head">
        <button class="rg-back" type="button" data-rg-salir aria-label="Volver">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
          Volver
        </button>
        <h1 class="rg-title">Regalos por Presupuesto</h1>
        <span class="rg-spacer" aria-hidden="true"></span>
      </div>
      <div class="rg-empaque">🎁 <b>Empaque de regalo GRATIS</b></div>
      <div class="rg-genero" role="group" aria-label="Para quién es">
        ${['hombre', 'mujer'].map(g => `
          <button type="button" class="rg-genero__btn${v.genero === g ? ' is-on' : ''}"
                  data-rg-genero="${g}" aria-pressed="${v.genero === g}">
            ${g === 'hombre' ? 'Hombre' : 'Mujer'}
          </button>`).join('')}
      </div>
      <p class="rg-paso">¿Cuál es tu presupuesto?</p>
      <div class="rg-rangos">
        ${RANGOS.map(r => `
          <button type="button" class="rg-rango${v.rango === r ? ' is-on' : ''}"
                  data-rg-rango="${r.k}" aria-pressed="${v.rango === r}">
            <span class="rg-rango__e" aria-hidden="true">${r.e}</span>
            <span class="rg-rango__txt"><span class="rg-rango__t">${esc(r.t)}</span>
              <span class="rg-rango__sub">${esc(r.sub)}</span></span>
            <svg class="rg-rango__ir" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"></polyline></svg>
          </button>`).join('')}
      </div>
      <div class="rg-compartir">
        <button type="button" class="rg-compartir__btn" data-rg-compartir>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.6" y1="13.5" x2="15.4" y2="17.5"/><line x1="15.4" y1="6.5" x2="8.6" y2="10.5"/></svg>
          ${v.rango ? 'Compartir esta selección' : 'Compartir esta página'}
        </button>
      </div>
      <div class="rg-res" id="rg-res">${v.rango
        ? '<p class="rg-nota">Cargando productos…</p>'
        : '<p class="rg-nota">Elige un presupuesto para ver las opciones 🎁</p>'}</div>
    </div>`;
  if (!v.rango) return;
  const mia = v;
  catalogo().then(todos => {
    if (_vista !== mia) return;   // ya eligieron otra cosa
    pintarResultado(page.querySelector('#rg-res'), delGenero(todos, v.genero), v);
    if (_bajar) { const f = _forzarBajada; _bajar = _forzarBajada = false; bajarAResultados(page, f); }
  }).catch(() => {
    if (_vista !== mia) return;
    page.querySelector('#rg-res').innerHTML =
      '<p class="rg-nota">No se pudieron cargar los productos. Intente de nuevo en un momento.</p>';
  });
}

function pintarResultado(box, ps, v) {
  if (!box) return;
  const r = v.rango;
  const pares = r.set ? paresDe(ps, r, v.genero) : [];
  const cfgSet = setDe(r, v.genero) || {};
  const nombreSet = cfgSet.nombre || '';

  if (v.set) {
    box.innerHTML = `
      <div class="rg-sec">
        <button type="button" class="rg-lnk" data-rg-volver-rango>← ${esc(r.t)}</button>
        <h2 class="rg-sec__t">${esc(nombreSet)}</h2>
        <p class="rg-sec__sub">${pares.length
          ? `${cfgSet.texto} ${pares.length === 1 ? 'Hay 1 aroma' : `Hay ${pares.length} aromas`} con su par.`
          : 'Por ahora no hay aromas con sus dos piezas disponibles.'}</p>
        <div class="rg-pares">${pares.map(parHTML).join('')}</div>
      </div>`;
    return;
  }

  // De menor a mayor precio (Ailin, 9/12).
  const enEste = ps.filter(p => enRango(p.price, r))
    .sort((a, b) => a.price - b.price || a.title.localeCompare(b.title));
  const sets = enEste.filter(esSet);
  const sueltos = enEste.filter(p => !esSet(p));
  let html = '';
  let setBtn = '';

  if (pares.length) {
    const desde = Math.min(...pares.map(p => p.total));
    const igual = pares.every(p => p.total === desde);
    const fotos = pares.slice(0, 2).flatMap(p => [p.splash, p.crema])
      .map(p => p.images[0]?.url).filter(Boolean).slice(0, 2);
    setBtn = `
      <button type="button" class="rg-setbtn" data-rg-ver-set>
        <span class="rg-setbtn__fotos">${fotos.map(u => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</span>
        <span class="rg-setbtn__txt">
          <span class="rg-setbtn__t">${esc(nombreSet)}</span>
          <span class="rg-setbtn__p">${igual ? '' : 'desde '}${L(desde)}</span>
        </span>
        <span class="rg-setbtn__ver">Ver opciones →</span>
      </button>`;
  }
  // El botón del set de splash y crema va debajo del título "Sets de regalo"
  // (Ailin, 9/12).
  if (sets.length || setBtn) {
    html += `<div class="rg-sec"><h2 class="rg-sec__t">Sets de regalo <span>${sets.length}</span></h2>
      ${setBtn}
      ${sets.length ? `<div class="rg-grid">${sets.map(cardHTML).join('')}</div>` : ''}</div>`;
  }
  if (sueltos.length) {
    const vista = sueltos.slice(0, _mostrar);
    html += `<div class="rg-sec"><h2 class="rg-sec__t">Productos <span>${sueltos.length}</span></h2>
      <div class="rg-grid" id="rg-sueltos">${vista.map(cardHTML).join('')}</div>
      <div class="rg-centinela" id="rg-centinela"${sueltos.length > vista.length ? '' : ' hidden'}>
        <span class="grid-spinner" aria-hidden="true"></span></div></div>`;
  }
  if (!html) html = '<p class="rg-nota">Por ahora no hay productos en este rango.</p>';
  box.innerHTML = html;
  _sueltos = sueltos;
  vigilarFondo();
}

// Como la tienda: al acercarse al fondo se agregan más productos solos (Ailin,
// 9/12: sin "Ver más"). Se agregan al final sin redibujar, para no mover la página.
function vigilarFondo() {
  if (_io) { _io.disconnect(); _io = null; }
  const el = document.getElementById('rg-centinela');
  if (!el || el.hidden) return;
  if (!('IntersectionObserver' in window)) { _mostrar = _sueltos.length; cargarMas(); return; }
  _io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) cargarMas(); },
                                 { rootMargin: '700px 0px' });
  _io.observe(el);
}

function cargarMas() {
  const grid = document.getElementById('rg-sueltos');
  const el = document.getElementById('rg-centinela');
  if (!grid || !el) return;
  const ya = grid.children.length;
  _mostrar = Math.max(_mostrar, ya + POR_PAGINA);
  grid.insertAdjacentHTML('beforeend', _sueltos.slice(ya, _mostrar).map(cardHTML).join(''));
  if (grid.children.length >= _sueltos.length) {
    el.hidden = true;
    if (_io) { _io.disconnect(); _io = null; }
  }
}

// Cuántas hay, como en mayoreo (Ailin, 10/12). Sin control de inventario no se dice nada.
const disponibles = p => (p.stock > 0
  ? `<div class="rg-disp">${p.stock === 1 ? '1 disponible' : `${p.stock} disponibles`}</div>` : '');

// En mayoreo, el precio de tienda tachado al lado, como en el catálogo.
const detalle = p => (getState().mayoreo && p.retailPrice > p.price
  ? ` <s class="rg-detalle">${L(p.retailPrice)}</s>` : '');

function cardHTML(p) {
  const img = p.images[0]?.url;
  return `<div class="rg-card" data-rg-abrir="${esc(p.id)}">
    <div class="rg-card__img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</div>
    <button type="button" class="rg-card__n" data-rg-abrir="${esc(p.id)}"><span>${esc(p.title)}</span></button>
    <div class="rg-card__p">${L(p.price)}${detalle(p)}</div>
    ${disponibles(p)}
    <button type="button" class="rg-card__add" data-rg-add="${esc(p.id)}"
            aria-label="Agregar ${esc(p.title)} al carrito">Agregar</button>
  </div>`;
}

function parHTML(par) {
  const pieza = p => `
    <div class="rg-par__pz" data-rg-abrir="${esc(p.id)}">
      <div class="rg-par__img">${p.images[0]?.url ? `<img src="${esc(p.images[0].url)}" alt="" loading="lazy">` : ''}</div>
      <button type="button" class="rg-par__n" data-rg-abrir="${esc(p.id)}"><span>${esc(p.title)}</span></button>
      <div class="rg-par__p">${L(p.price)}${detalle(p)}</div>
      ${disponibles(p)}
    </div>`;
  return `<div class="rg-par">
    <div class="rg-par__t">${esc(par.nombre)}</div>
    <div class="rg-par__pzs">${pieza(par.splash)}<span class="rg-par__mas">+</span>${pieza(par.crema)}</div>
    <div class="rg-par__pie">
      <span class="rg-par__total">${L(par.total)}</span>
      <button type="button" class="rg-par__add" data-rg-add-par="${esc(par.splash.id)}|${esc(par.crema.id)}"
              aria-label="Agregar el set ${esc(par.nombre)} al carrito">Agregar el set</button>
    </div>
  </div>`;
}

// ── Acciones ──────────────────────────────────────────────
async function productoCompleto(id) {
  return (getState().products || []).find(x => x.id === id) || fetchProductById(id).catch(() => null);
}
const varianteDe = p => (p.variants || []).find(v => v.availableForSale) || null;

// Accesibilidad (29/12): el nombre de cada producto es un botón, así se llega
// con el teclado o el lector de pantalla (la tarjeta entera se sigue tocando con
// el dedo). Al cerrar el producto, el foco vuelve a ese mismo nombre.
let _ultimoAbierto = null;
function devolverFoco(page) {
  if (!_ultimoAbierto || !page) return;
  const b = page.querySelector(`button[data-rg-abrir="${CSS.escape(_ultimoAbierto)}"]`);
  _ultimoAbierto = null;
  if (b) { try { b.focus({ preventScroll: true }); } catch (_) { /* navegador viejo */ } }
}

function abrirProducto(id) {
  _ultimoAbierto = id;
  window.dispatchEvent(new CustomEvent('pp:abrir-producto', { detail: { id } }));
}

async function agregar(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  const texto = btn.textContent;
  btn.textContent = 'Agregando…';
  const p = await productoCompleto(btn.dataset.rgAdd);
  btn.disabled = false;
  btn.textContent = texto;
  if (!p) { abrirProducto(btn.dataset.rgAdd); return; }   // sin datos: que lo vea en su ficha
  // Con tallas o presentaciones hay que elegir: se abre su ficha.
  if (tieneVariantesReales(p)) { abrirProducto(p.id); return; }
  const v = varianteDe(p);
  if (!v || !canAddNow(v.id)) { showToast('limit', p.title); return; }
  onAdded(p, addToCart(p, v));
}

async function agregarPar(btn) {
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Agregando…';
  const [a, b] = await Promise.all(btn.dataset.rgAddPar.split('|').map(productoCompleto));
  const va = a && varianteDe(a), vb = b && varianteDe(b);
  if (!va || !vb || !canAddNow(va.id) || !canAddNow(vb.id)) {
    btn.disabled = false;
    btn.textContent = 'Agregar el set';
    showToast('limit', (a && b) ? nombreDeAroma(a.title) : '');
    return;
  }
  addToCart(a, va);
  addToCart(b, vb);
  btn.textContent = '✓ Agregado';
  showToast('added', 'Set ' + nombreDeAroma(a.title));
  setTimeout(() => { if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Agregar el set'; } }, 2200);
}

// Compartir lo que se está viendo (Ailin, 9/12: "si alguien me pide regalos de
// mujer de menos de 300, poder mandarle esto"). El enlace abre la página
// directo en ese género y ese rango (o en el set). En el teléfono sale el menú
// de compartir (WhatsApp...); en la computadora se copia.
function compartir() {
  const v = _vista;
  if (!v) return;
  // Sin rango elegido: el enlace general de la página (Ailin, 8/12).
  if (!v.rango) { shareLink(siteUrl('#regalos'), '🎁 Regalos por Presupuesto en Pink Power'); return; }
  const para = v.genero === 'hombre' ? 'hombre' : 'mujer';
  const que = v.set
    ? ((setDe(v.rango, v.genero) || {}).nombre || 'Sets de regalo').replace(/^Set /, 'Sets ')
    : `Regalos para ${para} · ${v.rango.t}`;
  shareLink(siteUrl(rutaDe(v)), `🎁 ${que} en Pink Power`);
}

// Al tocar un rango, los regalos quedaban debajo de los botones y no se notaba
// que habían salido (Ailin, 10/12): se baja hasta ellos, dejando a la vista el
// header y Hombre / Mujer, que van pegados arriba.
function bajarAResultados(page, forzar) {
  const res = page && page.querySelector('#rg-res');
  if (!res) return;
  // El título de lo que salió recibe el foco (sin mover la pantalla): quien usa
  // lector de pantalla escucha dónde quedó, y el teclado sigue desde ahí.
  const titulo = res.querySelector('.rg-sec__t');
  if (titulo) {
    titulo.setAttribute('tabindex', '-1');
    try { titulo.focus({ preventScroll: true }); } catch (_) { /* navegador viejo */ }
  }
  const nav = document.querySelector('nav');
  const gen = page.querySelector('.rg-genero');
  const tapa = (nav ? nav.offsetHeight : 72) + (gen ? gen.offsetHeight : 0) + 10;
  // Si ya se ven bien (pantalla grande), no se mueve nada. Al entrar o salir de
  // un set sí, porque lo de arriba es otra cosa.
  const top = res.getBoundingClientRect().top;
  if (!forzar && top < window.innerHeight * 0.55) return;
  if (forzar && top >= tapa - 2 && top < window.innerHeight * 0.35) return;
  res.style.scrollMarginTop = tapa + 'px';
  // Después de que el navegador acomode lo recién dibujado.
  // Sin animación para quien la pidió quitar en su teléfono.
  const suave = !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  requestAnimationFrame(() => res.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' }));
}

function onClick(e) {
  const t = e.target;
  if (t.closest('[data-rg-salir]')) { salir(); return; }
  if (t.closest('[data-rg-compartir]')) { compartir(); return; }
  const g = t.closest('[data-rg-genero]');
  if (g) { if (g.dataset.rgGenero !== _vista.genero) irA({ ..._vista, genero: g.dataset.rgGenero, set: false }); return; }
  const r = t.closest('[data-rg-rango]');
  if (r) {
    const rango = RANGOS.find(x => x.k === r.dataset.rgRango);
    if (rango !== _vista.rango || _vista.set) { _bajar = true; irA({ ..._vista, rango, set: false }); }
    else bajarAResultados(document.getElementById(PAGE_ID));
    return;
  }
  if (t.closest('[data-rg-ver-set]')) { _setApilado = true; irA({ ..._vista, set: true }, true); return; }
  if (t.closest('[data-rg-volver-rango]')) {
    // Entró directo al set (un enlace): no hay a dónde volver con atrás.
    if (_setApilado) history.back();
    else { _bajar = true; _forzarBajada = true; irA({ ..._vista, set: false }); }
    return;
  }
  const add = t.closest('[data-rg-add]');
  if (add) { agregar(add); return; }
  const par = t.closest('[data-rg-add-par]');
  if (par) { agregarPar(par); return; }
  const abrir = t.closest('[data-rg-abrir]');
  if (abrir) abrirProducto(abrir.dataset.rgAbrir);
}

// Si entra a mayoreo con Regalos abierto (al cargar, la sesión llega después),
// se vuelve a dibujar con los precios de mayorista.
let _eraMayoreo = getState().mayoreo;
on('statechange', st => {
  if (st.mayoreo === _eraMayoreo) return;
  _eraMayoreo = st.mayoreo;
  const page = document.getElementById(PAGE_ID);
  if (page && _vista) { _vista = { ..._vista }; _mostrar = POR_PAGINA; pintar(page); }   // vista nueva: lo que venía cargando con los otros precios ya no pinta
});
