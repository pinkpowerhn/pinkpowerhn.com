// ── Panel de filtros ──────────────────────────────────────
// Se abre con el botón "Filtros". Desde el 14/12 (Ailin: "está demasiado
// complejo") lleva solo dos secciones, ambas con casillas:
//   • Categorías: cada categoría con su casilla (= toda la categoría) y, con el
//     "+", sus subcategorías, también con casilla. Se marcan varias a la vez.
//   • Marca: el campo productType de Shopify.
// Arriba, "Aplicados" con lo elegido y su ×. Ordenar va en la barra (fuera de
// aquí); aroma y precio se quitaron a pedido de Ailin.
// Los filtros se aplican EN VIVO y el botón de abajo dice cuántos resultados quedan.
import { getState, setState } from './state.js';
import { filterProducts, subcategoriesFor, collectionTagCounts, iconFor,
         activeFilterList, clearFilter, buildCatalogHash } from './catalog.js';
import { productStockTotal } from './stock.js';

const PANEL_ID = 'filters-panel';
const PRIMERAS = 8;            // opciones visibles antes de "Ver todas"

// Qué secciones están abiertas y cuáles muestran todas sus opciones. Se recuerda
// mientras la página está abierta (al marcar algo el panel se repinta).
const _abiertas = new Set(['cats']);   // Categorías sale abierta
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
      <aside class="filters-drawer" role="dialog" aria-modal="true" aria-label="Filtrar">
        <div class="filters-drawer__head">
          <span class="filters-drawer__ic" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"></line><circle cx="9" cy="7" r="2.4" fill="currentColor" stroke="none"></circle><line x1="4" y1="17" x2="20" y2="17"></line><circle cx="15" cy="17" r="2.4" fill="currentColor" stroke="none"></circle></svg>
          </span>
          <span class="filters-drawer__titles">
            <span class="filters-drawer__title">Filtrar</span>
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
  const partes = [];
  // Conteos cruzados: cada sección cuenta sobre lo que dejan las OTRAS (al elegir
  // Perfumes, Marca muestra solo las marcas que tienen perfumes).
  const cruzado = quitar => filterProducts(pool, st.collections, null, '', null, null,
    st.priceMin, st.priceMax, st.activeAromas, quitar === 'marca' ? [] : st.activeBrands,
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

  body.innerHTML = partes.join('');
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

  wireChecks(body, 'marca', 'activeBrands');

  updateApplyCount();
}

// Productos que se ven (con precio y con stock), base de los conteos del árbol.
function visibles() {
  return (getState().products || []).filter(p => p.price > 0 && productStockTotal(p) !== 0);
}

// Claves del árbol: 'c:<colección>' = toda la categoría; 'ct:<colección>|<sub>' =
// una subcategoría dentro de ESA categoría (Splash de Hombres no es Splash de
// Body Care). Se pueden marcar varias (Ailin, 14/12: "póngale los checklist").
const kCol = h => 'c:' + h;
const kSub = (h, t) => 'ct:' + h + '|' + t;

// Lo marcado en el árbol. Si se llegó desde el menú (categoría o subcategoría
// elegida), eso cuenta como marcado hasta que se toque una casilla.
function catsMarcadas(st) {
  const cats = (st.activeCats || []).filter(k => k.startsWith('c:') || k.startsWith('ct:'));
  if (cats.length || !st.activeCollection) return new Set(cats);
  return new Set([st.activeTag ? kSub(st.activeCollection, st.activeTag) : kCol(st.activeCollection)]);
}

function subsDe(c, st, base, globalTag) {
  const enCol = base.filter(p => (p.collectionHandles || []).includes(c.handle));
  const subs = subcategoriesFor(c, st.products || [], globalTag)
    .map(t => ({ t, n: enCol.filter(p => (p.tags || []).includes(t)).length }))
    .filter(x => x.n);
  return { enCol, subs };
}

function casilla(attrs, marcada, mixta, texto, n) {
  return `
    <label class="filters-check fcat__chk${mixta ? ' is-mixta' : ''}">
      <input type="checkbox" ${attrs} ${marcada ? 'checked' : ''}>
      <span class="filters-check__box" aria-hidden="true"></span>
      ${texto}
      <span class="filters-check__count">${n}</span>
    </label>`;
}

function arbolCategorias(st) {
  const cols = st.collections || [];
  const base = visibles();
  if (!cols.length || !base.length) return null;
  const globalTag = collectionTagCounts(st.products || []);
  const sel = catsMarcadas(st);
  const filas = [];
  const nombres = [];
  for (const c of cols) {
    const { enCol, subs } = subsDe(c, st, base, globalTag);
    if (!enCol.length) continue;
    const toda = sel.has(kCol(c.handle));
    const algunas = subs.filter(x => sel.has(kSub(c.handle, x.t)));
    if (toda) nombres.push(c.title);
    algunas.forEach(x => nombres.push(x.t));
    const abierta = _catAbiertas.has(c.handle) || algunas.length > 0;
    const tog = subs.length ? `
      <button class="fcat__tog" type="button" data-fcat-tog="${esc(c.handle)}" aria-expanded="${abierta}"
        aria-label="${abierta ? 'Minimizar' : 'Ver subcategorías de'} ${esc(c.title)}"><span aria-hidden="true">${abierta ? '−' : '+'}</span></button>` : '';
    const subsHtml = abierta && subs.length ? `<div class="fcat__subs">${subs.map(x =>
      casilla(`data-fcat-sub="${esc(c.handle)}" data-tag="${esc(x.t)}"`,
        toda || sel.has(kSub(c.handle, x.t)), false,
        `<span class="filters-check__name">${esc(x.t)}</span>`, x.n)).join('')}</div>` : '';
    filas.push(`
      <div class="fcat${abierta ? ' is-open' : ''}${toda || algunas.length ? ' is-active' : ''}">
        <div class="fcat__row">
          ${casilla(`data-fcat-col="${esc(c.handle)}"`, toda, !toda && algunas.length > 0,
            `<span class="fcat__ic" aria-hidden="true">${iconFor(c.handle)}</span><span class="filters-check__name">${esc(c.title)}</span>`,
            enCol.length)}
          ${tog}
        </div>${subsHtml}
      </div>`);
  }
  const resumen = nombres.length === 1 ? nombres[0] : (nombres.length ? `${nombres.length} elegidas` : '');
  return { resumen, html: `<div class="fcat-arbol">${filas.join('')}</div>` };
}

// Repinta el panel sin perder dónde estaba el scroll.
function repintar() {
  const body = document.querySelector(`#${PANEL_ID} #filters-body`);
  const y = body ? body.scrollTop : 0;
  renderBody();
  if (body) body.scrollTop = y;
}

// Guarda lo marcado. La categoría que venía del menú pasa a ser una casilla más:
// el catálogo queda en "todos" filtrado por las casillas (y el enlace, en #shop).
function ponerCats(set) {
  const st = getState();
  const patch = { activeCats: [...set], currentPage: 1 };
  if (st.activeCollection || st.activeTag) {
    Object.assign(patch, { activeCollection: null, activeTag: null, activeSize: null });
    history.replaceState(null, '', buildCatalogHash({}));
  }
  setState(patch);
  repintar();
}

function wireArbol(body) {
  body.querySelectorAll('[data-fcat-tog]').forEach(b => b.addEventListener('click', () => {
    const h = b.dataset.fcatTog;
    if (_catAbiertas.has(h)) _catAbiertas.delete(h); else _catAbiertas.add(h);
    repintar();
  }));
  // Casilla de la categoría: toda la categoría (quita las subcategorías sueltas).
  body.querySelectorAll('[data-fcat-col]').forEach(cb => cb.addEventListener('change', () => {
    const h = cb.dataset.fcatCol;
    const set = catsMarcadas(getState());
    [...set].forEach(k => { if (k.startsWith('ct:' + h + '|')) set.delete(k); });
    if (cb.checked) { set.add(kCol(h)); _catAbiertas.add(h); } else set.delete(kCol(h));
    ponerCats(set);
  }));
  // Casilla de una subcategoría. Si la categoría entera estaba marcada, se
  // desmarca solo esta: quedan marcadas las demás subcategorías.
  body.querySelectorAll('[data-fcat-sub]').forEach(cb => cb.addEventListener('change', () => {
    const h = cb.dataset.fcatSub, t = cb.dataset.tag;
    const st = getState();
    const set = catsMarcadas(st);
    if (set.has(kCol(h))) {
      set.delete(kCol(h));
      const c = (st.collections || []).find(x => x.handle === h);
      if (c) subsDe(c, st, visibles(), collectionTagCounts(st.products || [])).subs
        .forEach(x => { if (x.t !== t) set.add(kSub(h, x.t)); });
    } else if (cb.checked) set.add(kSub(h, t));
    else set.delete(kSub(h, t));
    ponerCats(set);
  }));
}

function wireAplicados(body) {
  body.querySelectorAll('[data-aplic]').forEach(b => b.addEventListener('click', () => {
    clearFilter(b.dataset.aplic);
    repintar();
  }));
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
    res.textContent = n ? (n === 1 ? '1 filtro elegido.' : `${n} filtros elegidos.`) : 'Sin filtros.';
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
