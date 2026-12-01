// ── Modo Mayoreo ──────────────────────────────────────────
// Login de mayorista + cambio de catálogo a precios de mayoreo, con
// transiciones suaves (View Transitions API) y degradado elegante si el
// navegador no la soporta.
import { getState, setState } from './state.js';
import { mayoreoLogin, fetchMayoreoProducts, fetchConfig, fetchMisPedidos, fetchMayoreoMe } from './api.js';

const TOKEN_KEY = 'pinkpower_mayoreo_token';
const USER_KEY  = 'pinkpower_mayoreo_user';
const TEL_KEY   = 'pinkpower_mayoreo_tel';

// ¿La admin tiene habilitados los catálogos para mayoristas? Se refresca en cada
// carga de sesión (enterMayoreo). Por defecto true: un fallo de red no oculta nada.
let catalogoHabilitado = true;
// Permiso del módulo "catálogos en línea" para ESTA mayorista (lo enciende la
// admin por cuenta). "Mis pedidos" no depende de esto: está para todas.
let catalogoOnline = false;
// Supercuenta (la dueña): en "Mis pedidos" ve los pedidos pagados de TODAS las
// clientas (con el nombre de cada una y un buscador), para armar catálogos y
// bajar fotos desde el mismo flujo que usan las mayoristas.
let superCuenta = false;

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Envuelve un cambio de DOM en una transición de vista (si está disponible).
function withViewTransition(fn) {
  if (document.startViewTransition) document.startViewTransition(fn);
  else fn();
}

// ── Íconos ────────────────────────────────────────────────
const EYE = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.1 10.1 0 0 1 12 20C5 20 1 12 1 12a18.4 18.4 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.2 3.2m-6.7-1.1a3 3 0 1 1-4.2-4.2"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

// ── Página de acceso a mayoreo ────────────────────────────
// Antes era un modal; ahora es una PÁGINA dedicada (mismo patrón que la ficha de
// producto y el checkout): va en el flujo del documento, deja el header fijo del
// sitio visible arriba, oculta el catálogo mientras está abierta y entra con una
// transición suave. La lógica de login (onSubmit/enterMayoreo) se reutiliza igual.
const PAGE_ID = 'mayoreo-page';
let _myScrollY = 0;   // posición previa del catálogo, para restaurarla al salir
// ¿Se llegó al acceso desde dentro del sitio (un clic) o por un enlace directo
// (el que se manda por WhatsApp)? Con el enlace directo, "Volver" no puede hacer
// `history.back()`: sacaría a la mayorista del sitio en vez de llevarla a la tienda.
let _vinoDeAdentro = false;

export function isMayoreoPageOpen() {
  const p = document.getElementById(PAGE_ID);
  return !!(p && !p.hidden);
}

export function showMayoreoPage() {
  if (document.getElementById(PAGE_ID)) return;
  // Si ya hay sesión de mayoreo activa, el login no aplica: se vuelve a la tienda.
  if (hasMayoreoSession()) {
    if (location.hash === '#mayoreo') location.hash = 'shop';
    return;
  }
  const wa = (getState().waNumber || '').replace(/\D/g, '');
  const page = document.createElement('div');
  page.id = PAGE_ID;
  page.className = 'my-page';
  page.innerHTML = `
    <div class="my-shell">
      <div class="my-page__head">
        <button class="my-page__back" id="my-page-close" type="button" aria-label="Volver">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
          Volver
        </button>
        <span class="my-page__title">Acceso Mayoreo</span>
        <span class="my-page__spacer" aria-hidden="true"></span>
      </div>
      <div class="my-page__grid">
        <h1 class="my-pitch__title">Compra al por mayor con Pink Power</h1>
        ${wa ? `<section class="my-pitch">
          <p class="my-pitch__foot">¿Aún no eres mayorista? <a href="https://wa.me/${wa}" target="_blank" rel="noopener noreferrer">Escríbenos por WhatsApp</a></p>
        </section>` : ''}
        <section class="my-login">
          <div class="my-login__card">
            <p class="my-login__title">Inicia Sesión</p>
            <form id="my-form" class="my-form">
              <label class="my-field">
                <span>Usuario</span>
                <input type="text" id="my-usuario" autocomplete="username" autocapitalize="none" spellcheck="false" required />
              </label>
              <label class="my-field">
                <span>Contraseña</span>
                <div class="my-pwd-wrap">
                  <input type="password" id="my-password" autocomplete="current-password" required />
                  <button type="button" class="my-pwd-eye" aria-label="Mostrar u ocultar contraseña"></button>
                </div>
              </label>
              <p id="my-error" class="my-form__error" hidden></p>
              <button type="submit" id="my-submit" class="btn btn-primary my-form__submit">Ingresar</button>
            </form>
          </div>
        </section>
      </div>
    </div>`;

  // El header del sitio (<nav> fijo) queda visible arriba: se reserva su altura.
  const navEl = document.querySelector('nav');
  page.style.setProperty('--nav-h', `${navEl ? navEl.offsetHeight : 72}px`);
  document.body.appendChild(page);
  if (!document.body.classList.contains('my-open')) _myScrollY = window.scrollY;
  document.body.classList.add('my-open');
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });

  page.querySelector('#my-page-close').addEventListener('click', leaveMayoreoPage);
  page.querySelector('#my-form').addEventListener('submit', onSubmit);
  const eye = page.querySelector('.my-pwd-eye');
  eye.innerHTML = EYE;
  eye.addEventListener('click', () => {
    const inp = page.querySelector('#my-password');
    const reveal = inp.type === 'password';
    inp.type = reveal ? 'text' : 'password';
    eye.innerHTML = reveal ? EYE_OFF : EYE;
  });
  setTimeout(() => page.querySelector('#my-usuario')?.focus(), 80);
}

export function closeMayoreoPage() {
  const page = document.getElementById(PAGE_ID);
  if (!page) return;
  page.remove();
  _vinoDeAdentro = false;
  if (document.body.classList.contains('my-open')) {
    document.body.classList.remove('my-open');
    window.scrollTo({ top: _myScrollY, left: 0, behavior: 'instant' });
  }
}

// Salir respetando la ruta (#mayoreo): back del navegador, "Volver" y Escape se
// comportan igual y la URL queda limpia.
export function leaveMayoreoPage() {
  if (location.hash === '#mayoreo') {
    if (_vinoDeAdentro && history.length > 1) history.back();
    else location.hash = 'shop';
  } else {
    closeMayoreoPage();
  }
}

async function onSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('my-submit');
  const err = document.getElementById('my-error');
  const usuario  = document.getElementById('my-usuario').value.trim();
  const password = document.getElementById('my-password').value;
  err.hidden = true;
  btn.disabled = true;
  btn.textContent = 'Ingresando…';
  try {
    const data = await mayoreoLogin(usuario, password);
    const nombre = data.nombre || data.usuario;
    const telefono = data.telefono || '';
    localStorage.setItem(TOKEN_KEY, data.token);
    localStorage.setItem(USER_KEY, nombre);
    localStorage.setItem(TEL_KEY, telefono);
    await enterMayoreo(data.token, nombre, telefono);
    // Cerrar la página de acceso y mostrar el catálogo (ya con precios de mayoreo).
    // Se limpia la URL a #shop con replaceState (sin disparar otra navegación) para
    // que el scroll a los productos funcione una vez visible el catálogo.
    closeMayoreoPage();
    if (location.hash === '#mayoreo') {
      history.replaceState(null, '', `${location.pathname}${location.search}#shop`);
    }
    let volver = false;
    try { volver = sessionStorage.getItem('pp_volver_checkout') === '1';
          sessionStorage.removeItem('pp_volver_checkout'); } catch (_) {}
    if (volver) window.dispatchEvent(new CustomEvent('mayoreo:volver-checkout'));
    else document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (ex) {
    err.textContent = ex.message || 'No se pudo iniciar sesión';
    err.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ingresar';
  }
}

// ── Entrar / salir del modo mayoreo ───────────────────────
async function enterMayoreo(token, nombre, telefono = '') {
  // Config primero: es un endpoint chico y rápido. Con eso ya sabemos si los
  // catálogos están habilitados y montamos el menú de cuenta de una vez, sin
  // esperar a que cargue todo el catálogo de mayoreo (así el menú no tarda unos
  // segundos en aparecer completo).
  // Config global (interruptor maestro) y permiso por usuaria, en paralelo. Con
  // eso sabemos si mostrar el enlace de "Mi catálogo en línea" (que depende de
  // ambos). "Mis pedidos" se muestra siempre.
  const [cfg, me] = await Promise.all([
    fetchConfig().catch(() => null),
    fetchMayoreoMe(token).catch(() => null),
  ]);
  catalogoHabilitado = !cfg || cfg.catalogo_habilitado !== false;
  catalogoOnline = !!(me && me.catalogo_online);
  superCuenta = !!(me && me.super_cuenta);
  // El teléfono y el nombre se toman SIEMPRE de la cuenta al momento (no del
  // localStorage, que quedó congelado en el login). Si la admin le corrige el
  // teléfono a una mayorista, al recargar ya lo agarra: antes seguía con el dato
  // viejo hasta cerrar sesión, y el checkout le decía "tu cuenta no tiene
  // teléfono registrado" aunque ya se lo hubieran puesto.
  if (me) {
    // Ojo: el teléfono puede venir vacío/null (cuenta sin teléfono). Eso TAMBIÉN
    // hay que reflejarlo, así que se compara la propiedad, no el valor.
    if ('telefono' in me) {
      telefono = String(me.telefono || '');
      localStorage.setItem(TEL_KEY, telefono);
    }
    if (me.nombre) {
      nombre = me.nombre;
      localStorage.setItem(USER_KEY, nombre);
    }
  }
  // Actualización directa (sin view-transition: chocaba con el cierre del modal
  // y dejaba la pantalla en el estado viejo hasta refrescar).
  document.body.classList.add('is-mayoreo');
  mountAccount(nombre);
  let productos;
  try {
    productos = await fetchMayoreoProducts(token);
  } catch (e) {
    // Solo limpiamos la sesión si el token es inválido/vencido (401). Ante un
    // error transitorio (red, 502) la mantenemos para no desloguear sin querer.
    if (e && e.status === 401) {
      // La sesión venció con el carrito armado a precios de mayoreo. Se marca
      // para que el checkout pida volver a entrar en vez de mandarlo a precio de
      // tienda mientras el mensaje de WhatsApp dice los de mayoreo (#D708, 24/10).
      const { cart } = getState();
      if (cart.length) setState({ cart: cart.map(i => ({ ...i, mayoreo: true })) });
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      unmountAccount();
      document.body.classList.remove('is-mayoreo');
    }
    return;
  }
  // En mayoreo solo deben existir las colecciones que tienen al menos un
  // producto con precio de mayoreo. Filtramos `collections` en el estado (no
  // solo el carrusel) para que la lista de categorías, la barra de tallas y la
  // búsqueda tampoco muestren colecciones vacías. `productos` ya son solo los
  // de mayoreo, así que basta con quedarnos con sus colecciones.
  const conMayoreo = new Set();
  productos.forEach(p => (p.collectionHandles || []).forEach(h => conMayoreo.add(h)));
  const todasCols = getState().collections || [];
  const colsMayoreo = todasCols.filter(c => conMayoreo.has(c.handle));
  // Lo que ya estaba en el carrito se agregó quizá a precio de tienda (antes de
  // entrar, o con la sesión vencida). Shopify lo cobra a mayoreo, pero el
  // carrito y el mensaje de WhatsApp decían el de tienda (#D794, 5/11).
  const precioMayoreo = new Map();
  productos.forEach(p => (p.variants || []).forEach(v => precioMayoreo.set(String(v.id), v.price)));
  const carrito = getState().cart.map(i => {
    const precio = precioMayoreo.get(String(i.variantId));
    return precio != null ? { ...i, price: precio, mayoreo: true } : i;
  });

  setState({
    cart: carrito,
    products: productos,
    // Si por algún motivo no se pudo determinar (productos sin colecciones),
    // dejamos las colecciones completas para no vaciar el catálogo.
    collections: colsMayoreo.length ? colsMayoreo : todasCols,
    productsLoaded: true,
    mayoreo: true,
    mayoreoUser: nombre || '',
    mayoreoTelefono: telefono || '',
    activeCollection: null, activeTag: null, activeSize: null,
    searchQuery: '', priceMin: null, priceMax: null, currentPage: 1,
  });

  // Si volvió de generar un PDF ("Volver a mis pedidos"), reabrimos Mis pedidos
  // y limpiamos el parámetro de la URL para que un refresh no lo vuelva a abrir.
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('abrir') === 'pedidos') {
      params.delete('abrir');
      const q = params.toString();
      history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
      setTimeout(() => openPedidosModal(), 500);
    }
  } catch (_) {}
}

function exitMayoreo() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(TEL_KEY);
  unmountAccount();
  document.body.classList.remove('is-mayoreo');
  // Recargar es lo más seguro para restaurar el catálogo normal completo.
  location.reload();
}

// ── Menú de cuenta de mayorista (dropdown en el nav) ──────
function mountAccount(nombre) {
  let acc = document.getElementById('my-account');
  if (!acc) {
    const right = document.querySelector('nav .nav-group--right') || document.querySelector('nav');
    acc = document.createElement('div');
    acc.id = 'my-account';
    acc.className = 'my-account';
    acc.innerHTML = `
      <button class="my-account__btn btn btn-primary" id="my-account-btn" aria-haspopup="true" aria-expanded="false">
        <span class="my-account__name"></span>
        <svg class="my-account__chev" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
      </button>`;
    right.appendChild(acc);

    // El menú vive en el <body> (fixed) para no quedar atrapado en el stacking
    // del nav (que lo dejaba debajo de la barra de filtros para los clics).
    const menu = document.createElement('div');
    menu.id = 'my-account-menu';
    menu.className = 'my-account__menu';
    menu.hidden = true;
    menu.innerHTML = `
      ${(catalogoHabilitado && catalogoOnline) ? '<a class="my-account__link" id="my-catalogo" href="/mi-catalogo/">🛍️ Mi catálogo en línea</a>' : ''}
      <button class="my-account__link" id="my-pedidos">📦 Mis pedidos</button>
      <button class="my-account__logout" id="my-logout">Cerrar sesión</button>`;
    document.body.appendChild(menu);

    const btn = acc.querySelector('#my-account-btn');
    const positionMenu = () => {
      const r = btn.getBoundingClientRect();
      menu.style.top = `${r.bottom + 8}px`;
      menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    };
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const willOpen = menu.hidden;
      if (willOpen) positionMenu();
      menu.hidden = !willOpen;
      btn.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', e => {
      if (e.target !== btn && !btn.contains(e.target) && !menu.contains(e.target)) {
        menu.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
      }
    });
    window.addEventListener('resize', () => { if (!menu.hidden) positionMenu(); });
    menu.querySelector('#my-logout').addEventListener('click', exitMayoreo);
    const pedidosBtn = menu.querySelector('#my-pedidos');
    if (pedidosBtn) pedidosBtn.addEventListener('click', () => {
      menu.hidden = true;
      document.getElementById('my-account-btn')?.setAttribute('aria-expanded', 'false');
      openPedidosModal();
    });
  }
  acc.querySelector('.my-account__name').textContent = nombre || 'Mayorista';
  acc.hidden = false;

  // En móvil el botón del nav rompía el header, así que el control de sesión
  // vive dentro de la cinta lateral (hamburguesa). CSS decide cuál se ve.
  mountDrawerAccount(nombre);
}

// Bloque de sesión de mayoreo dentro del menú lateral (visible solo en móvil).
function mountDrawerAccount(nombre) {
  let block = document.getElementById('my-drawer-account');
  if (!block) {
    const panel = document.querySelector('#menu-drawer .menu-panel');
    if (!panel) return;
    block = document.createElement('div');
    block.id = 'my-drawer-account';
    block.className = 'my-drawer-account';
    block.innerHTML = `
      <p class="my-drawer-account__hello">Sesión de mayoreo</p>
      <p class="my-drawer-account__name"></p>
      ${(catalogoHabilitado && catalogoOnline) ? '<a class="my-drawer-account__catalogo" href="/mi-catalogo/">🛍️ Mi catálogo en línea</a>' : ''}
      <button class="my-drawer-account__catalogo" id="my-drawer-pedidos">📦 Mis pedidos</button>
      <button class="my-drawer-account__logout" id="my-drawer-logout">Cerrar sesión</button>`;
    panel.appendChild(block);
    block.querySelector('#my-drawer-logout').addEventListener('click', exitMayoreo);
    const drawerPedidos = block.querySelector('#my-drawer-pedidos');
    if (drawerPedidos) drawerPedidos.addEventListener('click', () => {
      const drawer = document.getElementById('menu-drawer');
      if (drawer) drawer.hidden = true;
      document.body.classList.remove('menu-open');
      openPedidosModal();
    });
  }
  block.querySelector('.my-drawer-account__name').textContent = nombre || 'Mayorista';
}

// ── Mis pedidos (catálogo PDF de pedidos pagados) ─────────
// Dos pantallas: (1) lista de pedidos pagados (solo verlos); (2) detalle de un
// pedido con sus productos (se pueden desmarcar) y dos acciones: crear catálogo
// PDF o descargar las fotos. El PDF reusa el armador (arranca en el paso de
// precios, en modo solo-PDF).
let _pedidosCache = null;

function fmtFecha(iso) {
  if (!iso) return '';
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const [y, m, d] = String(iso).split('-');
  return `${parseInt(d, 10)} ${meses[parseInt(m, 10) - 1] || ''} ${y}`;
}

// Arma los productos de un pedido. El backend ya manda foto, colección (categoría),
// marca y precios de CADA producto —incluidos los agotados, que no salen en el
// catálogo de mayoreo—, así que usamos eso primero y, si faltara algo, caemos al
// catálogo ya cargado (getState) emparejando por product_id.
function resolverItemsPedido(pedido) {
  const productos = getState().products || [];
  const cols = getState().collections || [];
  const colTitulo = (handles) => {
    for (const c of cols) if ((handles || []).includes(c.handle)) return c.title;
    return '';
  };
  return (pedido.items || []).map(it => {
    const full = productos.find(p => String(p.id) === String(it.product_id));
    return {
      id: String(it.product_id || ''),
      nombre: it.titulo || (full && full.title) || 'Producto',
      imagen: it.imagen || (full && full.images && full.images[0] ? full.images[0].url : ''),
      coleccion: it.coleccion || (full ? colTitulo(full.collectionHandles) : ''),
      marca: it.marca || (full ? (full.productType || '') : ''),
      mayoreo: it.mayoreo != null ? it.mayoreo : (full ? full.price : null),
      detalle: it.detalle != null ? it.detalle : (full && full.retailPrice != null ? full.retailPrice : null),
    };
  }).filter(p => p.id || p.nombre);
}

function ensurePedidosMarkup() {
  if (document.getElementById('my-pedidos-modal')) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div id="my-pedidos-modal" class="my-modal" hidden>
      <div class="my-modal__backdrop" data-pcerrar></div>
      <div class="my-modal__panel my-modal__panel--pedidos" role="dialog" aria-modal="true">
        <button class="my-modal__close" data-pcerrar aria-label="Cerrar">&times;</button>
        <div id="my-pedidos-view"></div>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  wrap.querySelectorAll('[data-pcerrar]').forEach(el => el.addEventListener('click', closePedidosModal));
  document.addEventListener('keydown', e => {
    const m = document.getElementById('my-pedidos-modal');
    if (e.key === 'Escape' && m && !m.hidden) closePedidosModal();
  });
}

function closePedidosModal() {
  const m = document.getElementById('my-pedidos-modal');
  if (!m || m.hidden) return;
  m.classList.remove('is-open');
  document.body.style.overflow = '';
  setTimeout(() => { m.hidden = true; }, 260);
}

async function openPedidosModal() {
  ensurePedidosMarkup();
  const m = document.getElementById('my-pedidos-modal');
  const view = document.getElementById('my-pedidos-view');
  m.hidden = false;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => m.classList.add('is-open'));
  // Encabezado + esqueleto (evita el parpadeo de "no tienes pedidos" mientras carga).
  m.querySelector('.my-modal__panel').classList.toggle('my-modal__panel--wide', superCuenta);
  view.innerHTML = `
    <div class="my-modal__icon">📦</div>
    <h2 class="my-modal__title">${superCuenta ? 'Pedidos de clientas' : 'Mis pedidos'}</h2>
    <p class="my-modal__sub">${superCuenta ? 'Cargando los pedidos pagados de las últimas 2 semanas…' : 'Elige un pedido pagado para ver sus productos.'}</p>
    <div class="my-pedidos">
      <div class="my-ped-sk"></div><div class="my-ped-sk"></div><div class="my-ped-sk"></div>
    </div>`;
  const token = localStorage.getItem(TOKEN_KEY);
  try {
    const pedidos = await fetchMisPedidos(token);
    _pedidosCache = Array.isArray(pedidos) ? pedidos : [];
    renderListaPedidos(_pedidosCache);
  } catch (_) {
    const cont = view.querySelector('.my-pedidos');
    if (cont) cont.innerHTML = '<p class="my-pedidos__msg">No se pudieron cargar tus pedidos. Prueba de nuevo.</p>';
  }
}

// Pantalla 1: solo la lista de pedidos. Cada pedido se toca para ver su detalle.
function renderListaPedidos(pedidos) {
  const view = document.getElementById('my-pedidos-view');
  if (!view) return;
  if (!Array.isArray(pedidos) || !pedidos.length) {
    view.innerHTML = `
      <div class="my-modal__icon">📦</div>
      <h2 class="my-modal__title">${superCuenta ? 'Pedidos de clientas' : 'Mis pedidos'}</h2>
      <p class="my-pedidos__msg">${superCuenta ? 'No hay pedidos pagados en las últimas 2 semanas.' : 'Todavía no tienes pedidos pagados.'}</p>
      <p class="my-pedidos__hint">Cuando un pedido esté pagado, acá vas a poder crear su catálogo en PDF o descargar sus fotos.</p>`;
    return;
  }
  const filas = pedidos.map((p, i) => {
    const items = resolverItemsPedido(p);
    const n = items.length;
    const thumbs = items.slice(0, 4).map(it =>
      `<span class="my-ped-thumb">${it.imagen ? `<img src="${esc(it.imagen)}" alt="" loading="lazy"/>` : ''}</span>`).join('');
    const extra = n > 4 ? `<span class="my-ped-thumb my-ped-thumb--more">+${n - 4}</span>` : '';
    return `
      <div class="my-pedido">
        <label class="my-pedido__pick" title="Marcalo para juntarlo con otros pedidos">
          <input type="checkbox" class="my-ped-item__chk my-ped-pedchk" data-i="${i}" />
          <span class="my-ped-item__box" aria-hidden="true"></span>
        </label>
        <button class="my-pedido__open" data-i="${i}">
          <span class="my-pedido__info">
            <b>${esc(p.name || 'Pedido')}${superCuenta && p.mayoreo ? ' <em class="my-pedido__tag">mayoreo</em>' : ''}</b>
            ${superCuenta ? `<span class="my-pedido__cli">${esc(p.cliente || 'Sin nombre')}</span>` : ''}
            <span>${fmtFecha(p.fecha)} · ${n} producto${n === 1 ? '' : 's'}</span>
          </span>
          <span class="my-ped-thumbs">${thumbs}${extra}</span>
          <span class="my-pedido__chev" aria-hidden="true">›</span>
        </button>
      </div>`;
  }).join('');
  view.innerHTML = `
    <div class="my-modal__icon">📦</div>
    <h2 class="my-modal__title">${superCuenta ? 'Pedidos de clientas' : 'Mis pedidos'}</h2>
    <p class="my-modal__sub">${superCuenta ? 'Pedidos pagados de las últimas 2 semanas. ' : ''}Abre un pedido para ver sus productos, o marca varios para juntarlos en un solo catálogo.</p>
    ${superCuenta ? `<input class="my-ped-search" id="my-ped-search" type="search" placeholder="Buscar por clienta o número de pedido" autocomplete="off" />
    <p class="my-ped-count" id="my-ped-count"></p>` : ''}
    <div class="my-pedidos">${filas}</div>
    <div class="my-ped-acts my-ped-acts--multi" id="my-ped-multi" hidden>
      <p class="my-ped-multi__cta" id="my-ped-multi-txt"></p>
      <button class="btn btn-primary my-ped-act" data-act="pdf">Crear catálogo PDF</button>
      <button class="my-ped-act my-ped-act--ghost" data-act="fotos">Descargar imágenes</button>
    </div>`;

  // Supercuenta: buscador por clienta / número de pedido. Solo oculta filas (los
  // índices se conservan, así la selección múltiple sigue funcionando).
  const buscador = view.querySelector('#my-ped-search');
  if (buscador) {
    const filasEl = [...view.querySelectorAll('.my-pedido')];
    const cnt = view.querySelector('#my-ped-count');
    const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const claves = pedidos.map(p => norm(`${p.name || ''} ${p.cliente || ''}`));
    const filtrar = () => {
      const q = norm(buscador.value).trim();
      let vis = 0;
      filasEl.forEach((el, i) => { const ok = !q || claves[i].includes(q); el.hidden = !ok; if (ok) vis++; });
      cnt.textContent = `${vis} pedido${vis === 1 ? '' : 's'}`;
    };
    buscador.addEventListener('input', filtrar);
    filtrar();
  }

  // Abrir el detalle (como siempre). La casilla es aparte y no lo abre.
  view.querySelectorAll('.my-pedido__open').forEach(btn =>
    btn.addEventListener('click', () => mostrarDetallePedido(pedidos[+btn.dataset.i])));

  // Selección de VARIOS pedidos: se juntan sus productos en un solo catálogo /
  // una sola descarga de fotos. Es el caso de la clienta que hace un pedido y
  // después uno complementario el mismo día.
  const sel = new Set();
  const barra = view.querySelector('#my-ped-multi');
  const txt = view.querySelector('#my-ped-multi-txt');
  const juntar = () => juntarItems([...sel].sort((a, b) => a - b).map(i => pedidos[i]));

  const refrescar = () => {
    barra.hidden = sel.size === 0;
    if (!sel.size) return;
    const nItems = juntar().length;
    txt.textContent = `${sel.size} pedido${sel.size === 1 ? '' : 's'} · ${nItems} producto${nItems === 1 ? '' : 's'}`;
  };

  view.querySelectorAll('.my-ped-pedchk').forEach(chk =>
    chk.addEventListener('change', () => {
      const i = +chk.dataset.i;
      if (chk.checked) sel.add(i); else sel.delete(i);
      chk.closest('.my-pedido').classList.toggle('is-on', chk.checked);
      refrescar();
    }));
  view.querySelector('[data-act="pdf"]').addEventListener('click', () =>
    crearCatalogoDesdePedido(juntar()));
  view.querySelector('[data-act="fotos"]').addEventListener('click', (e) =>
    descargarImagenesPedido(juntar(), e.currentTarget));
}

// Junta los productos de varios pedidos en una sola lista, SIN repetir: si compró
// el mismo producto en dos pedidos, en el catálogo sale una vez.
function juntarItems(pedidos) {
  const vistos = new Set();
  const juntos = [];
  (pedidos || []).forEach(p => resolverItemsPedido(p).forEach(it => {
    const clave = it.id || `n:${(it.nombre || '').toLowerCase()}`;
    if (vistos.has(clave)) return;
    vistos.add(clave);
    juntos.push(it);
  }));
  return juntos;
}

// Pantalla 2: SOLO los productos del pedido, con casilla para desmarcar los que
// no quiera incluir, y dos acciones (crear catálogo PDF / descargar imágenes).
function mostrarDetallePedido(pedido) {
  const view = document.getElementById('my-pedidos-view');
  if (!view) return;
  const items = resolverItemsPedido(pedido);
  const sel = new Set(items.map((_, i) => i));   // todos marcados por defecto

  const filas = items.map((it, i) => `
    <label class="my-ped-item">
      <input type="checkbox" class="my-ped-item__chk" data-i="${i}" checked />
      <span class="my-ped-item__box" aria-hidden="true"></span>
      <span class="my-ped-item__img">${it.imagen ? `<img src="${esc(it.imagen)}" alt=""/>` : ''}</span>
      <span class="my-ped-item__txt">
        ${it.marca ? `<span class="my-ped-item__marca">${esc(it.marca)}</span>` : ''}
        <span class="my-ped-item__name">${esc(it.nombre)}</span>
      </span>
    </label>`).join('');

  view.innerHTML = `
    <div class="my-ped-dethead">
      <button class="my-ped-back" data-back aria-label="Volver a mis pedidos">‹</button>
      <div class="my-ped-dethead__txt">
        <h2 class="my-modal__title my-modal__title--sm">${esc(pedido.name || 'Pedido')}${superCuenta && pedido.cliente ? ` · ${esc(pedido.cliente)}` : ''}</h2>
        <p class="my-modal__sub">Desmarca los que no quieras incluir.</p>
      </div>
    </div>
    <div class="my-pedidos my-pedidos--items">${filas}</div>
    <div class="my-ped-acts">
      <button class="btn btn-primary my-ped-act" data-act="pdf">Crear catálogo PDF</button>
      <button class="my-ped-act my-ped-act--ghost" data-act="fotos">Descargar imágenes</button>
    </div>`;

  const acts = view.querySelectorAll('.my-ped-act');
  const refrescarActs = () => acts.forEach(b => { b.disabled = sel.size === 0; });

  view.querySelector('[data-back]').addEventListener('click', () => renderListaPedidos(_pedidosCache || []));
  view.querySelectorAll('.my-ped-item__chk').forEach(chk =>
    chk.addEventListener('change', () => {
      const i = +chk.dataset.i;
      if (chk.checked) sel.add(i); else sel.delete(i);
      chk.closest('.my-ped-item').classList.toggle('is-off', !chk.checked);
      refrescarActs();
    }));
  view.querySelector('[data-act="pdf"]').addEventListener('click', () =>
    crearCatalogoDesdePedido(items.filter((_, i) => sel.has(i))));
  view.querySelector('[data-act="fotos"]').addEventListener('click', (e) =>
    descargarImagenesPedido(items.filter((_, i) => sel.has(i)), e.currentTarget));
  refrescarActs();
}

// "Crear catálogo PDF": manda los productos ya resueltos (con colección, marca y
// precios) al armador, que arranca en el paso de precios en modo solo-PDF.
function crearCatalogoDesdePedido(items) {
  if (!items.length) return;
  const prods = items.map(it => ({
    id: it.id || '', nombre: it.nombre || 'Producto', imagen: it.imagen || '',
    coleccion: it.coleccion || '', marca: it.marca || '',
    mayoreo: it.mayoreo != null ? it.mayoreo : null,
    detalle: it.detalle != null ? it.detalle : null,
  }));
  try {
    localStorage.setItem('pinkpower_catalogo_desde_pedido', JSON.stringify(prods));
    localStorage.setItem('pinkpower_catalogo_solo_pdf', '1');
  } catch (_) {}
  window.location.href = '/mi-catalogo/';
}

// "Descargar imágenes": abre la hoja de compartir del celular con TODAS las fotos
// (desde ahí la mayorista elige "Guardar en Fotos"). Si el navegador no soporta
// compartir archivos (compu), las descarga una por una.
async function descargarImagenesPedido(items, btn) {
  const conFoto = items.filter(it => it.imagen);
  const original = btn ? btn.textContent : '';
  const restaurar = (txt, ms) => { if (btn) { btn.textContent = txt; setTimeout(() => { btn.textContent = original; }, ms); } };
  const nombreArchivo = (it, i) => {
    const base = (it.nombre || 'producto').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'producto';
    return `${i + 1}-${base}`;
  };
  const descargar = (files) => {   // descarga directa (blob del mismo origen: siempre funciona)
    files.forEach((f, i) => setTimeout(() => {
      const url = URL.createObjectURL(f);
      const a = document.createElement('a');
      a.href = url; a.download = f.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, i * 250));
  };

  if (!conFoto.length) { restaurar('Estos productos no tienen foto', 2000); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Preparando fotos…'; }

  // Descargamos las fotos EN PARALELO (rápido, para no perder el "gesto" que exige
  // navigator.share en el celular) y quedan como File del mismo origen.
  let files = [];
  try {
    files = (await Promise.all(conFoto.map(async (it, i) => {
      try {
        const resp = await fetch(it.imagen, { mode: 'cors' });
        const blob = await resp.blob();
        const ext = ((blob.type || '').split('/')[1] || 'jpg').replace('jpeg', 'jpg');
        return new File([blob], `${nombreArchivo(it, i)}.${ext}`, { type: blob.type || 'image/jpeg' });
      } catch (_) { return null; }
    }))).filter(Boolean);
  } catch (_) { files = []; }

  if (btn) { btn.disabled = false; btn.textContent = original; }
  if (!files.length) { restaurar('No se pudieron descargar, prueba de nuevo', 2200); return; }

  // 1) Hoja de compartir del celular (guarda en Fotos). Si NO se puede compartir
  //    archivos, o si share() falla (p. ej. se perdió el gesto), NO mostramos error:
  //    caemos a la descarga directa. Si la mayorista cancela (AbortError), no hacemos nada.
  if (navigator.canShare && navigator.canShare({ files })) {
    try {
      await navigator.share({ files });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;   // canceló: sin ruido ni descarga
      // otro error: seguimos a la descarga directa
    }
  }
  descargar(files);
}

function unmountAccount() {
  const acc = document.getElementById('my-account');
  if (acc) acc.remove();
  const menu = document.getElementById('my-account-menu');
  if (menu) menu.remove();
  const drawerAcc = document.getElementById('my-drawer-account');
  if (drawerAcc) drawerAcc.remove();
}

// ── Init ──────────────────────────────────────────────────
export function hasMayoreoSession() {
  return !!localStorage.getItem(TOKEN_KEY);
}

export function initMayoreo() {
  // El acceso está en varios lugares (header, cinta lateral y footer), así que se
  // escucha por delegación y se navega a la ruta #mayoreo (la página se abre desde
  // handleHashRoute). Si el clic viene de la cinta lateral, primero se cierra (va
  // por encima) y luego se abre la página.
  document.addEventListener('click', e => {
    if (!e.target.closest('.mayoreo-access')) return;
    e.preventDefault();
    _vinoDeAdentro = true;   // así "Volver" regresa a donde estaba, no fuera del sitio
    const drawer = document.getElementById('menu-drawer');
    if (drawer && !drawer.hidden) {
      document.getElementById('menu-close')?.click();
      setTimeout(() => { location.hash = 'mayoreo'; }, 260);   // espera al cierre
      return;
    }
    location.hash = 'mayoreo';
  });
}

// Restaura la sesión guardada (se llama cuando el catálogo normal ya cargó).
export async function restoreMayoreo() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) await enterMayoreo(token, localStorage.getItem(USER_KEY) || '',
                                localStorage.getItem(TEL_KEY) || '');
}
