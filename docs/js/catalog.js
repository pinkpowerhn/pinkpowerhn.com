import { getState, setState } from './state.js';
import { tokenize, buildCollMap, scoreProduct } from './search.js';
import { shareLink } from './share.js';
import { lowStockLabel, productStockTotal } from './stock.js';
import { discountPct, fmtL } from './price.js';
import { productHasAroma } from './aroma.js';

const FALLBACK_IMG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='533'%3E%3Crect fill='%231a0a0e' width='400' height='533'/%3E%3Ctext fill='%23e8437a' font-family='sans-serif' font-size='13' x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle'%3EPinkPower HN%3C/text%3E%3C/svg%3E";

// Scroll infinito: 24 productos al inicio y se cargan de a 24 conforme se baja.
const INITIAL = 24;
const BATCH = 24;
let _gridFiltered = [];   // lista filtrada actual (de donde se cargan más al bajar)
let _gridShown = 0;       // cuántas tarjetas hay puestas en la grilla
let _gridIO = null;       // IntersectionObserver del centinela del fondo
let _infiniteSuspended = false;  // true al ir a "Ubicación": el centinela no carga
let _lastViewKey = null;         // vista actual (para saber cuándo se navegó de verdad)

// ── Skeletons ─────────────────────────────────────────────
// Tarjetas "fantasma" de carga. Se usan para la parrilla vacía inicial y también
// al final de una parrilla ya pintada, mientras siguen llegando lotes.
function skeletonCardsHTML(n = 8) {
  return Array.from({ length: n }, () => `
    <div class="product-card product-card--skeleton">
      <div class="product-card__image skeleton"></div>
      <div class="product-card__info">
        <div class="skeleton skeleton--text" style="width:70%;height:1rem;margin-bottom:.5rem"></div>
        <div class="skeleton skeleton--text" style="width:40%;height:.85rem"></div>
      </div>
    </div>
  `).join('');
}

export function renderSkeletons(n = 8) {
  const grid = document.getElementById('product-grid');
  if (!grid) return;

  grid.innerHTML = skeletonCardsHTML(n);
}

// ── Íconos de categoría ───────────────────────────────────
// Íconos de línea (heredan el color con currentColor → rosa del tema). Se eligen
// por el handle de la colección; si llega una colección nueva de Shopify sin
// ícono propio, se usa uno genérico de etiqueta.
const _svg = paths =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const COLLECTION_ICONS = {
  // Body Care & Fragancias — frasco con dosificador y destello
  'body-care-fragancias': _svg('<path d="M8 9.5h4.5a1.4 1.4 0 0 1 1.4 1.4v7.7a1.4 1.4 0 0 1-1.4 1.4H8a1.4 1.4 0 0 1-1.4-1.4v-7.7A1.4 1.4 0 0 1 8 9.5Z"/><path d="M9.6 9.5v-1.6h2.3"/><path d="M11.9 7.9V6.4h1.9"/><path d="M13.8 6.4v1.3"/><path d="M17.4 8.1l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4L15.5 10l1.4-.5.5-1.4Z"/>'),
  // Perfumes — frasco redondo con atomizador
  'perfumes': _svg('<circle cx="11.3" cy="15.1" r="5.2"/><path d="M9.6 10.1V8h3.4v2.1"/><path d="M10 8V6.2h2.6V8"/><path d="M13 7.1h2.5V5.4"/><circle cx="16.4" cy="4.7" r=".95"/><path d="M18 4h.01M18.4 5.5h.01"/>'),
  // Sets y Regalos — caja de regalo
  'sets-y-regalos': _svg('<path d="M5.5 9.6h13V19a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V9.6Z"/><path d="M4.3 7.2h15.4v2.4H4.3Z"/><path d="M12 7.2V20"/><path d="M12 7.2C12 7.2 10.6 4 8.7 4 7.5 4 7.1 5 7.1 5.7 7.1 7 9 7.2 12 7.2Z"/><path d="M12 7.2C12 7.2 13.4 4 15.3 4 16.5 4 16.9 5 16.9 5.7 16.9 7 15 7.2 12 7.2Z"/>'),
  // Hogar — casa con corazón
  'hogar': _svg('<path d="M4.5 11.2 12 5l7.5 6.2"/><path d="M6.2 10v9.3h11.6V10"/><path d="M12 17.3 10.1 15.5a1.25 1.25 0 0 1 1.77-1.77l.13.12.13-.12a1.25 1.25 0 0 1 1.77 1.77L12 17.3Z"/>'),
  // Ropa Interior — brassiere
  'lenceria': _svg('<path d="M3.5 8H20.5V9.4C17.5 10 15.3 11.6 14 14.4 13.2 16.1 12.7 16.8 12 16.8 11.3 16.8 10.8 16.1 10 14.4 8.7 11.6 6.5 10 3.5 9.4Z"/>'),
  // Hombres — busto de persona
  'hombres': _svg('<path d="M12 11.2A3.1 3.1 0 1 0 12 5a3.1 3.1 0 0 0 0 6.2Z"/><path d="M5.8 19.6c0-3.4 2.8-5.7 6.2-5.7s6.2 2.3 6.2 5.7"/>'),
  // Accesorios — bolso
  'accesorios': _svg('<path d="M5.3 9h13.4l-1 10.2a1 1 0 0 1-1 .9H7.3a1 1 0 0 1-1-.9L5.3 9Z"/><path d="M9 9V7.2a3 3 0 0 1 6 0V9"/>'),
  // Cuidado Íntimo y Afeitado — rastrillo
  'cuidado-intimo-y-afeitado': _svg('<path d="M7 4.5h10a1 1 0 0 1 1 1V8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1Z"/><path d="M8 9v1.2M10 9v1.2M12 9v1.2M14 9v1.2M16 9v1.2"/><path d="M11.2 10.4h1.6v8.4a.8.8 0 0 1-1.6 0V10.4Z"/>'),
  // Ropa Deportiva — mancuerna
  'ropa-deportiva': _svg('<path d="M7 8.5v7M9.3 6.8v10.4M14.7 6.8v10.4M17 8.5v7"/><path d="M9.3 12h5.4"/>'),
};

const ICON_DEFAULT = _svg('<path d="M20.6 13.4 13.4 20.6a1.5 1.5 0 0 1-2.1 0L4 13.2V5a1 1 0 0 1 1-1h8.2l7.4 7.3a1.5 1.5 0 0 1 0 2.1Z"/><path d="M8 8h.01"/>');

export function iconFor(handle) {
  return COLLECTION_ICONS[handle] || ICON_DEFAULT;
}

// Subcategorías definidas a mano por colección, a pedido del cliente. Cuando una
// colección está aquí, se muestran EXACTAMENTE estas etiquetas (las presentes) y
// en este orden, sin la detección automática. Así el cliente controla la lista y
// el orden, y se excluye todo lo demás.
const SUBCAT_ORDER = {
  'body-care-fragancias': [
    'Splash', 'Cremas', 'Jabones', 'Exfoliantes',
    'Aceites y Serums', 'Afeitado', 'Antibacteriales', 'Mini Body Care',
  ],
  'perfumes': ['Perfumes', 'Mini Perfumes', 'Decants'],
  'sets-y-regalos': ['Calendarios de Adviento', 'Sets Mini', 'Sets Body Care', 'Sets de Perfume'],
  'hogar': ['Velas Aromáticas', 'Spray Ambiental', 'Fragancia Ambiental de Pared', 'Fragancias para Carro', 'Jabón de Manos'],
  'lenceria': ['Panties', 'Brassieres', 'Set de Lencería'],
  // Los sets de hombre solo salían al abrir "Hombres" entero (Ailin, 30/10): los
  // de Body Care no tienen otra subcategoría. Van con las etiquetas de Sets.
  'hombres': ['Perfumes', 'Body Spray', 'Cremas', 'Jabones', 'Antibacteriales', 'Mini Body Care', 'Mini Perfumes',
              'Sets Mini', 'Sets Body Care', 'Sets de Perfume'],
  // Nota: la última etiqueta es "Candelabro para Velas" en Shopify (la clienta la
  // llama "Candelabros"). Se usa el nombre real para que calce con los productos.
  'accesorios': ['Bolsos y Carteras', 'Llaveros y Monederos', 'Maquillaje', 'Holder para Antibacterial', 'Difusores para Carro', 'Difusores Ambientales de Pared', 'Candelabro para Velas', 'Accesorios'],
};

// Conteo global de cada etiqueta (en cuántos productos aparece en toda la
// tienda). Sirve para medir la "contención" de una etiqueta en una colección.
export function collectionTagCounts(products) {
  const globalTag = {};
  for (const p of products)
    for (const t of new Set(p.tags || [])) globalTag[t] = (globalTag[t] || 0) + 1;
  return globalTag;
}

// Etiquetas (subcategorías) a mostrar dentro de una colección. Misma lógica que
// usa el sidebar, extraída para que el megamenú de escritorio muestre EXACTAMENTE
// lo mismo. Si la colección está en SUBCAT_ORDER, se usa esa lista curada; si no,
// se detectan las etiquetas "propias" y se descartan las triviales/ajenas.
export function subcategoriesFor(c, products, globalTag) {
  globalTag = globalTag || collectionTagCounts(products);

  const ordenManual = SUBCAT_ORDER[c.handle];
  if (ordenManual) return ordenManual.slice();

  const prodsInC = products.filter(p => p.collectionHandles.includes(c.handle));
  const sizeC = prodsInC.length || 1;
  const countInC = {};
  for (const p of prodsInC) for (const t of new Set(p.tags || [])) countInC[t] = (countInC[t] || 0) + 1;

  const NATIVE = 0.85;   // contención mínima para que una etiqueta sea "propia"
  const esTrivial = t => countInC[t] >= 0.9 * sizeC;

  const propias = new Set(
    Object.keys(countInC).filter(t => !esTrivial(t) && countInC[t] / globalTag[t] >= NATIVE));
  const cubiertos = prodsInC.filter(p => (p.tags || []).some(t => propias.has(t))).length;
  const bienCubierta = cubiertos / sizeC >= 0.6;

  let tags = bienCubierta
    ? [...propias].sort()
    : Object.keys(countInC).filter(t => !esTrivial(t)).sort();
  if (!tags.length) tags = Object.keys(countInC).sort();
  return tags;
}

// Opción de temporada del menú: no es una colección de Shopify sino la búsqueda
// de la palabra (Ailin pone "Colección Navideña 🎄" en la descripción).
// Para quitarla o cambiarla de temporada, basta con esta constante.
const MENU_DESTACADO = `
      <button class="menu-destacado" data-buscar="Navideña" type="button">
        <span class="collection-ic">${_svg('<path d="M12 3.5 6.5 11h3L5.5 16.5h13L14.5 11h3L12 3.5Z"/><path d="M12 16.5V20.5"/><path d="M19 3.2v3M17.5 4.7h3"/>')}</span>
        <span class="collection-name">Colección Navideña</span>
        <span class="menu-destacado__badge">¡NUEVA!</span>
      </button>
      <!-- Regalos por presupuesto, con el mismo formato y debajo (Ailin, 8/12). -->
      <a class="menu-destacado" href="#regalos">
        <span class="collection-ic">${_svg('<path d="M5.5 9.6h13V19a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V9.6Z"/><path d="M4.3 7.2h15.4v2.4H4.3Z"/><path d="M12 7.2V20"/><path d="M12 7.2C12 7.2 10.6 4 8.7 4 7.5 4 7.1 5 7.1 5.7 7.1 7 9 7.2 12 7.2Z"/><path d="M12 7.2C12 7.2 13.4 4 15.3 4 16.5 4 16.9 5 16.9 5.7 16.9 7 15 7.2 12 7.2Z"/>')}</span>
        <span class="collection-name">Regalos por Presupuesto</span>
        <span class="menu-destacado__badge">¡NUEVO!</span>
      </a>`;

// ── Sidebar — Colecciones (con etiquetas desplegables) ────
// Top level = Colecciones. Click en una colección la expande y muestra sus
// etiquetas. Todo dinámico desde Shopify — no hay nada hardcoded.
export function renderCollectionSidebar(collections) {
  const sidebar = document.getElementById('collection-sidebar');
  if (!sidebar) return;

  const { activeCollection, activeTag, products, productsLoaded } = getState();

  // Conteo global de cada etiqueta (en cuántos productos aparece en toda la
  // tienda). Sirve para medir la "contención": qué parte de los productos de una
  // etiqueta vive dentro de una colección. Una etiqueta cuyos productos viven casi
  // todos aquí es "propia" de la colección; si está repartida (p. ej. un holder de
  // Accesorios etiquetado con el producto que sostiene) no es propia y no se cuela.
  const globalTag = collectionTagCounts(products);

  // ── Build sidebar HTML ──
  // Las colecciones van directo (sin título "Colecciones" ni botón "Todos":
  // hacer clic en una colección ya muestra todos sus productos).
  const sections = [];

  for (const c of collections) {
    const isOpen = activeCollection === c.handle;
    sections.push(`
      <button class="collection-btn${isOpen ? ' is-active' : ''}" data-handle="${c.handle}" aria-expanded="${isOpen}">
        <span class="collection-ic">${iconFor(c.handle)}</span>
        <span class="collection-name">${c.title}</span>
        <span class="collection-chevron" aria-label="${isOpen ? 'Minimizar' : 'Desplegar'}">${isOpen ? '−' : '+'}</span>
      </button>
    `);

    if (isOpen) {
      // Qué etiquetas mostrar en el submenú de esta colección (ver subcategoriesFor:
      // usa la lista curada del cliente o detecta las etiquetas "propias").
      const tagsInCollection = subcategoriesFor(c, products, globalTag);

      if (tagsInCollection.length) {
        sections.push(`
          <div class="tag-group">
            ${tagsInCollection.map(t => `
              <button class="tag-btn${activeTag === t ? ' is-active' : ''}" data-tag="${escapeAttr(t)}">${t}</button>
            `).join('')}
          </div>
        `);
      } else {
        sections.push(`<p class="tag-group tag-group--empty">${productsLoaded ? 'Sin etiquetas' : 'Cargando…'}</p>`);
      }
    }

    // Colección de temporada, destacada debajo de Sets y Regalos (Ailin, 19/11).
    if (c.handle === 'sets-y-regalos') sections.push(MENU_DESTACADO);
  }
  // Si algún día no existe Sets y Regalos, la temporada no se pierde.
  if (!collections.some(c => c.handle === 'sets-y-regalos')) sections.push(MENU_DESTACADO);

  // (Las tallas se muestran ahora en el toolbar superior, solo en ropa interior;
  //  el filtro de precio se quitó del menú a pedido del cliente.)

  sidebar.innerHTML = sections.join('');
}

// ── Megamenú de escritorio (hover sobre "Productos") ──────
// Panel que baja del nav al hacer hover en "Productos". A la izquierda una cinta
// con las colecciones; al pasar sobre una, a la derecha aparecen sus
// subcategorías. Click en la colección → entra a toda la categoría; click en una
// subcategoría → filtra por esa etiqueta. Misma data que el sidebar móvil.
const _megaArrow = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`;

export function renderMegaMenu(collections) {
  const rail = document.getElementById('mega-rail');
  const panels = document.getElementById('mega-panels');
  if (!rail || !panels) return;

  const { products } = getState();
  const globalTag = collectionTagCounts(products);

  rail.innerHTML = collections.map((c, i) => `
    <button class="mega-col${i === 0 ? ' is-active' : ''}" data-handle="${c.handle}" data-idx="${i}" role="tab" aria-selected="${i === 0}">
      <span class="mega-col__ic">${iconFor(c.handle)}</span>
      <span class="mega-col__name">${c.title}</span>
      <span class="mega-col__chev" aria-hidden="true">›</span>
    </button>
  `).join('');

  panels.innerHTML = collections.map((c, i) => {
    const tags = subcategoriesFor(c, products, globalTag);
    const grid = tags.length
      ? `<div class="mega-panel__grid">${tags.map(t =>
          `<button class="mega-tag" data-handle="${c.handle}" data-tag="${escapeAttr(t)}">${t}</button>`).join('')}</div>`
      : `<p class="mega-panel__empty">Ver todos los productos de esta colección.</p>`;
    return `
      <div class="mega-panel${i === 0 ? ' is-active' : ''}" data-idx="${i}" role="tabpanel">
        <button class="mega-panel__all" data-handle="${c.handle}">Ver todo ${c.title} ${_megaArrow}</button>
        ${grid}
      </div>
    `;
  }).join('');
}

// ── Barra de tallas en el toolbar (solo en la categoría de ropa interior) ──
function isLingerieCollection(handle, collections) {
  if (!handle) return false;
  if (handle === 'lenceria') return true;
  const c = (collections || []).find(c => c.handle === handle);
  return /lencer|ropa\s*interior|interior/i.test(c?.title || '');
}

export function renderSizeBar(collections) {
  const bar = document.getElementById('size-filter-bar');
  if (!bar) return;

  const { activeCollection, activeTag, activeSize, products } = getState();

  // Mostramos las tallas cuando se está viendo ropa interior, ya sea:
  //  a) por la colección de lencería directamente, o
  //  b) por una etiqueta cuyos productos viven mayormente en lencería
  //     (p. ej. compartir el link de la etiqueta "Panties").
  let pool = [];
  if (isLingerieCollection(activeCollection, collections)) {
    pool = products.filter(p => p.collectionHandles.includes(activeCollection));
  } else if (activeTag) {
    const tagged = products.filter(p => (p.tags || []).includes(activeTag));
    const lingerieHandles = collections
      .filter(c => isLingerieCollection(c.handle, collections))
      .map(c => c.handle);
    const inLingerie = tagged.filter(p =>
      p.collectionHandles.some(h => lingerieHandles.includes(h))
    );
    // Si la mayoría de los productos con esa etiqueta son de lencería → tallas
    if (tagged.length && inLingerie.length / tagged.length >= 0.5) {
      pool = tagged;
    }
  }

  if (!pool.length) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }

  // Tallas disponibles en esos productos
  const sizes = [...new Set(
    pool
      .flatMap(p => p.variants.map(v => v.title))
      .filter(t => t && t.toLowerCase() !== 'default title')
  )].sort(bySizeOrder);

  if (!sizes.length) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }

  bar.hidden = false;
  bar.innerHTML = `
    <span class="size-filter-bar__label">Talla:</span>
    ${sizes.map(s => `
      <button class="size-btn${activeSize === s ? ' is-active' : ''}" data-size="${escapeAttr(s)}">${s}</button>
    `).join('')}
  `;
}

function escapeAttr(s) {
  return String(s).replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// Orden lógico de tallas (XS, S, M, L, XL, XXL…), no alfabético
function sizeRank(title) {
  const k = String(title).trim().toLowerCase()
    .replace('extra small', 'xs')
    .replace('extra large', 'xl')
    .replace('small', 's')
    .replace('medium', 'm')
    .replace('large', 'l');
  const order = ['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl'];
  const i = order.indexOf(k);
  return i === -1 ? 999 : i;
}

function bySizeOrder(a, b) {
  const ra = sizeRank(a), rb = sizeRank(b);
  if (ra !== rb) return ra - rb;
  // Tallas no estándar (p. ej. numéricas) → orden natural
  return a.localeCompare(b, undefined, { numeric: true });
}

// ── Price range slider ────────────────────────────────────
// Dos <input type=range> superpuestos. Mientras se arrastra solo se repinta
// el relleno y la etiqueta (evento input, sin setState para no perder el
// arrastre). Al soltar (change) se aplica el filtro.
export function wirePriceSlider(root) {
  const wrap = root.querySelector('.price-range');
  if (!wrap) return;

  const lo    = parseFloat(wrap.dataset.lo);
  const hi    = parseFloat(wrap.dataset.hi);
  const minI  = root.querySelector('#price-range-min');
  const maxI  = root.querySelector('#price-range-max');
  const fill  = root.querySelector('#price-range-fill');
  const label = root.querySelector('#price-range-label');
  if (!minI || !maxI || !fill || !label) return;

  const span = (hi - lo) || 1;
  const fmt  = n => Math.round(n).toLocaleString('es-HN');

  function paint() {
    const a = Math.min(parseFloat(minI.value), parseFloat(maxI.value));
    const b = Math.max(parseFloat(minI.value), parseFloat(maxI.value));
    fill.style.left  = ((a - lo) / span) * 100 + '%';
    fill.style.right = (100 - ((b - lo) / span) * 100) + '%';
    label.textContent = `L. ${fmt(a)} — L. ${fmt(b)}`;
  }

  minI.addEventListener('input', () => {
    if (parseFloat(minI.value) > parseFloat(maxI.value)) minI.value = maxI.value;
    paint();
  });
  maxI.addEventListener('input', () => {
    if (parseFloat(maxI.value) < parseFloat(minI.value)) maxI.value = minI.value;
    paint();
  });

  const apply = () => {
    const a = parseFloat(minI.value);
    const b = parseFloat(maxI.value);
    setState({
      priceMin: a <= lo ? null : a,   // en el extremo = sin tope
      priceMax: b >= hi ? null : b,
      currentPage: 1,
    });
  };
  minI.addEventListener('change', apply);
  maxI.addEventListener('change', apply);

  paint();
}

// ── Product grid ──────────────────────────────────────────
// ── Indicador de filtros activos ──────────────────────────
function _esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function _titleCase(s) { return String(s).replace(/\b\w/g, c => c.toUpperCase()); }

export function activeFilterList(collections, st) {
  const out = [];
  if (st.searchQuery) out.push({ key: 'search', label: `Búsqueda: "${st.searchQuery}"` });
  if (st.activeCollection) {
    const c = (collections || []).find(x => x.handle === st.activeCollection);
    out.push({ key: 'collection', label: `Categoría: ${c ? c.title : st.activeCollection}` });
  }
  if (st.activeTag)  out.push({ key: 'tag',  label: st.activeTag });
  if (st.activeSize) out.push({ key: 'size', label: `Talla: ${st.activeSize}` });
  (st.activeCats || []).forEach(k => {
    const c = k.startsWith('c:') && (collections || []).find(x => x.handle === k.slice(2));
    const sub = k.startsWith('ct:') ? k.slice(k.indexOf('|') + 1) : null;
    out.push({ key: `cat:${k}`, label: c ? `Categoría: ${c.title}` : (sub || k.slice(2)) });
  });
  (st.activeBrands || []).forEach(b =>
    out.push({ key: `brand:${b}`, label: `Marca: ${b}` }));
  (st.activeAromas || []).forEach(k =>
    out.push({ key: `aroma:${k}`, label: `Aroma: ${_titleCase(k)}` }));
  if (st.priceMin != null || st.priceMax != null) {
    const a = st.priceMin != null ? `L.${st.priceMin}` : '0';
    const b = st.priceMax != null ? `L.${st.priceMax}` : 'máx';
    out.push({ key: 'price', label: `Precio: ${a}–${b}` });
  }
  return out;
}

export function renderActiveFilters(collections) {
  const cont = document.getElementById('active-filters');
  if (!cont) return;
  const st = getState();
  const list = activeFilterList(collections, st);
  if (!list.length) { cont.hidden = true; cont.innerHTML = ''; return; }
  cont.hidden = false;
  let html =
    `<span class="active-filters__label">Filtros activos:</span>` +
    list.map(f => `<button class="filter-chip" data-clear="${f.key}">${_esc(f.label)}<span class="filter-chip__x" aria-hidden="true">×</span></button>`).join('') +
    `<button class="filter-chip filter-chip--all" data-clear="all">Limpiar todo</button>`;
  // Si hay una búsqueda activa, ofrecer compartir ese grupo de productos por link.
  if (st.searchQuery) {
    html += `<button class="filter-share" id="share-search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.6" y1="10.7" x2="15.4" y2="6.3"></line><line x1="8.6" y1="13.3" x2="15.4" y2="17.7"></line></svg>
      Compartir esta búsqueda</button>`;
  }
  cont.innerHTML = html;
  cont.querySelectorAll('[data-clear]').forEach(b =>
    b.addEventListener('click', () => clearFilter(b.dataset.clear)));
  const sh = cont.querySelector('#share-search');
  if (sh) sh.addEventListener('click', () => {
    const q = getState().searchQuery;
    const url = `${location.origin}${location.pathname}#shop/search/${encodeURIComponent(q)}`;
    shareLink(url, `Mira estos productos (${q}) en PinkPower HN`);
  });
}

export function clearFilter(key) {
  const patch = { currentPage: 1 };
  if (key === 'all') {
    Object.assign(patch, { activeCollection: null, activeTag: null, activeSize: null, activeAromas: [], activeBrands: [], activeCats: [], priceMin: null, priceMax: null, searchQuery: '' });
    _clearSearchInputs();
  } else if (key === 'search') { patch.searchQuery = ''; _clearSearchInputs(); }
  else if (key === 'collection') patch.activeCollection = null;
  else if (key === 'tag')  patch.activeTag = null;
  else if (key === 'size') patch.activeSize = null;
  else if (key === 'price') { patch.priceMin = null; patch.priceMax = null; }
  else if (key === 'aroma') patch.activeAromas = [];
  else if (key.startsWith('aroma:')) {
    const k = key.slice('aroma:'.length);
    patch.activeAromas = (getState().activeAromas || []).filter(a => a !== k);
  }
  else if (key.startsWith('cat:')) {
    const k = key.slice('cat:'.length);
    patch.activeCats = (getState().activeCats || []).filter(x => x !== k);
  }
  else if (key === 'brand') patch.activeBrands = [];
  else if (key.startsWith('brand:')) {
    const b = key.slice('brand:'.length);
    patch.activeBrands = (getState().activeBrands || []).filter(x => x !== b);
  }
  setState(patch);
  syncCatalogHash();   // que la URL refleje los filtros que quedaron (no re-aplicar al refrescar)
}

// Arma el hash compartible de una vista del catálogo. Cuando hay categoría Y
// subcategoría (p. ej. Hombres → Perfumes) las lleva a LAS DOS: si solo fuera la
// etiqueta, el link abriría los perfumes de todo el sitio y no los de Hombres.
export function buildCatalogHash({ activeCollection, activeTag, searchQuery } = {}) {
  if (searchQuery) return `#shop/search/${encodeURIComponent(searchQuery)}`;
  if (activeCollection && activeTag) {
    return `#shop/collection/${encodeURIComponent(activeCollection)}/tag/${encodeURIComponent(activeTag)}`;
  }
  if (activeTag) return `#shop/tag/${encodeURIComponent(activeTag)}`;
  if (activeCollection) return `#shop/collection/${encodeURIComponent(activeCollection)}`;
  return '#shop';
}

// Pone la URL acorde a la colección/etiqueta activas. Se llama tras acciones del
// usuario que cambian filtros (no en la carga inicial, para no pisar la ruta).
export function syncCatalogHash() {
  const h = buildCatalogHash(getState());
  if (location.hash.startsWith('#shop') && !location.hash.includes('/product/') && location.hash !== h) {
    history.replaceState(null, '', h);
  }
}

function _clearSearchInputs() {
  document.querySelectorAll('#search-input, #search-overlay input').forEach(i => { i.value = ''; });
}

export function renderProductGrid(products, collections, activeCollection, searchQuery) {
  const grid = document.getElementById('product-grid');
  if (!grid) return;

  renderActiveFilters(collections);

  const { activeSize, activeTag, activeAromas, activeBrands, activeCats, priceMin, priceMax, sortBy, currentPage, productsLoaded, hideSoldOut } = getState();

  // Solo un cambio de vista REAL (navegar a otra colección/etiqueta/búsqueda/orden)
  // levanta la suspensión del scroll infinito que pudo dejar un viaje a "Ubicación".
  // Un re-render por streaming mantiene la MISMA vista, así que ahí la suspensión se
  // conserva y la sección de abajo no se mueve. El primer render (_lastViewKey null)
  // tampoco cuenta: si contara, un clic a "Ubicación" durante los esqueletos se
  // perdería al llegar el primer lote de productos.
  const viewKey = [activeCollection, activeTag, searchQuery, activeSize, priceMin, priceMax, sortBy, hideSoldOut].join('|');
  if (_lastViewKey !== null && viewKey !== _lastViewKey) _infiniteSuspended = false;
  _lastViewKey = viewKey;

  let filtered = filterProducts(products, collections, activeCollection, searchQuery, activeSize, activeTag, priceMin, priceMax, activeAromas, activeBrands, activeCats);

  // Nunca mostrar productos sin stock (0 unidades), aunque estén activos. Cubre
  // también los "activos" con inventario 0 que Shopify marca availableForSale por
  // "seguir vendiendo sin stock". productStockTotal devuelve null cuando el
  // inventario no se rastrea (ilimitado) → ese sí se muestra.
  filtered = filtered.filter(p => productStockTotal(p) !== 0);

  // Orden por precio (el orden por relevancia ya lo da el filtro de búsqueda)
  if (sortBy === 'price-asc') {
    filtered = [...filtered].sort((a, b) => a.price - b.price);
  } else if (sortBy === 'price-desc') {
    filtered = [...filtered].sort((a, b) => b.price - a.price);
  }

  // Los agotados siempre al final (sin alterar el orden dentro de cada grupo:
  // Array.sort es estable, así que se respeta el orden por precio/relevancia).
  filtered = [...filtered].sort((a, b) =>
    (a.availableForSale === b.availableForSale) ? 0 : (a.availableForSale ? -1 : 1));

  if (!filtered.length) {
    // Si todavía hay productos cargando en background, mostrar skeleton
    // (no "No se encontraron productos") — puede que solo no hayan llegado aún.
    if (!productsLoaded) {
      renderSkeletons(8);
      const rc = document.getElementById('result-count');
      if (rc) rc.textContent = '';
      _teardownSentinel();
      return;
    }
    updateResultCount(0);
    const hayFiltros = activeFilterList(collections, getState()).length > 0;
    grid.innerHTML = hayFiltros
      ? `<div class="shop-empty"><p>No hay productos con los filtros activos.</p>
           <button class="btn btn-primary" data-clear="all">Limpiar filtros</button></div>`
      : `<div class="shop-empty"><p>No se encontraron productos.</p></div>`;
    grid.querySelector('[data-clear="all"]')?.addEventListener('click', () => clearFilter('all'));
    _teardownSentinel();
    return;
  }

  updateResultCount(filtered.length);

  // Scroll infinito: se muestran 24 y el resto se carga al bajar.
  _gridFiltered = filtered;
  _gridShown = Math.min(INITIAL, filtered.length);
  grid.innerHTML = filtered.slice(0, _gridShown).map(p => productCardHTML(p)).join('');
  // Si el catálogo todavía está llegando, unas tarjetas de carga al final avisan
  // que faltan productos por aparecer (sobre todo en vistas filtradas con pocos
  // resultados, donde si no parecería que eso es todo lo que hay).
  if (!productsLoaded) grid.insertAdjacentHTML('beforeend', skeletonCardsHTML(4));
  _setupInfinite();
}

// ── Scroll infinito ───────────────────────────────────────
// Quita el centinela y desconecta el observer.
function _teardownSentinel() {
  if (_gridIO) { _gridIO.disconnect(); _gridIO = null; }
  document.querySelectorAll('#grid-sentinel, #pagination').forEach(n => n.remove());
}

// Carga el siguiente lote de productos al fondo de la grilla (sin recargarla).
function _loadMore() {
  if (_infiniteSuspended) return;   // en pausa (yendo a "Ubicación")
  const grid = document.getElementById('product-grid');
  if (!grid) return;
  if (_gridShown >= _gridFiltered.length) { _teardownSentinel(); return; }
  const next = _gridFiltered.slice(_gridShown, _gridShown + BATCH);
  grid.insertAdjacentHTML('beforeend', next.map(productCardHTML).join(''));
  _gridShown += next.length;
  if (_gridShown >= _gridFiltered.length) _teardownSentinel();
}

// Pausa el scroll infinito: desconecta el observer y marca la suspensión. Se usa
// al ir a "Ubicación" para que el salto hacia la sección de abajo NO dispare cargas
// que la corran (sin aplanar la parrilla, así que es instantáneo — no se insertan
// cientos de tarjetas). El flag sobrevive a los re-render del streaming: aunque
// llegue un lote y se rehaga la parrilla, _setupInfinite respeta la suspensión y no
// vuelve a observar, así que la sección se queda quieta.
export function pauseInfinite() {
  _infiniteSuspended = true;
  if (_gridIO) { _gridIO.disconnect(); _gridIO = null; }
}

// Reactiva el scroll infinito volviendo a observar el centinela que quedó. Si ya
// no hay centinela (todo cargado o parrilla rehecha) o ya está activo, no hace nada.
export function resumeInfinite() {
  _infiniteSuspended = false;
  const el = document.getElementById('grid-sentinel');
  if (!el || _gridIO || !('IntersectionObserver' in window)) return;
  _gridIO = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) _loadMore();
  }, { rootMargin: '700px 0px' });
  _gridIO.observe(el);
}

// Coloca un centinela debajo de la grilla; al acercarse, carga más.
function _setupInfinite() {
  _teardownSentinel();
  if (_gridShown >= _gridFiltered.length) return;   // ya están todos

  const main = document.querySelector('.shop-main');
  if (!main) return;
  const el = document.createElement('div');
  el.id = 'grid-sentinel';
  el.className = 'grid-sentinel';
  el.innerHTML = '<span class="grid-spinner" aria-hidden="true"></span>';
  main.appendChild(el);

  // Sin IntersectionObserver (navegador viejo): mostrar todo de una.
  if (!('IntersectionObserver' in window)) {
    const grid = document.getElementById('product-grid');
    if (grid) grid.insertAdjacentHTML('beforeend',
      _gridFiltered.slice(_gridShown).map(productCardHTML).join(''));
    _gridShown = _gridFiltered.length;
    el.remove();
    return;
  }
  // Suspendido (yendo a "Ubicación"): se deja el centinela pero no se observa, para
  // que un re-render por streaming no reactive la carga y corra la sección. Se
  // reactiva con resumeInfinite (al subir de nuevo hacia la parrilla).
  if (_infiniteSuspended) return;
  _gridIO = new IntersectionObserver(entries => {
    if (entries.some(e => e.isIntersecting)) _loadMore();
  }, { rootMargin: '700px 0px' });
  _gridIO.observe(el);
}

// Un producto tiene variantes "reales" (tallas/opciones a elegir) si tiene más de
// una variante, o una sola que no sea la genérica "Default Title". En esos casos
// no se agrega directo al carrito: hay que elegir la talla primero (se abre el
// modal). Así no se cuela un pedido sin talla.
export function tieneVariantesReales(p) {
  const vs = p.variants || [];
  return vs.length > 1 || (vs.length === 1 && vs[0].title !== 'Default Title');
}

// Bloque de precio de la tarjeta. En mayoreo: precio de mayoreo (grande) + precio
// de detalle tachado + % de descuento. En tienda normal: solo el precio.
function mayoreoPriceHTML(p, priceStr, mayoreo) {
  const retail = p.retailPrice;
  if (!(mayoreo && retail && retail > p.price)) {
    return `<p class="product-card__price">L. ${priceStr}</p>`;
  }
  const pct = discountPct(p.price, retail);
  return `<p class="product-card__price">L. ${priceStr}` +
    `<span class="product-card__retail">L. ${fmtL(retail)}</span>` +
    (pct > 0 ? `<span class="product-card__disc">-${pct}%</span>` : '') +
    `</p>`;
}

export function productCardHTML(p) {
  const img      = p.images[0];
  const soldOut  = !p.availableForSale;
  const price    = p.price.toLocaleString('es-HN', { minimumFractionDigits: 2 });
  const imgSrc   = img ? img.url : FALLBACK_IMG;
  const imgAlt   = img ? (img.altText || p.title) : p.title;
  // Productos con talla: el botón lleva a elegir talla (abre el modal), no agrega.
  const addLabel = !soldOut && tieneVariantesReales(p) ? 'Elegir talla' : 'Agregar';

  // Aviso "pocas unidades" a nivel de producto (suma de todas las tallas). Ver stock.js.
  const lowLabel = lowStockLabel(p);

  const mayoreo = getState().mayoreo;

  // Solo en mayoreo: las mayoristas pidieron ver cuántas unidades hay en stock.
  // Se muestra el total disponible (suma de tallas). El desglose por talla queda
  // en la ficha del producto. Si el inventario no se controla (null), no se muestra.
  const stockTotal = productStockTotal(p);
  const stockMayoreo = (mayoreo && !soldOut && stockTotal !== null)
    ? `<p class="product-card__stock">${stockTotal === 1 ? '1 disponible' : `${stockTotal} disponibles`}</p>`
    : '';

  // Solo en mayoreo: junto al precio de mayoreo (grande) mostrar el precio de
  // detalle tachado y el % de descuento, para que se vea el ahorro.
  const priceHTML = mayoreoPriceHTML(p, price, mayoreo);

  return `
    <article class="product-card${soldOut ? ' product-card--sold-out' : ''}" data-id="${p.id}">
      <div class="product-card__image">
        <img
          src="${imgSrc}"
          alt="${imgAlt}"
          loading="lazy"
          width="400"
          height="533"
          onerror="this.src='${FALLBACK_IMG}'"
        />
        ${soldOut
          ? '<div class="product-card__badge">Agotado</div>'
          : lowLabel
            ? `<div class="product-card__badge product-card__badge--low">${lowLabel}</div>`
            : ''}
        <div class="product-card__overlay">
          ${!soldOut
            ? `<button class="btn btn-primary" data-action="add-to-cart" data-id="${p.id}">${addLabel}</button>`
            : ''}
        </div>
      </div>
      <div class="product-card__info">
        <p class="product-card__name">${p.title}</p>
        <p class="product-card__type">${p.productType || ''}</p>
        ${priceHTML}
        ${stockMayoreo}
        ${!soldOut
          ? `<button class="btn btn-primary product-card__mobile-add" data-action="add-to-cart" data-id="${p.id}">${addLabel}</button>`
          : `<button class="btn product-card__mobile-add product-card__mobile-add--sold" disabled>Agotado</button>`}
      </div>
    </article>
  `;
}

// ── Filter — pure function ────────────────────────────────
export function filterProducts(products, collections, activeCollection, searchQuery, activeSize, activeTag, priceMin = null, priceMax = null, activeAromas = [], activeBrands = [], activeCats = []) {
  let result = products;

  // Categorías del panel de filtros: cualquiera de las elegidas.
  if (activeCats && activeCats.length) {
    const cols = activeCats.filter(k => k.startsWith('c:')).map(k => k.slice(2));
    const tags = activeCats.filter(k => k.startsWith('t:')).map(k => k.slice(2));
    // 'ct:<colección>|<sub>': la subcategoría DENTRO de esa categoría.
    const subs = activeCats.filter(k => k.startsWith('ct:'))
      .map(k => { const x = k.slice(3); const i = x.indexOf('|'); return [x.slice(0, i), x.slice(i + 1)]; });
    result = result.filter(p =>
      cols.some(h => (p.collectionHandles || []).includes(h)) ||
      tags.some(t => (p.tags || []).includes(t)) ||
      subs.some(([h, t]) => (p.collectionHandles || []).includes(h) && (p.tags || []).includes(t)));
  }

  if (activeCollection) {
    result = result.filter(p => p.collectionHandles.includes(activeCollection));
  }

  if (activeBrands && activeBrands.length) {
    // Recortado para que calce con las marcas del panel (algunas traen espacios sobrantes).
    result = result.filter(p => activeBrands.includes((p.productType || '').trim()));
  }

  if (activeAromas && activeAromas.length) {
    result = result.filter(p => productHasAroma(p, activeAromas));
  }

  if (priceMin != null) {
    result = result.filter(p => p.price >= priceMin);
  }

  if (priceMax != null) {
    result = result.filter(p => p.price <= priceMax);
  }

  if (activeTag) {
    result = result.filter(p => (p.tags || []).includes(activeTag));
    // Una subcategoría suelta (p. ej. Splash de todo el sitio) no trae lo de
    // hombre: eso solo se ve dentro de Hombres (Ailin, 25/11).
    if (activeTag !== 'Hombre' && activeCollection !== 'hombres') {
      result = result.filter(p => !(p.tags || []).includes('Hombre'));
    }
  }

  if (searchQuery) {
    const tokens = tokenize(searchQuery);
    if (tokens.length) {
      const collMap = buildCollMap(collections);
      // Puntuar, descartar los que no coinciden y ORDENAR por relevancia
      // (antes solo se filtraba → la coincidencia exacta quedaba enterrada).
      result = result
        .map(p => ({ p, s: scoreProduct(p, tokens, collMap) }))
        .filter(x => x.s > 0)
        .sort((a, b) => b.s - a.s)
        .map(x => x.p);
    }
  }

  if (activeSize) {
    // Solo productos donde ESA talla está realmente disponible (con stock),
    // no basta con que la variante exista.
    result = result.filter(p =>
      (p.variants || []).some(v =>
        v.title === activeSize &&
        v.availableForSale &&
        (v.inventoryQuantity === null || v.inventoryQuantity > 0)
      )
    );
  }

  return result;
}

// Mientras el catálogo sigue llegando por lotes, el conteo lo dice: si no, una
// clienta que abre un link filtrado ve "1 producto" y cree que no hay existencias
// (pasó el 2026-09-24 con las velas aromáticas: había 15, se veía 1).
function updateResultCount(n) {
  const el = document.getElementById('result-count');
  if (!el) return;
  const cargando = !getState().productsLoaded;
  el.textContent = `${n} producto${n !== 1 ? 's' : ''}${cargando ? ' · cargando más…' : ''}`;
  el.classList.toggle('result-count--cargando', cargando);
}

// ── Collection showcase ("Diseñado para ti") ──────────────
// Renders one random product image per collection into #collections-grid
export function renderCollectionShowcase(collections, products) {
  const grid = document.getElementById('collections-grid');
  if (!grid) return;
  if (!collections.length || !products.length) return;

  // Take up to 3 collections that have at least one product with an image
  const cards = [];
  for (const col of collections) {
    if (cards.length === 3) break;
    const members = products.filter(p =>
      p.collectionHandles.includes(col.handle) && p.images.length > 0
    );
    if (!members.length) continue;

    // Pick a random member
    const pick = members[Math.floor(Math.random() * members.length)];
    cards.push({ col, pick });
  }

  if (!cards.length) return;

  grid.innerHTML = cards.map(({ col, pick }) => {
    const img    = pick.images[0];
    const target = `#shop/collection/${col.handle}`;
    return `
      <div class="card" data-collection="${col.handle}" style="cursor:pointer">
        <img
          class="card-bg"
          src="${img.url}"
          alt="${img.altText || pick.title}"
          loading="lazy"
          onerror="this.style.display='none';this.nextElementSibling&&this.nextElementSibling.classList.add('card-bg-fallback')"
        />
        <div class="card-content">
          <p class="card-cat">${pick.title}</p>
          <p class="card-name">${col.title}</p>
          <a href="${target}" class="card-link">Ver Colección</a>
        </div>
      </div>
    `;
  }).join('');

  // Clicking a showcase card navigates to that collection in the shop
  grid.querySelectorAll('.card[data-collection]').forEach(card => {
    card.addEventListener('click', () => {
      const handle = card.dataset.collection;
      setState({ activeCollection: handle });
      history.pushState(null, '', `#shop/collection/${handle}`);
      document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth' });
    });
  });
}
