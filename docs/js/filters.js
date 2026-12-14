// ── Panel de filtros ──────────────────────────────────────
// Ailin (24/11): como "Filter & Sort" de Bath & Body Works. Primero se ven solo
// los títulos (Ordenar por, Categoría, Marca, Aroma, Precio); al tocar uno se
// despliegan sus opciones, y las listas largas muestran las primeras y un
// "Ver todas" (antes salían de una vez las cien marcas y los cien aromas).
//   • Ordenar por: relevancia / precio (el mismo estado que el botón de la barra).
//   • Categorías: el árbol del menú principal (categoría → subcategorías); arriba,
//     "Aplicados" con todo lo elegido y su × (13/12).
//   • Marca: el campo productType de Shopify.
//   • Aroma: familias de fragancia (aromas compartidos por ≥2 productos; aroma.js).
//   • Precio: slider de rango sobre los precios del contexto.
// Los filtros se aplican EN VIVO y el botón de abajo dice cuántos resultados quedan.
import { getState, setState } from './state.js';
import { aromaOptions } from './aroma.js';
import { filterProducts, wirePriceSlider, subcategoriesFor, collectionTagCounts, iconFor,
         activeFilterList, clearFilter, buildCatalogHash } from './catalog.js';
import { productStockTotal } from './stock.js';

const PANEL_ID = 'filters-panel';
const PRIMERAS = 8;            // opciones visibles antes de "Ver todas"
const SORTS = [['relevance', 'Relevancia'], ['price-asc', 'Precio: menor a mayor'],
               ['price-desc', 'Precio: mayor a menor']];

// Qué secciones están abiertas y cuáles muestran todas sus opciones. Se recuerda
// mientras la página está abierta (al marcar algo el panel se repinta).
const _abiertas = new Set();
const _todas = new Set();
// Categorías desplegadas en el árbol de "Categorías" (como el menú principal).
const _catAbiertas = new Set();

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Productos del contexto actual (categoría/etiqueta), sin aplicar los
// filtros del panel, para derivar las opciones y los conteos. Sin stock (0) no
// cuenta: no se muestran en el grid, así que tampoco en el panel.
function contextPool() {
  const { products, activeCollection, activeTag } = getState();
  let pool = (products || []).filter(p => p.price > 0 && productStockTotal(p) !== 0);
  if (activeCollection) pool = pool.filter(p => (p.collectionHandles || []).includes(activeCollection));
  if (activeTag) pool = pool.filter(p => (p.tags || []).includes(activeTag));
  return pool;
}

function contar(products, claveDe) {
  const map = new Map();
  for (const p of products) {
    for (const k of claveDe(p)) map.set(k, (map.get(k) || 0) + 1);
  }
  return map;
}

// Marcas del contexto, las de más productos primero.
function brandOptions(products) {
  const map = contar(products, p => {
    const b = (p.productType || '').trim();
    return b ? [b] : [];
  });
  return [...map.entries()]
    .map(([key, count]) => ({ key, label: key, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'es'));
}

// Cuántos productos quedan con los filtros actuales (para el botón "Ver resultados").
function currentCount() {
  const st = getState();
  let r = filterProducts(st.products, st.collections, st.activeCollection, st.searchQuery,
                         st.activeSize, st.activeTag, st.priceMin, st.priceMax, st.activeAromas,
                         st.activeBrands, st.activeCats);
  r = r.filter(p => productStockTotal(p) !== 0);   // sin stock no cuenta
  return r.length;
}

export function isFiltersPanelOpen() {
  const p = document.getElementById(PANEL_ID);
  return !!(p && p.classList.contains('is-open'));
}

export function openFiltersPanel() {
  let panel = document.getElementById(PANEL_ID);
  if (!panel) {
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.className = 'filters-panel';
    panel.innerHTML = `
      <div class="filters-overlay" data-filters-close></div>
      <aside class="filters-drawer" role="dialog" aria-modal="true" aria-label="Filtrar y ordenar">
        <div class="filters-drawer__head">
          <span class="filters-drawer__ic" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"></line><circle cx="9" cy="7" r="2.4" fill="currentColor" stroke="none"></circle><line x1="4" y1="17" x2="20" y2="17"></line><circle cx="15" cy="17" r="2.4" fill="currentColor" stroke="none"></circle></svg>
          </span>
          <span class="filters-drawer__titles">
            <span class="filters-drawer__title">Filtrar y ordenar</span>
            <span class="filters-drawer__sub" id="filters-sub"></span>
          </span>
          <button class="filters-drawer__x" data-filters-close aria-label="Cerrar">&times;</button>
        </div>
        <div class="filters-drawer__body" id="filters-body"></div>
        <div class="filters-drawer__foot">
          <p class="filters-resumen" id="filters-resumen"></p>
          <div class="filters-drawer__btns">
            <button class="filters-clear" id="filters-clear" type="button">Limpiar</button>
            <button class="filters-apply" id="filters-apply" type="button">Ver resultados</button>
          </div>
        </div>
      </aside>`;
    document.body.appendChild(panel);
    panel.querySelectorAll('[data-filters-close]').forEach(el =>
      el.addEventListener('click', closeFiltersPanel));
    panel.querySelector('#filters-clear').addEventListener('click', () => {
      // Limpia TODO lo aplicado (también la categoría), igual que "Limpiar todo".
      clearFilter('all');
      setState({ sortBy: 'relevance', currentPage: 1 });
      syncSortButton();
      renderBody();   // re-pinta el panel con todo deseleccionado
    });
    panel.querySelector('#filters-apply').addEventListener('click', closeFiltersPanel);
  }
  // La categoría en la que se está ya sale desplegada en el árbol.
  const { activeCollection } = getState();
  if (activeCollection) _catAbiertas.add(activeCollection);
  renderBody();
  document.body.style.overflow = 'hidden';
  // Reflow forzado antes de animar: así la transición de entrada se ve siempre.
  void panel.offsetWidth;
  panel.classList.add('is-open');
}

export function closeFiltersPanel() {
  const panel = document.getElementById(PANEL_ID);
  if (!panel || !panel.classList.contains('is-open')) return;
  panel.classList.remove('is-open');
  document.body.style.overflow = '';
}

// El botón "Ordenar por" de la barra muestra lo mismo que se eligió aquí.
function syncSortButton() {
  const sortBy = getState().sortBy || 'relevance';
  // En main el orden de la barra es un <select>; en el rediseño, un menú propio.
  const sel = document.getElementById('sort-select');
  if (sel) sel.value = sortBy;
  const opt = document.querySelector(`.sort-opt[data-sort="${sortBy}"]`);
  const label = document.getElementById('sort-label');
  if (label) label.textContent = sortBy === 'relevance' ? 'Ordenar por' : (opt ? opt.textContent : 'Ordenar por');
  document.querySelectorAll('.sort-opt').forEach(o => o.classList.toggle('is-active', o === opt));
}

// Una sección plegable: título + lo elegido (en rosa) + el signo +/−.
const ICONOS = {
  orden: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
  cats: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  marca: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.4"/>',
  aroma: '<path d="M12 3c3 3.5 5 6.4 5 9.5a5 5 0 0 1-10 0C7 9.4 9 6.5 12 3z"/>',
  precio: '<path d="M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
};

function seccion(id, titulo, resumen, cuerpo) {
  const abierta = _abiertas.has(id);
  const ic = ICONOS[id] ? `<span class="facc__ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONOS[id]}</svg></span>` : '';
  return `
    <section class="facc${abierta ? ' is-open' : ''}" data-sec="${id}">
      <button class="facc__head" type="button" aria-expanded="${abierta}">
        ${ic}<span class="facc__titulo">${titulo}</span>
        ${resumen ? `<span class="facc__resumen">${esc(resumen)}</span>` : ''}
        <span class="facc__signo" aria-hidden="true"></span>
      </button>
      <div class="facc__body"${abierta ? '' : ' hidden'}>${cuerpo}</div>
    </section>`;
}

// Lista de casillas con buscador (si son muchas) y "Ver todas".
function lista(id, opts, sel, placeholder) {
  const todas = _todas.has(id);
  // Las elegidas siempre a la vista, aunque estén más abajo en la lista.
  const visibles = new Set(opts.slice(0, PRIMERAS).map(o => o.key));
  opts.forEach(o => { if (sel.has(o.key)) visibles.add(o.key); });
  const sobran = opts.length - visibles.size;
  return `
    ${opts.length > PRIMERAS && placeholder ? `<div class="filters-search">
      <input type="search" data-buscar="${id}" placeholder="${placeholder}" autocomplete="off" aria-label="${placeholder}">
    </div>` : ''}
    <div class="filters-check-list" data-lista="${id}">
      ${opts.map(o => `
        <label class="filters-check" data-label="${esc(o.label.toLowerCase())}"
          ${!todas && !visibles.has(o.key) ? 'data-extra hidden' : ''}>
          <input type="checkbox" value="${esc(o.key)}" ${sel.has(o.key) ? 'checked' : ''}>
          <span class="filters-check__box" aria-hidden="true"></span>
          <span class="filters-check__name">${esc(o.label)}</span>
          <span class="filters-check__count">${o.count}</span>
        </label>`).join('')}
    </div>
    ${sobran > 0 ? `<button class="facc__mas" type="button" data-mas="${id}">${
      todas ? 'Ver menos' : `Ver todas (${opts.length})`}</button>` : ''}`;
}

function resumenDe(opts, sel) {
  const elegidas = opts.filter(o => sel.has(o.key));
  if (!elegidas.length) return '';
  return elegidas.length === 1 ? elegidas[0].label : `${elegidas.length} elegidas`;
}

function renderBody() {
  const panel = document.getElementById(PANEL_ID);
  if (!panel) return;
  const body = panel.querySelector('#filters-body');
  const st = getState();
  const pool = contextPool();
  const fmt = n => Math.round(n).toLocaleString('es-HN');
  const partes = [];
  // Conteos cruzados: cada sección cuenta sobre lo que dejan las OTRAS (al elegir
  // Perfumes, Marca muestra solo las marcas que tienen perfumes).
  const cruzado = quitar => filterProducts(pool, st.collections, null, '', null, null,
    quitar === 'precio' ? null : st.priceMin, quitar === 'precio' ? null : st.priceMax,
    quitar === 'aroma' ? [] : st.activeAromas, quitar === 'marca' ? [] : st.activeBrands,
    quitar === 'cat' ? [] : st.activeCats);
  // Lo elegido no desaparece de la lista aunque ya no tenga productos (si no, no
  // habría cómo quitarlo).
  const conElegidas = (opts, sel, etiqueta) => {
    const hay = new Set(opts.map(o => o.key));
    return opts.concat([...sel].filter(k => !hay.has(k)).map(k => ({ key: k, label: etiqueta(k), count: 0 })));
  };

  // Lo aplicado, arriba de todo: cada uno con su × y "Limpiar todo" (Ailin, 13/12:
  // en el teléfono los chips de la barra ocupaban media pantalla).
  const aplicados = activeFilterList(st.collections, st);
  if (aplicados.length) {
    partes.push(`
      <div class="faplic">
        <div class="faplic__head">
          <span class="faplic__titulo">Aplicados <b>${aplicados.length}</b></span>
          <button class="faplic__todo" type="button" data-aplic="all">Limpiar todo</button>
        </div>
        <div class="faplic__chips">${aplicados.map(f => `
          <button class="faplic__chip" type="button" data-aplic="${esc(f.key)}">${esc(f.label)}<span aria-hidden="true">×</span></button>`).join('')}
        </div>
      </div>`);
  }

  // Ordenar por
  const sortBy = st.sortBy || 'relevance';
  partes.push(seccion('orden', 'Ordenar por',
    sortBy === 'relevance' ? '' : (SORTS.find(s => s[0] === sortBy) || [, ''])[1],
    `<div class="facc__radios">${SORTS.map(([k, t]) => `
      <label class="filters-radio">
        <input type="radio" name="f-orden" value="${k}" ${k === sortBy ? 'checked' : ''}>
        <span class="filters-radio__dot" aria-hidden="true"></span>${t}
      </label>`).join('')}</div>`));

  // Categorías: el mismo árbol del menú principal (categoría → subcategorías).
  const arbol = arbolCategorias(st);
  if (arbol) partes.push(seccion('cats', 'Categorías', arbol.resumen, arbol.html));

  // Marca
  const selBrands = new Set(st.activeBrands || []);
  const brands = conElegidas(brandOptions(cruzado('marca')), selBrands, k => k);
  if (brands.length) {
    partes.push(seccion('marca', 'Marca', resumenDe(brands, selBrands),
      lista('marca', brands, selBrands, 'Buscar marca...')));
  }

  // Aroma
  const selAromas = new Set(st.activeAromas || []);
  const aromas = conElegidas(aromaOptions(cruzado('aroma')), selAromas,
                             k => k.replace(/\w/g, c => c.toUpperCase()));
  if (aromas.length) {
    partes.push(seccion('aroma', 'Aroma', resumenDe(aromas, selAromas),
      lista('aroma', aromas, selAromas, 'Buscar aroma...')));
  }

  // Precio
  const prices = pool.map(p => p.price).filter(n => n > 0);
  const lo = prices.length ? Math.floor(Math.min(...prices)) : 0;
  const hi = prices.length ? Math.ceil(Math.max(...prices)) : 0;
  if (hi > lo) {
    const curMin = st.priceMin != null ? st.priceMin : lo;
    const curMax = st.priceMax != null ? st.priceMax : hi;
    const conPrecio = st.priceMin != null || st.priceMax != null;
    partes.push(seccion('precio', 'Precio', conPrecio ? `L. ${fmt(curMin)} – ${fmt(curMax)}` : '', `
      <div class="filters-price__val" id="price-range-label">L. ${fmt(curMin)} — L. ${fmt(curMax)}</div>
      <div class="price-range" data-lo="${lo}" data-hi="${hi}">
        <div class="price-range__track">
          <div class="price-range__fill" id="price-range-fill"></div>
          <input type="range" class="price-range__input" id="price-range-min" min="${lo}" max="${hi}" value="${curMin}">
          <input type="range" class="price-range__input" id="price-range-max" min="${lo}" max="${hi}" value="${curMax}">
        </div>
      </div>
      <div class="filters-price__ends"><span>L. ${fmt(lo)}</span><span>L. ${fmt(hi)}</span></div>`));
  }

  body.innerHTML = partes.join('');
  wirePrecio(panel);
  wireAplicados(body);
  wireArbol(body);

  // Abrir / cerrar secciones (sin repintar: no se pierde lo escrito en un buscador).
  body.querySelectorAll('.facc__head').forEach(h => h.addEventListener('click', () => {
    const sec = h.closest('.facc');
    const id = sec.dataset.sec;
    const abrir = !_abiertas.has(id);
    if (abrir) _abiertas.add(id); else _abiertas.delete(id);
    sec.classList.toggle('is-open', abrir);
    h.setAttribute('aria-expanded', String(abrir));
    sec.querySelector('.facc__body').hidden = !abrir;
  }));

  // "Ver todas" / "Ver menos"
  body.querySelectorAll('[data-mas]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.mas;
    if (_todas.has(id)) _todas.delete(id); else _todas.add(id);
    const todas = _todas.has(id);
    body.querySelectorAll(`[data-lista="${id}"] [data-extra]`).forEach(l => { l.hidden = !todas; });
    const total = body.querySelectorAll(`[data-lista="${id}"] .filters-check`).length;
    b.textContent = todas ? 'Ver menos' : `Ver todas (${total})`;
  }));

  // Buscadores: al escribir se busca en TODA la lista, no solo en las primeras.
  body.querySelectorAll('[data-buscar]').forEach(inp => inp.addEventListener('input', () => {
    const id = inp.dataset.buscar;
    const q = inp.value.trim().toLowerCase();
    const todas = _todas.has(id);
    body.querySelectorAll(`[data-lista="${id}"] .filters-check`).forEach(l => {
      l.hidden = q ? !l.dataset.label.includes(q) : (l.hasAttribute('data-extra') && !todas);
    });
    const mas = body.querySelector(`[data-mas="${id}"]`);
    if (mas) mas.hidden = !!q;
  }));

  // Ordenar
  body.querySelectorAll('input[name="f-orden"]').forEach(r => r.addEventListener('change', () => {
    setState({ sortBy: r.value, currentPage: 1 });
    syncSortButton();
    renderBody();
  }));

  wireChecks(body, 'marca', 'activeBrands');
  wireChecks(body, 'aroma', 'activeAromas');

  updateApplyCount();
}

// Productos que se ven (con precio y con stock), base de los conteos del árbol.
function visibles() {
  return (getState().products || []).filter(p => p.price > 0 && productStockTotal(p) !== 0);
}

function arbolCategorias(st) {
  const cols = st.collections || [];
  const base = visibles();
  if (!cols.length || !base.length) return null;
  const globalTag = collectionTagCounts(st.products || []);
  const filas = [];
  const todos = !st.activeCollection && !st.activeTag;
  filas.push(`
    <button class="fcat__todos${todos ? ' is-active' : ''}" type="button" data-fcat-ir="">
      Todos los productos <span class="fcat__n">${base.length}</span>
    </button>`);
  for (const c of cols) {
    const enCol = base.filter(p => (p.collectionHandles || []).includes(c.handle));
    if (!enCol.length) continue;
    const abierta = _catAbiertas.has(c.handle);
    const activa = st.activeCollection === c.handle;
    let subs = '';
    if (abierta) {
      const tags = subcategoriesFor(c, st.products || [], globalTag)
        .map(t => ({ t, n: enCol.filter(p => (p.tags || []).includes(t)).length }))
        .filter(x => x.n);
      subs = `<div class="fcat__subs">
        <button class="fcat__sub${activa && !st.activeTag ? ' is-active' : ''}" type="button" data-fcat-ir="${esc(c.handle)}" data-tag="">
          Toda la categoría <span class="fcat__n">${enCol.length}</span></button>
        ${tags.map(x => `
        <button class="fcat__sub${activa && st.activeTag === x.t ? ' is-active' : ''}" type="button" data-fcat-ir="${esc(c.handle)}" data-tag="${esc(x.t)}">
          ${esc(x.t)} <span class="fcat__n">${x.n}</span></button>`).join('')}
      </div>`;
    }
    filas.push(`
      <div class="fcat${abierta ? ' is-open' : ''}${activa ? ' is-active' : ''}">
        <div class="fcat__row">
          <button class="fcat__name" type="button" data-fcat-nombre="${esc(c.handle)}">
            <span class="fcat__ic" aria-hidden="true">${iconFor(c.handle)}</span>
            <span class="fcat__txt">${esc(c.title)}</span>
          </button>
          <button class="fcat__tog" type="button" data-fcat-tog="${esc(c.handle)}" aria-expanded="${abierta}"
            aria-label="${abierta ? 'Minimizar' : 'Desplegar'} ${esc(c.title)}"><span aria-hidden="true">${abierta ? '−' : '+'}</span></button>
        </div>${subs}
      </div>`);
  }
  let resumen = '';
  if (st.activeTag) resumen = st.activeTag;
  else if (st.activeCollection) {
    const c = cols.find(x => x.handle === st.activeCollection);
    resumen = c ? c.title : '';
  }
  return { resumen, html: `<div class="fcat-arbol">${filas.join('')}</div>` };
}

// Repinta el panel sin perder dónde estaba el scroll.
function repintar() {
  const body = document.querySelector(`#${PANEL_ID} #filters-body`);
  const y = body ? body.scrollTop : 0;
  renderBody();
  if (body) body.scrollTop = y;
}

// Ir a una categoría (o subcategoría) desde el panel: igual que desde el menú,
// pero el panel sigue abierto para seguir filtrando.
function irACategoria(handle, tag) {
  document.querySelectorAll('#search-input').forEach(i => { i.value = ''; });
  const t = tag || null;
  setState({ activeCollection: handle || null, activeTag: t, activeCats: [], activeSize: null,
             searchQuery: '', currentPage: 1 });
  history.replaceState(null, '', buildCatalogHash({ activeCollection: handle || null, activeTag: t }));
  repintar();
}

function wireArbol(body) {
  body.querySelectorAll('[data-fcat-tog]').forEach(b => b.addEventListener('click', () => {
    const h = b.dataset.fcatTog;
    if (_catAbiertas.has(h)) _catAbiertas.delete(h); else _catAbiertas.add(h);
    repintar();
  }));
  // El nombre: 1er toque despliega; ya desplegada, entra a toda la categoría
  // (como en el menú principal).
  body.querySelectorAll('[data-fcat-nombre]').forEach(b => b.addEventListener('click', () => {
    const h = b.dataset.fcatNombre;
    if (!_catAbiertas.has(h)) { _catAbiertas.add(h); repintar(); }
    else irACategoria(h, null);
  }));
  body.querySelectorAll('[data-fcat-ir]').forEach(b => b.addEventListener('click', () =>
    irACategoria(b.dataset.fcatIr, b.dataset.tag)));
}

function wireAplicados(body) {
  body.querySelectorAll('[data-aplic]').forEach(b => b.addEventListener('click', () => {
    clearFilter(b.dataset.aplic);
    if (b.dataset.aplic === 'all') { setState({ sortBy: 'relevance' }); syncSortButton(); }
    repintar();
  }));
}

function wirePrecio(panel) {
  wirePriceSlider(panel);
  ['#price-range-min', '#price-range-max'].forEach(sel => {
    const el = panel.querySelector(sel);
    if (el) el.addEventListener('change', () => {
      const body = panel.querySelector('#filters-body');
      const y = body.scrollTop;
      renderBody();
      body.scrollTop = y;
    });
  });
}

// Casillas de una lista → una clave del estado (array). Al marcar se repinta el
// panel para que los resúmenes y los conteos queden al día.
function wireChecks(body, id, stateKey) {
  body.querySelectorAll(`[data-lista="${id}"] input[type=checkbox]`).forEach(cb => {
    cb.addEventListener('change', () => {
      const cur = new Set(getState()[stateKey] || []);
      if (cb.checked) cur.add(cb.value); else cur.delete(cb.value);
      setState({ [stateKey]: [...cur], currentPage: 1 });
      const y = body.scrollTop;
      renderBody();
      body.scrollTop = y;
    });
  });
}

function updateApplyCount() {
  const btn = document.getElementById('filters-apply');
  const total = currentCount();
  if (btn) btn.textContent = total === 1 ? 'Ver 1 resultado' : `Ver ${total} resultados`;
  const sub = document.getElementById('filters-sub');
  if (sub) sub.textContent = total === 1 ? '1 producto' : `${total} productos`;
  const res = document.getElementById('filters-resumen');
  if (res) {
    const st = getState();
    const n = activeFilterList(st.collections, st).length;
    const orden = (SORTS.find(s => s[0] === (st.sortBy || 'relevance')) || SORTS[0])[1];
    res.textContent = `Orden: ${orden}. ${n ? (n === 1 ? '1 filtro elegido.' : `${n} filtros elegidos.`) : 'Sin filtros.'}`;
  }
}

// Contador de filtros activos en el botón "Filtros" de la barra.
export function updateFiltersButtonCount() {
  const badge = document.getElementById('filters-count');
  if (!badge) return;
  // Cuenta lo mismo que la lista "Aplicados" del panel (categoría, búsqueda,
  // talla, marca, aroma, precio): la barra ya no muestra los chips en el teléfono.
  const st = getState();
  const n = activeFilterList(st.collections, st).length;
  badge.textContent = n;
  badge.hidden = n === 0;
}
