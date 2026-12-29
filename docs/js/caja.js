// Caja de la tienda física. Pantalla de mostrador: se escanea o se busca, se
// cobra y el pedido queda registrado en Shopify (pagado y preparado).
//
// Decisiones que conviene conocer antes de tocar nada:
// - El catálogo se carga UNA vez al abrir y la búsqueda es local: escribir no
//   puede disparar llamadas al servidor o el lector de código se siente lento.
// - El foco vuelve SIEMPRE al buscador después de cada acción. Un lector USB
//   escribe como si fuera un teclado: si el foco está en otro lado, se pierde.
// - Nunca se reintenta una venta sola: se cobraría dos veces.
// - Los desplegables son propios (.pp-select), no <select> nativos: el nativo se
//   ve distinto en cada teléfono y rompe la línea del resto de la pantalla. Es el
//   mismo patrón del selector de orden de la tienda.

const API = 'https://api.pinkpowerhn.com';

// Las redes de la tienda, para invitar a seguirlas desde el recibo. En un solo
// lugar: salen en el mensaje de WhatsApp, en la pagina del recibo y en la imagen.
const TIENDA = {
  instagram: 'pinkpowerhn',
  // Sin "https://": se ve limpio en el chat y WhatsApp lo reconoce igual.
  instagramUrl: 'instagram.com/pinkpowerhn',
  webUrl: 'pinkpowerhn.com',
  web: 'pinkpowerhn.com',
};
const TOKEN_KEY = 'pinkpower_admin_token';
let token = localStorage.getItem(TOKEN_KEY);

// Quién entró y qué puede ver (5/12). Ailin ya no es la única: cada
// colaboradora tiene su usuario y la dueña elige qué abre cada una. Se guarda lo
// que devuelve el login ({usuario, nombre, duena, permisos}) para poder decidir
// sin esperar al servidor si /admin/yo no contesta (mala señal en la tienda).
const PERFIL_KEY = 'pinkpower_admin_yo';
const USER_KEY = 'pinkpower_admin_usuario';   // el mismo que guarda el panel
let perfil = leerPerfil();

function leerPerfil() {
  try {
    const p = JSON.parse(localStorage.getItem(PERFIL_KEY) || 'null');
    return p && typeof p === 'object' ? p : null;
  } catch (_) { return null; }
}

function guardarPerfil(p) {
  if (!p || typeof p !== 'object') return;
  perfil = {
    usuario: p.usuario || '', nombre: p.nombre || p.usuario || '',
    duena: !!p.duena, permisos: Array.isArray(p.permisos) ? p.permisos : [],
  };
  try {
    localStorage.setItem(PERFIL_KEY, JSON.stringify(perfil));
    if (perfil.usuario) localStorage.setItem(USER_KEY, perfil.usuario);
  } catch (_) { /* en privado: se queda en memoria y la caja sigue */ }
}

function olvidarPerfil() {
  perfil = null;
  try { localStorage.removeItem(PERFIL_KEY); } catch (_) {}
}

// ¿Puede abrir la caja? Sin perfil conocido (una sesión de antes del cambio y
// sin señal para preguntar) se deja pasar: hasta hoy todas entraban, y el
// servidor igual bloquea con 403 lo que no le toca.
function puedeCaja(p) {
  if (!p) return true;
  return !!p.duena || (Array.isArray(p.permisos) && p.permisos.includes('caja'));
}

// ¿La sesión ya venció? La llave trae adentro hasta cuándo vale (dura 12
// horas). Se mira aquí para no abrir la pantalla con una llave muerta: el
// panel seguía abierto en el teléfono desde el día anterior y, al pasar a la
// caja, esta pedía entrar sin decir por qué (David, 1/12).
function sesionVencida(t) {
  try {
    const cuerpo = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const exp = JSON.parse(atob(cuerpo + '==='.slice((cuerpo.length + 3) % 4))).exp;
    return !exp || exp * 1000 < Date.now() + 60000;
  } catch (_) { return true; }
}

const $ = (id) => document.getElementById(id);
const L = (n) => 'L. ' + (Number(n) || 0).toLocaleString('es-HN',
  { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Lee un numero escrito a mano: "390,50", "390.50" o "L. 390" dan 390.5.
const num = (v) => {
  const limpio = String(v == null ? '' : v).replace(',', '.').replace(/[^\d.]/g, '');
  const n = parseFloat(limpio);
  return isNaN(n) ? 0 : n;
};
const norm = (s) => (s || '').toString().toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '');
const esc = (s) => (s || '').toString()
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Iconos (trazo, a juego con el resto del sitio).
const IC = {
  lupa: '<path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z"></path><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',
  mas: '<line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>',
  persona: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle>',
  efectivo: '<rect x="2" y="6" width="20" height="12" rx="2"></rect><circle cx="12" cy="12" r="2.5"></circle>',
  tarjeta: '<rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="2" y1="10" x2="22" y2="10"></line>',
  transferencia: '<polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path>',
  credito: '<circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline>',
  entrega: '<path d="M2 7h11v9H2z"></path><path d="M13 10h4l3 3v3h-7z"></path>'
    + '<circle cx="6" cy="18" r="1.6"></circle><circle cx="17" cy="18" r="1.6"></circle>',
  check: '<polyline points="20 6 9 17 4 12"></polyline>',
  camara: '<path d="M3 8a2 2 0 0 1 2-2h2.2l1.2-2h6.8l1.2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>'
        + '<circle cx="12" cy="12.5" r="3.6"></circle>',
  // Código de barras con el haz del lector cruzándolo.
  whatsapp: '<path fill="currentColor" stroke="none" d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2zm0 18.15h-.01a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.11.82.83-3.04-.2-.31a8.22 8.22 0 0 1-1.26-4.38c0-4.54 3.7-8.23 8.24-8.23 2.2 0 4.27.86 5.82 2.41a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.79.97-.14.16-.29.18-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.13-.15.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.56-1.35-.77-1.84-.2-.48-.4-.42-.56-.43h-.47c-.17 0-.43.06-.66.31-.23.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.47-.07 1.47-.6 1.68-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.17-.47-.29z"></path>',
  impresora: '<polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect>',
  codigo: '<path d="M3 7V5a1 1 0 0 1 1-1h2"></path><path d="M18 4h2a1 1 0 0 1 1 1v2"></path>'
        + '<path d="M21 17v2a1 1 0 0 1-1 1h-2"></path><path d="M6 20H4a1 1 0 0 1-1-1v-2"></path>'
        + '<line x1="7" y1="8" x2="7" y2="16"></line><line x1="10" y1="8" x2="10" y2="16"></line>'
        + '<line x1="14" y1="8" x2="14" y2="16"></line><line x1="17" y1="8" x2="17" y2="16"></line>',
};
const svg = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

// Modo prueba: se activa abriendo /caja/?prueba=1. La venta se arma igual en
// Shopify (precios, descuentos, mayoreo) pero se borra en vez de cobrarse, asi
// que no gasta numero de pedido ni toca el inventario.
const MODO_PRUEBA = new URLSearchParams(location.search).has('prueba');

const estado = {
  catalogo: [],
  porBarcode: new Map(),
  porVariante: new Map(),   // variante -> fila del catálogo (para las existencias)
  cargandoCatalogo: true,
  errorCatalogo: '',
  resultados: [],
  venta: [],            // líneas de la venta
  cliente: null,
  mayoreo: false,       // interruptor manual de precios de mayoreo
  descuento: { tipo: '', valor: 0 },
  descAbierto: false,   // desplegable propio del descuento
  flete: '',            // '', 'local' o 'nacional'
  direccion: '',        // a dónde va, cuando lleva flete
  regalo: false,        // para que lo empaquen de regalo (Ailin, 31/10)
  // Por dónde entró la venta: 'tienda' (vino al mostrador) o 'redes' (pidió por
  // WhatsApp, Instagram o TikTok, aunque después pase recogiendo).
  canal: 'tienda',
  canalTocado: false,
  cobroAbierto: false,  // la ventana de "cómo se cobra" (solo en computadora)
  preparado: true,      // ¿ya se lo lleva? si no, el pedido queda por preparar
  entregaTocada: false, // la cajera lo decidió a mano: no volver a adivinarlo
  pago: '',
  banco: '',            // a qué banco entró la transferencia
  bancoAbierto: false,  // su desplegable
  recibido: '',
  // Un solo modo para lo que antes eran dos interruptores que no se podían usar
  // juntos (parcial y mixto): cada forma de pago lleva su campo, y lo que no
  // alcance a cubrir el total queda debiendo.
  varios: false,
  montos: { efectivo: '', tarjeta: '', transferencia: '' },
  // Gift cards con que se paga (23/12): [{codigo, mascara, saldo, monto, cliente}].
  gift: [],
  nota: '',
  cobrando: false,
  cotizando: false,     // armando el prerecibo, que no cobra nada
  resultado: null,      // venta terminada
  error: '',
  buscandoCliente: false,
  resClientes: null,    // null = no se buscó; [] = sin resultados
  hayCamara: false,     // se muestra el botón de escanear solo si el equipo tiene
  codigoSinHallar: '',  // último código escaneado que no está en el catálogo
  resultadosTotal: 0,   // cuántos coincidieron de verdad (la lista muestra los primeros)
  buscadoEnShopify: false,   // estos resultados los trajo Shopify, no el catálogo
  recientes: [],        // últimas clientas atendidas
  verRecientes: false,  // se muestran al tocar el campo, antes de escribir
};

// ── La venta a medio armar no se pierde ──────────────────────────────────────
// En el teléfono, cambiar de aplicación o bloquear la pantalla descarta la
// página: la cajera volvía y no tenía nada. Se guarda lo armado y se recupera.
const GUARDADO = 'pinkpower_caja_venta';
const GUARDADO_TTL = 6 * 60 * 60 * 1000;   // seis horas: más viejo que eso, no sirve

// La venta tal como está armada. Sirve para dos cosas: guardarla por si se
// cierra la pestaña, y dejarla pegada a una cotización para poder retomarla.
function loArmado() {
  return {
    venta: estado.venta, cliente: estado.cliente,
    mayoreo: estado.mayoreo, descuento: estado.descuento,
    pago: estado.pago, banco: estado.banco, flete: estado.flete, fleteMonto: estado.fleteMonto,
    direccion: estado.direccion,
    canal: estado.canal, canalTocado: estado.canalTocado,
    preparado: estado.preparado, entregaTocada: estado.entregaTocada,
    varios: estado.varios, montos: estado.montos,
    recibido: estado.recibido, nota: estado.nota, regalo: estado.regalo,
  };
}

function aplicarArmado(d) {
  if (!d || !Array.isArray(d.venta) || !d.venta.length) return false;
  estado.venta = d.venta;
  estado.cliente = d.cliente || null;
  estado.mayoreo = !!d.mayoreo;
  estado.descuento = d.descuento || { tipo: '', valor: 0 };
  estado.pago = d.pago || '';
  estado.banco = d.banco || '';
  estado.flete = d.flete || '';
  estado.fleteMonto = d.fleteMonto || '';
  estado.direccion = d.direccion || '';
  estado.regalo = !!d.regalo;
  estado.canal = d.canal === 'redes' ? 'redes' : (d.flete ? 'redes' : 'tienda');
  estado.canalTocado = !!d.canalTocado;
  estado.preparado = d.preparado === undefined ? !d.flete : !!d.preparado;
  estado.entregaTocada = !!d.entregaTocada;
  // Lo guardado con los dos interruptores viejos (parcial / mixto) se trae al
  // modo nuevo: una venta a medias no se puede perder por un cambio nuestro.
  const vacios = { efectivo: '', tarjeta: '', transferencia: '' };
  estado.varios = !!(d.varios || d.parcial || d.mixto);
  estado.montos = { ...vacios };
  if (d.montos) {
    Object.keys(vacios).forEach((v) => { estado.montos[v] = d.montos[v] || ''; });
  } else if (d.mixto) {
    if (d.pago in vacios) estado.montos[d.pago] = d.monto1 || '';
    if (d.pago2 in vacios) estado.montos[d.pago2] = d.monto2 || '';
  } else if (d.parcial && d.pago in vacios) {
    estado.montos[d.pago] = d.abono || '';
  }
  estado.recibido = d.recibido || '';
  estado.nota = d.nota || '';
  return true;
}

function guardarVenta() {
  try {
    // Una venta ya cobrada no se guarda: si se guardara, al volver a abrir la
    // caja reaparecería armada y parecería que el pedido no se creó.
    if (estado.resultado || !estado.venta.length) { localStorage.removeItem(GUARDADO); return; }
    localStorage.setItem(GUARDADO, JSON.stringify({ ts: Date.now(), ...loArmado() }));
  } catch (_) { /* sin espacio o en privado: la caja sigue funcionando igual */ }
}

function recuperarVenta() {
  try {
    const crudo = localStorage.getItem(GUARDADO);
    if (!crudo) return false;
    const d = JSON.parse(crudo);
    if (!d || !Array.isArray(d.venta) || !d.venta.length) return false;
    if (Date.now() - (d.ts || 0) > GUARDADO_TTL) { localStorage.removeItem(GUARDADO); return false; }
    return aplicarArmado(d);
  } catch (_) { return false; }
}

// ── API ──────────────────────────────────────────────────────────────────────
async function api(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token,
      ...(opts.headers || {}),
    },
  });
  if (res.status === 401) {
    // La venta armada NO se pierde: queda en memoria y vuelve tras el login.
    token = null;
    localStorage.removeItem(TOKEN_KEY);
    olvidarPerfil();
    mostrarLogin('vencida');
    throw new Error('Sesión expirada');
  }
  if (!res.ok) {
    let detalle = 'Error';
    try {
      const d = (await res.json()).detail;
      detalle = typeof d === 'string' ? d : (d || detalle);
    } catch (_) {}
    const err = new Error(typeof detalle === 'string' ? detalle : 'Error');
    err.status = res.status;
    err.detalle = detalle;
    // 403 = la sesión sirve, pero a este usuario no le toca eso (5/12). No se
    // cierra la sesión como con el 401: se dice por qué y se sigue en la caja.
    // El aviso flota por encima de los modales, así que se ve aunque haya uno
    // abierto. Y se vuelve a preguntar quién es: si la dueña le quitó la caja
    // mientras tanto, se cambia a la pantalla de "sin acceso".
    if (res.status === 403) {
      if (typeof detalle !== 'string' || detalle === 'Error' || detalle === 'Forbidden') {
        err.message = 'Su usuario no tiene permiso para esto';
      }
      flash(err.message, 'mal');
      revisarPermisos();
    }
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

// ── Login ────────────────────────────────────────────────────────────────────
// Mientras carga la caja con una sesión abierta no se ve el login (lo esconde
// el HTML con `con-sesion`): antes se asomaba unos segundos en el teléfono y
// parecía que pedía entrar. Al decidir, se quita esa marca.
function mostrarLogin(motivo) {
  document.documentElement.classList.remove('con-sesion');
  $('login-view').classList.remove('hidden');
  $('caja-view').classList.add('hidden');
  $('sin-acceso-view').classList.add('hidden');
  if (motivo === 'vencida') {
    const msg = $('login-msg');
    msg.textContent = 'Su sesión venció (dura 12 horas). Vuelva a entrar, por favor.';
    msg.classList.remove('hidden');
  }
  setTimeout(() => $('l-user').focus(), 60);
}

function mostrarCaja() {
  document.documentElement.classList.remove('con-sesion');
  $('login-view').classList.add('hidden');
  $('sin-acceso-view').classList.add('hidden');
  $('caja-view').classList.remove('hidden');
  pintarQuien();
}

// Entró bien, pero la dueña no le dio la caja (5/12). No se abre nada de la
// caja (ni catálogo ni relojes): solo el aviso, el camino al panel y salir.
// También quita la marca `con-sesion`, o el círculo de "cargando" se queda
// tapando la pantalla para siempre.
function mostrarSinAcceso() {
  document.documentElement.classList.remove('con-sesion');
  $('login-view').classList.add('hidden');
  $('caja-view').classList.add('hidden');
  // Si le quitaron la caja con una ventana abierta (Ventas, un recibo…), esa
  // ventana quedaba encima del aviso. Se cierran todas; el observador de
  // ventanas suelta solo el bloqueo del fondo.
  document.querySelectorAll('.modal-fondo').forEach((m) => m.remove());
  if (camara) cerrarCamara();
  const quien = $('sin-acceso-quien');
  const nombre = perfil && (perfil.nombre || perfil.usuario);
  quien.textContent = nombre ? `Entró como ${nombre}.` : '';
  quien.classList.toggle('hidden', !nombre);
  $('sin-acceso-view').classList.remove('hidden');
}

// "Atiende: Karla" en la barra de arriba, para saber de un vistazo con qué
// usuario se está vendiendo (la venta queda a su nombre).
function pintarQuien() {
  const el = $('top-quien');
  if (!el) return;
  const nombre = perfil && (perfil.nombre || perfil.usuario);
  el.hidden = !nombre;
  el.title = nombre ? `Atiende: ${nombre}` : '';
  const b = el.querySelector('b');
  if (b) b.textContent = nombre || '';
}

// Cerrar la sesión a propósito (desde la pantalla de sin acceso): se borra
// todo lo de la sesión para que otra persona pueda entrar con su usuario.
function salir() {
  token = null;
  try { localStorage.removeItem(TOKEN_KEY); } catch (_) {}
  olvidarPerfil();
  $('login-msg').classList.add('hidden');
  $('l-user').value = '';
  mostrarLogin();
}
$('sin-acceso-salir').addEventListener('click', salir);

// Los permisos al día al abrir (5/12): si la dueña cambió algo, se nota sin
// volver a entrar. Si /admin/yo no contesta (sin señal, o el servidor todavía
// no lo tiene) se sigue con lo guardado del login: la caja no se puede quedar
// trabada en el círculo de carga. Un 401 ya lo atiende api() (vuelve al login).
async function traerPerfil() {
  const espera = new Promise((_, no) => setTimeout(() => no(new Error('tarda')), 6000));
  try {
    const yo = await Promise.race([api('/admin/yo'), espera]);
    if (yo && typeof yo === 'object' && (yo.usuario || yo.permisos)) guardarPerfil(yo);
  } catch (err) {
    if (err && err.message === 'Sesión expirada') throw err;
  }
  return perfil;
}

async function entrar() {
  try {
    await traerPerfil();
  } catch (_) { return; }   // la sesión venció: ya está el login a la vista
  if (!token) return;
  if (puedeCaja(perfil)) arrancar();
  else mostrarSinAcceso();
}

// Tras un 403: ¿le quitaron la caja? Una vez cada 30 s como mucho, para no
// preguntar en cada llamada que falle.
let ultimaRevision = 0;
async function revisarPermisos() {
  if (Date.now() - ultimaRevision < 30000) return;
  ultimaRevision = Date.now();
  await traerPerfil().catch(() => {});
  if (!token) return;
  if (!puedeCaja(perfil)) mostrarSinAcceso();
  else pintarQuien();
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('login-msg');
  msg.classList.add('hidden');
  const btn = $('l-submit');
  btn.disabled = true; btn.textContent = 'Entrando…';
  try {
    const res = await fetch(API + '/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: $('l-user').value.trim(), password: $('l-pass').value }),
    });
    if (!res.ok) throw new Error('Usuario o contraseña incorrectos');
    const data = await res.json();
    token = data.token;
    localStorage.setItem(TOKEN_KEY, token);
    // El login ya trae quién es y qué puede: no hace falta preguntar /admin/yo.
    // Si es otra persona que la de antes, lo de antes se olvida.
    olvidarPerfil();
    if (data.permisos || data.nombre || data.duena !== undefined) guardarPerfil(data);
    $('l-pass').value = '';
    if (puedeCaja(perfil)) arrancar();
    else mostrarSinAcceso();
  } catch (err) {
    msg.textContent = err.message || 'No se pudo entrar';
    msg.classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'Entrar';
  }
});

// ── Catálogo ─────────────────────────────────────────────────────────────────
async function cargarCatalogo(intento = 1, forzar = false) {
  estado.cargandoCatalogo = true;
  estado.errorCatalogo = '';
  pintar();
  try {
    const data = await api('/admin/caja/catalogo' + (forzar ? '?refrescar=1' : ''));
    estado.catalogo = (data.variantes || []).map((v) => ({
      ...v,
      // Texto de búsqueda precalculado: buscar no puede recorrer y normalizar
      // 1500 filas en cada tecla.
      busca: norm([v.producto, v.marca, v.variante].filter(Boolean).join(' ')),
    }));
    indexarCatalogo();
  } catch (err) {
    // La primera llamada al abrir falla a veces en el teléfono (la conexión
    // todavía se está levantando). Antes había que refrescar a mano y salía un
    // "Failed to fetch" en inglés; ahora se reintenta solo, dos veces.
    if (intento < 3 && err.message !== 'Sesión expirada') {
      await new Promise((r) => setTimeout(r, 900 * intento));
      return cargarCatalogo(intento + 1, forzar);
    }
    estado.errorCatalogo = err.message === 'Failed to fetch'
      ? 'No se pudo conectar. Revise la señal y toque Reintentar.'
      : (err.message || 'No se pudo cargar el catálogo');
  } finally {
    estado.cargandoCatalogo = false;
    pintar();
    enfocarBuscador();
  }
}

async function cargarRecientes() {
  try {
    const r = await api('/admin/caja/clientes/recientes');
    estado.recientes = r.clientes || [];
  } catch (_) {
    estado.recientes = [];   // sin recientes la caja funciona igual
  }
}

// Repasa el catálogo sin que se note: ni esqueleto ni parpadeo, solo cambia la
// lista en memoria. Así, un código cargado en Shopify aparece a los pocos
// minutos aunque la caja lleve horas abierta.
async function repasarCatalogo() {
  if (estado.cargandoCatalogo || camara) return;
  try {
    const data = await api('/admin/caja/catalogo');
    const nuevas = (data.variantes || []).map((v) => ({
      ...v,
      busca: norm([v.producto, v.marca, v.variante].filter(Boolean).join(' ')),
    }));
    if (!nuevas.length) return;
    estado.catalogo = nuevas;
    indexarCatalogo();
  } catch (_) { /* si falla, se sigue con el que había */ }
}

// Lo que cambió en Shopify hace un rato, y nada más. Pedir el catálogo entero
// son 1600 variantes y 17 segundos del lado del servidor, así que solo podía
// rearmarse cada dos minutos: entre que Ailin subía una cantidad en Shopify y
// la caja la veía pasaban hasta cinco. Esto son 0,3 s, así que va cada minuto
// y cada vez que vuelve a la pestaña.
async function repasarNovedades() {
  if (estado.cargandoCatalogo || !estado.catalogo.length) return;
  let datos;
  try {
    datos = await api('/admin/caja/novedades');
  } catch (_) {
    return;   // si falla, se sigue con lo que había
  }
  const cambiadas = datos.variantes || [];
  const quitadas = new Set(datos.quitadas || []);
  if (!cambiadas.length && !quitadas.size) return;

  // Se funde sobre el mismo orden: rebarajar el catálogo haría saltar los
  // resultados que la cajera tiene en pantalla.
  const nuevas = new Map(cambiadas.map((v) => [v.variant_id, v]));
  const lista = [];
  for (const v of estado.catalogo) {
    if (quitadas.has(v.variant_id)) continue;
    const cambiada = nuevas.get(v.variant_id);
    if (cambiada) {
      nuevas.delete(v.variant_id);
      lista.push({ ...cambiada,
        busca: norm([cambiada.producto, cambiada.marca, cambiada.variante]
          .filter(Boolean).join(' ')) });
    } else {
      lista.push(v);
    }
  }
  for (const v of nuevas.values()) {
    lista.push({ ...v,
      busca: norm([v.producto, v.marca, v.variante].filter(Boolean).join(' ')) });
  }
  estado.catalogo = lista;
  indexarCatalogo();
  // NO se repinta la pantalla entera: eso destruye y recrea el campo donde la
  // cajera —o el lector— está escribiendo, y se pierden caracteres. Solo la
  // lista de resultados, que es la que enseña las existencias. Si lo que se
  // ve vino de una búsqueda en Shopify se deja quieto: esos resultados no
  // están en el catálogo y rehacerlos los borraría.
  const q = $('q');
  if (q && q.value.trim() && !estado.buscadoEnShopify && !camara) {
    estado.resultados = buscarProductos(q.value.trim());
    const cont = $('resultados');
    if (cont) cont.innerHTML = bloqueResultados();
  }
}

// Dos índices del catálogo: por código de barras (lo que lee el lector) y por
// variante (para saber, en cualquier momento, cuántas dice el sistema que hay).
function indexarCatalogo() {
  estado.porBarcode = new Map();
  estado.porVariante = new Map();
  for (const v of estado.catalogo) {
    if (v.barcode) estado.porBarcode.set(v.barcode.trim(), v);
    if (v.variant_id) estado.porVariante.set(v.variant_id, v);
  }
}

// Lo que el sistema dice que hay de esa variante. Se mira en el catálogo y no en
// la línea de la venta: así es el número de ahora, no el de cuando se agregó.
function existenciaDe(variantId) {
  const v = variantId && estado.porVariante ? estado.porVariante.get(variantId) : null;
  return v && v.existencia != null ? v.existencia : null;
}

const TOPE_RESULTADOS = 60;

// Lo que la caja no encuentra, se lo pregunta a Shopify: su catálogo local
// guarda título, marca y variante, y hay palabras que viven en la descripción.
let buscaEnCurso = 0;

async function buscarEnShopify(texto) {
  const mia = ++buscaEnCurso;
  const cont = $('resultados');
  if (cont) {
    cont.innerHTML = '<div class="resultados"><div class="vacio">'
      + '<span class="puntos">Buscando en Shopify</span></div></div>';
  }
  let hallados = [];
  try {
    hallados = (await api('/admin/caja/buscar?q=' + encodeURIComponent(texto)
                          + '&borradores=1')).productos || [];
  } catch (_) { hallados = []; }
  // Mientras tanto siguió escribiendo: esta respuesta ya no vale.
  if (mia !== buscaEnCurso) return;
  const q = $('q');
  if (!q || q.value.trim() !== texto) return;

  // Se suman al catálogo para que la próxima búsqueda sea instantánea. Los
  // borradores no: ahí dentro se volverían indistinguibles de lo vendible, y
  // la gracia es justamente que se vean aparte hasta que se activen.
  for (const v of hallados) {
    if (v.borrador) continue;
    if (estado.catalogo.some((x) => x.variant_id === v.variant_id)) continue;
    estado.catalogo.push({
      ...v, busca: norm([v.producto, v.marca, v.variante].filter(Boolean).join(' ')),
    });
    if (v.barcode) estado.porBarcode.set(v.barcode.trim(), v);
    if (v.variant_id) estado.porVariante.set(v.variant_id, v);
  }
  estado.resultados = hallados.slice(0, TOPE_RESULTADOS);
  estado.resultadosTotal = hallados.length;
  estado.buscadoEnShopify = true;
  const caja = $('resultados');
  if (caja) caja.innerHTML = bloqueResultados();
}

function buscarProductos(texto) {
  const q = norm(texto).trim();
  if (!q) return [];
  const palabras = q.split(/\s+/).filter(Boolean);
  // Se juntan TODAS las coincidencias y despues se ordena. Antes se cortaba en
  // veinte ANTES de ordenar, y ahi se perdian productos: de los cuarenta y cinco
  // "Coconut" solo llegaban los veinte primeros del catalogo, que esta ordenado
  // por fecha de alta, asi que el que buscaba podia no salir nunca.
  const todas = estado.catalogo.filter((v) => palabras.every((p) => v.busca.includes(p)));
  todas.sort((a, b) => {
    // Los disponibles primero: lo normal es vender lo que hay.
    if (a.disponible !== b.disponible) return a.disponible ? -1 : 1;
    // Despues, los que EMPIEZAN por lo que escribio: es lo que suele buscar.
    const ea = a.busca.startsWith(q), eb = b.busca.startsWith(q);
    if (ea !== eb) return ea ? -1 : 1;
    return a.producto.localeCompare(b.producto, 'es');
  });
  estado.resultadosTotal = todas.length;
  estado.buscadoEnShopify = false;
  return todas.slice(0, TOPE_RESULTADOS);
}

// ── Venta ────────────────────────────────────────────────────────────────────
function hayMayoreo() {
  return estado.mayoreo || !!(estado.cliente && estado.cliente.mayoreo);
}

// En una venta de mayoreo, un producto SIN precio de mayoreo se cobra al precio
// de la tienda. Antes pasaba callado: "no hay manera de saber si algo se está
// yendo con precio de detalle". Se marca en la lista, en la búsqueda y arriba
// del botón de cobrar, para poder revisarlo o explicárselo a la clienta.
function sinPrecioMayoreo(l) {
  return hayMayoreo() && !l.manual && !l.especial
    && (l.precioMayoreo == null || l.precioMayoreo === '');
}

function cuantasSinMayoreo() {
  return estado.venta.filter(sinPrecioMayoreo).length;
}

function precioSegunModo(v) {
  if (hayMayoreo() && v.precio_mayoreo != null) return v.precio_mayoreo;
  return v.precio;
}

// `desdeLista` = lo tocó en los resultados de la búsqueda. En ese caso el aviso
// de "ese código no está en el catálogo" se queda donde está: si se quitara, la
// lista subiría una fila justo entre un toque y el siguiente, y el segundo toque
// caería en el producto de al lado. Con el lector sí se limpia, que es cuando el
// aviso ya no viene al caso.
function agregar(v, desdeLista = false) {
  if (!desdeLista) estado.codigoSinHallar = '';
  const existente = estado.venta.find((l) => l.variant_id === v.variant_id);
  if (existente) {
    existente.cantidad += 1;
  } else {
    estado.venta.push({
      variant_id: v.variant_id,
      nombre: v.producto,
      variante: v.variante,
      marca: v.marca,
      imagen: v.imagen,
      precioTienda: v.precio,
      precioMayoreo: v.precio_mayoreo,
      precio: precioSegunModo(v),
      cantidad: 1,
      especial: false,
      manual: false,
    });
  }
  estado.error = '';
  pintar();
  enfocarBuscador();
}

// Mientras Shopify contesta: el segundo toque no vuelve a activar lo mismo.
let activandose = false;

// Un producto que está en Shopify pero todavía en BORRADOR no se vende: la caja
// lo mostraba como "no está", y la cajera se iba a Shopify a publicarlo y volvía
// a esperar a que el catálogo lo viera. Acá se activa de un toque y sigue la
// venta. Es lo que pasaba el 20/10 con Into Orbit Crema Hidratante: nueve
// minutos de atraso por un producto que sí estaba cargado.
async function activarYAgregar(v) {
  if (activandose) return;
  activandose = true;
  pintar();
  try {
    const r = await api('/admin/caja/activar', {
      method: 'POST',
      body: JSON.stringify({ producto_id: v.producto_id, codigo: v.barcode || '' }),
    });
    // La fila que vuelve ya es la vendible (la releyó Shopify). Si no vino
    // —el producto no tenía código— sirve la que ya teníamos, sin la marca.
    const fila = r.fila || { ...v };
    delete fila.borrador;
    estado.catalogo.push({
      ...fila,
      busca: norm([fila.producto, fila.marca, fila.variante].filter(Boolean).join(' ')),
    });
    if (fila.barcode) estado.porBarcode.set(String(fila.barcode).trim(), fila);
    if (fila.variant_id) estado.porVariante.set(fila.variant_id, fila);
    // Deja de ser borrador en la lista que está en pantalla: si la cajera
    // vuelve a tocarlo, suma una unidad más en vez de activarlo otra vez.
    const i = estado.resultados.findIndex((x) => x.variant_id === v.variant_id);
    if (i !== -1) estado.resultados[i] = fila;
    agregar(fila, true);
    // Un borrador a medio armar puede no tener precio todavía. Se activa igual
    // —para eso se tocó— pero entra en cero, y cobrar en cero no avisa solo.
    if (!fila.precio) {
      flash(`${fila.producto} ya está a la venta, pero sin precio: póngaselo a mano`, 'mal');
    } else {
      flash(`${fila.producto} ya está a la venta`, 'ok');
    }
  } catch (err) {
    estado.error = err.message === 'Failed to fetch'
      ? 'No se pudo conectar para activarlo. Revise la señal.'
      : (err.message || 'Shopify no dejó activarlo');
    pintar();
    flash(estado.error, 'mal');
  } finally {
    activandose = false;
    pintar();
  }
}

function quitar(i) { estado.venta.splice(i, 1); pintar(); enfocarBuscador(); }

function cambiarCantidad(i, delta) {
  const l = estado.venta[i];
  l.cantidad += delta;
  if (l.cantidad < 1) estado.venta.splice(i, 1);
  pintar();
  enfocarBuscador();
}

// Cuando cambia el modo mayoreo, se recalculan los precios que la cajera NO
// tocó a mano (los especiales se respetan: los escribió ella a propósito).
function recalcularPrecios() {
  const mayoreo = hayMayoreo();
  for (const l of estado.venta) {
    if (l.especial || l.manual) continue;
    l.precio = (mayoreo && l.precioMayoreo != null) ? l.precioMayoreo : l.precioTienda;
  }
}

// "8 productos · 9 unidades": la cajera cuenta las piezas al empacar, y con
// dos de un mismo producto el numero de productos no le cuadra.
function cuentaDeArticulos(lineas) {
  const n = (lineas || []).length;
  const u = (lineas || []).reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
  return `${n} producto${n !== 1 ? 's' : ''} · ${u} unidad${u !== 1 ? 'es' : ''}`;
}

function subtotal() {
  return estado.venta.reduce((s, l) => s + (Number(l.precio) || 0) * l.cantidad, 0);
}

function montoDescuento() {
  const { tipo, valor } = estado.descuento;
  const v = num(valor);
  if (!tipo || v <= 0) return 0;
  if (tipo === 'porcentaje') return Math.min(subtotal(), subtotal() * Math.min(v, 100) / 100);
  return Math.min(subtotal(), v);
}

// El descuento se aplica sobre los productos; el flete se suma despues, que es
// como lo cobra ella: no se descuenta el envio.
function baseDeCobro() {
  return Math.max(0, subtotal() - montoDescuento()) + elFlete().monto;
}

// Cobrando contraentrega con flete nacional, el servicio de entrega se queda con
// un 5% de TODO lo que cobra. Por eso no se le suma un 5%: se divide entre 0,95,
// que es lo que deja que a la tienda le entre justo lo suyo. Es la misma cuenta
// que ya hace la pagina.
function comision() {
  if (estado.pago !== 'contraentrega' || estado.flete !== 'nacional') return 0;
  const base = baseDeCobro();
  if (base <= 0) return 0;
  return Math.ceil(base / 0.95) - base;
}

function total() {
  return baseDeCobro() + comision();
}

// ── Gift cards (23/12) ──
// Lo que paga cada gift card, sin pasarse del total: si la venta baja (quitó
// un producto), la última tarjeta paga menos.
function pagosGift() {
  let queda = total();
  return estado.gift.map((g) => {
    const m = Math.round(Math.min(g.monto, Math.max(0, queda)) * 100) / 100;
    queda -= m;
    return { ...g, monto: m };
  }).filter((g) => g.monto > 0);
}
function giftAplicado() { return pagosGift().reduce((s, g) => s + g.monto, 0); }
// Lo que falta pagar con efectivo, tarjeta o transferencia.
function porCobrar() { return Math.max(0, Math.round((total() - giftAplicado()) * 100) / 100); }
const soloGift = () => estado.gift.length > 0 && porCobrar() <= 0.009;
const vendeGift = () => estado.venta.some((l) => l.giftcard);
// Lo que el servidor rechaza al vender una gift card, dicho antes de cobrar.
function problemaGift() {
  if (!vendeGift()) return '';
  if (hayMayoreo()) return 'Las gift cards no se venden en mayoreo';
  if (montoDescuento() > 0) return 'Con gift card en la venta no se puede poner descuento';
  if (!estado.varios && ['credito', 'contraentrega'].includes(estado.pago)) {
    return 'La gift card se paga completa: elija efectivo, tarjeta o transferencia';
  }
  if (estado.varios && sumaPagos() > 0 && sumaPagos() < porCobrar() - 0.009) {
    return 'La gift card se paga completa: no puede quedar debiendo';
  }
  return '';
}

function actualizarTotales() {
  const fijar = (sel, valor) => { const el = document.querySelector(sel); if (el) el.textContent = valor; };
  fijar('.total-grande b', L(total()));
  fijar('.barra__tot b', L(total()));
  const filas = document.querySelectorAll('.total-fila span:last-child');
  if (filas[0]) filas[0].textContent = L(subtotal());

  // La línea del descuento hay que crearla o quitarla acá: mientras la cajera
  // escribe el porcentaje no se repinta la pantalla (perdería el foco del
  // campo), así que antes el descuento se aplicaba pero no se mostraba.
  const monto = montoDescuento();
  let linea = document.querySelector('.total-fila--desc');
  if (monto > 0) {
    if (!linea) {
      const primera = document.querySelector('.total-fila');
      if (primera) {
        linea = document.createElement('div');
        linea.className = 'total-fila total-fila--desc';
        linea.innerHTML = '<span>Descuento</span><span></span>';
        primera.insertAdjacentElement('afterend', linea);
      }
    }
    if (linea) linea.querySelector('span:last-child').textContent = '− ' + L(monto);
  } else if (linea) {
    linea.remove();
  }
  // Los dos: el de la ventana de cobro y el de la barra del teléfono. Por
  // acción y no por clase: el botón de entrar y el de "otra venta" llevan la
  // misma clase solo para verse igual, y se les borraba su propio texto.
  document.querySelectorAll('.btn--cobrar[data-accion="cobrar"]').forEach((btn) => {
    if (estado.cobrando) return;
    btn.textContent = textoDeCobrar(btn.classList.contains('solo-escritorio') || estado.varios);
    // Lo anotado puede pasarse del total mientras escribe: el botón se apaga en
    // el momento, sin esperar un repintado.
    btn.disabled = !sePuedeCobrar();
  });
  // Y el aviso de lo que falta dice por qué se apagó.
  const falta = faltaParaCobrar();
  document.querySelectorAll('.barra__falta').forEach((el) => {
    el.textContent = falta;
    el.hidden = !falta;
  });
}

// Mientras la cajera escribe en los campos de pago no se repinta (se le iría el
// foco), así que los dos números que cambian se actualizan a mano.
function pintarResumenPagos() {
  const caja = document.querySelector('.cambio--debe, .cambio--resumen');
  if (caja) {
    const r = resumenDePagos();
    caja.classList.toggle('cambio--debe', r.debe);
    caja.classList.toggle('cambio--resumen', !r.debe);
    caja.querySelector('span').textContent = r.etiqueta;
    caja.querySelector('b').textContent = L(r.monto);
  }
  const vuelto = document.querySelector('.cambio--vuelto b');
  if (vuelto) vuelto.textContent = L(cambio());
}

// Lo que la clienta entrega ahora, por método: solo las formas que llevan monto.
// Con una sola forma que paga todo no hay detalle que anotar.
function pagosDeLaVenta() {
  if (!estado.varios || soloGift()) return [];
  return PAGOS_VARIOS
    .map(([v]) => ({ forma: v, monto: num(estado.montos[v]),
                     banco: v === 'transferencia' ? estado.banco : '' }))
    .filter((x) => x.monto > 0);
}

// Lo anotado tal cual, sin recortar: sirve para avisar cuando pasa del total.
function sumaPagos() {
  return pagosDeLaVenta().reduce((s, x) => s + x.monto, 0);
}

function montoAbono() {
  if (!estado.varios) return porCobrar();
  return Math.min(porCobrar(), sumaPagos());
}

function loQueQueda() {
  return Math.max(0, porCobrar() - montoAbono());
}

// Cuánto de la venta entra en efectivo: es contra eso que se calcula el vuelto.
function efectivoAhora() {
  if (estado.varios) return num(estado.montos.efectivo);
  return estado.pago === 'efectivo' ? porCobrar() : 0;
}

function cambio() {
  // El vuelto se calcula contra lo que se paga en efectivo, no contra el total:
  // si lo que entra en efectivo son 1.570 y entrega 1.600, el cambio es 30.
  return Math.max(0, num(estado.recibido) - efectivoAhora());
}

const PAGOS_TEXTO_CORTO = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia',
  credito: 'Crédito', contraentrega: 'Contraentrega',
};

// Lo elegido, en pocas palabras: es lo único que se ve de la configuración
// mientras la ventana está cerrada, así que tiene que decir lo que importa.
function resumenDelCobro() {
  const chips = [];
  if (estado.varios) {
    const formas = pagosDeLaVenta().map((x) => PAGOS_TEXTO_CORTO[x.forma] || x.forma);
    chips.push(formas.length ? formas.join(' + ') : { falta: 'Falta anotar el pago' });
    if (loQueQueda() > 0 && formas.length) chips.push('Debe ' + L(loQueQueda()));
  } else if (estado.pago) {
    chips.push(PAGOS_TEXTO_CORTO[estado.pago] || estado.pago);
  } else {
    chips.push({ falta: 'Falta la forma de pago' });
  }
  if (estado.pago === 'transferencia' || (estado.varios && num(estado.montos.transferencia) > 0)) {
    chips.push(estado.banco || { falta: 'Falta el banco' });
  }
  if (estado.gift.length) chips.push('Gift card ' + L(giftAplicado()));
  if (montoDescuento() > 0) chips.push('Desc. ' + L(montoDescuento()));
  if (elFlete().v) chips.push(elFlete().titulo);
  if (faltaDireccion()) chips.push({ falta: 'Falta la dirección' });
  chips.push(estado.preparado ? 'Se lo lleva' : 'Para entregar');
  chips.push(estado.canal === 'redes' ? 'Redes' : 'Tienda');
  return chips;
}

// Las tres caras del resumen del pago: falta plata, cuadra justo, o se anotó
// más de lo que vale la venta (que casi siempre es un cero de más).
function resumenDePagos() {
  const sobra = sumaPagos() - porCobrar();
  if (sobra > 0.009) return { debe: true, etiqueta: 'Se pasó del total por', monto: sobra };
  if (loQueQueda() > 0) return { debe: true, etiqueta: 'Queda debiendo', monto: loQueQueda() };
  return { debe: false, etiqueta: 'Pagado completo', monto: montoAbono() };
}

// Con varios métodos el pedido se marca con el que trajo más plata: es el que
// Shopify muestra en la ficha, y la nota lista igual todos los pagos.
function formaPrincipal() {
  // Todo con gift card, o la gift card paga más que lo demás.
  if (soloGift()) return 'gift card';
  if (!estado.varios) return estado.pago;
  const ps = pagosDeLaVenta();
  if (!ps.length) return '';
  return ps.reduce((a, b) => (b.monto > a.monto ? b : a)).forma;
}

// Al crédito y contraentrega no entra plata ahora: el pedido queda pendiente.
// Decir "Cobrar" hacía creer que quedaba pagado.
function quedaPendiente() {
  return estado.pago === 'credito' || estado.pago === 'contraentrega';
}

// Lo que falta para poder cobrar. Antes esto se escribia DENTRO del boton
// ("Elegi el banco") y la mama de la duena creia que ese era el boton para
// elegir el banco: ahora el boton siempre dice lo que hace y el faltante va
// como un aviso aparte, encima.
function faltaParaCobrar() {
  if (!estado.venta.length) return '';
  if (problemaGift()) return problemaGift();
  if (soloGift()) return faltaDireccion() ? 'Falta la dirección de entrega' : '';
  if (estado.varios) {
    if (sumaPagos() <= 0) return 'Falta anotar cuánto entrega';
    if (sumaPagos() > porCobrar() + 0.009) return 'Lo anotado pasa del total de la venta';
    if (num(estado.montos.transferencia) > 0 && !estado.banco) return 'Falta elegir el banco';
  } else {
    if (!estado.pago) return 'Falta elegir la forma de pago';
    if (estado.pago === 'transferencia' && !estado.banco) return 'Falta elegir el banco';
  }
  if (faltaDireccion()) return 'Falta la dirección de entrega';
  return '';
}

// Con flete la dirección es obligatoria, como en la web (Ailin, 29/10): el
// #1681 salió con envío nacional y sin dirección, y en Shopify no había a
// dónde mandarlo.
function faltaDireccion() {
  return !!elFlete().v && !estado.direccion.trim();
}

function verboDeCobro() {
  if (soloGift()) return 'Cobrar con gift card';
  if (estado.varios) return loQueQueda() > 0 ? 'Registrar abono de' : 'Cobrar';
  if (estado.pago === 'credito') return 'Registrar al crédito';
  if (estado.pago === 'contraentrega') return 'Registrar contraentrega';
  return 'Cobrar';
}

// Con pago parcial, el botón muestra lo que entra ahora, no el total: es lo que
// la cajera tiene que recibir en la mano.
function montoDelBoton() {
  if (soloGift()) return giftAplicado();   // "Cobrar con gift card L. 0.00" confundía
  return estado.varios ? montoAbono() : porCobrar();
}

// Lo que dice el botón de cobrar. Lo arman la plantilla y el refresco a mano de
// cada tecla, así que vive en una sola función: separados, el del teléfono se
// quedaba con el monto de la primera tecla ("abono de L. 5.00" con 500 puestos).
// En la barra del teléfono el monto solo se pone con pago parcial, porque ahí
// arriba ya está el total de la venta.
function textoDeCobrar(conMonto) {
  if (estado.cobrando) return quedaPendiente() || estado.varios ? 'Registrando…' : 'Cobrando…';
  return verboDeCobro() + (conMonto ? ' ' + L(montoDelBoton()) : '');
}

// Todo lo que se arma para una venta. Se vacía apenas el pedido queda creado:
// si no, la venta cobrada seguía en pantalla (y se volvía a guardar sola), y al
// volver a la caja la cajera veía los productos ahí, como si no se hubiera
// creado nada.
function limpiarArmado() {
  intentoActual = '';
  try { localStorage.removeItem(GUARDADO); } catch (_) {}
  estado.codigoSinHallar = '';
  estado.venta = [];
  estado.cliente = null;
  estado.mayoreo = false;
  estado.descuento = { tipo: '', valor: 0 };
  estado.descAbierto = false;
  estado.pago = '';
  estado.banco = '';
  estado.bancoAbierto = false;
  estado.flete = '';
  estado.fleteMonto = '';
  estado.direccion = '';
  estado.regalo = false;
  estado.canal = 'tienda';
  estado.canalTocado = false;
  estado.cobroAbierto = false;
  estado.preparado = true;
  estado.entregaTocada = false;
  estado.recibido = '';
  estado.varios = false;
  estado.montos = { efectivo: '', tarjeta: '', transferencia: '' };
  estado.gift = [];
  estado.nota = '';
  estado.error = '';
  estado.resultados = [];
  estado.resClientes = null;
}

function nuevaVenta() {
  ventaEnMano = null;
  limpiarArmado();
  estado.resultado = null;
  pintar();
  enfocarBuscador();
}

// ── Cobro ────────────────────────────────────────────────────────────────────
// Una transferencia sin banco no sirve: es justo el dato que hace falta para
// cuadrar despues con el estado de cuenta.
function sePuedeCobrar() {
  if (!estado.venta.length || estado.cobrando) return false;
  if (problemaGift()) return false;
  if (soloGift()) return !faltaDireccion();
  if (estado.varios) {
    // Algo tiene que entrar, y no puede entrar más que el total de la venta.
    if (sumaPagos() <= 0 || sumaPagos() > porCobrar() + 0.009) return false;
    if (num(estado.montos.transferencia) > 0 && !estado.banco) return false;
    return !faltaDireccion();
  }
  if (!estado.pago) return false;
  if (estado.pago === 'transferencia' && !estado.banco) return false;
  return !faltaDireccion();
}

// El número vive mientras dure el intento de cobro: se borra al terminar bien y
// al empezar una venta nueva, y se conserva si hubo error, que es justo cuando
// la cajera vuelve a darle a Cobrar.
let intentoActual = '';

function numeroDeIntento() {
  if (!intentoActual) {
    intentoActual = (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  }
  return intentoActual;
}

// El prerecibo: el mismo recibo, pero sin venta. No crea pedido ni toca el
// inventario, asi que la cajera puede pasarle un presupuesto a una clienta y
// cobrarle despues (o no) sin gastar un numero de pedido.
async function cotizar() {
  if (estado.cotizando || !estado.venta.length) return;
  estado.cotizando = true;
  estado.error = '';
  pintar();
  const cuerpo = {
    items: estado.venta.filter((l) => !l.manual).map((l) => ({
      variant_id: l.variant_id, cantidad: l.cantidad, precio: l.precio,
      // La talla va aparte: el recibo la muestra debajo del nombre.
      nombre: l.nombre, variante: l.variante || '', imagen: l.imagen || '',
    })),
    personalizados: estado.venta.filter((l) => l.manual).map((l) => ({
      titulo: l.nombre, precio: l.precio, cantidad: l.cantidad,
      ...(l.giftcard ? { giftcard: l.giftcard } : {}),
      ...(l.egift ? { para: l.egift.para, de: l.egift.de, mensaje: l.egift.mensaje } : {}),
    })),
    cliente_nombre: estado.cliente ? estado.cliente.nombre : '',
    cliente_telefono: estado.cliente ? (estado.cliente.telefono || '') : '',
    mayoreo: hayMayoreo(),
    // Con flete elegido va aunque sea L. 0: varios pedidos en un solo viaje,
    // el flete se cobra en uno y los otros van como envío local en 0 (Ailin,
    // 15/12). Siguen siendo envío: llevan dirección y así salen en reportes.
    flete: elFlete().v
      ? { titulo: elFlete().titulo, monto: elFlete().monto } : null,
    comision: comision() > 0 ? { monto: comision() } : null,
    // Empaque y a dónde va, igual que en la venta (Ailin, 7/12).
    regalo: !!estado.regalo,
    direccion: elFlete().v ? estado.direccion.trim() : '',
    total: total(),
    ensayo: MODO_PRUEBA,
    // Con qué se armó, para poder retomarla tal cual desde la lista de
    // cotizaciones. El recibo solo no alcanza: no lleva el variant_id, sin el
    // cual el pedido no descontaría inventario.
    armado: loArmado(),
  };
  if (estado.descuento.tipo && num(estado.descuento.valor) > 0) {
    cuerpo.descuento = { tipo: estado.descuento.tipo, valor: num(estado.descuento.valor) };
  }
  try {
    const r = await api('/admin/caja/cotizacion',
                        { method: 'POST', body: JSON.stringify(cuerpo) });
    // La venta NO se borra: la cotización es un paso previo, y lo más probable
    // es que después le cobre lo mismo.
    ventaEnMano = { recibo: r.recibo, total: r.total, name: r.name,
                    telefono: estado.cliente ? (estado.cliente.telefono || '') : '',
                    nombreCliente: estado.cliente ? estado.cliente.nombre : '',
                    ensayo: MODO_PRUEBA, cotizacion: true };
    accionesDeRecibo({ numero: r.name, cliente: cuerpo.cliente_nombre,
                       total: r.total, telefono: ventaEnMano.telefono });
  } catch (err) {
    estado.error = err.message || 'No se pudo armar la cotización';
  } finally {
    estado.cotizando = false;
    pintar();
  }
}

async function cobrar() {
  if (!sePuedeCobrar()) return;
  estado.cobrando = true;
  estado.error = '';
  pintar();
  const vuelto = efectivoAhora() > 0 ? cambio() : 0;
  const cuerpo = {
    // El nombre viaja solo para el recibo: el backend arma el pedido con el id.
    items: estado.venta.filter((l) => !l.manual).map((l) => ({
      variant_id: l.variant_id, cantidad: l.cantidad, precio: l.precio,
      // La talla va aparte: el recibo la muestra debajo del nombre.
      nombre: l.nombre, variante: l.variante || '', imagen: l.imagen || '',
    })),
    personalizados: estado.venta.filter((l) => l.manual).map((l) => ({
      titulo: l.nombre, precio: l.precio, cantidad: l.cantidad,
      ...(l.giftcard ? { giftcard: l.giftcard } : {}),
      ...(l.egift ? { para: l.egift.para, de: l.egift.de, mensaje: l.egift.mensaje } : {}),
    })),
    cliente_id: estado.cliente ? estado.cliente.id : '',
    cliente_nombre: estado.cliente ? estado.cliente.nombre : '',
    cliente_telefono: estado.cliente ? (estado.cliente.telefono || '') : '',
    mayoreo: hayMayoreo(),
    // Con varios métodos, el pedido se marca con el que trajo más plata; el
    // detalle completo viaja en `pagos`.
    pago: formaPrincipal(),
    banco: formaPrincipal() === 'transferencia' ? estado.banco : '',
    // Con flete elegido va aunque sea L. 0: varios pedidos en un solo viaje,
    // el flete se cobra en uno y los otros van como envío local en 0 (Ailin,
    // 15/12). Siguen siendo envío: llevan dirección y así salen en reportes.
    flete: elFlete().v
      ? { titulo: elFlete().titulo, monto: elFlete().monto } : null,
    // Va como dirección de envío del pedido, que en Shopify se puede corregir.
    direccion: elFlete().v ? estado.direccion.trim() : '',
    // Tienda o redes: las dos entran por la caja, pero ella necesita saber
    // cuánto genera el mostrador de verdad.
    canal: estado.canal === 'redes' ? 'redes' : 'tienda',
    regalo: !!estado.regalo,
    comision: comision() > 0 ? { monto: comision() } : null,
    recibido: efectivoAhora() > 0 ? num(estado.recibido) : 0,
    cambio: vuelto,
    // Cómo paga: cuando lleva varias formas (o entrega menos que el total), el
    // backend anota una transacción por cada una.
    abono: estado.varios ? montoAbono() : 0,
    pagos: pagosDeLaVenta(),
    // Lo que paga cada gift card (23/12): el servidor aparta el saldo antes de
    // crear el pedido y lo devuelve si el pedido no se crea.
    giftcard_pagos: pagosGift().map((g) => ({ codigo: g.codigo, monto: g.monto })),
    // Si la clienta ya se lo lleva, el pedido sale preparado; un encargo queda
    // pendiente para que lo arme después quien lo prepara.
    preparar: !!estado.preparado,
    nota: estado.nota || '',
    ensayo: MODO_PRUEBA,
    // Número de este cobro. Se conserva mientras la venta no se cobre, así que
    // un reintento tras un corte de red llega con el MISMO número y el servidor
    // devuelve el pedido que ya creó en vez de crear otro: sin esto, un pedido
    // que se creó pero cuya respuesta no llegó se cobraba dos veces.
    intento: numeroDeIntento(),
  };
  if (estado.descuento.tipo && num(estado.descuento.valor) > 0) {
    cuerpo.descuento = { tipo: estado.descuento.tipo, valor: num(estado.descuento.valor) };
  }
  try {
    const r = await api('/admin/caja/venta', { method: 'POST', body: JSON.stringify(cuerpo) });
    estado.resultado = { ...r, cambio: vuelto, pago: estado.pago,
                        telefono: estado.cliente ? (estado.cliente.telefono || '') : '',
                        nombreCliente: estado.cliente ? estado.cliente.nombre : '' };
    // El pedido ya existe en Shopify: la caja queda en blanco de una vez, con
    // la pantalla de la venta cobrada encima (recibo, cambio, contacto). Así,
    // pase lo que pase después —mandar el recibo, cerrar, recargar— nunca
    // reaparece la venta vieja armada.
    limpiarArmado();
    // Se dibuja YA, sin esperar a que toque el botón: el navegador solo deja
    // abrir el menú de compartir mientras dura el gesto de quien lo toca, y
    // armar la imagen (con las fotos) tarda más que eso.
    setTimeout(previsualizarRecibo, 0);
  } catch (err) {
    if (err.status === 409 && err.detalle && err.detalle.agotados) {
      const lista = err.detalle.agotados
        .map((a) => `${a.title} (quedan ${a.disponible})`).join(', ');
      estado.error = 'Se agotaron: ' + lista + '. Corrija la venta e intente de nuevo.';
    } else if (err.status === 409 && !(err.detalle && err.detalle.agotados)) {
      estado.error = 'Ese cobro ya se está procesando. Espere unos segundos y '
        + 'revise en Shopify antes de volver a intentar.';
    } else if (err.message === 'Failed to fetch') {
      estado.error = 'Sin conexión: no se pudo cobrar. La venta sigue armada, intente de nuevo.';
    } else if (err.message !== 'Sesión expirada') {
      estado.error = err.message || 'No se pudo cobrar';
    }
  } finally {
    estado.cobrando = false;
    pintar();
  }
}

// ── Clientas ─────────────────────────────────────────────────────────────────
let temporizadorCliente = null;
function buscarClientas(texto) {
  clearTimeout(temporizadorCliente);
  const q = (texto || '').trim();
  if (q.length < 2) { estado.resClientes = null; pintarListaClientas(); return; }
  estado.buscandoCliente = true;
  pintarListaClientas();
  temporizadorCliente = setTimeout(async () => {
    try {
      const r = await api('/admin/caja/clientes?q=' + encodeURIComponent(q));
      estado.resClientes = r.clientes || [];
    } catch (_) {
      estado.resClientes = [];
    } finally {
      estado.buscandoCliente = false;
      pintarListaClientas();
    }
  }, 300);
}

// La última dirección de la clienta, como sugerencia (Ailin, 13/11): no se
// escribe sola en el campo, la cajera la toca si sirve y la corrige si hace falta.
let dirSugerida = { id: '', texto: '' };

function sugerenciaDeDireccion() {
  const c = estado.cliente;
  if (!c || !c.id) return '';
  if (dirSugerida.id !== c.id) {
    dirSugerida = { id: c.id, texto: '' };
    api(`/admin/caja/clientes/${encodeURIComponent(c.id)}/direccion`)
      .then((r) => {
        if (dirSugerida.id !== c.id || !r.direccion) return;
        dirSugerida.texto = r.direccion;
        pintar();
      })
      .catch(() => {});
    return '';
  }
  const t = dirSugerida.texto;
  if (!t || t === estado.direccion.trim()) return '';
  return `<button class="dir-sug" type="button" data-usardir>
    <span>Dirección guardada · toque para usarla</span>${esc(t)}</button>`;
}

function elegirCliente(c) {
  estado.cliente = c;
  estado.resClientes = null;
  estado.verRecientes = false;
  recalcularPrecios();
  pintar();
  enfocarBuscador();
}

async function crearClienta(datos, boton, avisar) {
  // `avisar` pinta el problema DENTRO del modal; sin él, en la pantalla de atrás.
  const problema = (texto) => {
    if (avisar) { avisar(texto); } else { estado.error = texto; pintar(); }
    return false;
  };
  // La cuenta de acceso es aparte de la ficha: se revisa ANTES de crear nada, así
  // no queda la clienta creada y el acceso a medias. Se revisa también en modo
  // prueba: es donde la dueña va a aprender a usarlo.
  const quiereAcceso = !!(datos.usuario || datos.password);
  if (quiereAcceso) {
    if (datos.usuario.length < 3) return problema('El usuario necesita al menos 3 letras');
    if ((datos.password || '').length < 4) return problema('La contraseña necesita al menos 4 letras');
    if (datos.telefono.replace(/\D/g, '').length < 8) {
      return problema('Para darle acceso hace falta su teléfono');
    }
  }

  // En modo prueba la clienta NO se crea de verdad: si no, cada prueba dejaría
  // una ficha suelta en Shopify. Se arma una de mentira, solo para esta pantalla.
  if (MODO_PRUEBA) {
    const falsa = {
      id: '', nombre: [datos.nombre, datos.apellido].filter(Boolean).join(' '),
      telefono: datos.telefono || '', mayoreo: !!datos.mayoreo,
    };
    estado.recientes = [falsa, ...estado.recientes];
    elegirCliente(falsa);
    flash(quiereAcceso ? 'Prueba: ni la clienta ni su acceso se guardaron'
                       : 'Prueba: la clienta no se guardó', 'ok');
    return true;
  }

  boton.disabled = true; boton.textContent = 'Creando…';
  try {
    const c = await api('/admin/caja/clientes', { method: 'POST', body: JSON.stringify(datos) });
    // Queda puesta en la venta de una vez: si la está creando en medio de un
    // cobro es porque es la clienta de ESTA venta, y tener que buscarla de nuevo
    // era un paso de más. También queda primera en las recientes.
    estado.recientes = [c, ...estado.recientes.filter((x) => x.id !== c.id)];
    elegirCliente(c);
    // Ese teléfono ya tenía ficha: queda puesta ESA, y se dice de quién es.
    if (c.existia && norm(c.nombre) !== norm([datos.nombre, datos.apellido].filter(Boolean).join(' '))) {
      flash(`Ese teléfono ya era de ${c.nombre}: quedó puesta su ficha. Si es otra persona, cámbiela y use su propio teléfono.`, 'mal');
    }

    if (quiereAcceso) {
      try {
        await api('/admin/cuentas', { method: 'POST', body: JSON.stringify({
          usuario: datos.usuario, password: datos.password,
          nombre: c.nombre, telefono: datos.telefono,
        }) });
        flash(`${c.nombre} quedó registrada y ya puede entrar como ${datos.usuario}`, 'ok');
      } catch (err) {
        // La ficha YA quedó bien: solo falló el acceso, y eso se arregla desde
        // el panel sin perder nada.
        problema(`La clienta quedó registrada, pero el acceso no: ${
          err.message || 'no se pudo crear'}. Se puede crear desde el panel.`);
        return false;    // el modal se queda abierto: puede probar otro usuario
      }
      return true;
    }

    flash(`${c.nombre} quedó registrada`, 'ok');
    return true;
  } catch (err) {
    return problema(err.message || 'No se pudo crear la clienta');
  } finally {
    boton.disabled = false; boton.textContent = 'Crear';
  }
}

// ── Pintado ──────────────────────────────────────────────────────────────────
// En computadora el foco vuelve solo al buscador después de cada acción, para que
// el lector nunca quede "desconectado". En el teléfono NO: ahí cada acción abría
// el teclado y había que cerrarlo a mano, que fue justo lo que molestó en el
// mostrador. El escaneo no lo necesita: el detector escucha el teclado igual.
const esTactil = window.matchMedia('(hover: none)').matches;

function enfocarBuscador() {
  if (camara || esTactil || estado.cobroAbierto || hayModalAbierto()) return;
  const i = $('q');
  if (i && !estado.resultado) setTimeout(() => i.focus({ preventScroll: true }), 30);
}

// Cada zona con scroll vuelve al principio cuando pintar() rehace el DOM: con
// quince productos en la venta, cambiar una cantidad te dejaba mirando la primera
// línea en vez de la que estabas tocando. Se guarda la posición y se devuelve.
const ZONA_VENTA = '.col-izq > .tarjeta.scroll-lindo';
const ZONAS_SCROLL = ['#resultados', ZONA_VENTA];
let lineasPintadas = 0;

function leerScroll(main) {
  return ZONAS_SCROLL.map((sel) => {
    const el = main.querySelector(sel);
    return el ? el.scrollTop : 0;
  });
}

function devolverScroll(main, tops) {
  // Si la venta creció, la línea nueva quedó al final: ahí tiene que mirar la
  // cajera para confirmar que entró lo que escaneó.
  const crecio = estado.venta.length > lineasPintadas;
  lineasPintadas = estado.venta.length;
  ZONAS_SCROLL.forEach((sel, i) => {
    const alFinal = crecio && sel === ZONA_VENTA;
    if (!tops[i] && !alFinal) return;
    const el = main.querySelector(sel);
    if (el) el.scrollTop = alFinal ? el.scrollHeight : tops[i];
  });
}

// "Nueva venta" solo se puede tocar cuando hay algo que borrar (David, 30/11):
// con la caja vacía tocarlo no hacía nada y parecía roto. Queda en gris y
// apagado; esconderlo del todo dejaba el header cojo.
function botonNuevaVenta() {
  const b = document.getElementById('btn-nueva');
  if (!b) return;
  const hay = estado.venta.length > 0 || !!estado.resultado;
  b.classList.toggle('top__nueva--apagada', !hay);
  b.disabled = !hay;
}

function pintar() {
  const main = $('caja-main');
  if (!main) return;
  guardarVenta();
  botonNuevaVenta();

  if (estado.resultado) { main.innerHTML = vistaExito(); main.classList.add('caja--exito'); return; }
  main.classList.remove('caja--exito');

  // Mientras llega el catálogo, la pantalla entera es esqueleto: mostrar la
  // mitad derecha ya armada (con totales en cero) hacía ver la caja a medio
  // hacer, como si algo hubiera fallado.
  if (estado.cargandoCatalogo && !estado.errorCatalogo) {
    main.innerHTML = esqueletoPantalla();
    return;
  }

  const valorQ = $('q') ? $('q').value : '';
  const valorCli = $('q-cliente') ? $('q-cliente').value : '';
  const activo = document.activeElement ? document.activeElement.id : '';
  const tops = leerScroll(main);

  main.innerHTML = `
    <section class="col-izq">
      <div class="buscador-zona">
        ${bloqueBuscador(valorQ)}
        <div id="resultados">${bloqueResultados()}</div>
      ${estado.codigoSinHallar && !camara ? `<div class="sin-hallar">
        <span>El código <b>${esc(estado.codigoSinHallar)}</b> no está en el catálogo.</span>
        <button class="btn btn--sm" data-accion="rebuscar" type="button">Buscar de nuevo en Shopify</button>
      </div>` : ''}
      </div>
      ${bloqueLineas()}
    </section>
    <aside class="col-der">
      ${bloqueCliente(valorCli)}
      ${bloqueResumen()}
    </aside>
    ${barraMovil()}
  `;

  // El foco se devuelve donde estaba: repintar no puede sacar a la cajera del
  // campo en el que estaba escribiendo. Con la ventana del cobro abierta, el
  // buscador queda detrás: devolverle el foco ahí movía la pantalla por debajo
  // cada vez que ella tocaba algo de la ventana.
  if (estado.cobroAbierto) { devolverScroll(main, tops); return; }
  if (activo === 'q-cliente' && $('q-cliente')) {
    const i = $('q-cliente');
    i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length);
  } else if (!camara && (activo === 'q' || (!esTactil && (!activo || activo === 'body')))) {
    // Con la cámara abierta no se devuelve el foco (abriría el teclado encima), y
    // en el teléfono solo se devuelve si la cajera estaba escribiendo de verdad.
    const i = $('q');
    if (i && !estado.cargandoCatalogo) {
      i.focus({ preventScroll: true }); i.setSelectionRange(i.value.length, i.value.length);
    }
  }

  // Después de devolver el foco: enfocar un campo puede arrastrar su contenedor.
  devolverScroll(main, tops);
}

// Esqueleto de la pantalla completa: mismas cajas y mismas alturas que la caja
// ya cargada, para que al llegar los datos nada salte de lugar.
function esqueletoPantalla() {
  const filas = (n) => Array.from({ length: n }, () => `
    <div class="sk-fila">
      <div class="sk sk-img"></div>
      <div class="sk-txt"><div class="sk sk-l1"></div><div class="sk sk-l2"></div></div>
      <div class="sk sk-pre"></div>
    </div>`).join('');
  return `
    <section class="col-izq">
      <div class="buscador-zona">
        <div class="buscador">
          <div class="sk sk-buscador"></div>
          <div class="sk sk-boton"></div>
        </div>
      </div>
      <div class="tarjeta">${filas(6)}</div>
    </section>
    <aside class="col-der">
      <div class="tarjeta">
        <div class="tarjeta__cab"><div class="sk sk-cab"></div></div>
        <div class="tarjeta__cuerpo">
          <div class="sk sk-campo"></div>
          <div class="sk sk-l2" style="margin-top:0.9rem; height:22px; width:70%"></div>
        </div>
      </div>
      <div class="tarjeta">
        <div class="tarjeta__cab"><div class="sk sk-cab"></div></div>
        <div class="tarjeta__cuerpo">
          <div class="sk-linea"><div class="sk sk-l2" style="width:30%"></div>
                                <div class="sk sk-l2" style="width:22%"></div></div>
          <div class="sk-linea" style="margin-top:1rem">
            <div class="sk sk-l2" style="width:24%"></div>
            <div class="sk" style="height:30px; width:42%"></div>
          </div>
          <div class="sk-pagos">
            <div class="sk sk-pago"></div><div class="sk sk-pago"></div>
            <div class="sk sk-pago"></div><div class="sk sk-pago"></div>
          </div>
          <div class="sk sk-cobrar"></div>
        </div>
      </div>
    </aside>
    <div class="barra">
      <div class="barra__tot"><div class="sk sk-l2" style="width:60px"></div>
                              <div class="sk" style="height:26px; width:120px"></div></div>
      <div class="sk sk-cobrar" style="margin:0"></div>
    </div>`;
}

function bloqueBuscador(valor) {
  if (estado.errorCatalogo) {
    return `<div class="tarjeta"><div class="tarjeta__cuerpo">
      <div class="aviso-caja aviso-caja--roja">${esc(estado.errorCatalogo)}</div>
      <button class="btn btn--pink btn--ancho" data-accion="recargar" style="margin-top:0.8rem">
        Reintentar</button></div></div>`;
  }
  return `
    <div class="buscador">
      <div class="campo-ic">
        ${svg(IC.lupa, 1.9)}
        <input id="q" value="${esc(valor)}" placeholder="Escanee o busque el producto…"
               autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" />
        <!-- El punto verde avisa que el lector puede disparar acá. Comparte
             esquina con la X, en una fila, para que nunca se pisen. -->
        <span class="buscador__der">
          <span class="escaner-chip" title="Listo para escanear"><i></i></span>
          <button class="limpiar" data-accion="limpiar-q" type="button" aria-label="Limpiar"
                  ${valor ? '' : 'hidden'}>&times;</button>
        </span>
      </div>
      ${estado.hayCamara ? `<button class="btn" data-accion="camara" type="button"
              title="Escanear con la cámara" aria-label="Escanear con la cámara">
              ${svg(IC.codigo, 1.8)}</button>` : ''}
    </div>`;
}

function bloqueResultados() {
  if (!estado.resultados.length) return '';
  // Cuántos son, siempre: con treinta y ocho resultados el aroma que se busca
  // puede estar más abajo, y sin el número uno mira los primeros y se rinde.
  const total = estado.resultadosTotal || estado.resultados.length;
  const sobran = total - estado.resultados.length;
  const pie = `<div class="resultados__pie">${
    sobran > 0 ? `${total} productos · se ven los primeros ${estado.resultados.length}, `
                 + 'escriba un poco más para afinar'
    : estado.buscadoEnShopify ? `${total} en Shopify (no estaban en el catálogo de la caja)`
    : `${total} producto${total !== 1 ? 's' : ''}`}</div>`;
  // Lo que ya va en la venta, para que la lista pueda quedarse abierta sin que
  // la cajera pierda la cuenta de lo que lleva tocado.
  const llevado = new Map(estado.venta.map((l) => [l.variant_id, l.cantidad]));
  return `<div class="resultados scroll-lindo">${estado.resultados.map((v, i) => `
    <button class="res ${v.borrador ? 'res--borrador' : (v.disponible ? '' : 'res--agotado')}"
            data-res="${i}" type="button">
      ${v.imagen ? `<img src="${esc(v.imagen)}" alt="" loading="lazy" />` : '<img alt="" />'}
      <span class="res__txt">
        <span class="res__nom">${esc(v.producto)}${v.variante ? ' · ' + esc(v.variante) : ''}</span>
        <span class="res__meta">${
          // "Borrador" va PRIMERO y como texto, no como etiqueta: la meta se
          // corta por el final, y en 390 px una etiqueta ahí salía partida
          // ("BORRADO…"). Así lo que se pierde es la marca, no el aviso.
          v.borrador ? '<b class="res__meta--borrador">Borrador</b> · ' : ''
          }${esc(v.marca || 'Sin marca')}
          ${v.existencia != null ? ' · ' + v.existencia + ' en existencia' : ''}
          ${v.borrador ? ' · toque para activarlo'
                         + (v.precio ? '' : ' (no tiene precio todavía)') : ''}
          ${!v.borrador && !v.disponible ? '<span class="res__tag">agotado</span>' : ''}</span>
      </span>
      ${v.borrador ? ''
        // Sin etiqueta a la derecha: en 390 px le comía el ancho al nombre y
        // quedaba un "Good Girl…" que no distingue un producto de otro. Lo que
        // hay que hacer se dice abajo, con sitio para decirlo entero.
        : hayMayoreo() && v.precio_mayoreo == null
        ? '<span class="res__lleva res__lleva--ojo">sin precio de mayoreo</span>' : ''}
      ${!v.borrador && llevado.get(v.variant_id)
        ? `<span class="res__lleva">${llevado.get(v.variant_id)} en la venta</span>` : ''}
      <span class="res__pre">${L(precioSegunModo(v))}</span>
    </button>`).join('')}${pie}</div>`;
}

function bloqueLineas() {
  if (!estado.venta.length) {
    // El código de barras grande es el botón de escanear: es donde la cajera
    // toca por instinto, no en el icono chico del buscador.
    return `<div class="tarjeta vacio-caja">
      ${estado.hayCamara ? `
        <button class="vacio-caja__ic vacio-caja__ic--boton" data-accion="camara" type="button">
          ${svg(IC.codigo, 1.6)}</button>
        <h3>Escanee el primer producto</h3>
        <p>Toque el código de barras para abrir la cámara,<br />
           pase el lector, o escriba el nombre en el buscador.</p>
        <button class="btn btn--pink vacio-caja__accion" data-accion="camara"
          type="button">${svg(IC.codigo, 1.8)} Escanear con la cámara</button>
        <button class="li-manual vacio-caja__manual" data-accion="manual" type="button">
          ${svg(IC.mas, 2)} Agregar personalizado</button>
        <button class="li-manual vacio-caja__manual" data-accion="gift" type="button">
          🎁 Agregar gift card</button>
      ` : `
        <div class="vacio-caja__ic">${svg(IC.codigo, 1.6)}</div>
        <h3>Todavía no hay productos</h3>
        <p>Pase el lector por el código de barras<br />o escriba el nombre en el buscador.</p>
      `}
    </div>`;
  }
  return `<div class="tarjeta scroll-lindo">
    <div class="tarjeta__cab">
      <span>${cuentaDeArticulos(estado.venta)}</span>
      ${hayMayoreo() ? '<span class="chip chip--may">Precios de mayoreo</span>' : ''}
    </div>
    ${estado.venta.map((l, i) => `
      <!-- La foto ocupa el alto de las dos filas (nombre arriba, cantidad y
           precio abajo): así el renglón queda compacto y no sobra aire debajo
           de la imagen. -->
      <div class="li ${l.especial ? 'li--especial' : ''}${
        sinPrecioMayoreo(l) ? ' li--sinmayoreo' : ''}">
        ${l.imagen
          ? `<img class="li__img" src="${esc(l.imagen)}" alt="" loading="lazy" />`
          : `<div class="li__img li__img--vacia">${l.giftcard ? '🎁' : '✦'}</div>`}
        <div class="li__cont">
          <div class="li__top">
            <div class="li__nom">${esc(l.nombre)}${l.variante ? ` <span class="li__meta">· ${esc(l.variante)}</span>` : ''}
              ${(() => {
                const hay = existenciaDe(l.variant_id);
                if (hay == null) return '';
                const falta = l.cantidad > hay;
                return ` <span class="chip ${falta ? 'chip--ojo' : 'chip--inv'}">${
                  falta ? `lleva ${l.cantidad} y hay ${hay}` : `${hay} en existencia`}</span>`;
              })()}
              ${l.giftcard ? ' <span class="chip chip--inv">se activa al cobrar</span>'
                : l.manual ? ' <span class="chip">manual</span>' : ''}
              ${l.especial ? ' <span class="chip">precio especial</span>' : ''}
              ${sinPrecioMayoreo(l) ? ' <span class="chip chip--ojo">precio de detalle</span>' : ''}
            </div>
            <button class="li__x" data-quitar="${i}" type="button" aria-label="Quitar">&times;</button>
          </div>
          <div class="li__bot">
            ${l.giftcard ? '<div class="cant cant--fija"><span>1</span></div>' : `<div class="cant">
              <button data-menos="${i}" type="button" aria-label="Menos">−</button>
              <span>${l.cantidad}</span>
              <button data-mas="${i}" type="button" aria-label="Más">+</button>
            </div>`}
            <div class="li__precio">
              <!-- type="text": con type="number" el teléfono en español pinta el
                   separador decimal como coma (390,00). Acá el precio siempre se
                   escribe con punto. -->
              <input type="text" inputmode="decimal" data-precio="${i}"
                     value="${Number(l.precio).toFixed(2)}" aria-label="Precio unitario"${
                       l.giftcard ? ' readonly title="Para cambiar el monto, quítela y escanéela de nuevo"' : ''} />
            </div>
            <div class="li__sub">${L(l.precio * l.cantidad)}</div>
          </div>
        </div>
      </div>`).join('')}
    <div class="li-pie">
      <button class="li-manual" data-accion="buscar" type="button">
        ${svg(IC.lupa, 2)} Buscar en el catálogo
      </button>
      <button class="li-manual li-manual--sec" data-accion="manual" type="button">
        ${svg(IC.mas, 2)} Agregar personalizado
      </button>
      <button class="li-manual li-manual--sec" data-accion="gift" type="button">
        🎁 Agregar gift card
      </button>
    </div>
  </div>`;
}

// Solo la lista, sin tocar el resto: repintar la pantalla entera en cada tecla
// hacía temblar toda la caja mientras se escribía el nombre.
function pintarListaClientas() {
  const cont = document.getElementById('lista-clientas');
  if (!cont) { pintar(); return; }
  const f = (c, i, origen) => `
      <button class="res res--cli" data-cli="${i}" data-origen="${origen}" type="button">
        <span class="res__txt">
          <span class="res__nom">${esc(c.nombre)}</span>
          <span class="res__meta">${esc(c.telefono || 'sin teléfono')}</span>
        </span>
        ${c.mayoreo ? '<span class="chip chip--may">Mayorista</span>' : ''}
      </button>`;
  if (estado.buscandoCliente) {
    cont.innerHTML = '<div class="resultados resultados--cli"><div class="vacio"><span class="puntos">Buscando</span></div></div>';
  } else if (estado.resClientes && estado.resClientes.length) {
    cont.innerHTML = `<div class="resultados resultados--cli scroll-lindo">
      ${estado.resClientes.map((c, i) => f(c, i, 'busqueda')).join('')}</div>`;
  } else if (estado.resClientes) {
    cont.innerHTML = `<div class="resultados resultados--cli">
      <div class="vacio" style="padding:0.9rem">No encontramos esta clienta.</div>
      <button class="btn btn--ancho" data-accion="crear-cliente" type="button"
              style="margin:0 0.5rem 0.5rem; width:calc(100% - 1rem)">Crear clienta</button>
    </div>`;
  } else if (estado.verRecientes && estado.recientes.length) {
    cont.innerHTML = `<div class="resultados resultados--cli scroll-lindo">
      <div class="resultados__cab">Últimas clientas</div>
      ${estado.recientes.map((c, i) => f(c, i, 'recientes')).join('')}</div>`;
  } else {
    cont.innerHTML = '';
  }
}

function bloqueCliente(valorCli) {
  if (estado.cliente) {
    return `<div class="tarjeta">
      <div class="tarjeta__cab">Clienta</div>
      <div class="tarjeta__cuerpo">
        <div class="cliente-sel">
          <span class="cliente-sel__n">${esc(estado.cliente.nombre)}
            ${estado.cliente.mayoreo ? '<span class="chip chip--may">Mayorista</span>' : ''}</span>
          <button class="li__x" data-accion="quitar-cliente" type="button" aria-label="Quitar">&times;</button>
        </div>
        ${estado.cliente.telefono ? `<div class="res__meta">${esc(estado.cliente.telefono)}</div>` : ''}
        ${interruptorMayoreo()}
      </div>
    </div>`;
  }
  const fila = (c, i, origen) => `
      <button class="res res--cli" data-cli="${i}" data-origen="${origen}" type="button">
        <span class="res__txt">
          <span class="res__nom">${esc(c.nombre)}</span>
          <span class="res__meta">${esc(c.telefono || 'sin teléfono')}</span>
        </span>
        ${c.mayoreo ? '<span class="chip chip--may">Mayorista</span>' : ''}
      </button>`;

  // TODO lo que se despliega (buscando, resultados, "no encontramos") va dentro
  // del mismo contenedor flotante. Antes el aviso de "Buscando" no lo llevaba y
  // se metía en la fila del campo, que es horizontal: salía al lado del input.
  let lista = '';
  if (estado.buscandoCliente) {
    lista = '<div class="resultados resultados--cli"><div class="vacio"><span class="puntos">Buscando</span></div></div>';
  } else if (estado.resClientes && estado.resClientes.length) {
    lista = `<div class="resultados resultados--cli scroll-lindo">
      ${estado.resClientes.map((c, i) => fila(c, i, 'busqueda')).join('')}</div>`;
  } else if (estado.resClientes) {
    lista = `<div class="resultados resultados--cli">
      <div class="vacio" style="padding:0.9rem">No encontramos esta clienta.</div>
      <button class="btn btn--ancho" data-accion="crear-cliente" type="button"
              style="margin:0 0.5rem 0.5rem; width:calc(100% - 1rem)">Crear clienta</button>
    </div>`;
  } else if (estado.verRecientes && estado.recientes.length) {
    // Antes de escribir nada: las últimas que compraron. En el mostrador casi
    // siempre es una de ellas.
    lista = `<div class="resultados resultados--cli scroll-lindo">
      <div class="resultados__cab">Últimas clientas</div>
      ${estado.recientes.map((c, i) => fila(c, i, 'recientes')).join('')}</div>`;
  }
  return `<div class="tarjeta tarjeta--cliente">
    <div class="tarjeta__cab">Clienta <span style="text-transform:none; letter-spacing:0; font-weight:500">(opcional)</span></div>
    <div class="tarjeta__cuerpo">
      <div class="cliente-fila">
        <div class="campo-ic">
          ${svg(IC.persona, 1.9)}
          <input id="q-cliente" value="${esc(valorCli)}" placeholder="Nombre o teléfono"
                 autocomplete="off" />
        </div>
        <button class="btn" data-accion="crear-cliente" type="button"
                title="Registrar una clienta nueva" aria-label="Registrar clienta nueva">
          ${svg(IC.mas)}
        </button>
        <!-- La lista va DENTRO de la fila: es su ancla. Estando fuera se colgaba
             del alto de toda la tarjeta y aparecía muy abajo, dejando asomar el
             interruptor de mayoreo entre el campo y los resultados. -->
        <div id="lista-clientas">${lista}</div>
      </div>
      ${interruptorMayoreo()}
    </div>
  </div>`;
}

function interruptorMayoreo() {
  const forzado = !!(estado.cliente && estado.cliente.mayoreo);
  return `<label class="switch">
    <input type="checkbox" data-accion="switch-mayoreo" ${hayMayoreo() ? 'checked' : ''}
           ${forzado ? 'disabled' : ''} />
    Esta venta es de mayoreo
  </label>`;
}

// Las formas que hacen entrar plata ahora, cada una con su campo cuando el pago
// es parcial o con varios métodos. Al crédito y contraentrega no se paga en el
// momento, así que no llevan campo.
const PAGOS_VARIOS = [
  ['efectivo', 'Efectivo', IC.efectivo],
  ['tarjeta', 'Tarjeta', IC.tarjeta],
  ['transferencia', 'Transferencia', IC.transferencia],
];

const OPCIONES_DESC = [
  { v: '', t: 'Sin descuento' },
  { v: 'porcentaje', t: 'Descuento por %' },
  { v: 'monto', t: 'Descuento en L.' },
];

function bloqueResumen() {
  const desc = montoDescuento();
  // Gift card como forma de pago (Ailin, 25/12): abre el escáner de la tarjeta;
  // lo que no cubra se cobra con otra forma.
  const pagos = [['efectivo', 'Efectivo', IC.efectivo], ['tarjeta', 'Tarjeta', IC.tarjeta],
                 ['transferencia', 'Transferencia', IC.transferencia], ['credito', 'Crédito', IC.credito],
                 ['gift', 'Gift card', null], ['contraentrega', 'Contraentrega', IC.entrega]];
  const opcActual = OPCIONES_DESC.find((o) => o.v === estado.descuento.tipo) || OPCIONES_DESC[0];
  return `<div class="tarjeta tarjeta--cobro${estado.descAbierto || estado.bancoAbierto ? ' tarjeta--abierta' : ''}">
    <div class="tarjeta__cab">Cobro</div>
    <!-- Fuera de lo que se desplaza: el total es lo que la cajera necesita
         siempre a la vista, y con el scroll interno se perdia de pantalla. -->
    <div class="cobro-totales">
      <div class="total-fila"><span>Subtotal</span><span>${L(subtotal())}</span></div>
      ${desc > 0 ? `<div class="total-fila total-fila--desc"><span>Descuento</span>
        <span>− ${L(desc)}</span></div>` : ''}
      ${elFlete().v ? `<div class="total-fila total-fila--flete">
        <span>${esc(elFlete().titulo)}</span><span>${L(elFlete().monto)}</span></div>` : ''}
      ${comision() > 0 ? `<div class="total-fila total-fila--comision">
        <span>Comisión (5%)</span><span>${L(comision())}</span></div>` : ''}
      <div class="total-grande"><span>Total</span><b>${L(total())}</b></div>
      ${pagosGift().map((g) => `<div class="total-fila total-fila--gift">
        <span>🎁 Gift card ${esc(g.mascara)} <button class="gift-x" data-quitar-gift="${esc(g.codigo)}"
          type="button" aria-label="Quitar esta gift card">quitar</button></span><span>− ${L(g.monto)}</span></div>`).join('')}
      ${estado.gift.length ? `<div class="total-fila total-fila--porcobrar"><span>Por cobrar</span>
        <b>${L(porCobrar())}</b></div>` : ''}
    </div>
    <!-- En computadora esto es lo unico que se ve de la configuracion: el boton
         que abre la ventana y el resumen de lo elegido. En telefono el boton se
         esconde y los controles van aqui mismo, uno tras otro, como siempre. -->
    <button class="btn cobro-boton solo-escritorio" data-accion="abrir-cobro" type="button">
      <span>Cómo se cobra</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>
    </button>
    <div class="resumen-cobro solo-escritorio">
      ${resumenDelCobro().map((c) => (typeof c === 'string'
        ? `<span>${esc(c)}</span>`
        : `<span class="falta">${esc(c.falta)}</span>`)).join('')}
    </div>

    <div class="config-cobro${estado.cobroAbierto ? ' config-cobro--abierta' : ''}">
      <div class="config-cobro__caja scroll-lindo">
        <div class="config-cobro__cab solo-escritorio">
          <b>Cómo se cobra</b>
          <button class="modal__x" data-accion="cerrar-cobro" type="button"
                  aria-label="Cerrar">&times;</button>
        </div>
        <div class="tarjeta__cuerpo">
      <div style="display:flex; gap:0.6rem; align-items:flex-start;">
        <div class="pp-select" style="flex:1.3">
          <button class="pp-select__btn" type="button" data-select="desc"
                  aria-haspopup="listbox" aria-expanded="${estado.descAbierto}">
            <span class="pp-select__lb">${opcActual.t}</span>
            <svg class="pp-select__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
          <div class="pp-select__menu" role="listbox" ${estado.descAbierto ? '' : 'hidden'}>
            ${OPCIONES_DESC.map((o) => `<button class="pp-select__opt ${o.v === estado.descuento.tipo ? 'is-active' : ''}"
              type="button" role="option" data-desc-tipo="${o.v}">${o.t}</button>`).join('')}
          </div>
        </div>
        <input type="text" inputmode="decimal" style="flex:1; min-height:50px"
               value="${estado.descuento.valor || ''}" data-desc-valor placeholder="0"
               aria-label="Valor del descuento" ${estado.descuento.tipo ? '' : 'disabled'} />
      </div>

      <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
        <label>Flete</label>
        <div class="fletes">
          ${FLETES.map((f) => `<button class="flete-btn" data-flete="${f.v}" type="button"
            aria-pressed="${estado.flete === f.v}">${f.t}${
              f.monto ? `<b>${L(f.monto)}</b>` : ''}</button>`).join('')}
        </div>
      </div>
      ${estado.flete ? `
      <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
        <label for="flete-monto">Monto del flete</label>
        <input id="flete-monto" type="text" inputmode="decimal" data-flete-monto
          value="${esc(String(estado.fleteMonto || '') || String((FLETES.find((f) => f.v === estado.flete) || {}).monto || ''))}"
          aria-describedby="flete-monto-nota" />
        <small id="flete-monto-nota" class="campo__nota">Cámbielo si es express o cuesta distinto.
          El de siempre: ${L((FLETES.find((f) => f.v === estado.flete) || {}).monto || 0)}</small>
      </div>
      <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
        <label for="direccion">Dirección de entrega *</label>
        <textarea id="direccion" data-direccion rows="2" maxlength="300"
          placeholder="Dirección exacta de la clienta">${esc(estado.direccion)}</textarea>
        ${sugerenciaDeDireccion()}
      </div>` : ''}

      <!-- Las dos cosas entran por la caja, pero no son lo mismo: ella necesita
           saber cuanto genera el mostrador de verdad. Con flete siempre es de
           redes (nadie llega a la tienda y pide envio), sin flete puede ser
           cualquiera de las dos, por eso el boton. -->
      <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
        <label>¿De dónde vino la venta?</label>
        <div class="canales">
          <button class="canal-btn" data-canal="tienda" type="button"
            aria-pressed="${estado.canal !== 'redes'}">Tienda<small>vino al mostrador</small></button>
          <button class="canal-btn" data-canal="redes" type="button"
            aria-pressed="${estado.canal === 'redes'}">Redes<small>WhatsApp, Insta, TikTok</small></button>
        </div>
      </div>

      <!-- Lo que se vende en el mostrador sale preparado; un encargo que se arma
           después, no. Si no, hay que ir a Shopify a despreparar el pedido. -->
      <label class="entrega">
        <input type="checkbox" data-entrega ${estado.preparado ? 'checked' : ''} />
        <span><b>Ya se lo lleva</b></span>
      </label>
      <label class="entrega">
        <input type="checkbox" data-regalo ${estado.regalo ? 'checked' : ''} />
        <span><b>Es para regalo 🎁</b></span>
      </label>
      <!-- Comentario del pedido: llega a las notas del pedido en Shopify, debajo
           del resumen para empacar (Ailin, 15/12). -->
      <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
        <label for="nota-pedido">Notas del pedido</label>
        <textarea id="nota-pedido" data-nota rows="2" maxlength="500"
          placeholder="Comentario para el pedido (opcional)">${esc(estado.nota)}</textarea>
      </div>

      ${estado.varios ? `
        <!-- Cada forma con su campo: lo que no alcance a cubrir el total queda
             debiendo. Antes esto eran dos interruptores (pago parcial y pago
             con dos metodos) que no se podian usar juntos. -->
        <div class="pagos-varios">
          ${PAGOS_VARIOS.map(([v, t, ic]) => `
            <div class="pago-campo">
              <label for="m-${v}">${svg(ic, 1.8)}<span>${t}</span></label>
              <input id="m-${v}" type="text" inputmode="decimal" data-monto="${v}"
                     value="${esc(estado.montos[v])}" placeholder="0.00" />
            </div>`).join('')}
          <div class="pago-campo">
            <label><i aria-hidden="true">🎁</i><span>Gift card</span></label>
            <button class="btn pago-campo__gift" data-accion="gift-pagar" type="button">${
              estado.gift.length ? L(giftAplicado()) + ' · otra' : 'Escanear tarjeta'}</button>
          </div>
        </div>
      ` : `
        <div class="pagos">
          ${pagos.map(([v, t, ic]) => v === 'gift'
            ? `<button class="pago-btn pago-btn--gift" data-pago="gift" type="button"
                aria-pressed="${estado.gift.length > 0}"><i aria-hidden="true">🎁</i><span>${
                estado.gift.length ? 'Gift card ' + L(giftAplicado()) : t}</span></button>`
            : `<button class="pago-btn" data-pago="${v}" type="button"
            aria-pressed="${estado.pago === v && !soloGift()}">${svg(ic, 1.8)}<span>${t}</span></button>`).join('')}
        </div>
        ${estado.gift.length && porCobrar() > 0.009 ? `<p class="campo__nota pagos-gift-nota">La gift card cubre
          ${L(giftAplicado())}. Elija con qué paga los ${L(porCobrar())} que faltan.</p>` : ''}
      `}

      ${estado.venta.length && (estado.varios || !quedaPendiente()) ? `
        <label class="switch">
          <input type="checkbox" data-varios ${estado.varios ? 'checked' : ''} />
          Pago parcial o con varios métodos
        </label>` : ''}

      ${(estado.varios ? num(estado.montos.transferencia) > 0 : estado.pago === 'transferencia') ? `
        <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
          <label>¿A qué banco?</label>
          <div class="pp-select">
            <button class="pp-select__btn" type="button" data-select="banco"
                    aria-haspopup="listbox" aria-expanded="${estado.bancoAbierto}">
              <span class="pp-select__lb">${estado.banco || 'Elija el banco'}</span>
              <svg class="pp-select__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="6 9 12 15 18 9"></polyline></svg>
            </button>
            <div class="pp-select__menu pp-select__menu--arriba" role="listbox"
                 ${estado.bancoAbierto ? '' : 'hidden'}>
              ${BANCOS.map((b) => `<button class="pp-select__opt ${b === estado.banco ? 'is-active' : ''}"
                type="button" role="option" data-banco="${esc(b)}">${esc(b)}</button>`).join('')}
            </div>
          </div>
        </div>
      ` : ''}

      ${efectivoAhora() > 0 ? `
        <div class="campo" style="margin-top:0.9rem; margin-bottom:0">
          <label for="recibido">Recibí</label>
          <input id="recibido" type="text" inputmode="decimal"
                 value="${estado.recibido}" data-recibido placeholder="0.00" />
        </div>
        ${num(estado.recibido) > 0
          ? `<div class="cambio cambio--vuelto"><span>Cambio</span><b>${L(cambio())}</b></div>` : ''}
      ` : ''}

      ${estado.varios ? (() => { const r = resumenDePagos(); return `
        <div class="cambio ${r.debe ? 'cambio--debe' : 'cambio--resumen'}">
          <span>${r.etiqueta}</span><b>${L(r.monto)}</b>
        </div>`; })() : ''}

      ${cuantasSinMayoreo() ? `<div class="aviso-caja aviso-caja--ojo">
        ${cuantasSinMayoreo() === 1
          ? 'Hay 1 producto sin precio de mayoreo: va al precio de la tienda. Está marcado en la lista.'
          : `Hay ${cuantasSinMayoreo()} productos sin precio de mayoreo: van al precio de la tienda. `
            + 'Están marcados en la lista.'}</div>` : ''}
      ${estado.pago === 'credito' ? '<div class="aviso-caja aviso-caja--amarilla">Queda pendiente de pago.</div>' : ''}
      ${estado.pago === 'contraentrega' ? `<div class="aviso-caja aviso-caja--amarilla">
        Se cobra al entregar.${estado.flete === 'nacional'
          ? ' Con flete nacional se agrega la comisión del 5%.'
          : ' La comisión del 5% solo aplica con flete nacional.'}</div>` : ''}
      ${estado.error ? `<div class="aviso-caja aviso-caja--roja">${esc(estado.error)}</div>` : ''}

        </div>
        <div class="config-cobro__pie solo-escritorio">
          <button class="btn btn--pink btn--ancho" data-accion="cerrar-cobro" type="button">
            Listo
          </button>
        </div>
      </div>
    </div>
    <!-- Fuera del cuerpo: ahi adentro, pegado abajo, tapaba el selector de banco
         y el campo "Recibí" justo cuando la cajera acababa de activarlos. -->
    <div class="cierre-cobro">
      <div class="barra__falta solo-escritorio"${faltaParaCobrar() ? '' : ' hidden'}>${faltaParaCobrar()}</div>
      <button class="btn btn--pink btn--ancho btn--cobrar solo-escritorio" data-accion="cobrar"
        ${!sePuedeCobrar() ? 'disabled' : ''}>
        ${textoDeCobrar(true)}
      </button>
      <button class="btn btn--ancho btn--cotiza" data-accion="cotizar" type="button"
        ${(!estado.venta.length || estado.cobrando) ? 'disabled' : ''}>
        ${estado.cotizando ? 'Armando…' : 'Mandar cotización (no cobra)'}
      </button>
    </div>
  </div>`;
}

function barraMovil() {
  const falta = faltaParaCobrar();
  return `<div class="barra">
    <div class="barra__falta"${falta ? '' : ' hidden'}>${falta}</div>
    <div class="barra__tot"><span>${estado.gift.length ? 'Por cobrar' : 'Total'}</span><b>${
      L(estado.gift.length ? porCobrar() : total())}</b></div>
    <button class="btn btn--pink btn--ancho btn--cobrar" data-accion="cobrar"
      ${!sePuedeCobrar() ? 'disabled' : ''}>
      ${textoDeCobrar(estado.varios)}
    </button>
  </div>`;
}

function vistaExito() {
  const r = estado.resultado;
  return `<div class="tarjeta exito">
    <div class="exito__check">${svg(IC.check, 2.6)}</div>
    <h2>${r.ensayo ? 'Prueba lista'
      : r.pendiente > 0 ? 'Abono recibido'
      : (r.pagado ? 'Venta cobrada' : 'Venta registrada')}</h2>
    <p class="pedido">${r.ensayo ? 'No se cobró nada · no quedó registrada' : 'Pedido ' + esc(r.name || '')}</p>
    <p class="monto">${L(r.total)}</p>
    ${r.cambio > 0 ? `<div class="cambio"><span>Cambio</span><b>${L(r.cambio)}</b></div>` : ''}
    ${(r.giftcards || []).map((g) => (g.digital && g.enlace ? `<div class="egift-listo">
        <div class="egift-listo__t">📲 Gift card digital ${esc(g.codigo)} · ${L(g.monto)}</div>
        <div class="egift-listo__s">${g.para ? 'Para ' + esc(g.para) + ' · ' : ''}vence el ${esc(g.vence || '')}</div>
        <button class="btn btn--wa btn--ancho" data-accion="egift-wa" data-enlace="${esc(g.enlace)}" type="button">
          ${svg(IC.whatsapp, 0)} Compartir la gift card</button>
        <div class="recibo-acciones__fila">
          <button class="btn" data-accion="egift-ver" data-enlace="${esc(g.enlace)}" type="button">Ver y bajar el PDF</button>
          <button class="btn" data-accion="egift-copiar" data-enlace="${esc(g.enlace)}" type="button">Copiar el enlace</button>
        </div></div>`
      : `<div class="aviso-caja aviso-caja--verde">🎁 Gift card ${esc(g.codigo)}
      activada con ${L(g.monto)} · vence el ${esc(g.vence || '')}</div>`)).join('')}
    ${(r.giftcard_pagos || []).map((g) => `<div class="aviso-caja aviso-caja--verde">🎁 Gift card ${esc(g.codigo)}:
      se usaron ${L(g.monto)} · saldo disponible <b>${L(g.saldo)}</b></div>`).join('')}
    ${r.pendiente > 0 ? `<div class="aviso-caja aviso-caja--ojo">
      Abonó ${L(r.abonado)} · queda debiendo <b>${L(r.pendiente)}</b>.</div>`
    : !r.pagado ? `<div class="aviso-caja aviso-caja--amarilla">${
      r.pago === 'contraentrega' ? 'Queda pendiente: se cobra al entregar.'
                                 : 'Queda pendiente de pago (crédito).'}</div>` : ''}
    ${!r.ensayo && !r.preparado ? `<div class="aviso-caja aviso-caja--amarilla">
      El pedido queda pendiente de entregar.</div>` : ''}
    ${r.aviso ? `<div class="aviso-caja aviso-caja--amarilla">${esc(r.aviso)}</div>` : ''}
    ${r.recibo ? `
      <div class="recibo-previa recibo-previa--cargando" id="recibo-previa">${esqueletoRecibo()}</div>
      <div class="recibo-acciones">
        <button class="btn btn--wa btn--ancho" data-accion="recibo-img" type="button">
          ${svg(IC.whatsapp, 0)} ${sePuedeCompartirArchivo()
            ? 'Mandar el recibo por WhatsApp' : 'Bajar la imagen del recibo'}</button>
        ${botonTicket()}
        ${r.telefono ? `<button class="btn btn--ancho btn--wa-suave" data-accion="recibo-wa-directo" type="button">
          ${svg(IC.whatsapp, 0)} Mandar el enlace a su WhatsApp</button>
          <p class="recibo-nota">Abre el chat de la clienta aunque no esté guardada, con el
          enlace del recibo listo para enviar. Para mandar la foto del recibo sí hay que guardarla:</p>
          <button class="btn btn--ancho btn--wa-suave" data-accion="guardar-contacto" type="button">
          Guardar el contacto de la clienta</button>` : ''}
        <div class="recibo-acciones__fila">
          <button class="btn" data-accion="recibo-ver" type="button">Ver el recibo</button>
          <button class="btn" data-accion="recibo-copiar" type="button">Copiar el enlace</button>
        </div>
      </div>` : ''}
    <button class="btn btn--pink btn--ancho btn--cobrar" data-accion="nueva" style="margin-top:1.1rem">
      Nueva venta</button>
  </div>`;
}

// El enlace publico del recibo. Sale del mismo sitio en el que corre la caja,
// asi que en la computadora de prueba apunta a la prueba y en la tienda al sitio.
// De quien son las acciones del recibo: la venta recien cobrada, o una vieja
// que se abrio desde la lista de ventas.
let ventaEnMano = null;

function laVenta() { return ventaEnMano || estado.resultado; }

// +50498765432 -> +504 9876-5432, para leerlo de un vistazo en el recibo.
function telefonoBonito(t) {
  const d = String(t || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('504')) return `+504 ${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return String(t || '');
}

function urlRecibo() {
  const r = laVenta();
  return r && r.recibo ? `${location.origin}/recibo/?t=${encodeURIComponent(r.recibo)}` : '';
}

// ── Las ventas ya hechas ─────────────────────────────────────────────────────
// Para mandarle el recibo a una clienta despues, cuando la venta ya paso. No se
// puede rehacer la venta para eso: el producto ya se descontó del inventario.
//
// Con buscador y "Ver más" (Ailin, 1/12): antes salían solo las últimas 40
// ventas, unos tres días, y no encontraba una venta vieja para mandar el
// recibo ni un pendiente de hace días para registrarle el pago. El buscador es
// uno solo para las tres pestañas: lo escrito se queda al cambiar de pestaña.
// Ventas y cotizaciones buscan en el servidor (en todas las fechas); los
// pendientes ya vienen todos y se filtran aquí mismo.
async function verVentas() {
  const fondo = document.createElement('div');
  fondo.className = 'modal-fondo';
  fondo.innerHTML = `
    <div class="modal modal--ventas scroll-lindo" role="dialog" aria-modal="true" aria-label="Ventas">
      <div class="modal__agarre"></div>
      <div class="modal__cab">
        <div style="flex:1"><h2>Ventas</h2>
          <p>Recibos, cotizaciones y lo que falta cobrar</p></div>
        <button class="modal__x" type="button" aria-label="Cerrar">×</button>
      </div>
      <div class="pestanas" role="tablist">
        <button class="pestana pestana--activa" data-pest="ventas" type="button">Ventas</button>
        <button class="pestana" data-pest="cotizaciones" type="button">Cotizaciones</button>
        <button class="pestana" data-pest="pendientes" type="button">Pendientes</button>
      </div>
      <div class="ventas-busca campo-ic">
        ${svg(IC.lupa, 1.9)}
        <input type="search" id="ventas-q" placeholder="Nombre, número o teléfono"
               autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"
               aria-label="Buscar ventas" />
      </div>
      <div class="modal__lista" id="lista-ventas" aria-busy="true">${esqueletoVentas()}</div>
    </div>`;
  document.body.appendChild(fondo);
  let espera = 0;
  const cerrar = () => { clearTimeout(espera); fondo.remove(); };
  fondo.querySelector('.modal__x').addEventListener('click', cerrar);
  const caja = fondo.querySelector('#lista-ventas');
  const campo = fondo.querySelector('#ventas-q');

  // Cada pestaña se trae una sola vez y se recuerda: cambiar de una a otra es
  // instantáneo, que es como se usa esto en el mostrador. Lo buscado también
  // se recuerda (por pestaña y texto).
  const traido = { ventas: null, cotizaciones: null, pendientes: null };
  const hayMas = { ventas: false, cotizaciones: false };
  const POR_VEZ = { ventas: 40, cotizaciones: 30 };
  const hallado = {};
  const QUE = { ventas: 'las ventas', cotizaciones: 'las cotizaciones',
                pendientes: 'los pedidos pendientes' };
  let visible = [];        // lo que se ve ahora, en orden: para saber qué se tocó
  let turno = 0;           // una respuesta vieja no pisa a la nueva
  const activa = () => fondo.querySelector('.pestana--activa').dataset.pest;
  const texto = () => campo.value.trim();

  const ruta = (cual, extra = {}) => {
    const base = cual === 'ventas' ? '/admin/caja/ventas' : '/admin/caja/cotizaciones';
    const p = new URLSearchParams();
    if (MODO_PRUEBA) p.set('prueba', '1');
    for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v);
    const qs = p.toString();
    return base + (qs ? '?' + qs : '');
  };

  fondo.querySelectorAll('[data-pest]').forEach((b) => {
    b.addEventListener('click', () => {
      fondo.querySelectorAll('[data-pest]').forEach((x) =>
        x.classList.toggle('pestana--activa', x === b));
      mostrar(b.dataset.pest);
    });
  });

  campo.addEventListener('input', () => {
    clearTimeout(espera);
    // Los pendientes se filtran al instante; lo demás espera a que deje de
    // escribir para no preguntarle al servidor por cada letra.
    espera = setTimeout(() => mostrar(activa()), activa() === 'pendientes' ? 0 : 350);
  });
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(espera); mostrar(activa()); campo.blur(); }
  });

  function cargando(cual) {
    caja.innerHTML = esqueletoVentas(cual === 'pendientes');
    caja.setAttribute('aria-busy', 'true');
    caja.scrollTop = 0;
  }
  function fallo(cual, err) {
    caja.removeAttribute('aria-busy');
    caja.innerHTML = `<div class="vacio">No se pudieron traer ${QUE[cual]}.<br>${
      esc(err.message || '')}</div>`;
  }

  async function mostrar(cual) {
    const yo = ++turno;
    const q = texto();
    try {
      if (cual === 'pendientes' || !q) {
        if (!traido[cual]) {
          cargando(cual);
          if (cual === 'pendientes') {
            traido[cual] = (await api('/admin/pagos/pendientes')).pedidos || [];
          } else {
            const lista = (await api(ruta(cual)))[cual] || [];
            traido[cual] = lista;
            hayMas[cual] = lista.filter((v) => !v.ensayo).length >= POR_VEZ[cual];
          }
        }
        if (yo !== turno) return;
        if (cual === 'pendientes' && q) {
          const n = norm(q);
          const digitos = q.replace(/\D/g, '');
          pintarLista(cual, traido[cual].filter((r) =>
            norm(`${r.cliente} ${r.pedido}`).includes(n)
            || (digitos.length >= 3 && (r.telefono || '').replace(/\D/g, '').includes(digitos))), q);
        } else {
          pintarLista(cual, traido[cual], '');
        }
        return;
      }
      const clave = `${cual}|${norm(q)}`;
      if (!hallado[clave]) {
        cargando(cual);
        hallado[clave] = (await api(ruta(cual, { buscar: q })))[cual] || [];
      }
      if (yo !== turno) return;
      pintarLista(cual, hallado[clave], q);
    } catch (err) {
      if (yo === turno) fallo(cual, err);
    }
  }

  const filaPendiente = (r, i) => `
        <button class="venta venta--pend" data-fila="${i}" type="button">
          <span class="venta__txt">
            <span class="venta__cab">
              <span class="venta__nom">${esc(r.cliente || 'Sin clienta')}</span>
              <span class="venta__pill venta__pill--${r.tipo === 'borrador' ? 'pre'
                : r.estado === 'Abonado' ? 'abo' : 'pen'}">${esc(estadoPendiente(r))}</span>
            </span>
            <span class="venta__meta">${esc(r.pedido)} · ${esc(fechaCorta(r.fecha))}</span>
            ${r.pago || r.mayoreo ? `<span class="venta__chips">${
              r.pago ? `<span class="venta__chip">${esc(nombreDePago(r.pago))}</span>` : ''}${
              r.mayoreo ? '<span class="venta__chip venta__chip--may">Mayoreo</span>' : ''}</span>` : ''}
            ${r.stock ? `<span class="venta__chips"><span class="venta__chip venta__chip--${
              (r.stock.agotados || []).length ? 'agot">Lleva productos que ya no hay'
                                               : 'ojo">Otro preliminar pide la última pieza'}</span></span>` : ''}
          </span>
          <span class="venta__imp">${L(r.saldo)}${r.saldo < r.total
            ? `<small class="venta__de">de ${L(r.total)}</small>` : ''}</span>
        </button>`;
  const filaVenta = (cual, v, i) => `
      <button class="venta" data-fila="${i}" type="button">
        <span class="venta__txt">
          <span class="venta__nom">${esc(v.cliente || 'Sin clienta')}${
            v.ensayo ? ' <span class="venta__ensayo">prueba</span>' : ''}</span>
          <span class="venta__meta">${esc(v.numero)} · ${esc(fechaCorta(v.fecha))}${
            v.origen ? ' · ' + esc(v.origen) : ''}${
            cual === 'cotizaciones' && !v.retomable ? ' · solo se puede ver' : ''}</span>
        </span>
        <span class="venta__imp">${L(v.total)}</span>
      </button>`;

  function pintarLista(cual, lista, q) {
    visible = lista;
    caja.removeAttribute('aria-busy');
    caja.scrollTop = 0;
    if (!lista.length) {
      caja.innerHTML = q
        ? `<div class="vacio">No se encontró nada con «${esc(q)}» en ${QUE[cual]}.${
            cual === 'pendientes' ? '' : '<br>Pruebe con el apellido o el número del pedido.'}</div>`
        : cual === 'pendientes' ? '<div class="vacio">No hay nada pendiente de cobrar.</div>'
        : `<div class="vacio">Todavía no hay ${cual === 'ventas' ? 'ventas' : 'cotizaciones'}.</div>`;
      return;
    }
    const filas = lista.map((x, i) =>
      cual === 'pendientes' ? filaPendiente(x, i) : filaVenta(cual, x, i)).join('');
    // Al buscar se avisa cuántas salieron, y en ventas, que se buscó en todas
    // las fechas (no solo en las de la lista).
    const aviso = q ? `<div class="ventas-hallado">${lista.length === 1 ? 'Salió 1' : `Salieron ${
      lista.length}${cual === 'ventas' && lista.length >= 50 ? ' (las más nuevas)' : ''}`}${
      cual === 'pendientes' ? '' : ', de cualquier fecha'}</div>` : '';
    const mas = !q && cual !== 'pendientes' && hayMas[cual]
      ? '<button class="ventas-mas" data-accion-lista="mas" type="button">Ver más antiguas</button>' : '';
    caja.innerHTML = aviso + filas + mas;
  }

  async function verMas(boton) {
    const cual = activa();
    const lista = traido[cual] || [];
    const ultima = [...lista].reverse().find((v) => !v.ensayo);
    if (!ultima) return;
    boton.disabled = true;
    boton.innerHTML = '<span class="giro" aria-hidden="true"></span> Cargando…';
    try {
      const antes = cual === 'ventas' ? ultima.fecha : ultima.creado;
      const nuevas = (await api(ruta(cual, { antes })))[cual] || [];
      traido[cual] = lista.concat(nuevas);
      hayMas[cual] = nuevas.length >= POR_VEZ[cual] - 1;
      if (activa() !== cual || texto()) return;
      const arriba = caja.scrollTop;
      pintarLista(cual, traido[cual], '');
      caja.scrollTop = arriba;
      if (!nuevas.length) flash('Ya no hay más', 'ok');
    } catch (err) {
      boton.disabled = false;
      boton.textContent = 'Ver más antiguas';
      flash(err.message || 'No se pudieron traer más', 'mal');
    }
  }

  caja.addEventListener('click', async (e) => {
    const masBtn = e.target.closest('[data-accion-lista="mas"]');
    if (masBtn) { verMas(masBtn); return; }
    const b = e.target.closest('[data-fila]');
    if (!b) return;
    const pest = activa();
    const v = visible[+b.dataset.fila];
    if (!v) return;
    if (pest === 'pendientes') {
      accionesPendiente(v, () => {
        traido.pendientes = null;
        if (activa() === 'pendientes') mostrar('pendientes');
      });
      return;
    }
    const esCot = pest === 'cotizaciones';
    if (caja.classList.contains('lista--ocupada')) return;
    // La fila no cambia de tamaño ni pierde lo que dice: el monto se vuelve un
    // círculo girando y las demás se apagan mientras se arma el recibo.
    const imp = b.querySelector('.venta__imp');
    const antes = imp.innerHTML;
    b.classList.add('venta--cargando');
    caja.classList.add('lista--ocupada');
    imp.innerHTML = `<span class="giro" aria-hidden="true"></span><small class="venta__de">${
      esCot ? 'Abriendo' : 'Armando el recibo'}</small>`;
    const soltar = () => {
      b.classList.remove('venta--cargando');
      caja.classList.remove('lista--ocupada');
      imp.innerHTML = antes;
    };
    // Para una venta de verdad se le pregunta siempre al servidor: ahí se arma el
    // recibo si no existía y se pone al día si el pedido cambió después de
    // cobrar (una clienta que cambia lo que lleva y la venta se corrige en
    // Shopify). Las de prueba y las cotizaciones ya traen el suyo.
    let token = v.recibo;
    let alDia = false;
    try {
      if (v.order_id) {
        const r = await api(`/admin/caja/ventas/${encodeURIComponent(v.order_id)}/recibo`,
                            { method: 'POST' });
        token = r.recibo || token;
        alDia = !!r.actualizado;
      }
    } catch (err) {
      // Si ya había recibo, se sigue con ese: mejor el de antes que ninguno.
      if (!token) {
        soltar();
        flash(err.message || 'No se pudo armar el recibo', 'mal');
        return;
      }
    }
    // Las acciones del recibo pasan a ser de ESTA venta.
    ventaEnMano = { recibo: token, total: v.total, name: v.numero,
                    telefono: v.telefono, nombreCliente: v.cliente, ensayo: !!v.ensayo,
                    cotizacion: esCot };
    cerrar();
    accionesDeRecibo(v, esCot && v.retomable ? v : null);
    if (alDia) flash('El pedido había cambiado: el recibo quedó al día', 'ok');
  });

  mostrar('ventas');
}


// Esqueletos de la ventana de Ventas: el mismo alto que las filas de verdad,
// para que nada brinque cuando llega la lista.
function esqueletoVentas(pendientes = false) {
  const fila = (i) => `
    <div class="sk-fila sk-fila--venta">
      <div class="sk-txt">
        <div class="sk sk-l1" style="width:${[58, 44, 66, 50, 38, 61, 47][i % 7]}%"></div>
        <div class="sk sk-l2"></div>
        ${pendientes ? '<div class="sk sk-chip"></div>' : ''}
      </div>
      <div class="sk sk-pre"></div>
    </div>`;
  return `<div class="sk-lista" aria-hidden="true">${
    Array.from({ length: 8 }, (_, i) => fila(i)).join('')}</div>`;
}

// Un ticket de esqueleto mientras se arma la vista previa del recibo.
function esqueletoRecibo() {
  return `<div class="sk-ticket" aria-hidden="true">
    <div class="sk sk-ticket__logo"></div>
    <div class="sk sk-ticket__tit"></div>
    <div class="sk sk-ticket__l" style="width:70%"></div>
    <div class="sk sk-ticket__l" style="width:52%"></div>
    <div class="sk-ticket__raya"></div>
    <div class="sk-ticket__item"><div class="sk sk-ticket__l" style="width:64%"></div><div class="sk sk-ticket__m"></div></div>
    <div class="sk-ticket__item"><div class="sk sk-ticket__l" style="width:48%"></div><div class="sk sk-ticket__m"></div></div>
    <div class="sk-ticket__item"><div class="sk sk-ticket__l" style="width:57%"></div><div class="sk sk-ticket__m"></div></div>
  </div>
  <p class="recibo-previa__msg">Armando el recibo…</p>`;
}

// ── Pendientes: preliminares y pedidos por cobrar (Ailin, 11/11) ─────────────
// Lo mismo que la pestaña Pagos del panel, pero en la caja, que es donde ella
// cobra y cambia pedidos: registrar el pago, editar, y pasar un preliminar a
// pedido sin pago (contra entrega) o a crédito.
function estadoPendiente(r) {
  if (r.tipo === 'borrador') return 'Preliminar';
  return r.estado === 'Abonado' ? 'Abonado' : 'Pendiente de pago';
}

function nombreDePago(p) {
  const fijo = { credito: 'Crédito', contraentrega: 'Contra entrega', efectivo: 'Efectivo',
                 transferencia: 'Transferencia', tarjeta: 'Tarjeta' };
  const s = String(p || '').trim();
  return fijo[s.toLowerCase()] || s;
}

// Lo que ya no alcanza en un preliminar (Ailin, #2104): los preliminares no
// apartan el producto, y completarlo en Shopify sin existencias deja el
// inventario en negativo. Se avisa antes, para hablarlo con la clienta.
function avisoDeExistencias(r) {
  const s = r && r.stock;
  if (!s) return '';
  const pz = (n) => `${n} pieza${n === 1 ? '' : 's'}`;
  const lineas = (s.agotados || []).map((a) => a.hay > 0
    ? `<li><b>${esc(a.titulo)}</b>: pide ${pz(a.pide)} y solo hay ${a.hay}.</li>`
    : `<li><b>${esc(a.titulo)}</b>: ya no hay.</li>`)
    .concat((s.compite || []).map((c) => `<li><b>${esc(c.titulo)}</b>: queda${
      c.hay === 1 ? '' : 'n'} ${c.hay} y también lo pide ${esc(c.otros.join(', '))}.</li>`));
  if (!lineas.length) return '';
  const grave = (s.agotados || []).length > 0;
  return `<div class="aviso-stock${grave ? '' : ' aviso-stock--ojo'}">
    <b>${grave ? 'Este preliminar lleva productos que ya no hay' : 'Ojo con la última pieza'}</b>
    <ul>${lineas.join('')}</ul>
    <span>Shopify deja completarlo igual y el inventario queda en negativo: hable con la clienta antes.</span>
  </div>`;
}

function accionesPendiente(r, alCambiar) {
  const pre = r.tipo === 'borrador';
  const { el, cerrar } = modal({
    titulo: r.pedido,
    sub: `${r.cliente || 'Sin clienta'} · ${estadoPendiente(r)}`,
    cuerpo: `
      <div class="ped-resumen">
        <div><span>Total</span><b>${L(r.total)}</b></div>
        ${r.saldo < r.total ? `<div><span>Ya pagó</span><b>${L(r.total - r.saldo)}</b></div>` : ''}
        <div class="ped-resumen__falta"><span>Falta</span><b>${L(r.saldo)}</b></div>
      </div>
      ${avisoDeExistencias(r)}
      <div class="ped-acciones">
        <button class="btn btn--pink btn--ancho" data-acc="pago" type="button">Registrar pago</button>
        <button class="btn btn--ancho" data-acc="editar" type="button">Editar pedido</button>
        <button class="btn btn--ancho" data-acc="clienta" type="button">Cambiar clienta</button>
        <button class="btn btn--ancho" data-acc="forma" type="button">Cambiar forma de pago${
          r.pago ? ` <span class="ped-forma-actual">(${esc(nombreDePago(r.pago))})</span>` : ''}</button>
        ${pre ? `
          <button class="btn btn--ancho" data-acc="sinpago" type="button">Pasar a pedido sin pago</button>
          <p class="recibo-nota">Para contra entrega: queda pendiente y el pago se registra
          aquí cuando llegue.</p>
          <button class="btn btn--ancho" data-acc="credito" type="button">Pasar a pedido al crédito</button>` : ''}
      </div>`,
  });
  el.querySelector('.modal__pie [data-ok]').remove();
  el.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-acc]');
    if (!b) return;
    const acc = b.dataset.acc;
    if (acc === 'pago') { cerrar(); registrarPagoPendiente(r, alCambiar); return; }
    if (acc === 'forma') { cerrar(); cambiarFormaPendiente(r, alCambiar); return; }
    if (acc === 'clienta') { cerrar(); cambiarClientaPendiente(r, alCambiar); return; }
    if (acc === 'editar') {
      cerrar();
      cambiarPedido(pre ? { draft_id: r.id } : { order_id: r.id }, null, alCambiar);
      return;
    }
    b.disabled = true;
    const antes = b.textContent;
    b.textContent = 'Pasando a pedido…';
    try {
      const res = await api(`/admin/pagos/borrador/${encodeURIComponent(r.id)}/pedido`, {
        method: 'POST', body: JSON.stringify({ credito: acc === 'credito' }) });
      cerrar();
      flash(`${r.pedido} ya es el pedido ${res.pedido}${
        acc === 'credito' ? ', al crédito' : ', pendiente de pago'}`, 'ok');
      alCambiar();
    } catch (err) {
      b.disabled = false;
      b.textContent = antes;
      flash(err.message || 'No se pudo pasar a pedido', 'mal');
    }
  });
}

// Ailin (22/12): escribe "Andrea Pineda" en Nombre y quedaba todo como nombre.
// Si el apellido va vacío, se parte: 2 palabras = nombre + apellido; 3 = nombre +
// dos apellidos; 4 o más = dos nombres + el resto. Si escribe el apellido, se respeta.
function partirNombre(nombre, apellido) {
  const n = String(nombre || '').trim().replace(/\s+/g, ' ');
  const a = String(apellido || '').trim().replace(/\s+/g, ' ');
  const p = n ? n.split(' ') : [];
  if (a || p.length < 2) return { nombre: n, apellido: a };
  const cuantos = p.length >= 4 ? 2 : 1;
  return { nombre: p.slice(0, cuantos).join(' '), apellido: p.slice(cuantos).join(' ') };
}

// Las mayoristas nuevas piden con la cuenta compartida "invitado" y el pedido
// sale a nombre de Invitado (Ailin, 10/12). Aquí se le pone la clienta de
// verdad: el servidor cambia la clienta, el Nombre y el Teléfono de los
// detalles y el nombre de la dirección, sin perder el flete (en Shopify, al
// preliminar se le caía).
function cambiarClientaPendiente(r, alCambiar) {
  let elegida = null;
  let lista = [];
  let turno = 0;
  const { el, cerrar } = modal({
    titulo: `Cambiar clienta · ${r.pedido}`,
    sub: `Ahora: ${r.cliente || 'Sin clienta'}`,
    ok: 'Cambiar',
    cuerpo: `
      <div class="campo"><label for="cc-q">Buscar clienta</label>
        <input id="cc-q" type="search" autocomplete="off" placeholder="Nombre o teléfono" /></div>
      <div class="cc-lista" id="cc-lista"><p class="recibo-nota">Escriba al menos 2 letras o números.</p></div>
      <details class="cc-nueva" id="cc-nueva">
        <summary>No está: crear clienta nueva</summary>
        <div class="campo"><label for="cc-nom">Nombre</label><input id="cc-nom" autocomplete="off" /></div>
        <div class="campo"><label for="cc-ape">Apellido</label><input id="cc-ape" autocomplete="off" /></div>
        <div class="campo"><label for="cc-tel">Teléfono</label>
          <input id="cc-tel" type="tel" autocomplete="off" placeholder="+504 0000-0000" /></div>
        <label class="cc-may"><input type="checkbox" id="cc-may" ${r.mayoreo ? 'checked' : ''} /> Es mayorista</label>
        <button class="btn btn--ancho" id="cc-crear" type="button">Crear y elegir</button>
      </details>
      <!-- A una mayorista, el pedido hecho a precio de tienda pasa a precios de
           mayoreo (Ailin, 15/12). Solo aparece si la elegida es mayorista y el
           pedido todavía no es de mayoreo. -->
      <label class="cc-may" id="cc-amay" hidden>
        <input type="checkbox" id="cc-amay-chk" checked /> Pasar a precios de mayoreo</label>
      <small class="campo__nota" id="cc-amay-nota" hidden>Lo que ya tiene otro precio o no tiene precio de
        mayoreo se queda igual.${r.tipo === 'pedido' ? ' Si ya estaba pagado, queda saldo a favor de la clienta.' : ''}</small>
      <div class="aviso-caja aviso-caja--roja" id="cc-err" hidden></div>`,
  });
  const $q = el.querySelector('#cc-q');
  const caja = el.querySelector('#cc-lista');
  const aviso = el.querySelector('#cc-err');
  const avisar = (t) => { aviso.textContent = t || ''; aviso.hidden = !t; };
  const aMayoreo = () => !!(elegida && elegida.mayoreo && !r.mayoreo);
  const pintarMayoreo = () => {
    el.querySelector('#cc-amay').hidden = !aMayoreo();
    el.querySelector('#cc-amay-nota').hidden = !aMayoreo();
  };
  const pintarLista = () => {
    pintarMayoreo();
    if (!lista.length) {
      caja.innerHTML = '<p class="recibo-nota">No se encontró ninguna clienta con eso.</p>';
      return;
    }
    caja.innerHTML = lista.map((c, i) => `
      <button class="cc-fila" type="button" data-i="${i}" aria-pressed="${!!(elegida && elegida.id === c.id)}">
        <b>${esc(c.nombre)}</b>${c.mayoreo ? ' <span class="chip chip--may">Mayorista</span>' : ''}
        <small>${esc(c.telefono || 'sin teléfono')}</small>
      </button>`).join('');
  };
  let espera = null;
  $q.addEventListener('input', () => {
    clearTimeout(espera);
    const q = $q.value.trim();
    if (q.length < 2) {
      caja.innerHTML = '<p class="recibo-nota">Escriba al menos 2 letras o números.</p>';
      return;
    }
    espera = setTimeout(async () => {
      const yo = ++turno;
      caja.innerHTML = '<p class="recibo-nota">Buscando…</p>';
      try {
        const res = await api('/admin/caja/clientes?q=' + encodeURIComponent(q));
        if (yo !== turno) return;
        // La misma Invitado no sirve como clienta de verdad.
        lista = (res.clientes || []).filter((c) => !/^invitado\b/i.test(c.nombre || ''));
        pintarLista();
      } catch (err) {
        if (yo === turno) caja.innerHTML = `<p class="recibo-nota">${esc(err.message || 'No se pudo buscar')}</p>`;
      }
    }, 300);
  });
  caja.addEventListener('click', (ev) => {
    const f = ev.target.closest('[data-i]');
    if (!f) return;
    elegida = lista[Number(f.dataset.i)];
    avisar('');
    pintarLista();
  });
  el.querySelector('#cc-crear').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    const { nombre, apellido } = partirNombre(el.querySelector('#cc-nom').value,
                                              el.querySelector('#cc-ape').value);
    const telefono = el.querySelector('#cc-tel').value.trim();
    if (!nombre) { avisar('Escriba el nombre de la clienta'); return; }
    if (telefono.replace(/\D/g, '').length < 8) { avisar('Escriba el teléfono de la clienta'); return; }
    b.disabled = true; b.textContent = 'Creando…';
    try {
      const c = await api('/admin/caja/clientes', { method: 'POST', body: JSON.stringify({
        nombre, apellido, telefono, mayoreo: el.querySelector('#cc-may').checked }) });
      lista = [c];
      $q.value = c.nombre;
      if (c.existia && norm(c.nombre) !== norm([nombre, apellido].filter(Boolean).join(' '))) {
        // Ese teléfono ya es de otra clienta y Shopify no deja dos con el mismo
        // número: no se elige sola, que ella decida (Ailin, 15/12: #2362).
        elegida = null;
        pintarLista();
        avisar(`Ese teléfono ya es de ${c.nombre} en Shopify, y no puede haber dos clientas `
          + `con el mismo número. Si el pedido es de ${c.nombre}, tóquela en la lista; `
          + `si es otra persona, créela con su propio teléfono.`);
        return;
      }
      elegida = c;
      el.querySelector('#cc-nueva').open = false;
      pintarLista();
      avisar('');
    } catch (err) {
      avisar(err.message || 'No se pudo crear la clienta');
    } finally {
      b.disabled = false; b.textContent = 'Crear y elegir';
    }
  });
  const boton = el.querySelector('[data-ok]');
  boton.addEventListener('click', async () => {
    avisar('');
    if (!elegida) { avisar('Elija la clienta'); return; }
    boton.disabled = true;
    boton.textContent = 'Cambiando…';
    try {
      const mayoreo = aMayoreo() && el.querySelector('#cc-amay-chk').checked;
      if (mayoreo) boton.textContent = 'Cambiando a mayoreo…';
      const res = await api(`/admin/pagos/${r.tipo}/${encodeURIComponent(r.id)}/clienta`, {
        method: 'POST', body: JSON.stringify({ customer_id: elegida.id, mayoreo }) });
      cerrar();
      let dice = `${res.pedido || r.pedido} ahora es de ${res.cliente}`;
      if (res.mayoreo) {
        dice += res.repreciadas
          ? ` a precio de mayoreo: queda en ${L(res.total)}` : ', de mayoreo';
        if (res.a_favor > 0) dice += ` · ${L(res.a_favor)} a favor de la clienta`;
        if (res.entregadas) dice += ` · ${res.entregadas} ya ${res.entregadas === 1 ? 'entregado no cambió' : 'entregados no cambiaron'} de precio`;
      }
      flash(dice, 'ok');
      alCambiar();
    } catch (err) {
      boton.disabled = false;
      boton.textContent = 'Cambiar';
      avisar(err.message || 'No se pudo cambiar la clienta');
    }
  });
  setTimeout(() => $q.focus(), 80);
}

// La clienta marcó una forma y era otra (Ailin, 12/11). El servidor cambia los
// detalles, la nota y la etiqueta, y pone o quita la comisión del 5% del
// contra entrega con envío nacional, que va dentro del flete.
function cambiarFormaPendiente(r, alCambiar) {
  const formas = [['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta'],
                  ['efectivo', 'Efectivo'], ['contraentrega', 'Contra entrega'],
                  ['credito', 'Crédito']];
  const actual = String(r.pago || '').toLowerCase();
  let forma = /contra/.test(actual) ? 'contraentrega' : /cr[eé]dito/.test(actual) ? 'credito'
    : /transfer/.test(actual) ? 'transferencia' : /tarjeta/.test(actual) ? 'tarjeta'
    : /efectivo/.test(actual) ? 'efectivo' : '';
  const { el, cerrar } = modal({
    titulo: `Forma de pago · ${r.pedido}`,
    sub: `${r.cliente || 'Sin clienta'} · ahora: ${nombreDePago(r.pago) || 'sin forma de pago'}`,
    ok: 'Cambiar',
    cuerpo: `
      <div class="campo"><label>Nueva forma de pago</label><div class="fletes" id="cf-formas"></div></div>
      <p class="recibo-nota">Contra entrega con envío nacional lleva la comisión del 5%:
      se agrega sola al flete, y se quita si cambia a otra forma.</p>
      <div class="aviso-caja aviso-caja--roja" id="cf-err" hidden></div>`,
  });
  const pintar = () => {
    el.querySelector('#cf-formas').innerHTML = formas.map(([k, t]) => `<button class="flete-btn"
      type="button" data-forma="${k}" aria-pressed="${k === forma}">${t}</button>`).join('');
  };
  pintar();
  const aviso = el.querySelector('#cf-err');
  const avisar = (t) => { aviso.textContent = t || ''; aviso.hidden = !t; };
  el.addEventListener('click', (ev) => {
    const f = ev.target.closest('[data-forma]');
    if (f) { forma = f.dataset.forma; pintar(); }
  });
  const boton = el.querySelector('[data-ok]');
  boton.addEventListener('click', async () => {
    avisar('');
    if (!forma) { avisar('Elija la forma de pago'); return; }
    boton.disabled = true;
    boton.textContent = 'Cambiando…';
    try {
      const res = await api(`/admin/pagos/${r.tipo}/${encodeURIComponent(r.id)}/forma`, {
        method: 'POST', body: JSON.stringify({ forma }) });
      cerrar();
      const cambioTotal = Math.abs((res.total || 0) - r.total) > 0.005;
      flash(`${res.pedido || r.pedido}: ${res.forma}${
        cambioTotal ? ` · total ${L(res.total)}${res.comision ? ' con la comisión' : ''}` : ''}`, 'ok');
      alCambiar();
    } catch (err) {
      boton.disabled = false;
      boton.textContent = 'Cambiar';
      avisar(err.message || 'No se pudo cambiar la forma de pago');
    }
  });
}

function registrarPagoPendiente(r, alCambiar) {
  const formas = ['Transferencia', 'Efectivo', 'Tarjeta'];
  let forma = /transfer/i.test(r.pago) ? 'Transferencia'
    : /efectivo|contra/i.test(r.pago) ? 'Efectivo' : /tarjeta/i.test(r.pago) ? 'Tarjeta' : 'Transferencia';
  let banco = '';
  // Crédito que se usó solo para apartar (Ailin, #2081): al pagar, que deje de
  // decir crédito.
  const esCredito = /cr[eé]dito/i.test(r.pago || '');
  const { el, cerrar } = modal({
    titulo: `Registrar pago · ${r.pedido}`,
    sub: `${r.cliente || 'Sin clienta'} · falta ${L(r.saldo)}`,
    ok: 'Registrar pago',
    cuerpo: `${avisoDeExistencias(r)}
      <div class="campo"><label for="pp-monto">Monto</label>
        <input id="pp-monto" type="number" inputmode="decimal" step="0.01" min="0.01"
               value="${r.saldo.toFixed(2)}" /></div>
      <p class="recibo-nota" style="margin-top:-0.3rem">Si paga menos, queda como abono.${
        r.tipo === 'borrador' ? ' Al registrar el pago, el preliminar se convierte en pedido.' : ''}</p>
      <div class="campo"><label>Forma de pago</label><div class="fletes" id="pp-formas"></div></div>
      <div class="campo" id="pp-banco-campo"><label>Banco</label>
        <div class="fletes ped-bancos" id="pp-bancos"></div></div>
      ${esCredito ? `<label class="pp-apartar">
        <input type="checkbox" id="pp-apartado" />
        <span><b>Era solo para apartar</b><br>El pedido deja de decir crédito y queda
        con esta forma de pago.</span></label>` : ''}
      <div class="aviso-caja aviso-caja--roja" id="pp-err" hidden></div>`,
  });
  const pintarOpciones = () => {
    el.querySelector('#pp-formas').innerHTML = formas.map((f) => `<button class="flete-btn"
      type="button" data-forma="${f}" aria-pressed="${f === forma}">${f}</button>`).join('');
    el.querySelector('#pp-banco-campo').hidden = forma !== 'Transferencia';
    el.querySelector('#pp-bancos').innerHTML = BANCOS.map((x) => `<button class="flete-btn"
      type="button" data-banco="${esc(x)}" aria-pressed="${x === banco}">${esc(x)}</button>`).join('');
  };
  pintarOpciones();
  const aviso = el.querySelector('#pp-err');
  const avisar = (t) => { aviso.textContent = t || ''; aviso.hidden = !t; };
  el.addEventListener('click', (ev) => {
    const f = ev.target.closest('[data-forma]');
    const b = ev.target.closest('[data-banco]');
    if (f) { forma = f.dataset.forma; if (forma !== 'Transferencia') banco = ''; pintarOpciones(); }
    if (b) { banco = b.dataset.banco; pintarOpciones(); }
  });
  const boton = el.querySelector('[data-ok]');
  boton.addEventListener('click', async () => {
    avisar('');
    const monto = Math.round(Number(el.querySelector('#pp-monto').value) * 100) / 100;
    if (!(monto > 0)) { avisar('Ponga cuánto pagó'); return; }
    if (monto > r.saldo + 0.005) { avisar(`Solo falta pagar ${L(r.saldo)}`); return; }
    if (forma === 'Transferencia' && !banco) { avisar('Elija el banco de la transferencia'); return; }
    boton.disabled = true;
    boton.textContent = 'Registrando…';
    try {
      const res = await api(`/admin/pagos/${r.tipo}/${encodeURIComponent(r.id)}`, {
        method: 'POST', body: JSON.stringify({
          monto, forma, banco,
          apartado: !!(el.querySelector('#pp-apartado') || {}).checked }) });
      const numero = res.pedido || r.pedido;
      const aviso = res.saldo > 0 ? `${numero}: abono registrado, falta ${L(res.saldo)}`
                                  : `${numero} quedó pagado`;
      alCambiar();
      // Al cobrar, lo siguiente es mandarle el recibo a la clienta: se abre de
      // una vez, sin ir a buscar la venta en la lista (Ailin, 21/12).
      if (res.order_id) {
        boton.textContent = 'Armando el recibo…';
        try {
          const rr = await api(`/admin/caja/ventas/${encodeURIComponent(res.order_id)}/recibo`,
                               { method: 'POST' });
          if (rr.recibo) {
            cerrar();
            ventaEnMano = { recibo: rr.recibo, total: r.total, name: numero, telefono: r.telefono,
                            nombreCliente: r.cliente, ensayo: false, cotizacion: false };
            accionesDeRecibo({ numero, cliente: r.cliente, total: r.total,
                               telefono: r.telefono, order_id: res.order_id });
            flash(aviso, 'ok');
            return;
          }
        } catch (_) { /* el pago ya quedó: el recibo se puede abrir desde Ventas */ }
      }
      cerrar();
      flash(aviso, 'ok');
    } catch (err) {
      boton.disabled = false;
      boton.textContent = 'Registrar pago';
      // El aviso va dentro del modal: el flash de atrás queda tapado.
      avisar(err.message || 'No se pudo registrar el pago');
    }
  });
  setTimeout(() => el.querySelector('#pp-monto').select(), 80);
}

// ── Cambiar lo que lleva un pedido ya hecho ─────────────────────────────────
// Lo que más ha pedido la dueña: la clienta se arrepiente de algo o se lleva uno
// más, y hasta ahora había que anular la venta y rehacerla con el inventario ya
// descontado. Shopify deja corregir el pedido, con un límite: lo que ya salió de
// la tienda no se quita desde aquí (eso es una devolución, no una corrección).

// Encendido el 16/10/2026, cuando la app tomó el permiso `write_order_edits`.
// Probado contra Shopify de punta a punta: quitar devuelve la unidad al
// inventario, agregar la descuenta, y el total del pedido se recalcula.
const EDITAR_PEDIDOS = true;
async function cambiarPedido(v, cerrarRecibo, alGuardar) {
  // Un preliminar se edita por otro lado (no es un pedido todavía), pero con la
  // misma ventana (Ailin, 11/11).
  const base = v.draft_id ? `/admin/caja/preliminares/${encodeURIComponent(v.draft_id)}`
    : `/admin/caja/ventas/${encodeURIComponent(v.order_id)}`;
  flash('Buscando el pedido…');
  let ped;
  try {
    ped = await api(`${base}/editable`);
  } catch (err) {
    flash(err.message || 'No se pudo abrir el pedido', 'mal');
    return;
  }
  if (!ped.se_puede) {
    flash(v.draft_id ? 'Ese pedido preliminar ya se completó: búsquelo como pedido'
      : 'Ese pedido está anulado: ya no se puede cambiar', 'mal');
    return;
  }

  // Lo que ya estaba (con la cantidad que va quedando) y lo que se suma ahora.
  const lineas = (ped.lineas || []).map((l) => ({ ...l, queda: l.cantidad }));
  const nuevos = [];
  // Lo que no está en el catálogo, igual que en la venta (Ailin, 14/11).
  let persAbierto = false;
  const totalAntes = ped.total || 0;
  const sumaOriginal = lineas.reduce((s, l) => s + l.precio * l.cantidad, 0);

  // El flete se olvida seguido al cobrar (Ailin, 6/11): aquí se pone o se
  // cambia. Si el que tiene no es uno de los de siempre, sale como opción.
  const fleteAntes = { titulo: (ped.flete && ped.flete.titulo) || '',
                       monto: (ped.flete && Number(ped.flete.monto)) || 0 };
  const opcionesFlete = FLETES.map((f) => ({ t: f.t, titulo: f.titulo || '', monto: f.monto }));
  if (fleteAntes.monto > 0 && !opcionesFlete.some((f) => f.monto === fleteAntes.monto)) {
    opcionesFlete.push({ t: fleteAntes.titulo || 'Actual', titulo: fleteAntes.titulo,
                         monto: fleteAntes.monto });
  }
  // Monto a mano para los express (Ailin, 12/12); null = el de la opción.
  let montoPropio = null;
  let flete = opcionesFlete.find((f) => f.monto === fleteAntes.monto) || opcionesFlete[0];
  // Envío gratis (en 0 pero con nombre): sale su opción con el 0 escrito.
  const gratis = fleteAntes.monto === 0 && fleteAntes.titulo
    && opcionesFlete.find((f) => f.monto > 0 && f.titulo === fleteAntes.titulo);
  if (gratis) { flete = gratis; montoPropio = 0; }
  // Un 0 escrito a mano también vale (Ailin, 19/12, #D1610): es dejarlo sin flete.
  const montoFlete = () => (flete.monto > 0 && montoPropio !== null ? montoPropio : flete.monto);
  const cambioFlete = () => Math.abs(montoFlete() - fleteAntes.monto) > 0.009;

  // A un pedido de mayoreo lo que se agrega va a precio de mayorista; el que
  // no tiene precio de mayoreo va al de tienda, igual que al cobrar.
  const precioParaAgregar = (p) => (ped.mayoreo && p.precio_mayoreo != null
    ? Number(p.precio_mayoreo) : Number(p.precio)) || 0;

  const diferencia = () => {
    const ahora = lineas.reduce((s, l) => s + l.precio * l.queda, 0)
      + nuevos.reduce((s, x) => s + x.precio * x.cantidad, 0)
      + montoFlete() - fleteAntes.monto;
    return Math.round((ahora - sumaOriginal) * 100) / 100;
  };
  // La dirección de envío se corrige aquí mismo (Ailin, 8/12, #2193). Vacía
  // no cuenta como cambio: Shopify no deja un pedido sin dirección.
  const dirAntes = (ped.direccion || '').trim();
  let dir = dirAntes;
  const cambioDir = () => dir.trim() !== '' && dir.trim() !== dirAntes;
  // El comentario del pedido (Ailin, 15/12): va a las notas de Shopify, debajo
  // del resumen para empacar. Vacío sí cuenta: así se borra.
  const notaAntes = (ped.nota || '').trim();
  let nota = notaAntes;
  const cambioNota = () => nota.trim() !== notaAntes;
  const hayCambios = () => lineas.some((l) => l.queda !== l.cantidad) || nuevos.length > 0
    || cambioFlete() || cambioDir() || cambioNota();

  const filaLinea = (l, i) => {
    // Una gift card vendida ya está activa: no se toca aquí, se anula en el panel.
    const gift = !l.variant_id && /^gift card/i.test(l.nombre || '');
    // Lo ya entregado no se puede quitar: el menos se para ahí.
    const piso = gift ? l.cantidad : l.cantidad - l.quitables;
    return `
      <div class="ed-li">
        ${l.imagen ? `<img src="${esc(l.imagen)}" alt="" class="ed-li__img" />`
                   : '<div class="ed-li__img ed-li__img--no"></div>'}
        <div class="ed-li__txt">
          <b>${esc(l.nombre)}</b>
          ${l.variante ? `<span class="ed-li__var">${esc(l.variante)}</span>` : ''}
          <span class="ed-li__pre">${L(l.precio)} c/u</span>
          ${gift ? '<span class="ed-li__fijo">Gift card: si hay que devolverla, se anula desde Gift cards en el panel</span>'
          : piso > 0 ? `<span class="ed-li__fijo">${piso} ya ${piso === 1 ? 'entregada' : 'entregadas'}:
            ${piso === 1 ? 'esa no' : 'esas no'} se puede${piso === 1 ? '' : 'n'} quitar desde aquí</span>` : ''}
          ${l.queda !== l.cantidad ? `<span class="ed-li__cambio">antes ${l.cantidad}</span>` : ''}
        </div>
        ${gift ? `<div class="ed-cant"><b>${l.queda}</b></div>` : `<div class="ed-cant">
          <button type="button" data-menos="${i}" ${l.queda <= piso ? 'disabled' : ''}>−</button>
          <b>${l.queda}</b>
          <button type="button" data-mas="${i}">+</button>
        </div>`}
      </div>`;
  };

  const filaNueva = (x, i) => `
    <div class="ed-li ed-li--nuevo">
      ${x.imagen ? `<img src="${esc(x.imagen)}" alt="" class="ed-li__img" />`
                 : '<div class="ed-li__img ed-li__img--no"></div>'}
      <div class="ed-li__txt">
        <b>${esc(x.nombre)}</b>
        ${x.variante ? `<span class="ed-li__var">${esc(x.variante)}</span>` : ''}
        <span class="ed-li__pre">${L(x.precio)} c/u</span>
        <span class="ed-li__nuevo">se agrega ahora</span>
      </div>
      <div class="ed-cant">
        <button type="button" data-nmenos="${i}">−</button>
        <b>${x.cantidad}</b>
        <button type="button" data-nmas="${i}">+</button>
      </div>
    </div>`;

  const pie = () => {
    const d = diferencia();
    const nuevoTotal = Math.round((totalAntes + d) * 100) / 100;
    if (!hayCambios()) {
      return `<div class="ed-tot"><span>Total</span><b>${L(totalAntes)}</b></div>`;
    }
    // Si ya estaba pagado, el cambio deja saldo o deja plata a favor, y eso se
    // dice antes de guardar: nadie se entera después.
    let aviso = '';
    if (d > 0.009) {
      aviso = ped.pagado
        ? `<p class="ed-aviso">Queda debiendo ${L(d)} más.</p>`
        : `<p class="ed-aviso">El pedido sube ${L(d)}.</p>`;
    } else if (d < -0.009) {
      aviso = ped.pagado
        ? `<p class="ed-aviso ed-aviso--ojo">Quedan ${L(-d)} a favor de la clienta.
           Esa plata se le devuelve desde Shopify: aquí no se reembolsa sola.</p>`
        : `<p class="ed-aviso">El pedido baja ${L(-d)}.</p>`;
    }
    return `
      <div class="ed-tot"><span>Antes</span><span>${L(totalAntes)}</span></div>
      <div class="ed-tot ed-tot--fuerte"><span>Queda en</span><b>${L(nuevoTotal)}</b></div>
      ${aviso}`;
  };

  const cuerpo = () => `
    <!-- Ailin la buscó aquí (11/12): los mayoristas nuevos entran como Invitado. -->
    <div class="campo ed-clienta">
      <label>Clienta</label>
      <button class="btn btn--ancho" data-edclienta type="button">${
        esc(ped.cliente || v.cliente || 'Sin clienta')} · cambiar</button>
    </div>
    <div class="ed-lista">
      ${lineas.map(filaLinea).join('')}
      ${nuevos.map(filaNueva).join('')}
    </div>
    <div class="campo ed-buscar">
      <label for="ed-q">Agregar un producto${ped.mayoreo ? ' (precio de mayoreo)' : ''}</label>
      <input id="ed-q" placeholder="Nombre del producto" autocomplete="off" />
      <div class="ed-res" id="ed-res"></div>
      ${persAbierto ? `
      <div class="ed-pers">
        <input id="ed-pers-desc" placeholder="Descripción (lo que no está en el catálogo)" />
        <div class="ed-pers__fila">
          <input id="ed-pers-precio" type="number" inputmode="decimal" step="0.01" min="0" placeholder="Precio" />
          <input id="ed-pers-cant" type="number" inputmode="numeric" min="1" value="1" aria-label="Cantidad" />
          <button type="button" class="btn" data-pers-ok>Agregar</button>
        </div>
      </div>` : `
      <button type="button" class="li-manual ed-pers-abrir" data-pers-abrir>${svg(IC.mas, 2)} Agregar personalizado</button>`}
    </div>
    <div class="campo ed-flete">
      <label>Flete</label>
      <div class="fletes">
        ${opcionesFlete.map((f, i) => `<button class="flete-btn" data-edflete="${i}" type="button"
          aria-pressed="${f === flete}">${esc(f.t)}${
            f.monto ? `<b>${L(f.monto)}</b>` : ''}</button>`).join('')}
      </div>
      ${flete.monto > 0 ? `
      <label for="ed-flete-monto" style="margin-top:0.6rem">Monto del flete</label>
      <input id="ed-flete-monto" type="text" inputmode="decimal" value="${montoFlete()}" />
      <small class="campo__nota">Cámbielo si es express o cuesta distinto.</small>` : ''}
    </div>
    <div class="campo ed-dir">
      <label for="ed-dir">Dirección de envío</label>
      <textarea id="ed-dir" rows="3" maxlength="300"
        placeholder="Colonia, calle, puntos de referencia">${esc(dir)}</textarea>
    </div>
    <div class="campo ed-dir">
      <label for="ed-nota">Notas del pedido</label>
      <textarea id="ed-nota" rows="2" maxlength="500"
        placeholder="Comentario para el pedido (opcional)">${esc(nota)}</textarea>
    </div>
    ${ped.pagado ? '' : `
    <!-- Aquí es donde Ailin la buscó (12/11): no en el menú de Pendientes. -->
    <div class="campo ed-forma">
      <label>Forma de pago</label>
      <button class="btn btn--ancho" data-edforma type="button">${
        esc(nombreDePago(ped.pago) || 'Sin forma de pago')} · cambiar</button>
    </div>`}
    ${pie()}`;

  const { el, cerrar } = modal({
    titulo: 'Editar pedido',
    sub: `${ped.numero}${ped.cliente ? ' · ' + ped.cliente : ''}`,
    ok: 'Guardar los cambios',
    cuerpo: `<div class="modal__lista" id="ed-cuerpo">${cuerpo()}</div>`,
  });

  // Mientras se escribe en el buscador no se repinta todo: se perdería el foco.
  const repintar = () => {
    const q = el.querySelector('#ed-q');
    const texto = q ? q.value : '';
    el.querySelector('#ed-cuerpo').innerHTML = cuerpo();
    const nuevoQ = el.querySelector('#ed-q');
    if (texto) { nuevoQ.value = texto; mostrarResultados(texto); }
    el.querySelector('[data-ok]').disabled = !hayCambios();
  };
  el.querySelector('[data-ok]').disabled = true;

  function mostrarResultados(texto) {
    const caja = el.querySelector('#ed-res');
    if (!caja) return;
    const q = (texto || '').trim();
    if (q.length < 2) { caja.innerHTML = ''; return; }
    const hallados = buscarProductos(q).slice(0, 8);
    caja.innerHTML = hallados.length
      ? hallados.map((p, i) => `
        <button type="button" class="ed-res__it" data-res="${i}">
          <span class="ed-res__nm">${esc(p.producto)}${
            p.variante ? ` <span class="ed-li__var">${esc(p.variante)}</span>` : ''}</span>
          <span class="ed-res__pr">${L(precioParaAgregar(p))}${
            ped.mayoreo && p.precio_mayoreo == null ? ' · sin precio de mayoreo' : ''}${
            p.disponible ? '' : ' · agotado'}</span>
        </button>`).join('')
      : '<p class="ed-res__no">No se encontró nada con eso.</p>';
    caja._hallados = hallados;
  }

  // Al soltar el monto del flete se repinta: el pie dice cuánto queda el pedido.
  el.addEventListener('change', (ev) => { if (ev.target.id === 'ed-flete-monto') repintar(); });
  el.addEventListener('input', (ev) => {
    if (ev.target.id === 'ed-q') mostrarResultados(ev.target.value);
    if (ev.target.id === 'ed-flete-monto') {
      const v = num(ev.target.value);
      montoPropio = /\d/.test(ev.target.value) ? v : null;
      el.querySelector('[data-ok]').disabled = !hayCambios();
    }
    if (ev.target.id === 'ed-dir') {
      // Sin repintar (se perdería el foco): solo se habilita el botón.
      dir = ev.target.value;
      el.querySelector('[data-ok]').disabled = !hayCambios();
    }
    if (ev.target.id === 'ed-nota') {
      nota = ev.target.value;
      el.querySelector('[data-ok]').disabled = !hayCambios();
    }
  });

  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.edclienta !== undefined) {
      // Igual que la forma de pago: se guarda aparte y recarga el pedido.
      if (hayCambios()) { flash('Primero guarde los cambios del pedido', 'mal'); return; }
      cerrar();
      if (cerrarRecibo) cerrarRecibo();
      cambiarClientaPendiente({
        tipo: v.draft_id ? 'borrador' : 'pedido', id: v.draft_id || v.order_id,
        pedido: ped.numero, cliente: ped.cliente || v.cliente, mayoreo: !!ped.mayoreo,
      }, () => { if (alGuardar) alGuardar(); });
    } else if (b.dataset.edforma !== undefined) {
      // La forma de pago se guarda aparte (cambia el flete por la comisión):
      // si hay cambios sin guardar, se perderían al recargar el pedido.
      if (hayCambios()) { flash('Primero guarde los cambios del pedido', 'mal'); return; }
      cerrar();
      cambiarFormaPendiente({
        tipo: v.draft_id ? 'borrador' : 'pedido', id: v.draft_id || v.order_id,
        pedido: ped.numero, cliente: ped.cliente, total: ped.total, pago: ped.pago,
      }, () => { if (alGuardar) alGuardar(); });
    } else if (b.dataset.persAbrir !== undefined) {
      persAbierto = true;
      repintar();
      el.querySelector('#ed-pers-desc').focus();
    } else if (b.dataset.persOk !== undefined) {
      const desc = el.querySelector('#ed-pers-desc').value.trim();
      const precio = Number(el.querySelector('#ed-pers-precio').value);
      const cant = Math.max(1, Math.floor(Number(el.querySelector('#ed-pers-cant').value) || 1));
      if (!desc) { el.querySelector('#ed-pers-desc').focus(); return; }
      if (el.querySelector('#ed-pers-precio').value === '' || !(precio >= 0)) {
        el.querySelector('#ed-pers-precio').focus(); return;
      }
      nuevos.push({ manual: true, nombre: desc, variante: '', imagen: '', precio, cantidad: cant });
      persAbierto = false;
      repintar();
    } else if (b.dataset.edflete !== undefined) {
      flete = opcionesFlete[+b.dataset.edflete] || flete;
      montoPropio = null;
      repintar();
    } else if (b.dataset.menos !== undefined) {
      const l = lineas[+b.dataset.menos];
      const piso = l.cantidad - l.quitables;
      if (l.queda > piso) { l.queda -= 1; repintar(); }
    } else if (b.dataset.mas !== undefined) {
      const l = lineas[+b.dataset.mas];
      l.queda += 1; repintar();
    } else if (b.dataset.nmenos !== undefined) {
      const i = +b.dataset.nmenos;
      nuevos[i].cantidad -= 1;
      if (nuevos[i].cantidad <= 0) nuevos.splice(i, 1);
      repintar();
    } else if (b.dataset.nmas !== undefined) {
      nuevos[+b.dataset.nmas].cantidad += 1; repintar();
    } else if (b.dataset.res !== undefined) {
      const p = (el.querySelector('#ed-res')._hallados || [])[+b.dataset.res];
      if (!p) return;
      const ya = nuevos.find((x) => x.variant_id === p.variant_id);
      if (ya) ya.cantidad += 1;
      else {
        nuevos.push({ variant_id: p.variant_id, nombre: p.producto,
                      variante: p.variante || '', imagen: p.imagen || '',
                      precio: precioParaAgregar(p), cantidad: 1 });
      }
      el.querySelector('#ed-q').value = '';
      repintar();
    }
  });

  el.querySelector('[data-ok]').addEventListener('click', async () => {
    if (!hayCambios()) return;
    const boton = el.querySelector('[data-ok]');
    boton.disabled = true;
    boton.textContent = 'Guardando…';
    const cuerpoEnvio = {
      cambios: lineas.filter((l) => l.queda !== l.cantidad)
        .map((l) => ({ line_item_id: l.id, cantidad: l.queda })),
      agregar: nuevos.map((x) => (x.manual
        ? { titulo: x.nombre, precio: x.precio, cantidad: x.cantidad }
        : { variant_id: x.variant_id, cantidad: x.cantidad })),
    };
    if (cambioFlete()) {
      // "Sin flete" va sin nombre (entrega en tienda); Local o Nacional en 0
      // conservan el nombre: es envío gratis (Ailin, 19/12).
      cuerpoEnvio.flete = { monto: montoFlete(),
        titulo: flete.monto > 0 ? (flete.titulo || fleteAntes.titulo || 'Envío') : '' };
    }
    if (cambioDir()) cuerpoEnvio.direccion = dir.trim();
    if (cambioNota()) cuerpoEnvio.nota = nota.trim();
    try {
      const r = await api(`${base}/editar`,
                          { method: 'POST', body: JSON.stringify(cuerpoEnvio) });
      cerrar();
      if (cerrarRecibo) cerrarRecibo();
      if (alGuardar) alGuardar();
      let dice = `${r.numero || ped.numero} quedó en ${L(r.total)}`;
      if (r.solo_direccion || r.solo_nota || ((cambioDir() || cambioNota())
          && !cuerpoEnvio.cambios.length && !cuerpoEnvio.agregar.length && !cuerpoEnvio.flete)) {
        const que = [cambioDir() && 'Dirección', cambioNota() && 'Nota'].filter(Boolean).join(' y ');
        flash(`${que} de ${r.numero || ped.numero} ${cambioDir() && cambioNota() ? 'guardadas' : 'guardada'}`, 'ok');
        return;
      }
      if (r.pendiente > 0) dice += ` · queda debiendo ${L(r.pendiente)}`;
      else if (r.a_favor > 0) dice += ` · ${L(r.a_favor)} a favor de la clienta`;
      flash(dice, 'ok');
    } catch (err) {
      boton.disabled = false;
      boton.textContent = 'Guardar los cambios';
      // Si algo se agotó mientras tanto, se dice cuál y cuánto queda, igual
      // que al cobrar.
      const falto = (err.status === 409 && err.detalle && err.detalle.agotados) || [];
      flash(falto.length
        ? 'Se agotaron: ' + falto.map((a) => `${a.title} (quedan ${a.disponible})`).join(', ')
        : (err.message || 'No se pudo cambiar el pedido'), 'mal');
    }
  });

  setTimeout(() => { const q = el.querySelector('#ed-q'); if (q) q.focus(); }, 80);
}

// Vuelve a poner en la caja una cotización: los mismos productos, la misma
// clienta y el mismo descuento o flete, listos para cambiar lo que haga falta y
// cobrar. Es lo que pidió la dueña: le confirman el presupuesto y lo cobra sin
// volver a armarlo.
async function retomarCotizacion(c, cerrar) {
  if (estado.venta.length
      && !confirm('Se va a reemplazar la venta que está armada por esta cotización. ¿Seguimos?')) {
    return;
  }
  let r;
  try {
    r = await api('/admin/caja/cotizaciones/' + encodeURIComponent(c.recibo));
  } catch (err) {
    flash(err.message || 'No se pudo abrir la cotización', 'mal');
    return;
  }
  if (!aplicarArmado(r.armado)) {
    flash('Esa cotización no se puede retomar', 'mal');
    return;
  }
  intentoActual = '';          // es una venta nueva, no el reintento de otra
  ventaEnMano = null;
  estado.resultado = null;
  estado.error = '';
  if (cerrar) cerrar();
  pintar();
  flash(`${r.numero || 'Cotización'} puesta en la caja`, 'ok');
}

// Las mismas acciones de la pantalla de venta cobrada, para una venta vieja.
function accionesDeRecibo(v, cotizacion = null) {
  // Una cotización no es un recibo: los botones lo dicen con sus palabras, que
  // es lo que pidió la dueña ("dice enviar recibo y estoy cotizando").
  const esCot = !!(laVenta() && laVenta().cotizacion);
  const QUE = esCot ? 'la cotización' : 'el recibo';
  const fondo = document.createElement('div');
  fondo.className = 'modal-fondo';
  fondo.innerHTML = `
    <div class="modal modal--recibo" role="dialog" aria-modal="true"
         aria-label="${esCot ? 'Cotización' : 'Recibo'}">
      <div class="modal__agarre"></div>
      <div class="modal__cab">
        <div style="flex:1">
          <h2>${esc(v.numero)}</h2>
          <p>${esc(v.cliente || 'Sin clienta')} · ${L(v.total)}</p>
        </div>
        <button class="modal__x" type="button" aria-label="Cerrar">×</button>
      </div>
      <div class="modal__lista">
        <div class="recibo-previa recibo-previa--cargando" id="recibo-previa">${esqueletoRecibo()}</div>
        <div class="recibo-acciones">
          <p class="recibo-acciones__tit">¿Qué quiere hacer con ${QUE}?</p>
          ${cotizacion ? `<button class="btn btn--pink btn--ancho" data-accion="retomar"
            type="button">Pasar esta cotización a la caja</button>
            <p class="recibo-nota">Se cargan los mismos productos y la misma clienta;
            después se puede cambiar lo que sea y cobrar.</p>` : ''}
          <button class="btn btn--wa btn--ancho" data-accion="recibo-img" type="button">
            ${svg(IC.whatsapp, 0)} ${sePuedeCompartirArchivo()
              ? `Mandar ${QUE} por WhatsApp` : `Bajar la imagen de ${QUE}`}</button>
          ${botonTicket()}
          ${v.telefono ? `<button class="btn btn--ancho btn--wa-suave" data-accion="recibo-wa-directo"
            type="button">${svg(IC.whatsapp, 0)} Mandar el enlace a su WhatsApp</button>
            <p class="recibo-nota">Abre el chat de la clienta aunque no esté guardada, con el
            enlace listo para enviar. Para mandar la foto sí hay que guardarla:</p>
            <button class="btn btn--ancho btn--wa-suave" data-accion="guardar-contacto"
            type="button">Guardar el contacto de la clienta</button>` : ''}
          <div class="recibo-acciones__fila">
            <button class="btn" data-accion="recibo-ver" type="button">Ver ${QUE}</button>
            <button class="btn" data-accion="recibo-copiar" type="button">Copiar el enlace</button>
          </div>
          ${EDITAR_PEDIDOS && !esCot && !v.ensayo && v.order_id ? `
            <button class="btn btn--ancho" data-accion="cambiar-pedido" type="button"
              style="margin-top:0.7rem">Editar pedido</button>
            <p class="recibo-nota">Para cuando la clienta se arrepiente, se lleva
            algo más o falta el flete. Lo que se quita vuelve al inventario.</p>
            <button class="btn btn--ancho" data-accion="empaque" type="button" hidden>Cambiar el empaque</button>` : ''}
        </div>
      </div>
    </div>`;
  document.body.appendChild(fondo);
  const cerrar = () => { fondo.remove(); ventaEnMano = null; };
  fondo.querySelector('.modal__x').addEventListener('click', cerrar);
  previsualizarRecibo();
  fondo.addEventListener('click', (e) => {
    const b = e.target.closest('[data-accion]');
    if (!b) return;
    switch (b.dataset.accion) {
      case 'recibo-img': mandarReciboEnImagen(); break;
      case 'ticket-usb': imprimirTicket(); break;
      case 'cambiar-pedido': cambiarPedido(v, cerrar); break;
      case 'empaque': cambiarEmpaque(v, b); break;
      case 'guardar-contacto': guardarContacto(); break;
      case 'recibo-wa-directo': mandarReciboAlNumero(); break;
      case 'retomar': retomarCotizacion(cotizacion, cerrar); break;
      case 'recibo-ver': window.open(urlRecibo(), '_blank', 'noopener'); break;
      case 'recibo-copiar':
        navigator.clipboard.writeText(urlRecibo())
          .then(() => flash('Enlace copiado', 'ok')).catch(() => {});
        break;
    }
  });
}

// Regalo o normal, cuando la clienta cambia de idea (Ailin, 21/12: #2549). El
// botón dice lo que va a hacer según lo que tiene el recibo.
function pintarBotonEmpaque(regalo) {
  const b = document.querySelector('[data-accion="empaque"]');
  if (!b) return;
  b.hidden = false;
  b.dataset.regalo = regalo ? '1' : '';
  b.textContent = regalo ? 'Quitar empaque de regalo' : 'Poner empaque de regalo';
}

async function cambiarEmpaque(v, b) {
  const regalo = !b.dataset.regalo;
  if (!confirm(regalo ? `¿Empacar ${v.numero} de regalo?` : `¿Quitar el empaque de regalo a ${v.numero}?`)) return;
  b.disabled = true;
  const antes = b.textContent;
  b.textContent = 'Cambiando…';
  try {
    await api(`/admin/caja/ventas/${encodeURIComponent(v.order_id)}/empaque`, {
      method: 'POST', body: JSON.stringify({ regalo }) });
    // El recibo guardado se pone al día y se vuelve a dibujar.
    const r = laVenta();
    const res = await api(`/admin/caja/ventas/${encodeURIComponent(v.order_id)}/recibo`, { method: 'POST' });
    if (r) { r.recibo = res.recibo; r.imagen = null; }
    const caja = document.getElementById('recibo-previa');
    if (caja) { caja.classList.add('recibo-previa--cargando'); caja.innerHTML = esqueletoRecibo(); }
    previsualizarRecibo();
    flash(regalo ? 'Ahora va con empaque de regalo' : 'Ahora va con empaque normal', 'ok');
  } catch (err) {
    b.textContent = antes;
    flash(err.message || 'No se pudo cambiar el empaque', 'mal');
  } finally {
    b.disabled = false;
  }
}

// El recibo a la vista antes de mandarlo: es la MISMA imagen que se va a
// mandar, no una aproximación, y queda guardada para no dibujarla dos veces.
async function previsualizarRecibo() {
  const caja = document.getElementById('recibo-previa');
  const r = laVenta();
  if (!caja || !r || !r.recibo) return;
  try {
    const datos = await (await fetch(`${API}/recibo/${encodeURIComponent(r.recibo)}`)).json();
    if ('regalo' in datos) pintarBotonEmpaque(!!datos.regalo);
    const hojas = await dibujarRecibo(datos);
    if (!hojas.length) throw new Error('sin imagen');
    if (laVenta() !== r) return;          // cerraron y abrieron otra mientras tanto
    r.imagen = hojas;
    caja.innerHTML = '';
    caja.classList.remove('recibo-previa--cargando');
    hojas.forEach((png) => {
      const img = document.createElement('img');
      img.alt = 'Recibo';
      img.src = URL.createObjectURL(png);
      img.addEventListener('load', () => setTimeout(() => URL.revokeObjectURL(img.src), 60000));
      caja.appendChild(img);
    });
  } catch (_) {
    caja.classList.remove('recibo-previa--cargando');
    caja.innerHTML = '<div class="vacio">No se pudo mostrar, '
      + 'pero igual se puede mandar.</div>';
  }
}

// ── El recibo como imagen ────────────────────────────────────────────────────
// Adjuntar un archivo a WhatsApp desde el navegador solo se puede por el menú
// de compartir del propio teléfono. Donde no existe (una computadora), se baja
// la imagen para adjuntarla a mano.
function sePuedeCompartirArchivo() {
  try {
    return !!(navigator.canShare && navigator.share
      && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] }));
  } catch (_) { return false; }
}

// Dibuja el recibo y devuelve las hojas en PNG, al doble de resolución para que
// se lea cuando WhatsApp lo comprima. Son varias hojas cuando la venta es larga:
// una sola imagen larguísima WhatsApp la achica hasta volverla ilegible.
const HOJA_ANCHO = 420;
const HOJA_ALTO_MAX = 920;      // más que esto, se parte en otra hoja
const MARGEN = 26;
const FOTO = 34;                // la miniatura del producto

async function dibujarRecibo(d) {
  const logo = await cargarImagen('/img/logo.png');
  // Las fotos se piden con crossOrigin o el lienzo queda "contaminado" y no se
  // puede exportar; si alguna no carga, esa línea va sin foto y ya.
  const fotos = await Promise.all((d.items || [])
    .map((it) => (it.imagen ? cargarImagen(it.imagen, true) : Promise.resolve(null))));

  const medidor = document.createElement('canvas').getContext('2d');
  medidor.font = '600 13px Montserrat, sans-serif';
  const anchoNombre = HOJA_ANCHO - MARGEN * 2 - FOTO - 8 - 86;
  const items = (d.items || []).map((it, i) => {
    const ls = partirTexto(medidor, it.nombre, anchoNombre);
    return { ...it, foto: fotos[i], lineas: ls,
             alto: Math.max(FOTO + 10, 18 + ls.length * 16) };
  });

  const hayDesc = d.descuento && d.descuento.monto > 0;
  const conFlete = d.flete && d.flete.monto > 0;
  const conComision = d.comision && d.comision.monto > 0;
  // + PAGO (no en la cotización) + PRECIOS + ENTREGA + EMPAQUE (los recibos de
  // antes del 7/12 no lo traen y no se inventa).
  const cuantosDatos = 1 + (d.cliente ? 1 : 0) + (d.cotizacion ? 0 : 1) + 1
                     + (tipoDeEntrega(d) ? 1 : 0) + ('regalo' in d ? 1 : 0);
  // La dirección de envío va a lo ancho, debajo de los datos: es larga.
  medidor.font = '600 12px Montserrat, sans-serif';
  const dirLineas = d.direccion
    ? partirTexto(medidor, d.direccion, HOJA_ANCHO - MARGEN * 2, 3) : [];
  const altoCabecera = 150 + (d.ensayo ? 16 : 0) + Math.ceil(cuantosDatos / 2) * 38 + 36
                     + (dirLineas.length ? 18 + dirLineas.length * 16 + 6 : 0);
  const altoCierre = 22 + ((hayDesc || conFlete || conComision ? 1 : 0) + (hayDesc ? 1 : 0)
                    + (conFlete ? 1 : 0) + (conComision ? 1 : 0)) * 22
                   + 56 + (d.recibido ? 44 : 0) + 136
                   + (filasDePago(d).length + filasGift(d).length) * 22
                   + (d.pendiente > 0 ? 56 : 0)
                   + (d.cotizacion ? 0 : 30);   // el estado del pago

  // Se reparten los productos en hojas: la primera lleva la cabecera y la
  // última los totales, así que cada una tiene su propio espacio disponible.
  const hojas = [];
  let actual = [];
  for (const it of items) {
    const primera = hojas.length === 0;
    const disponible = HOJA_ALTO_MAX - (primera ? altoCabecera : 110) - 40;
    const usado = actual.reduce((n, x) => n + x.alto, 0);
    if (actual.length && usado + it.alto > disponible) {
      hojas.push(actual);
      actual = [];
    }
    actual.push(it);
  }
  hojas.push(actual);
  // Si los totales no entran en la última, se van a una hoja aparte.
  const ultima = hojas[hojas.length - 1];
  const usadoUltima = ultima.reduce((n, x) => n + x.alto, 0);
  const cabeceraUltima = hojas.length === 1 ? altoCabecera : 110;
  if (cabeceraUltima + usadoUltima + altoCierre > HOJA_ALTO_MAX + 120) hojas.push([]);

  const salida = [];
  for (let n = 0; n < hojas.length; n++) {
    salida.push(await dibujarHoja(d, hojas[n], logo, {
      primera: n === 0, ultima: n === hojas.length - 1,
      numero: n + 1, total: hojas.length,
      altoCabecera, altoCierre, hayDesc, conFlete, conComision, cuantosDatos, dirLineas,
    }));
  }
  return salida.filter(Boolean);
}

function cargarImagen(src, deOtroSitio) {
  return new Promise((ok) => {
    const im = new Image();
    if (deOtroSitio) im.crossOrigin = 'anonymous';
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    setTimeout(() => ok(null), 6000);   // una foto lenta no frena el recibo
    im.src = src;
  });
}

async function dibujarHoja(d, items, logo, o) {
  const A = HOJA_ANCHO, M = MARGEN;
  const altoItems = items.reduce((n, it) => n + it.alto, 0);
  const alto = (o.primera ? o.altoCabecera : 110) + altoItems
             + (o.ultima ? o.altoCierre : 60);

  const lienzo = document.createElement('canvas');
  lienzo.width = A * 2; lienzo.height = Math.round(alto) * 2;
  const x = lienzo.getContext('2d');
  x.scale(2, 2);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, A, alto);

  let y = 30;
  if (logo) {
    const w = o.primera ? 96 : 68, h = logo.height * (w / logo.width);
    x.drawImage(logo, (A - w) / 2, y, w, h);
    y += h + 14;
  } else { y += 10; }
  // El titulo, grande: es lo primero que se lee y dice que es el papel.
  x.fillStyle = '#1a0a12'; x.font = '700 15px Montserrat, sans-serif';
  x.textAlign = 'center';
  // El numero va siempre que sea uno de verdad. En una venta de prueba no lo hay
  // ("(prueba)"), pero una cotizacion de prueba SI lleva su correlativo.
  const numero = d.numero && d.numero !== '(prueba)' ? ' ' + d.numero : '';
  x.fillText((d.cotizacion ? 'COTIZACIÓN' : 'RECIBO') + numero, A / 2, y + 4);
  y += 18;
  if (d.ensayo && o.primera) {
    x.fillStyle = '#8a6d12'; x.font = '700 9px Montserrat, sans-serif';
    x.fillText('PRUEBA · SIN VALOR', A / 2, y + 12);
    y += 16;
  }
  if (o.total > 1) {
    x.fillStyle = '#a98b9a'; x.font = '600 8px Montserrat, sans-serif';
    x.fillText(`HOJA ${o.numero} DE ${o.total}`, A / 2, y + 12);
    y += 14;
  }
  y += 14;
  linea(x, M, y, A - M); y += 20;

  if (o.primera) {
    x.textAlign = 'left';
    const datos = [];
    datos.push(['FECHA', fechaCorta(d.fecha)]);
    if (d.cliente) datos.push(['CLIENTA', d.cliente]);
    if (d.telefono) datos.push(['TELÉFONO', telefonoBonito(d.telefono)]);
    if (!d.cotizacion) {
      const mixto = d.pagos && d.pagos.length > 1;
      // Mixto: el detalle por forma ya va abajo del total (Ailin, 7/12).
      const forma = mixto ? 'Mixto'
        : (PAGOS_TEXTO[d.pago] || d.pago || (d.banco ? 'Transferencia' : ''));
      datos.push(['PAGO', mixto ? forma + (d.pagado === false ? ' · pendiente' : '') : forma
        ? forma + (d.banco ? ' · ' + d.banco : '') + (d.pagado === false ? ' · pendiente' : '')
        : (d.pagado === false ? 'Pendiente' : 'Pagado')]);
    }
    // Detalle o mayoreo y cómo se entrega, en el recibo y en la cotización
    // (Ailin, 9/12).
    datos.push(['PRECIOS', d.mayoreo ? 'De mayoreo' : 'De detalle']);
    if (tipoDeEntrega(d)) datos.push(['ENTREGA', tipoDeEntrega(d)]);
    // Para quien empaca: normal o de regalo (Ailin, 7/12).
    if ('regalo' in d) datos.push(['EMPAQUE', d.regalo ? 'Regalo' : 'Normal']);
    datos.forEach(([etiqueta, valor], i) => {
      const px = (i % 2) ? A / 2 : M;
      const py = y + Math.floor(i / 2) * 38;
      x.fillStyle = '#8a6f7c'; x.font = '700 8px Montserrat, sans-serif';
      x.fillText(etiqueta, px, py);
      x.fillStyle = '#1a0a12'; x.font = '600 12px Montserrat, sans-serif';
      x.fillText(recortar(x, valor, A / 2 - M - 10), px, py + 15);
    });
    y += Math.ceil(datos.length / 2) * 38;
    if (o.dirLineas.length) {
      x.fillStyle = '#8a6f7c'; x.font = '700 8px Montserrat, sans-serif';
      x.fillText('DIRECCIÓN DE ENVÍO', M, y);
      x.fillStyle = '#1a0a12'; x.font = '600 12px Montserrat, sans-serif';
      o.dirLineas.forEach((t, j) => x.fillText(t, M, y + 15 + j * 16));
      y += 18 + o.dirLineas.length * 16 + 6;
    }
    linea(x, M, y, A - M); y += 18;
  }

  // Los productos, con su foto.
  x.textAlign = 'left';
  for (const it of items) {
    const arriba = y - 12;
    if (it.foto) {
      x.save();
      redondeado(x, M, arriba, FOTO, FOTO, 7);
      x.clip();
      // Se recorta al cuadrado sin deformar la foto.
      const lado = Math.min(it.foto.width, it.foto.height);
      x.drawImage(it.foto, (it.foto.width - lado) / 2, (it.foto.height - lado) / 2,
                  lado, lado, M, arriba, FOTO, FOTO);
      x.restore();
    } else {
      x.fillStyle = '#f8eef3';
      redondeado(x, M, arriba, FOTO, FOTO, 7);
      x.fill();
    }
    const tx = M + FOTO + 8;
    x.fillStyle = '#1a0a12'; x.font = '600 13px Montserrat, sans-serif';
    it.lineas.forEach((t, j) => x.fillText(t, tx, y + j * 16));
    x.textAlign = 'right';
    x.fillText(L(it.importe), A - M, y);
    x.textAlign = 'left';
    x.fillStyle = '#8a6f7c'; x.font = '500 11px Montserrat, sans-serif';
    // La talla va con el "1 × L. 500" y no en renglon propio: asi no cambia el
    // alto de la linea, que es lo que decide donde se parte la hoja.
    const detalle = (it.variante ? it.variante + ' · ' : '') + `${it.cantidad} × ${L(it.precio)}`;
    x.fillText(detalle, tx, y + it.lineas.length * 16 + 2);
    y += it.alto;
  }

  if (!o.ultima) {
    y += 6;
    x.textAlign = 'center';
    x.fillStyle = '#a98b9a'; x.font = '500 10px Montserrat, sans-serif';
    x.fillText('sigue en la hoja ' + (o.numero + 1), A / 2, y + 12);
    return new Promise((ok) => lienzo.toBlob(ok, 'image/png'));
  }

  y += 8; linea(x, M, y, A - M); y += 20;
  const fila = (etiqueta, valor, fuerte) => {
    x.textAlign = 'left';
    x.fillStyle = fuerte ? '#1a0a12' : '#8a6f7c';
    x.font = (fuerte ? '700 11px' : '500 12px') + ' Montserrat, sans-serif';
    x.fillText(etiqueta, M, y);
    x.textAlign = 'right';
    x.fillStyle = fuerte ? '#c22a5e' : '#1a0a12';
    x.font = (fuerte ? '700 22px' : '600 12px') + ' Montserrat, sans-serif';
    x.fillText(valor, A - M, y + (fuerte ? 4 : 0));
    y += fuerte ? 34 : 22;
  };
  fila('Artículos', cuentaDeArticulos(d.items));
  if (o.hayDesc || o.conFlete || o.conComision) fila('Subtotal', L(d.subtotal));
  if (o.hayDesc) {
    fila('Descuento' + (d.descuento.tipo === 'porcentaje' ? ` (${d.descuento.valor}%)` : ''),
         '− ' + L(d.descuento.monto));
  }
  if (o.conFlete) fila(d.flete.titulo, L(d.flete.monto));
  if (o.conComision) fila('Comisión (5%)', L(d.comision.monto));
  fila('TOTAL', L(d.total), true);
  // El estado del pago, en su pastilla de color (Ailin, 7/12).
  if (!d.cotizacion) {
    const est = estadoDePago(d);
    const [texto, tinta, fondo] = {
      pagado: ['✓ Pagado', '#157a43', '#e6f6ec'],
      parcial: ['Abono parcial', '#9a4b00', '#fff2dc'],
      pendiente: ['Pendiente de pago', '#b3261e', '#fdeceb'] }[est];
    x.textAlign = 'left'; x.fillStyle = '#8a6f7c'; x.font = '500 12px Montserrat, sans-serif';
    x.fillText('Estado', M, y + 4);
    x.font = '700 12px Montserrat, sans-serif';
    const w = x.measureText(texto).width + 22;
    x.fillStyle = fondo;
    redondeado(x, A - M - w, y - 11, w, 22, 11);
    x.fill();
    x.fillStyle = tinta; x.textAlign = 'right';
    x.fillText(texto, A - M - 11, y + 4);
    y += 30;
  }
  if (d.recibido) { fila('Recibido', L(d.recibido)); fila('Cambio', L(d.cambio || 0)); }
  for (const p of filasDePago(d)) fila(p.forma, L(p.monto));
  for (const p of filasGift(d)) fila(p.forma, p.texto !== undefined ? p.texto : L(p.monto));
  // Pedido corregido después de cobrar: hay que decir cuánto falta, si no la
  // clienta se queda con un recibo que parece pagado del todo.
  if (d.pendiente > 0) {
    fila('Abonado', L(Math.max(0, (Number(d.total) || 0) - Number(d.pendiente))));
    fila('PENDIENTE', L(d.pendiente), true);
  }

  y += 6; linea(x, M, y, A - M); y += 26;
  x.textAlign = 'center';
  x.fillStyle = '#1a0a12'; x.font = '600 15px Montserrat, sans-serif';
  x.fillText(d.cotizacion ? '¡Gracias por su interés!' : '¡Gracias por su compra!', A / 2, y);
  x.fillStyle = '#c22a5e'; x.font = '600 11px Montserrat, sans-serif';
  x.fillText(`Síguenos @${TIENDA.instagram}`, A / 2, y + 22);
  x.fillStyle = '#8a6f7c'; x.font = '500 10px Montserrat, sans-serif';
  x.fillText(`Compra en línea · ${TIENDA.web}`, A / 2, y + 38);

  return new Promise((ok) => lienzo.toBlob(ok, 'image/png'));
}

// Un rectangulo con las esquinas redondeadas, para las miniaturas.
function redondeado(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}

const PAGOS_TEXTO = { 'gift card': 'Gift card', efectivo: 'Efectivo', tarjeta: 'Tarjeta',
                      transferencia: 'Transferencia', credito: 'Crédito',
                      contraentrega: 'Contraentrega' };

function linea(x, x1, y, x2) {
  x.strokeStyle = 'rgba(26,10,18,0.12)'; x.lineWidth = 1;
  x.beginPath(); x.moveTo(x1, y); x.lineTo(x2, y); x.stroke();
}

// El estado del pago, de un vistazo debajo del total (Ailin, 7/12): pagado,
// abono parcial (pagó una parte y queda saldo) o pendiente (no ha pagado nada:
// crédito, contra entrega).
function estadoDePago(r) {
  const total = Number(r.total) || 0, pend = Number(r.pendiente) || 0;
  if (pend > 0.009 && pend < total - 0.009) return 'parcial';
  if (pend > 0.009 || r.pagado === false) return 'pendiente';
  return 'pagado';
}

// Las filas del desglose, debajo del Estado (#2165, Ailin 7/12): con varias
// formas, cuánto entró por cada una; con una sola y ya pagado, esa forma por
// el total (antes no salía nada y parecía que se había quitado). Crédito y
// contra entrega no dicen con qué se pagó al final: ahí no se inventa.
function filasDePago(r) {
  if (r.pagos && r.pagos.length > 1) return r.pagos;
  if (estadoDePago(r) !== 'pagado') return [];
  const forma = ({ efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia',
                  'gift card': 'Gift card' })[r.pago]
    || (!r.pago && r.banco ? 'Transferencia' : '');
  if (!forma || r.pago === 'gift card') return [];   // lo de la gift card va en sus filas
  // Lo pagado con gift card no entró por esta forma (Ailin, 25/12).
  const gift = (r.giftcard_pagos || []).reduce((s, g) => s + (Number(g.monto) || 0), 0);
  return [{ forma: forma + (r.banco ? ` (${r.banco})` : ''), monto: Math.max(0, (Number(r.total) || 0) - gift) }];
}

// Gift cards (23/12): las vendidas en esta compra, con su vencimiento, y con
// cada tarjeta que pagó, cuánto pagó y lo que le queda.
function filasGift(r) {
  const filas = [];
  for (const g of (r.giftcard_pagos || [])) {
    filas.push({ forma: `Pagado con gift card ${g.codigo}`, monto: Number(g.monto) || 0 });
    filas.push({ forma: `Saldo disponible ${g.codigo}`, monto: Number(g.saldo) || 0 });
  }
  for (const g of (r.giftcards || [])) filas.push({ forma: `Gift card ${g.codigo} vence`, texto: g.vence || '' });
  return filas;
}

function partirTexto(c, texto, ancho, maximo = 2) {
  const palabras = String(texto || '').split(/\s+/);
  const lineas = []; let actual = '';
  for (const p of palabras) {
    const probar = actual ? actual + ' ' + p : p;
    if (c.measureText(probar).width > ancho && actual) { lineas.push(actual); actual = p; }
    else actual = probar;
  }
  if (actual) lineas.push(actual);
  return lineas.slice(0, maximo);
}

function recortar(x, texto, ancho) {
  let t = String(texto || '');
  while (t.length > 3 && x.measureText(t).width > ancho) t = t.slice(0, -1);
  return t;
}

// Corta de verdad: escrita larga no entraba en la columna y se cortaba sola.
function fechaCorta(iso) {
  const f = new Date(iso);
  if (isNaN(f)) return '';
  return f.toLocaleDateString('es-HN', { day: '2-digit', month: '2-digit', year: 'numeric' })
    + ' · ' + f.toLocaleTimeString('es-HN', { hour: '2-digit', minute: '2-digit' })
        .replace(/\s?([ap])\.\s?m\./i, ' $1.m.');
}

// ── El ticket, directo a la impresora ────────────────────────────────────────
// Con la impresora conectada al USB-C del teléfono, Chrome le habla directo:
// el ticket sale a tamaño real sin pasar por la app de impresión (que según su
// "alto de página" lo sacaba gigante o cortado). La primera vez Chrome pregunta
// qué impresora usar; después ya no.
function botonTicket() {
  if (!navigator.usb) return '';
  return `<button class="btn btn--ancho btn--ticket" data-accion="ticket-usb" type="button">
    ${svg(IC.impresora)} Imprimir ticket</button>`;
}

let imprimiendo = false;

async function imprimirTicket() {
  const r = laVenta();
  if (!r || !r.recibo || imprimiendo) return;
  imprimiendo = true;
  flash('Imprimiendo…');
  try {
    const datos = await (await fetch(`${API}/recibo/${encodeURIComponent(r.recibo)}`)).json();
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const t = await import('/js/ticket.js');
    await t.imprimirPorUSB(await t.dibujarTicket(datos));
    flash('Ticket impreso', 'ok');
  } catch (ex) {
    flash((ex && ex.message) || 'No se pudo imprimir', 'mal');
  } finally {
    imprimiendo = false;
  }
}

async function mandarReciboEnImagen() {
  const r = laVenta();
  if (!r || !r.recibo) return;
  // Si ya se mostró la vista previa, esas mismas hojas son las que se mandan.
  let hojas = r.imagen || null;
  let datos = null;
  if (!hojas) {
    flash(r.cotizacion ? 'Armando la cotización…' : 'Armando el recibo…');
    try {
      datos = await (await fetch(`${API}/recibo/${encodeURIComponent(r.recibo)}`)).json();
    } catch (_) {
      flash('No se pudo armar. Revise la señal.', 'mal');
      return;
    }
    try { hojas = await dibujarRecibo(datos); } catch (_) { hojas = null; }
  }
  if (!hojas || !hojas.length) { flash('No se pudo armar la imagen', 'mal'); return; }

  const numero = (datos && datos.numero) || r.name || 'pinkpower';
  const base = `${r.cotizacion ? 'cotizacion' : 'recibo'}-${String(numero).replace(/[^\w-]/g, '')}`;
  // Varias hojas cuando la venta es larga: van todas en el mismo envío.
  const archivos = hojas.map((png, i) => new File([png],
    hojas.length > 1 ? `${base}-${i + 1}de${hojas.length}.png` : `${base}.png`,
    { type: 'image/png' }));
  const hola = r.nombreCliente ? ' ' + r.nombreCliente.split(' ')[0] : '';
  // Una cotización todavía no es una compra: lleva su propio mensaje, corto.
  // La invitación a seguirlos va en el recibo de una venta, no acá.
  // Sin nombre no hay a quién saludar: "¡Hola! Le comparto…" quedaba raro, así
  // que el saludo solo va cuando la venta lleva clienta.
  const texto = r.cotizacion
    ? (hola ? `¡Hola${hola}! Le comparto su cotización 💕`
            : 'Le comparto su cotización 💕')
    : (hola ? `¡Hola${hola}! Gracias por tu compra en Pink Power 💕🛍️\n\n`
            : '¡Gracias por tu compra en Pink Power! 💕🛍️\n\n') + invitacion();

  let motivo = '';
  if (navigator.share && navigator.canShare) {
    // Se prueban dos formas, de la mejor a la que más aguanta: hay teléfonos que
    // rechazan el envío cuando lleva archivos Y texto juntos, y aceptan los
    // archivos solos. Y se pregunta con los archivos DE VERDAD, no con uno de
    // mentira: el teléfono puede aceptar compartir y rechazar justo estos.
    for (const que of [{ files: archivos, text: texto }, { files: archivos }]) {
      try {
        if (!navigator.canShare(que)) { motivo = 'el teléfono no acepta este envío'; continue; }
        await navigator.share(que);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;   // la cerró ella
        motivo = err ? `${err.name}: ${err.message}` : 'falló sin decir por qué';
      }
    }
  } else {
    motivo = 'este navegador no sabe compartir archivos';
  }

  // No se pudo mandar: se baja para adjuntarla a mano, y se dice por qué.
  archivos.forEach((archivo) => {
    const url = URL.createObjectURL(archivo);
    const a = document.createElement('a');
    a.href = url; a.download = archivo.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  flash(MODO_PRUEBA && motivo
    ? 'Guardado. No se pudo mandar: ' + motivo
    : 'Recibo guardado: adjúntelo desde WhatsApp', 'mal');
}

// La invitación a seguirlos, con las palabras de la dueña. Va en el MENSAJE y no
// en la imagen: acá los enlaces se tocan, que es lo que hace falta para que de
// verdad lleguen al Instagram.
function invitacion() {
  return `Síguenos en Instagram:\n${TIENDA.instagramUrl}\n\n`
    + `Compra en línea cuando quieras:\n${TIENDA.webUrl}`;
}

// Ailin (22/12): mandar el recibo sin tener que guardar el número. WhatsApp no
// deja adjuntar la foto a un número que no está en la agenda, pero wa.me abre el
// chat de cualquier número: va el enlace del recibo (la página con todo el detalle).
function mandarReciboAlNumero() {
  const r = laVenta();
  const enlace = urlRecibo();
  if (!r || !r.telefono || !enlace) { flash('Esta venta no tiene teléfono', 'mal'); return; }
  const hola = r.nombreCliente ? ' ' + r.nombreCliente.split(' ')[0] : '';
  const texto = r.cotizacion
    ? `¡Hola${hola}! Le comparto su cotización 💕\n${enlace}`
    : `¡Hola${hola}! Gracias por tu compra en Pink Power 💕🛍️\n\nAquí está tu recibo:\n${enlace}\n\n`
      + invitacion();
  window.open(`https://wa.me/${telefonoInternacional(r.telefono)}?text=${encodeURIComponent(texto)}`,
              '_blank', 'noopener');
}

// La ficha de contacto de la clienta, para que el telefono la guarde de un
// toque. Sirve para el problema de fondo: una clienta recien creada no esta en
// la agenda, y sin agendarla no se le puede mandar un archivo por WhatsApp.
function guardarContacto() {
  const r = laVenta();
  if (!r || !r.telefono) return;
  const nombre = (r.nombreCliente || 'Clienta').trim();
  const partes = nombre.split(/\s+/);
  const pila = partes.slice(1).join(' ');
  const tel = telefonoInternacional(r.telefono);
  const ficha = ['BEGIN:VCARD', 'VERSION:3.0',
    `N:${pila};${partes[0]};;;`,
    `FN:${nombre}`,
    'ORG:Clienta Pink Power',
    `TEL;TYPE=CELL:+${tel}`,
    'END:VCARD'].join('\r\n');
  // Solo se quitan los caracteres que un nombre de archivo no admite: con una
  // lista de permitidos se perdían las tildes y quedaba "Mara Jos".
  const archivo = new File([ficha], `${nombre.replace(/[\/:*?"<>|]/g, '')}.vcf`,
                           { type: 'text/vcard' });
  const bajar = () => {
    const url = URL.createObjectURL(archivo);
    const a = document.createElement('a');
    a.href = url; a.download = archivo.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    flash('Abra el archivo para guardar el contacto', 'ok');
  };
  if (sePuedeCompartirArchivo()) {
    navigator.share({ files: [archivo] }).catch((err) => {
      if (!err || err.name !== 'AbortError') bajar();
    });
  } else { bajar(); }
}

// El numero en formato internacional y solo con digitos, que es como lo quieren
// tanto WhatsApp como la ficha de contacto.
// Sin flete y en tienda, la clienta está enfrente y se lo lleva. Con flete es
// un envío, y sin flete pero de redes la clienta pasa a recogerlo después: en
// los dos casos se prepara luego (Ailin, 15/12). Se adivina, pero manda lo que
// marque la cajera: si ya lo tocó a mano en esta venta, no se le cambia.
function adivinarEntrega() {
  if (!estado.entregaTocada) estado.preparado = !estado.flete && estado.canal !== 'redes';
}

function telefonoInternacional(telefono) {
  let tel = String(telefono || '').replace(/\D/g, '');
  if (tel.startsWith('00')) tel = tel.slice(2);
  if (tel.length === 8) tel = '504' + tel;   // acá los números son de ocho cifras
  return tel;
}

// ── Eventos ──────────────────────────────────────────────────────────────────
$('caja-main').addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') {
    // El escaneo NO se maneja acá: lo atiende el detector de teclado de abajo,
    // que funciona igual con o sin foco. Acá solo se busca por texto.
    //
    // Se repinta SOLO la lista de resultados. Repintar toda la pantalla en cada
    // tecla destruía y recreaba el propio campo, que es justo donde el lector
    // está escribiendo: se perdían caracteres de la lectura.
    const texto = t.value.trim();
    estado.resultados = buscarProductos(texto);
    const cont = $('resultados');
    if (cont) cont.innerHTML = bloqueResultados();
    const limpiar = document.querySelector('[data-accion="limpiar-q"]');
    if (limpiar) limpiar.hidden = !t.value;
    // Lo que el catálogo de la caja no ve —una palabra que está solo en la
    // descripción, como "pocketspray"— se lo pregunta a Shopify.
    if (!estado.resultados.length && texto.length >= 3) buscarEnShopify(texto);

    return;
  }
  if (t.id === 'q-cliente') {
    estado.verRecientes = !t.value.trim() && estado.recientes.length > 0;
    buscarClientas(t.value);
    return;
  }
  if (t.dataset.precio !== undefined) {
    const l = estado.venta[Number(t.dataset.precio)];
    const v = num(t.value);
    if (l && v >= 0) {
      l.precio = v;
      l.especial = !l.manual && Math.abs(v - l.precioTienda) > 0.001
        && !(l.precioMayoreo != null && Math.abs(v - l.precioMayoreo) < 0.001);
      // Repintar en cada tecla sacaría el foco del campo: se actualizan a mano
      // el subtotal de la línea y los dos totales (resumen y barra del teléfono).
      const sub = t.closest('.li').querySelector('.li__sub');
      if (sub) sub.textContent = L(l.precio * l.cantidad);
      actualizarTotales();
    }
    return;
  }
  if (t.dataset.fleteMonto !== undefined) {
    // Sin repintar (se perdería el foco): el total y la línea del flete a mano.
    const base = (FLETES.find((f) => f.v === estado.flete) || {}).monto || 0;
    estado.fleteMonto = num(t.value) === base ? '' : t.value;
    const fila = document.querySelector('.total-fila--flete span:last-child');
    if (fila) fila.textContent = L(elFlete().monto);
    guardarVenta();
    actualizarTotales();
    return;
  }
  if (t.dataset.nota !== undefined) {
    // Sin repintar: se perdería el foco a media palabra.
    estado.nota = t.value;
    guardarVenta();
    return;
  }
  if (t.dataset.direccion !== undefined) {
    // Sin repintar: se perdería el foco a media palabra.
    estado.direccion = t.value;
    guardarVenta();
    actualizarTotales();     // el botón de cobrar se prende al escribirla
    return;
  }
  if (t.dataset.recibido !== undefined) {
    estado.recibido = t.value;
    const c = document.querySelector('.cambio--vuelto b');
    if (c) c.textContent = L(cambio());
    else pintar();
    return;
  }
  if (t.dataset.descValor !== undefined) {
    estado.descuento.valor = t.value;
    actualizarTotales();
    return;
  }
  if (t.dataset.regalo !== undefined) {
    estado.regalo = !!t.checked;
    guardarVenta();
    return;
  }
  if (t.dataset.entrega !== undefined) {
    estado.preparado = !!t.checked;
    estado.entregaTocada = true;    // ya lo decidió ella: no volver a adivinar
    pintar();
    return;
  }
  if (t.dataset.varios !== undefined) {
    estado.varios = !!t.checked;
    estado.montos = { efectivo: '', tarjeta: '', transferencia: '' };
    estado.recibido = '';
    // Al crédito y contraentrega no entra plata ahora, así que no conviven con
    // los campos: la forma que estuviera elegida se suelta.
    if (estado.varios) { estado.pago = ''; estado.banco = ''; }
    pintar();
    if (estado.varios) setTimeout(() => $('m-efectivo')?.focus(), 40);
    return;
  }
  if (t.dataset.monto !== undefined) {
    const forma = t.dataset.monto;
    const habia = num(estado.montos[forma]) > 0;
    estado.montos[forma] = t.value;
    // El banco de la transferencia y el "Recibí" del efectivo aparecen (o se
    // van) con el monto de su forma: ahí sí hay que repintar, y se devuelve el
    // cursor donde estaba para no cortarle la escritura a la cajera.
    if ((forma === 'efectivo' || forma === 'transferencia') && (num(t.value) > 0) !== habia) {
      const donde = t.selectionStart;
      pintar();
      const campo = document.querySelector(`[data-monto="${forma}"]`);
      if (campo) {
        campo.focus({ preventScroll: true });
        try { campo.setSelectionRange(donde, donde); } catch (_) { /* da igual */ }
      }
      return;
    }
    // Como con el precio: repintar en cada tecla sacaría el foco del campo.
    pintarResumenPagos();
    actualizarTotales();
  }
});

$('caja-main').addEventListener('focusout', (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.precio !== undefined) {
    const l = estado.venta[Number(t.dataset.precio)];
    if (l) t.value = Number(l.precio).toFixed(2);
  }
});

$('caja-main').addEventListener('focusin', (e) => {
  // Va a escribir el nombre: la cámara estorba y hay que sacarla del medio.
  if (e.target.id === 'q' && camara) {
    cerrarCamara();
    const i = $('q');
    if (i) i.focus({ preventScroll: true });
  }
  if (e.target.id === 'q-cliente' && !estado.verRecientes && !estado.cliente
      && !e.target.value.trim() && estado.recientes.length) {
    estado.verRecientes = true;
    pintarListaClientas();
  }
  // Las recientes se pedían una sola vez al abrir la caja: si Ailin le quitaba
  // la etiqueta a una mayorista, seguía saliendo "Mayorista" (18/12). Se
  // vuelven a pedir cada vez que va a elegir clienta, sin hacerla esperar.
  if (e.target.id === 'q-cliente' && !estado.cliente) {
    cargarRecientes().then(() => {
      if (estado.verRecientes && !estado.cliente) pintarListaClientas();
    });
  }
});

$('caja-main').addEventListener('change', (e) => {
  if (e.target.dataset.accion === 'switch-mayoreo') {
    estado.mayoreo = e.target.checked;
    recalcularPrecios();
    pintar();
    enfocarBuscador();
  }
});

$('caja-main').addEventListener('keydown', (e) => {
  // Enter escrito a mano (el del lector ya lo consumió el detector de abajo).
  if (e.target.id === 'q' && e.key === 'Enter') {
    e.preventDefault();
    const texto = e.target.value.trim();
    const porCodigo = estado.porBarcode.get(texto);
    if (porCodigo) { e.target.value = ''; estado.resultados = []; agregar(porCodigo); return; }
    if (estado.resultados.length >= 1) {
      const v = estado.resultados[0];
      // Un borrador no se agrega con Enter: hay que activarlo primero, y eso
      // es una decisión —lo pone a la venta—, así que se toca a propósito.
      if (v.borrador) { activarYAgregar(v); return; }
      e.target.value = '';
      estado.resultados = [];
      agregar(v);
    }
  }
  if (e.key === 'Escape') {
    estado.resultados = [];
    estado.resClientes = null;
    estado.verRecientes = false;
    estado.descAbierto = false;
    estado.cobroAbierto = false;
    pintar();
    enfocarBuscador();
  }
});

$('caja-main').addEventListener('click', (e) => {
  // El fondo oscuro de la ventana del cobro: tocarlo fuera de la caja la cierra.
  if (e.target.classList && e.target.classList.contains('config-cobro--abierta')) {
    estado.cobroAbierto = false;
    pintar();
    enfocarBuscador();
    return;
  }
  const btn = e.target.closest('button');

  // Tocar el campo para escribir el nombre saca la camara del medio. Va tambien
  // aqui y no solo en el foco: si el campo ya lo tenia, no hay evento de foco.
  if (camara && e.target.id === 'q') {
    cerrarCamara();
    const i = $('q');
    if (i) i.focus({ preventScroll: true });
    return;
  }

  // Desplegables propios: un clic afuera los cierra.
  if (estado.bancoAbierto && !e.target.closest('.pp-select')) {
    estado.bancoAbierto = false;
    pintar();
  }
  if (estado.descAbierto && !e.target.closest('.pp-select')) {
    estado.descAbierto = false;
    pintar();
  }
  if (estado.verRecientes && !e.target.closest('.tarjeta--cliente')) {
    estado.verRecientes = false;
    pintarListaClientas();
  }
  // La lista de productos también se cierra al tocar fuera: si no, queda tapando
  // la venta. El texto escrito se conserva, así que basta volver a escribir.
  if (estado.resultados.length && !e.target.closest('.buscador-zona')) {
    estado.resultados = [];
    pintar();
  }
  if (!btn) return;
  const d = btn.dataset;

  if (d.select === 'desc') { estado.descAbierto = !estado.descAbierto; pintar(); return; }
  if (d.select === 'banco') {
    estado.bancoAbierto = !estado.bancoAbierto;
    pintar();
    // Que la lista quede a la vista: el campo es el último de la pantalla y, al
    // abrirse, la lista puede caer justo debajo del borde.
    if (estado.bancoAbierto) {
      const menu = document.querySelector('.pp-select__menu--arriba');
      if (menu) menu.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (d.banco !== undefined) {
    estado.banco = d.banco;
    estado.bancoAbierto = false;
    pintar();
    return;
  }
  if (d.descTipo !== undefined) {
    estado.descuento.tipo = d.descTipo;
    if (!d.descTipo) estado.descuento.valor = 0;
    estado.descAbierto = false;
    pintar();
    return;
  }
  if (d.res !== undefined) {
    // La búsqueda NO se cierra al agregar: si la clienta lleva cuatro cosas del
    // mismo aroma, cerrarla obligaba a escribir el aroma cuatro veces. La lista
    // se queda, y cada fila muestra cuántas unidades van ya en la venta. Para
    // salir de la búsqueda está la × del buscador.
    const elegido = estado.resultados[Number(d.res)];
    // Lo que está en borrador no se agrega: primero se activa en Shopify, y
    // eso es justo lo que dice su etiqueta ("activar y agregar").
    if (elegido && elegido.borrador) { activarYAgregar(elegido); return; }
    agregar(elegido, true);
    return;
  }
  if (d.cli !== undefined) {
    const origen = d.origen === 'recientes' ? estado.recientes : estado.resClientes;
    elegirCliente(origen[Number(d.cli)]);
    return;
  }
  if (d.quitarGift !== undefined) {
    estado.gift = estado.gift.filter((g) => g.codigo !== d.quitarGift);
    pintar();
    return;
  }
  if (d.quitar !== undefined) { quitar(Number(d.quitar)); return; }
  if (d.mas !== undefined) { cambiarCantidad(Number(d.mas), 1); return; }
  if (d.menos !== undefined) { cambiarCantidad(Number(d.menos), -1); return; }
  if (d.usardir !== undefined) {
    estado.direccion = dirSugerida.texto;
    pintar();
    const ta = document.getElementById('direccion');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    return;
  }
  if (d.flete !== undefined) {
    estado.flete = d.flete;
    estado.fleteMonto = '';          // otro tipo de flete, su monto de siempre
    // Y con flete la venta vino de redes: nadie llega a la tienda a pedir envío.
    if (!estado.canalTocado && estado.flete) estado.canal = 'redes';
    adivinarEntrega();
    pintar();
    return;
  }
  if (d.canal !== undefined) {
    estado.canal = d.canal;
    estado.canalTocado = true;   // ya lo decidió ella: no volver a adivinar
    adivinarEntrega();
    pintar();
    return;
  }
  if (d.pago === 'gift') { pedirCodigoGift('pagar'); return; }
  if (d.pago !== undefined) {
    estado.pago = estado.pago === d.pago ? '' : d.pago;
    if (estado.pago !== 'transferencia') estado.banco = '';
    // Los campos que aparecen con la forma de pago (el banco, el "Recibí") caen
    // al final del bloque, que se desplaza por dentro: sin esto quedan fuera de
    // la vista justo cuando hay que usarlos, y sin banco no deja cobrar.
    const alElegir = estado.pago;
    setTimeout(() => {
      if (estado.pago !== alElegir) return;
      const campo = document.querySelector(
        alElegir === 'transferencia' ? '[data-select="banco"]' : '#recibido');
      if (campo) campo.scrollIntoView({ block: 'nearest' });
    }, 40);
    pintar();
    return;
  }

  switch (d.accion) {
    case 'limpiar-q': {
      const q = $('q'); if (q) q.value = '';
      estado.resultados = []; pintar(); enfocarBuscador(); break;
    }
    // Forzado: quien toca "Reintentar" acaba de cargar algo en Shopify y
    // quiere verlo YA, no el catálogo que armó el refresco de fondo hace rato.
    case 'recargar': cargarCatalogo(1, true); break;
    case 'quitar-cliente':
      estado.cliente = null; recalcularPrecios(); pintar(); enfocarBuscador(); break;
    case 'abrir-cobro': estado.cobroAbierto = true; pintar(); break;
    case 'cerrar-cobro':
      estado.cobroAbierto = false;
      estado.descAbierto = false;
      estado.bancoAbierto = false;
      pintar();
      enfocarBuscador();
      break;
    case 'cobrar': cobrar(); break;
    case 'nueva': nuevaVenta(); break;
    case 'manual': pedirManual(); break;
    case 'gift': pedirCodigoGift('vender'); break;
    case 'gift-pagar': pedirCodigoGift('pagar'); break;
    case 'recibo-img': mandarReciboEnImagen(); break;
    case 'ticket-usb': imprimirTicket(); break;
    case 'guardar-contacto': guardarContacto(); break;
    case 'recibo-wa-directo': mandarReciboAlNumero(); break;
    case 'ventas': verVentas(); break;
    case 'cotizar': cotizar(); break;
    case 'recibo-ver': window.open(urlRecibo(), '_blank', 'noopener'); break;
    case 'recibo-copiar':
      navigator.clipboard.writeText(urlRecibo())
        .then(() => flash('Enlace copiado', 'ok'))
        .catch(() => flash('No se pudo copiar', 'mal'));
      break;
    case 'egift-wa': mandarEgift(d.enlace); break;
    case 'egift-ver': window.open(urlEgift(d.enlace), '_blank', 'noopener'); break;
    case 'egift-copiar':
      navigator.clipboard.writeText(urlEgift(d.enlace))
        .then(() => flash('Enlace copiado', 'ok'))
        .catch(() => flash('No se pudo copiar', 'mal'));
      break;
    case 'buscar': {
      if (camara) cerrarCamara();
      const campo = $('q');
      if (campo) { campo.scrollIntoView({ block: 'center' }); campo.focus(); }
      break;
    }
    case 'camara': abrirCamara(); break;
    case 'rebuscar': buscarDeNuevo(estado.codigoSinHallar); break;
    case 'crear-cliente': pedirClienta(); break;
  }
});

// Los botones de la barra de arriba viven fuera de #caja-main, que es donde
// escucha el manejador de acciones: se conectan aparte.
const btnVentas = document.querySelector('.top [data-accion="ventas"]');
if (btnVentas) btnVentas.addEventListener('click', verVentas);

$('btn-nueva').addEventListener('click', () => {
  if (!estado.venta.length || estado.resultado || confirm('¿Borrar esta venta y empezar otra?')) {
    nuevaVenta();
  }
});

// ── Modales ──────────────────────────────────────────────────────────────────
function modal({ titulo, sub = '', cuerpo, ok = 'Guardar' }) {
  // La cámara está por encima de los modales: si sigue abierta, el modal se
  // abre debajo y parece que el botón no hizo nada.
  if (camara) cerrarCamara();
  const el = document.createElement('div');
  el.className = 'modal-fondo';
  el.innerHTML = `
    <div class="modal scroll-lindo" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
      <div class="modal__agarre"></div>
      <div class="modal__cab">
        <div style="flex:1">
          <h2>${esc(titulo)}</h2>
          ${sub ? `<p>${esc(sub)}</p>` : ''}
        </div>
        <button class="modal__x" data-x type="button" aria-label="Cerrar">&times;</button>
      </div>
      ${cuerpo}
      <div class="modal__pie">
        <button class="btn" data-x type="button">Cancelar</button>
        <button class="btn btn--pink" data-ok type="button">${esc(ok)}</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  const cerrar = () => { el.remove(); document.removeEventListener('keydown', porTecla); enfocarBuscador(); };
  const porTecla = (ev) => { if (ev.key === 'Escape') cerrar(); };
  document.addEventListener('keydown', porTecla);
  el.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-x]')) cerrar();
  });
  return { el, cerrar };
}

function pedirManual() {
  const { el, cerrar } = modal({
    titulo: 'Producto personalizado',
    sub: 'Para algo que no está en el catálogo.',
    ok: 'Agregar',
    cuerpo: `
      <div class="campo"><label for="m-desc">Descripción</label>
        <input id="m-desc" placeholder="Bolsa de regalo" /></div>
      <div style="display:flex; gap:0.7rem">
        <div class="campo" style="flex:1.4"><label for="m-precio">Precio</label>
          <input id="m-precio" type="number" inputmode="decimal" step="0.01" min="0" placeholder="0.00" /></div>
        <div class="campo" style="flex:1"><label for="m-cant">Cantidad</label>
          <input id="m-cant" type="number" inputmode="numeric" min="1" value="1" /></div>
      </div>`,
  });
  el.querySelector('[data-ok]').addEventListener('click', () => {
    const desc = el.querySelector('#m-desc').value.trim();
    const precio = Number(el.querySelector('#m-precio').value);
    const cant = Math.max(1, Number(el.querySelector('#m-cant').value) || 1);
    if (!desc || !(precio >= 0)) { el.querySelector('#m-desc').focus(); return; }
    estado.venta.push({
      variant_id: null, nombre: desc, variante: '', marca: '', imagen: '',
      precioTienda: precio, precioMayoreo: null, precio, cantidad: cant,
      especial: false, manual: true,
    });
    cerrar(); pintar(); enfocarBuscador();
  });
  setTimeout(() => el.querySelector('#m-desc').focus(), 80);
}

// ── Gift cards (23/12) ───────────────────────────────────────────────────────
// Se escanean como cualquier producto. Sin vender: se vende con el monto que se
// le ponga y se activa al cobrar. Activa: se paga con ella. Las de prueba solo
// sirven con la caja en modo prueba.
const GIFT_MIN = 50, GIFT_MAX = 20000;
const limpiarCodigoGift = (t) => String(t || '').replace(/[\s\-·.]/g, '').toUpperCase();
function esCodigoGift(t) {
  const c = limpiarCodigoGift(t);
  return /^GC\d{12}$/.test(c);
}

// Lo que comparten las tres ventanas: un campo, un aviso rojo dentro de la
// ventana (afuera queda tapado) y Enter = el botón de seguir.
function ventanaGift({ titulo, sub, ok, campo, extra = '', alAbrir, alSeguir }) {
  const { el, cerrar } = modal({
    titulo, sub, ok,
    cuerpo: `${extra}<div class="campo"><label for="g-campo">${esc(campo.etiqueta)}</label>
        <input id="g-campo" autocomplete="off" ${campo.attrs || ''} value="${esc(campo.valor || '')}"
               placeholder="${esc(campo.placeholder || '')}" /></div>
      ${campo.nota ? `<p class="recibo-nota" style="margin:0">${esc(campo.nota)}</p>` : ''}
      <div class="aviso-caja aviso-caja--roja" id="g-err" hidden></div>`,
  });
  const input = el.querySelector('#g-campo');
  const err = el.querySelector('#g-err');
  const avisar = (t) => { err.textContent = t; err.hidden = false; };
  const seguir = () => {
    const problema = alSeguir(input.value, cerrar);
    if (problema) avisar(problema);
  };
  el.querySelector('[data-ok]').addEventListener('click', seguir);
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); seguir(); } });
  if (alAbrir) alAbrir(el, input, cerrar);
  setTimeout(() => { input.focus(); input.select(); }, 80);
}

// modo: 'vender' (botón de arriba) o 'pagar' (forma de pago del Cobro). Una
// tarjeta escaneada en el buscador va sin modo: se decide por su estado.
function pedirCodigoGift(modo) {
  if (modo === 'pagar') {
    if (!estado.venta.length) { flash('Primero agregue los productos', 'mal'); return; }
    if (vendeGift()) { flash('Una gift card no se paga con otra gift card', 'mal'); return; }
    if (porCobrar() <= 0) { flash('La venta ya está cubierta con gift card', 'mal'); return; }
  }
  ventanaGift({
    titulo: modo === 'pagar' ? 'Pagar con gift card' : modo === 'vender' ? 'Agregar gift card' : 'Gift card',
    ok: 'Seguir',
    sub: 'Escanee la tarjeta con la pistola o escriba el código que trae debajo del código de barras.',
    // La digital no se escanea: el sistema le da su código (28/12).
    extra: modo === 'vender' ? `<button class="btn btn--ancho gift-digital-btn" type="button" data-gift-digital>
        📲 Gift card digital <small>se manda por WhatsApp</small></button>
      <div class="gift-o"><span>o la impresa</span></div>` : '',
    alAbrir: (el, input, cerrar) => {
      const b = el.querySelector('[data-gift-digital]');
      if (b) b.addEventListener('click', () => { cerrar(); venderDigital(); });
    },
    campo: { etiqueta: 'Código', placeholder: 'GC 0000 0000 0000', attrs: 'autocapitalize="characters"' },
    alSeguir: (texto, cerrar) => {
      const c = limpiarCodigoGift(texto);
      const codigo = /^\d{12}$/.test(c) ? 'GC' + c : c;
      if (!esCodigoGift(codigo)) return 'Ese código no es de una gift card: son GC y 12 números.';
      cerrar();
      giftEscaneada(codigo, modo);
      return '';
    },
  });
}

async function giftEscaneada(codigo, modo) {
  const c = limpiarCodigoGift(codigo);
  let g;
  try {
    g = await api('/admin/caja/giftcards/' + encodeURIComponent(c));
  } catch (ex) {
    pipMal();
    flash(ex.status === 404 ? 'Esa gift card no existe' : (ex.message || 'No se pudo revisar la gift card'), 'mal');
    return;
  }
  if (g.prueba && !MODO_PRUEBA) {
    pipMal(); flash('Es una gift card de prueba: solo sirve con la caja en modo prueba', 'mal'); return;
  }
  if (hayMayoreo()) {
    pipMal(); flash('Las gift cards no se usan en ventas de mayoreo', 'mal'); return;
  }
  if (modo === 'vender' && g.estado === 'activa') {
    pipMal(); flash(`La gift card ${g.mascara} ya se vendió (tiene ${L(g.saldo)}). Para pagar con ella, elija Gift card en el Cobro.`, 'mal'); return;
  }
  if (modo === 'pagar' && g.estado === 'sin_activar') {
    pipMal(); flash(`La gift card ${g.mascara} todavía no se ha vendido: no tiene saldo`, 'mal'); return;
  }
  if (g.estado === 'sin_activar') { venderGift(g); return; }
  if (g.estado === 'activa') { pagarConGift(g); return; }
  pipMal();
  const fecha = g.vence_en ? new Date(g.vence_en).toLocaleDateString('es-HN') : '';
  flash({ gastada: `La gift card ${g.mascara} ya no tiene saldo`,
          vencida: `La gift card ${g.mascara} venció${fecha ? ' el ' + fecha : ''}`,
          bloqueada: `La gift card ${g.mascara} está bloqueada` }[g.estado] || 'Esa gift card no se puede usar', 'mal');
}

function venderGift(g) {
  if (estado.venta.some((l) => l.giftcard === g.codigo)) { flash(`La gift card ${g.mascara} ya está en la venta`, 'mal'); return; }
  if (estado.gift.length) { flash('Una gift card no se paga con otra gift card: quite la del pago primero', 'mal'); return; }
  ventanaGift({
    titulo: `Agregar gift card ${g.mascara}`, ok: 'Agregar a la venta',
    sub: 'Queda activada con este monto cuando se cobre la venta. Vence en 6 meses.',
    extra: `<div class="gift-rapidos">${[200, 300, 500, 1000].map((m) =>
      `<button class="btn" type="button" data-gm="${m}">${L(m)}</button>`).join('')}</div>`,
    campo: { etiqueta: 'Monto (L.)', placeholder: '0.00', attrs: 'inputmode="decimal"' },
    alAbrir: (el, input) => el.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-gm]');
      if (b) { input.value = b.dataset.gm; input.focus(); }
    }),
    alSeguir: (texto, cerrar) => {
      const m = num(texto);
      if (!(m >= GIFT_MIN && m <= GIFT_MAX)) return `El monto va de ${L(GIFT_MIN)} a ${L(GIFT_MAX)}.`;
      // Se vende por su valor completo: un descuento le bajaría el monto a la tarjeta.
      if (montoDescuento() > 0) return 'Quite el descuento de la venta: la gift card se vende por su valor completo.';
      estado.venta.push({
        variant_id: null, nombre: `Gift card ${g.mascara}`, variante: '', marca: '', imagen: '',
        precioTienda: m, precioMayoreo: null, precio: m, cantidad: 1,
        especial: false, manual: true, giftcard: g.codigo,
      });
      cerrar(); pintar(); enfocarBuscador();
      flash(`Gift card ${g.mascara} de ${L(m)}`, 'ok');
      return '';
    },
  });
}

// ── Gift card digital (28/12) ───────────────────────────────────────────────
// Se escoge el monto, para quién, de quién y un mensaje. El código lo da el
// sistema (no sale de las impresas) y se activa al cobrar; después se manda el
// enlace por WhatsApp y la clienta la abre con el diseño de la tienda, en PDF.
const EGIFT_NOMBRE = 40, EGIFT_MENSAJE = 180;
function venderDigital() {
  if (hayMayoreo()) { flash('Las gift cards no se usan en ventas de mayoreo', 'mal'); return; }
  if (estado.gift.length) { flash('Una gift card no se paga con otra gift card: quite la del pago primero', 'mal'); return; }
  const { el, cerrar } = modal({
    titulo: 'Gift card digital', ok: 'Agregar a la venta',
    sub: 'Se activa al cobrar y vence en 6 meses. Después se manda por WhatsApp.',
    cuerpo: `
      <div class="gift-rapidos">${[200, 300, 500, 1000].map((m) =>
        `<button class="btn" type="button" data-gm="${m}">${L(m)}</button>`).join('')}</div>
      <div class="campo"><label for="eg-monto">Monto (L.)</label>
        <input id="eg-monto" inputmode="decimal" autocomplete="off" placeholder="0.00" /></div>
      <div class="eg-dos">
        <div class="campo"><label for="eg-para">Para</label>
          <input id="eg-para" maxlength="${EGIFT_NOMBRE}" autocomplete="off" placeholder="Nombre de quien la recibe" /></div>
        <div class="campo"><label for="eg-de">De</label>
          <input id="eg-de" maxlength="${EGIFT_NOMBRE}" autocomplete="off" placeholder="Quien la regala" /></div>
      </div>
      <div class="campo"><label for="eg-msj">Mensaje <span class="eg-op">(opcional)</span></label>
        <textarea id="eg-msj" rows="3" maxlength="${EGIFT_MENSAJE}" placeholder="¡Feliz cumpleaños! Disfrútala."></textarea>
        <div class="eg-cuenta" id="eg-cuenta">0/${EGIFT_MENSAJE}</div></div>
      <div class="aviso-caja aviso-caja--roja" id="eg-err" hidden></div>`,
  });
  const $e = (id) => el.querySelector('#' + id);
  const err = $e('eg-err');
  const avisar = (t) => { err.textContent = t; err.hidden = false; };
  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-gm]');
    if (b) { $e('eg-monto').value = b.dataset.gm; $e('eg-para').focus(); }
  });
  $e('eg-msj').addEventListener('input', () => {
    $e('eg-cuenta').textContent = `${$e('eg-msj').value.length}/${EGIFT_MENSAJE}`;
  });
  const ok = el.querySelector('[data-ok]');
  ok.addEventListener('click', async () => {
    err.hidden = true;
    const m = num($e('eg-monto').value);
    const para = $e('eg-para').value.trim().replace(/\s+/g, ' ');
    const de = $e('eg-de').value.trim().replace(/\s+/g, ' ');
    const mensaje = $e('eg-msj').value.trim().replace(/\s+/g, ' ');
    if (!(m >= GIFT_MIN && m <= GIFT_MAX)) { avisar(`El monto va de ${L(GIFT_MIN)} a ${L(GIFT_MAX)}.`); $e('eg-monto').focus(); return; }
    if (!para) { avisar('¿Para quién es?'); $e('eg-para').focus(); return; }
    if (!de) { avisar('¿De parte de quién?'); $e('eg-de').focus(); return; }
    if (montoDescuento() > 0) { avisar('Quite el descuento de la venta: la gift card se vende por su valor completo.'); return; }
    ok.disabled = true;
    let g;
    try {
      g = await api('/admin/caja/giftcards/digital', { method: 'POST', body: JSON.stringify({ ensayo: MODO_PRUEBA }) });
    } catch (ex) {
      ok.disabled = false; avisar(ex.message || 'No se pudo crear la gift card'); return;
    }
    estado.venta.push({
      variant_id: null, nombre: `Gift card digital ${g.mascara}`, variante: `Para ${para}`, marca: '', imagen: '',
      precioTienda: m, precioMayoreo: null, precio: m, cantidad: 1,
      especial: false, manual: true, giftcard: g.codigo, egift: { para, de, mensaje },
    });
    cerrar(); pintar(); enfocarBuscador();
    flash(`Gift card digital de ${L(m)} para ${para}`, 'ok');
  });
  setTimeout(() => $e('eg-monto').focus(), 80);
}

// El enlace de la e-gift card: sale del mismo sitio en el que corre la caja (en
// el enlace de revisión, la página de la revisión).
const urlEgift = (enlace) => `${location.origin}${location.pathname.startsWith('/panel-prueba/')
  ? '/panel-prueba' : ''}/egift/?t=${encodeURIComponent(enlace)}`;

function mandarEgift(enlace) {
  const g = (laVenta().giftcards || []).find((x) => x.enlace === enlace) || {};
  // Va para quien la compró, que se la reenvía a quien la recibe (Ailin, 28/12).
  const texto = `🎁 Aquí está su gift card de Pink Power por ${L(g.monto || 0)}${g.para ? ' para ' + g.para : ''}.\n`
    + `Puede reenviarle este enlace para que la abra y la descargue en PDF: ${urlEgift(enlace)}\n`
    + 'Se usa en la tienda (en el teléfono o impresa) o en compras en línea enviando el PDF al pagar.';
  // En el teléfono abre el menú de compartir, para escoger WhatsApp Business u
  // otra app (Ailin, 29/12: wa.me la mandaba siempre al WhatsApp normal). En la
  // computadora, donde no hay menú, sigue abriendo WhatsApp Web.
  if (navigator.share && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    navigator.share({ text: texto }).catch((err) => {
      if (err && err.name !== 'AbortError') abrirWaEgift(texto);
    });
    return;
  }
  abrirWaEgift(texto);
}

function abrirWaEgift(texto) {
  const tel = laVenta().telefono ? telefonoInternacional(laVenta().telefono) : '';
  window.open(`https://wa.me/${tel}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
}

function pagarConGift(g) {
  if (vendeGift()) { flash('Una gift card no se paga con otra gift card', 'mal'); return; }
  if (estado.gift.some((x) => x.codigo === g.codigo)) { flash(`La gift card ${g.mascara} ya está en el pago`, 'mal'); return; }
  if (!estado.venta.length) { flash('Primero agregue los productos y después la gift card', 'mal'); return; }
  if (porCobrar() <= 0) { flash('La venta ya está cubierta con gift card', 'mal'); return; }
  const vence = g.vence_en ? new Date(g.vence_en).toLocaleDateString('es-HN') : '';
  ventanaGift({
    titulo: `Pagar con gift card ${g.mascara}`, ok: 'Usar en el pago',
    sub: `Tiene ${L(g.saldo)}${vence ? ` · vence el ${vence}` : ''}${g.cliente ? ` · se vendió a ${g.cliente}` : ''}.`,
    campo: { etiqueta: 'Cuánto se paga con ella (L.)', attrs: 'inputmode="decimal"',
             valor: Math.min(g.saldo, porCobrar()).toFixed(2),
             nota: 'Lo que sobre queda en la tarjeta. Lo que falte se cobra con otra forma de pago.' },
    alSeguir: (texto, cerrar) => {
      const m = num(texto);
      if (!(m > 0)) return 'Escriba cuánto se paga con la gift card.';
      if (m > g.saldo + 0.001) return `A la gift card le quedan ${L(g.saldo)}.`;
      if (m > porCobrar() + 0.001) return `Lo que falta cobrar es ${L(porCobrar())}.`;
      estado.gift.push({ codigo: g.codigo, mascara: g.mascara, saldo: g.saldo, monto: m, cliente: g.cliente || '' });
      cerrar(); pintar(); enfocarBuscador();
      flash(porCobrar() > 0.009 ? `Gift card ${g.mascara}: ${L(m)}. Faltan ${L(porCobrar())}: elija cómo los paga`
                                : `Gift card ${g.mascara}: ${L(m)}`, 'ok');
      return '';
    },
  });
}

function pedirClienta() {
  const inicial = $('q-cliente') ? $('q-cliente').value.trim() : '';
  const soloDigitos = /^[\d\s+-]+$/.test(inicial);
  const pre = soloDigitos ? { nombre: '', apellido: '' } : partirNombre(inicial, '');
  const { el, cerrar } = modal({
    titulo: 'Clienta nueva',
    sub: 'Queda guardada en Shopify para la próxima compra.',
    ok: 'Crear',
    cuerpo: `
      <div style="display:flex; gap:0.7rem">
        <div class="campo" style="flex:1"><label for="c-nom">Nombre</label>
          <input id="c-nom" value="${esc(pre.nombre)}" /></div>
        <div class="campo" style="flex:1"><label for="c-ape">Apellido</label>
          <input id="c-ape" value="${esc(pre.apellido)}" /></div>
      </div>
      <div class="campo"><label for="c-tel">Teléfono</label>
        <input id="c-tel" type="tel" inputmode="tel" placeholder="9999-9999"
               value="${soloDigitos ? esc(inicial) : ''}" /></div>
      <label class="switch"><input type="checkbox" id="c-may" /> Es mayorista</label>
      <!-- El acceso a la página es otra cosa que la ficha de la clienta, y antes
           había que ir al panel a crearlo. Acá se hace de una vez. -->
      <div id="c-acceso" hidden style="margin-top:0.6rem">
        <p class="recibo-nota" style="margin:0 0 0.5rem">
          Para que entre a pinkpowerhn.com con precios de mayoreo, póngale usuario
          y contraseña. Si lo deja en blanco, queda solo la ficha.</p>
        <div style="display:flex; gap:0.7rem">
          <div class="campo" style="flex:1"><label for="c-user">Usuario</label>
            <input id="c-user" autocapitalize="none" spellcheck="false" /></div>
          <div class="campo" style="flex:1"><label for="c-pass">Contraseña</label>
            <input id="c-pass" type="text" autocomplete="off" /></div>
        </div>
      </div>
      <!-- El aviso va DENTRO del modal: en la pantalla de atrás queda tapado. -->
      <div class="aviso-caja aviso-caja--roja" id="c-err" hidden></div>`,
  });
  const may = el.querySelector('#c-may');
  const acceso = el.querySelector('#c-acceso');
  may.addEventListener('change', () => {
    acceso.hidden = !may.checked;
    if (may.checked) setTimeout(() => el.querySelector('#c-user').focus(), 60);
  });
  const aviso = el.querySelector('#c-err');
  const avisar = (texto) => { aviso.textContent = texto || ''; aviso.hidden = !texto; };
  el.querySelector('[data-ok]').addEventListener('click', async (ev) => {
    avisar('');
    const { nombre, apellido } = partirNombre(el.querySelector('#c-nom').value,
                                              el.querySelector('#c-ape').value);
    if (!nombre) { avisar('Falta el nombre'); el.querySelector('#c-nom').focus(); return; }
    const hecho = await crearClienta({
      nombre,
      apellido,
      telefono: el.querySelector('#c-tel').value.trim(),
      mayoreo: may.checked,
      usuario: may.checked ? el.querySelector('#c-user').value.trim() : '',
      password: may.checked ? el.querySelector('#c-pass').value : '',
    }, ev.target, avisar);
    if (hecho) cerrar();
  });
  setTimeout(() => el.querySelector(soloDigitos ? '#c-tel' : '#c-nom').focus(), 80);
}

// ── Escáner ──────────────────────────────────────────────────────────────────
// Un lector de código de barras (USB o Bluetooth) escribe como si fuera un
// teclado: manda los dígitos y casi siempre un Enter al final. El problema de
// mostrador es que el foco se pierde en cuanto se toca cualquier otra cosa, y
// entonces el escaneo se va a la nada.
//
// Por eso NO dependemos del foco: se escucha el teclado en toda la página y se
// distingue al lector por el RITMO — un lector manda las teclas cada pocos
// milisegundos, una persona no baja de ~80 ms. Si el ritmo es de lector, el
// código se procesa aunque el buscador no tenga el foco.
//
// En teléfono esto es además lo cómodo: sin foco no sale el teclado virtual
// tapando media pantalla, y el lector Bluetooth funciona igual.
// Máximo entre teclas para tomarlo por lector y no por dedos. Un lector USB va a
// 5-20 ms; escribiendo rápido a mano cuesta más de 100. 60 deja margen para los
// lectores lentos sin confundirse con una persona.
// Los bancos a los que le transfieren. "Otro" para no dejarla trabada si le
// transfieren desde uno que no está en la lista.
const BANCOS = ['BAC', 'Atlántida', 'Banpaís', 'Ficohsa', 'Occidente', 'Otro'];

// El envío, cuando la compra se manda. Viaja como línea de envío del pedido y
// no como un producto más, para que los informes de Shopify sigan cuadrando.
// Cómo se entrega, en las mismas tres palabras del reporte (Ailin, 9/12); igual
// que en /js/ticket.js y en la página del recibo.
function tipoDeEntrega(r) {
  const f = r.flete;
  if (!f || !(Number(f.monto) > 0)) return r.direccion ? '' : 'Entrega en tienda';
  const t = String(f.titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (t.includes('nacional') || t.includes('c807')) return 'Envío nacional';
  if (t.includes('local') || t.includes('sps')) return 'Envío local';
  return Number(f.monto) >= 110 ? 'Envío nacional' : 'Envío local';
}

const FLETES = [
  { v: '', t: 'Sin flete', monto: 0 },
  { v: 'local', t: 'Local', monto: 95, titulo: 'Envío local' },
  { v: 'nacional', t: 'Nacional', monto: 110, titulo: 'Envío nacional' },
];

function elFlete() {
  const f = FLETES.find((x) => x.v === estado.flete) || FLETES[0];
  // Monto a mano para los express (Ailin, 12/12). El nombre sigue siendo
  // "Envío local" o "Envío nacional": así lo cuentan el recibo y los reportes.
  const propio = num(estado.fleteMonto);
  // Un 0 escrito a propósito vale: el flete ya se cobró en otro pedido.
  return f.v && String(estado.fleteMonto || '').trim() !== '' && propio >= 0
    ? Object.assign({}, f, { monto: propio, propio: true }) : f;
}

const RITMO_LECTOR = 60;
const LARGO_MINIMO = 5;     // menos de esto no es un código de barras
let bufer = '';
let ultimaTecla = 0;
let cierreBufer = null;

function hayModalAbierto() {
  return !!document.querySelector('.modal-fondo') || !!document.querySelector('.camara');
}

// Con una ventana abierta (Ventas, un recibo, editar…) la caja de atrás quedaba
// viva: se podía deslizar, tocar y escribir en ella, y la página se portaba raro
// (David, 30/11). Mientras haya una, la caja queda "inerte" (ni toques ni
// teclado) y la página no se desliza; se vuelve a soltar al cerrar la última.
// Se mira el body en vez de tocar cada ventana: así sirve para todas, también
// las que se agreguen después.
(function bloquearFondoConVentanas() {
  const vista = document.getElementById('caja-view');
  if (!vista || !window.MutationObserver) return;
  const revisar = () => {
    const hay = hayModalAbierto();
    vista.inert = hay;
    document.documentElement.classList.toggle('con-ventana', hay);
  };
  new MutationObserver(revisar).observe(document.body, { childList: true });
  revisar();
  // En el teléfono, deslizar el dedo sobre la parte oscura de afuera movía la
  // página de atrás aunque estuviera bloqueada (Chrome no siempre respeta el
  // overflow del body con el dedo). Se corta el gesto ahí: solo se desliza lo
  // que está DENTRO de la ventana.
  document.addEventListener('touchmove', (e) => {
    if (!hayModalAbierto()) return;
    const t = e.target;
    if (t && t.closest && (t.closest('.modal') || t.closest('.camara'))) return;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
})();

function esCampoDeTexto(el) {
  if (!el) return false;
  const t = (el.tagName || '').toLowerCase();
  return t === 'input' || t === 'textarea' || el.isContentEditable;
}

// ── El pip del escáner ──────────────────────────────────────────────────────
// El sonido lo arma el navegador: el pip de un lector láser es un tono puro, así
// que sintetizado suena igual, no pesa nada y suena en el acto (un archivo de
// audio hay que cargarlo, y el primer escaneo del día llegaría mudo).
let audio = null;

function prepararAudio() {
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch (_) { audio = null; }
}

function tono(hz, ms, volumen = 0.22, demora = 0) {
  if (!audio) return;
  const t0 = audio.currentTime + demora;
  const osc = audio.createOscillator();
  const vol = audio.createGain();
  osc.type = 'square';            // el timbre seco del lector, no un pito redondo
  osc.frequency.value = hz;
  // Entra y sale rápido, pero no de golpe: cortado en seco chasquea.
  vol.gain.setValueAtTime(0.0001, t0);
  vol.gain.exponentialRampToValueAtTime(volumen, t0 + 0.008);
  vol.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
  osc.connect(vol);
  vol.connect(audio.destination);
  osc.start(t0);
  osc.stop(t0 + ms / 1000 + 0.02);
}

function pip() { prepararAudio(); tono(2730, 110); }
function pipMal() { prepararAudio(); tono(440, 130); tono(300, 180, 0.22, 0.15); }

// Los navegadores no dejan sonar nada hasta que la persona toca la pantalla: se
// deja el audio listo en el primer toque, no en el primer escaneo.
document.addEventListener('pointerdown', prepararAudio, { once: true });
document.addEventListener('keydown', prepararAudio, { once: true });

function flash(texto, tipo = '') {
  // Con la cámara abierta no hace falta: el marcador de abajo ya dice lo que
  // entró, y el aviso flotante le tapaba el botón de Listo.
  if (camara) return;
  let el = document.getElementById('flash-caja');
  if (!el) {
    el = document.createElement('div');
    el.id = 'flash-caja';
    document.body.appendChild(el);
  }
  el.className = 'flash' + (tipo ? ' flash--' + tipo : '');
  el.textContent = texto;
  requestAnimationFrame(() => el.classList.add('is-show'));
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('is-show'), 2200);
}

// Deja constancia de que ese codigo ya entro, y pide que el producto se mueva
// antes de volver a contarlo. Vale para los dos caminos: el lector de mano y la
// camara. Sin esto, con la camara abierta y el lector pasando el mismo codigo,
// el producto entraba dos veces.
function marcarLeido(codigo) {
  if (!camara) return;
  camara.leidos.set(codigo, Date.now());
  camara.escenaRef = firmaEscena(camara.video);
  camara.escenaCambio = false;
}

async function procesarEscaneo(codigo) {
  const limpio = (codigo || '').trim();
  if (!limpio) return;
  // El código pudo escribirse dentro del buscador (si tenía el foco): se limpia
  // para que la próxima lectura empiece en blanco.
  const q = $('q');
  if (q) q.value = '';
  estado.resultados = [];

  // Una gift card (23/12) no es un producto: se vende o se paga con ella.
  if (esCodigoGift(limpio)) {
    pip();
    if (camara) cerrarCamara();
    giftEscaneada(limpio);
    return;
  }

  const v = estado.porBarcode.get(limpio);
  if (v) {
    pip();
    agregar(v);
    marcarLeido(limpio);
    flash(v.producto, 'ok');
    return;
  }
  // No está en el catálogo que tiene la caja. Antes de darlo por perdido se le
  // pregunta a Shopify: cubre los códigos recién cargados y, sobre todo, los
  // SECUNDARIOS (una variante puede tener varios códigos y la API solo devuelve
  // el principal, pero el buscador de Shopify los conoce todos).
  const enShopify = await preguntarAShopify(limpio);
  // Está en Shopify, pero en borrador: no se vende todavía. Antes salía "ese
  // código no está en el catálogo", que era mentira y dejaba esperando a que
  // apareciera algo que ya estaba cargado. Ahora sale en la lista con su aviso,
  // y un toque lo activa y lo agrega.
  if (enShopify && enShopify.borrador) {
    pipMal();
    estado.resultados = [enShopify];
    estado.resultadosTotal = 1;
    estado.buscadoEnShopify = false;
    estado.codigoSinHallar = '';
    marcarLeido(limpio);
    pintar();
    if (camara) fichaCamara(limpio, 'Está en borrador en Shopify', enShopify);
    else flash(`${enShopify.producto}: está en borrador, toque para activarlo`, 'mal');
    return;
  }
  if (enShopify) {
    estado.catalogo.push({
      ...enShopify,
      busca: norm([enShopify.producto, enShopify.marca, enShopify.variante].filter(Boolean).join(' ')),
    });
    estado.porBarcode.set(limpio, enShopify);
    if (enShopify.variant_id) estado.porVariante.set(enShopify.variant_id, enShopify);
    pip();
    agregar(enShopify);
    marcarLeido(limpio);
    if (camara) { fichaCamara(limpio); ventaCamara(); }
    else flash(enShopify.producto, 'ok');
    return;
  }

  pipMal();
  if (q) { q.value = limpio; estado.resultados = buscarProductos(limpio); }
  estado.codigoSinHallar = limpio;
  pintar();
  if (camara) fichaCamara(limpio, 'Ese código no está en el catálogo');
  else flash('Ese código no está en el catálogo', 'mal');
}

// Una sola consulta, rápida: no rearma el catálogo entero.
async function preguntarAShopify(codigo) {
  try {
    return await api('/admin/caja/codigo?codigo=' + encodeURIComponent(codigo)
                     + '&borradores=1');
  } catch (_) {
    return null;   // 404 (no existe) o sin señal: sigue el camino de siempre
  }
}

// Pide el catálogo del momento (sin esperar al refresco de fondo) y vuelve a
// probar ese código: es lo que hace falta apenas se carga un código en Shopify.
async function buscarDeNuevo(codigo) {
  if (!String(codigo || '').trim()) return;   // sin código no hay qué buscar
  const caja = document.getElementById('camara-marcador');
  if (caja) caja.innerHTML = '<p class="camara__ayuda"><span class="puntos">Buscando en Shopify</span></p>';
  else flash('Buscando en Shopify…');
  let v = await preguntarAShopify(codigo);
  if (v && v.borrador) {
    // Sí estaba: lo que faltaba no era refrescar nada, sino activarlo.
    marcarLeido(codigo);
    estado.codigoSinHallar = '';
    if (caja) fichaCamara(codigo, 'Está en borrador en Shopify', v);
    else { estado.resultados = [v]; estado.resultadosTotal = 1; pintar();
           flash(`${v.producto}: está en borrador, toque para activarlo`, 'mal'); }
    return;
  }
  if (v) {
    estado.catalogo.push({
      ...v, busca: norm([v.producto, v.marca, v.variante].filter(Boolean).join(' ')),
    });
    estado.porBarcode.set(codigo, v);
    if (v.variant_id) estado.porVariante.set(v.variant_id, v);
  } else {
    // Último recurso: rearmar el catálogo completo contra Shopify.
    try {
      const data = await api('/admin/caja/catalogo?refrescar=1');
      estado.catalogo = (data.variantes || []).map((x) => ({
        ...x, busca: norm([x.producto, x.marca, x.variante].filter(Boolean).join(' ')),
      }));
      indexarCatalogo();
    } catch (_) {
      if (caja) fichaCamara(codigo, 'No se pudo consultar. Revise la señal.');
      return;
    }
    v = estado.porBarcode.get(codigo);
  }
  if (!v) {
    if (caja) fichaCamara(codigo, 'Ese código sigue sin estar en Shopify');
    else flash('Ese código sigue sin estar en Shopify', 'mal');
    return;
  }
  // Queda marcado como ya leído, no borrado: si se borrara, con el producto
  // todavía delante de la cámara entraría una segunda vez al instante.
  marcarLeido(codigo);
  estado.codigoSinHallar = '';
  agregar(v);
  if (camara) fichaCamara(codigo);
  else flash(v.producto, 'ok');
}

// Se escucha en fase de CAPTURA para llegar antes que el manejador del buscador:
// así una lectura no se procesa dos veces (una por el lector y otra por el Enter
// del campo).
document.addEventListener('keydown', (e) => {
  if (estado.cargandoCatalogo || estado.resultado || hayModalAbierto()) return;

  const activo = document.activeElement;
  // Si la cajera está escribiendo a mano en OTRO campo (precio, recibí, clienta),
  // no le robamos las teclas.
  if (esCampoDeTexto(activo) && activo.id !== 'q') return;

  const ahora = Date.now();

  if (e.key === 'Enter') {
    // Solo se toma como lectura si las teclas vinieron al ritmo del lector.
    if (bufer.length >= LARGO_MINIMO) {
      e.preventDefault();
      e.stopPropagation();
      const codigo = bufer;
      bufer = '';
      procesarEscaneo(codigo);
      return;
    }
    bufer = '';
    return;
  }
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;

  // Pausa larga = tecleo humano: el búfer arranca de nuevo.
  if (ahora - ultimaTecla > RITMO_LECTOR) bufer = '';
  bufer += e.key;
  ultimaTecla = ahora;

  // Lectores que no mandan Enter: se cierra el código al quedarse quieto.
  clearTimeout(cierreBufer);
  cierreBufer = setTimeout(() => {
    if (bufer.length >= LARGO_MINIMO) {
      const codigo = bufer;
      bufer = '';
      procesarEscaneo(codigo);
    }
    bufer = '';
  }, 140);
}, true);

document.addEventListener('click', (e) => {
  if (esTactil || estado.resultado || hayModalAbierto()) return;
  if (esCampoDeTexto(e.target) || e.target.closest('button, a, label')) return;
  enfocarBuscador();
});

// ── Escanear con la cámara ───────────────────────────────────────────────────
// Es el respaldo del lector, sobre todo para cobrar desde el teléfono. Chrome de
// Android trae un detector propio; donde no está (Safari), se carga ZXing.
const FORMATOS_CODIGO = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

// La franja del fotograma que entra en el visor (que recorta por los bordes).
// Se calcula porque el fotograma puede venir vertical u horizontal segun el
// telefono, y lo que se analiza tiene que ser lo mismo que la cajera ve.
function zonaVisible(video, visor) {
  const arVisor = (visor.clientWidth || 4) / (visor.clientHeight || 3);
  const arVideo = (video.videoWidth || 4) / (video.videoHeight || 3);
  return arVideo > arVisor
    ? { w: arVisor / arVideo, h: 1 }    // video mas ancho: se recortan los lados
    : { w: 1, h: arVideo / arVisor };   // video mas alto: se recorta arriba y abajo
}

// Un recorte mas cerrado dentro de lo visible, para los codigos chicos.
function zonaCerca(zona) {
  return { w: zona.w * 0.62, h: zona.h * 0.55 };
}

// Dibuja un recorte centrado del video en el lienzo, ampliado si es chico.
function recorte(video, lienzo, zona, filtro, anchoMaximo) {
  const w = Math.round(video.videoWidth * zona.w);
  const h = Math.round(video.videoHeight * zona.h);
  if (!w || !h) return false;
  // Se amplía si el recorte es chico y se achica si pasa del ancho máximo que
  // pida quien llama: un lienzo enorme no lee ni un código más y hace lento el
  // escaneo, que es lo que se nota en el teléfono.
  let f = w >= 1100 ? 1 : 2;
  if (anchoMaximo && w * f > anchoMaximo) f = anchoMaximo / w;
  lienzo.width = Math.round(w * f); lienzo.height = Math.round(h * f);
  const c = lienzo.getContext('2d');
  // Con suavizado: sin él, al ampliar las barras finas se cuantizan y cambian
  // de grosor, y el código se lee mal.
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  c.filter = filtro || 'none';
  c.drawImage(video, Math.round((video.videoWidth - w) / 2),
              Math.round((video.videoHeight - h) / 2), w, h,
              0, 0, lienzo.width, lienzo.height);
  c.filter = 'none';
  return true;
}
const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';

let camara = null;
// Cada apertura lleva su número. Abrir la cámara tarda (permiso, video, lector)
// y en ese rato la pueden cerrar o volver a abrir: el número deja descartar lo
// que venía en camino de una apertura que ya no vale.
let sesionCamara = 0;

async function detectarCamara() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    const equipos = await navigator.mediaDevices.enumerateDevices();
    estado.hayCamara = equipos.some((e) => e.kind === 'videoinput');
    if (estado.hayCamara) pintar();
  } catch (_) { /* sin permisos no se puede saber: se deja el botón oculto */ }
}

function cargarZxing() {
  if (window.ZXing) return Promise.resolve();
  return new Promise((ok, mal) => {
    const sc = document.createElement('script');
    sc.src = ZXING_URL;
    sc.onload = ok;
    sc.onerror = () => mal(new Error('No se pudo cargar el lector'));
    document.head.appendChild(sc);
  });
}

// Dentro de la cámara hay que ver que el producto entró: el aviso flotante solo
// no alcanzaba (de hecho quedaba tapado), y la clienta escaneó cinco veces lo
// mismo sin darse cuenta.
// Debajo del visor va la ficha del último producto escaneado, con sus botones de
// cantidad: es lo que pidió la clienta para no tener que salir de la cámara para
// corregir. También resuelve el caso de llevar dos iguales.
// La venta, dentro de la hoja: la cajera ve entrar cada producto con su precio y
// el total sumando, sin salir de la cámara.
function ventaCamara() {
  const caja = document.getElementById('camara-venta');
  if (!caja) return;
  if (!estado.venta.length) {
    caja.innerHTML = '<p class="camara__vacia">Todavía no hay productos</p>';
    return;
  }
  const unidades = estado.venta.reduce((n, l) => n + l.cantidad, 0);
  caja.innerHTML = `
    <div class="camara__total">
      <span>Total <i>· ${unidades} producto${unidades !== 1 ? 's' : ''}</i></span>
      <b>${L(total())}</b>
    </div>`;
  // Lo último agregado se lleva a la vista en la pantalla de atrás, justo encima
  // de la hoja: el detalle con fotos se lee ahí, no dentro de la cámara.
  verUltimoEnElFondo();
  // Y otra vez cuando la hoja terminó de entrar: mientras se desliza, su borde
  // todavía no está donde va a quedar y la cuenta sale corrida.
  const hoja = document.querySelector('.camara__hoja');
  if (hoja && hoja.getAnimations().length) {
    Promise.all(hoja.getAnimations().map((a) => a.finished))
      .then(() => verUltimoEnElFondo())
      .catch(() => {});
  }
}

function verUltimoEnElFondo() {
  const lineas = document.querySelectorAll('.li');
  const ultima = lineas[lineas.length - 1];
  const hoja = document.querySelector('.camara__hoja');
  if (!ultima || !hoja) return;
  // Hueco al pie mientras la cámara está abierta: sin él la página ya está al
  // final del scroll y la última línea no puede subir por encima de la hoja.
  const main = $('caja-main');
  if (main) main.style.paddingBottom = Math.round(hoja.getBoundingClientRect().height + 24) + 'px';
  // Se acomoda la pantalla de atrás para que lo último agregado quede JUSTO
  // encima de la hoja. Si no, en el teléfono la hoja tapa la parte de la lista
  // donde acaba de entrar el producto.
  const libre = hoja.getBoundingClientRect().top;
  const desfase = ultima.getBoundingClientRect().bottom - (libre - 12);
  // Instantáneo, no suave: el desplazamiento animado se pausa cuando el sistema
  // ahorra recursos, y en el mostrador conviene que el salto sea inmediato.
  if (Math.abs(desfase) > 6) window.scrollBy(0, desfase);
}

// Una miniatura de 16x16 del video. Sirve para saber si la escena cambió: al
// apartar un producto cambia mucho; al reenfocar, casi nada (a ese tamaño el
// promedio de cada celda ya es un desenfoque). Es lo que permite distinguir
// "volvió a pasar el producto" de "lo dejó delante de la cámara".
const OJO = document.createElement('canvas');
OJO.width = 16; OJO.height = 16;

function firmaEscena(video) {
  try {
    const c = OJO.getContext('2d', { willReadFrequently: true });
    c.drawImage(video, 0, 0, 16, 16);
    const d = c.getImageData(0, 0, 16, 16).data;
    const a = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      a[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
    }
    return a;
  } catch (_) { return null; }
}

function cambioLaEscena(a, b) {
  if (!a || !b) return true;
  let suma = 0;
  for (let i = 0; i < 256; i++) suma += Math.abs(a[i] - b[i]);
  return suma / 256 > 12;
}

function fichaCamara(codigo, aviso, borrador) {
  if (!camara) return;
  const caja = document.getElementById('camara-marcador');
  if (!caja) return;

  if (aviso) {
    const puedeReintentar = aviso.includes('no está en el catálogo');
    caja.innerHTML = `<div class="camara__aviso">
        <p class="camara__ayuda camara__ayuda--mal">${esc(aviso)}${
          borrador ? '<br />' + esc(borrador.producto) : ''}</p>
        ${borrador ? `<button class="camara__mas" type="button" data-activar>
          Activarlo y agregarlo</button>` : ''}
        ${puedeReintentar ? `<button class="camara__mas" type="button" data-rebuscar>
          Buscar de nuevo en Shopify</button>` : ''}
      </div>`;
    caja.dataset.codigo = '';
    const btn = caja.querySelector('[data-rebuscar]');
    if (btn) btn.addEventListener('click', () => buscarDeNuevo(codigo));
    const act = caja.querySelector('[data-activar]');
    if (act) act.addEventListener('click', async () => {
      act.disabled = true;
      act.textContent = 'Activando…';
      await activarYAgregar(borrador);
      // Con el producto ya a la venta, la ficha de siempre: nombre, precio y
      // los botones de cantidad, igual que cualquier otro escaneo.
      if (estado.porBarcode.get(codigo)) { fichaCamara(codigo); ventaCamara(); }
    });
    return;
  }
  const v = estado.porBarcode.get(codigo);
  const i = v ? estado.venta.findIndex((l) => l.variant_id === v.variant_id) : -1;
  if (i === -1) return;
  const l = estado.venta[i];
  const unidades = estado.venta.reduce((n, x) => n + x.cantidad, 0);
  caja.dataset.codigo = codigo;
  caja.innerHTML = `
    <div class="camara__ficha">
      ${l.imagen ? `<img src="${esc(l.imagen)}" alt="" />` : '<span class="camara__sinfoto">✦</span>'}
      <div class="camara__datos">
        <b>${esc(l.nombre)}</b>
        <span>${L(l.precio)} c/u · ${unidades} en la venta · ${L(total())}</span>
        ${(() => {
          // Lo que el sistema dice que hay: con el producto en la mano es cuando
          // sirve, para ver de una si el inventario cuadra con lo físico.
          const hay = existenciaDe(l.variant_id);
          if (hay == null) return '';
          return `<span class="camara__inv${l.cantidad > hay ? ' camara__inv--ojo' : ''}">${
            l.cantidad > hay ? `lleva ${l.cantidad} y el sistema tiene ${hay}`
                             : `${hay} en existencia`}</span>`;
        })()}
      </div>
      <div class="cant">
        <button data-cam-menos type="button" aria-label="Menos">−</button>
        <span>${l.cantidad}</span>
        <button data-cam-mas type="button" aria-label="Más">+</button>
      </div>
    </div>`;
  const menos = caja.querySelector('[data-cam-menos]');
  const mas = caja.querySelector('[data-cam-mas]');
  // La línea se busca EN EL MOMENTO del toque: guardarse la posición de cuando
  // se pintó la ficha hacía que, si la venta cambió, el botón le sumara a otro
  // producto.
  const donde = () => estado.venta.findIndex((x) => x.variant_id === l.variant_id);
  if (mas) mas.addEventListener('click', () => {
    const j = donde();
    if (j === -1) return;
    cambiarCantidad(j, 1); fichaCamara(codigo); ventaCamara();
  });
  if (menos) menos.addEventListener('click', () => {
    const j = donde();
    if (j === -1) return;
    cambiarCantidad(j, -1);
    // Si se quitó la última unidad, la línea desaparece. NO se borra de los ya
    // leídos: con el producto todavía delante de la cámara, volvía a entrar solo
    // y parecía que el botón no servía. Para reponerlo hay que pasarlo de nuevo,
    // que es lo que la regla de "la imagen cambió" ya sabe distinguir.
    if (donde() === -1) {
      if (camara) {
        camara.escenaRef = firmaEscena(camara.video);
        camara.escenaCambio = false;
      }
      caja.innerHTML = `<p class="camara__ayuda">Quitado de la venta</p>`;
      caja.dataset.codigo = '';
    } else {
      fichaCamara(codigo);
    }
    ventaCamara();
  });
  caja.classList.remove('camara__marcador--flash');
  void caja.offsetWidth;
  caja.classList.add('camara__marcador--flash');
}

function cerrarCamara() {
  if (!camara) return;
  sesionCamara += 1;   // invalida lo que esté en camino de esta apertura
  try { camara.stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
  if (camara.lector) { try { camara.lector.reset(); } catch (_) {} }
  clearTimeout(camara.timer);    // el ciclo de lectura está encadenado
  clearInterval(camara.ojo);
  camara.caja.remove();
  const main = $('caja-main');
  if (main) main.style.paddingBottom = '';   // se devuelve el alto normal
  document.removeEventListener('keydown', camara.porTecla);
  camara = null;
  // Solo se repinta si hay algo que mostrar: repintar rehace el buscador y le
  // quita el foco, o sea le cierra el teclado en plena escritura.
  if (estado.codigoSinHallar) pintar();
  enfocarBuscador();
}

// Lo que se le pide a la cámara. Sale aparte porque también se usa al cambiar
// de cámara sin cerrar la hoja.
function pedidoDeVideo(deviceId) {
  const v = {
    // 1920 y no más: en resolución máxima muchas cámaras enfocan más lento, y
    // para un código de barras 1920 sobra. El problema nunca fue la cantidad de
    // píxeles, fue el foco.
    width: { ideal: 1920 }, height: { ideal: 1080 },
    frameRate: { ideal: 30 },
    resizeMode: { ideal: 'none' },
    advanced: [{ focusMode: 'continuous' }],
  };
  if (deviceId) v.deviceId = { exact: deviceId };
  else v.facingMode = { ideal: 'environment' };
  return v;
}

// Las cámaras de atrás que tiene el teléfono. Solo se pueden mirar DESPUÉS de
// que dieron permiso: antes, los nombres vienen vacíos.
async function camarasDeAtras() {
  try {
    const equipos = await navigator.mediaDevices.enumerateDevices();
    const videos = equipos.filter((e) => e.kind === 'videoinput');
    const atras = videos.filter((e) => /back|rear|trasera|environment/i.test(e.label || ''));
    const lista = atras.length ? atras : videos;
    // Por el número que les pone el sistema ("camera 0", "camera2 3"): la 0 es
    // la principal. El orden en que las devuelve el navegador no lo respeta.
    return lista.slice().sort((a, b) => numeroDeCamara(a) - numeroDeCamara(b));
  } catch (_) { return []; }
}

function numeroDeCamara(equipo) {
  const m = /camera2?\s*(\d+)/i.exec(equipo.label || '');
  return m ? Number(m[1]) : 99;
}

// ¿Sabe enfocar? Una cámara de enfoque fijo —la gran angular de casi todos los
// teléfonos— nunca va a leer un código de cerca, por rápido que vaya el lector.
function sabeEnfocar(pista) {
  try {
    const cap = pista.getCapabilities && pista.getCapabilities();
    if (!cap) return null;                 // el navegador no lo dice
    if (!cap.focusMode) return null;
    return cap.focusMode.includes('continuous') || cap.focusMode.includes('single-shot');
  } catch (_) { return null; }
}

// La cámara que la dueña encontró que SÍ lee. Se recuerda para no tener que
// buscarla de nuevo en cada venta.
const CAMARA_ELEGIDA = 'pinkpower_caja_camara';

function camaraRecordada() {
  try { return localStorage.getItem(CAMARA_ELEGIDA) || ''; } catch (_) { return ''; }
}

function recordarCamara(deviceId) {
  try {
    if (deviceId) localStorage.setItem(CAMARA_ELEGIDA, deviceId);
  } catch (_) {}
}

// Cartel fijo con la cámara que está puesta. Antes solo salía un aviso de paso,
// así que al tocar "cambiar" no se sabía si había cambiado algo.
function pintarCualCamara() {
  if (!camara || !camara.visor) return;
  let cartel = camara.visor.querySelector('.camara__cual');
  if (camara.camaras.length < 2) { if (cartel) cartel.remove(); return; }
  if (!cartel) {
    cartel = document.createElement('div');
    cartel.className = 'camara__cual';
    camara.visor.appendChild(cartel);
  }
  const nombre = (camara.camaras[camara.cual] || {}).label || '';
  cartel.textContent = `Cámara ${camara.cual + 1} de ${camara.camaras.length}`
    + (nombre ? ` · ${nombre.replace(/\s*\(.*\)\s*$/, '').slice(0, 26)}` : '')
    + (camara.enfoca === false ? ' · no enfoca' : '');
  cartel.classList.toggle('camara__cual--mala', camara.enfoca === false);
}

// Cambia de cámara sin cerrar la hoja: en un teléfono con gran angular, macro y
// principal, la que entrega el navegador puede ser una de enfoque fijo, que
// nunca va a enfocar un código de cerca. Va probando las que hay hasta dar con
// una DISTINTA de la puesta: hay teléfonos que entregan la misma por más que se
// les pida otra, y entonces parecía que el botón no hacía nada.
async function cambiarDeCamara() {
  if (!camara || !camara.camaras || camara.camaras.length < 2) return;
  const sesion = camara.sesion;
  const puesta = (() => {
    try { return camara.stream.getVideoTracks()[0].getSettings().deviceId || ''; }
    catch (_) { return ''; }
  })();

  for (let salto = 1; salto <= camara.camaras.length; salto++) {
    const i = (camara.cual + salto) % camara.camaras.length;
    const elegida = camara.camaras[i];
    if (!elegida || !elegida.deviceId || elegida.deviceId === puesta) continue;
    let nuevo;
    try {
      nuevo = await navigator.mediaDevices.getUserMedia({
        video: pedidoDeVideo(elegida.deviceId), audio: false });
    } catch (_) { continue; }                       // esa no se deja: la siguiente
    if (!camara || camara.sesion !== sesion) {      // la cerraron mientras tanto
      try { nuevo.getTracks().forEach((t) => t.stop()); } catch (_) {}
      return;
    }
    let dio = '';
    try { dio = nuevo.getVideoTracks()[0].getSettings().deviceId || ''; } catch (_) {}
    if (dio && puesta && dio === puesta) {          // dio la misma: no sirve
      try { nuevo.getTracks().forEach((t) => t.stop()); } catch (_) {}
      continue;
    }
    try { camara.stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
    camara.stream = nuevo;
    camara.cual = i;
    camara.video.srcObject = nuevo;
    await camara.video.play().catch(() => {});
    camara.escenaCambio = true;    // otra cámara, otra imagen: se empieza limpio
    camara.enfoca = sabeEnfocar(nuevo.getVideoTracks()[0]);
    recordarCamara(elegida.deviceId);
    pintarCualCamara();
    flash(`Cámara ${camara.cual + 1} de ${camara.camaras.length}`
          + (camara.enfoca === false ? ' · esta no enfoca' : ''), 'ok');
    return;
  }
  flash('Este teléfono no deja cambiar de cámara', 'mal');
}

async function abrirCamara() {
  if (camara) return;
  const caja = document.createElement('div');
  caja.className = 'camara';
  caja.innerHTML = `
    <div class="camara__hoja">
      <div class="camara__venta" id="camara-venta"></div>
      <div class="camara__visor">
        <video class="camara__video" playsinline muted></video>
        <div class="camara__marco"><span></span><span></span><span></span><span></span></div>
        <p class="camara__ayuda">Apunte al código · si se ve borroso, aléjese un poco</p>
      </div>
      <div class="camara__marcador" id="camara-marcador"></div>
      <button class="btn btn--ancho camara__cerrar" type="button">Listo</button>
    </div>`;
  document.body.appendChild(caja);
  const video = caja.querySelector('video');
  const visor = caja.querySelector('.camara__visor');
  const porTecla = (e) => { if (e.key === 'Escape') cerrarCamara(); };
  document.addEventListener('keydown', porTecla);
  caja.querySelector('.camara__cerrar').addEventListener('click', cerrarCamara);

  // Se registra YA, antes de los pasos lentos: si no, durante el arranque
  // "Listo" no cerraba nada y tocar dos veces el botón abría dos cámaras.
  const sesion = ++sesionCamara;
  camara = { sesion, stream: null, video, caja, visor, timer: null, ojo: null, porTecla,
             leidos: new Map(),            // código -> cuándo entró
             candidato: '', candidatoN: 0, // confirmación de los desconocidos
             escenaRef: null, escenaCambio: true,
             paso: 0, vueltas: 0, ms: 0, ultimaCruda: '', motor: '…',
             camaras: [], cual: 0, enfoca: null };
  // Se empieza en limpio, y si había un aviso puesto hay que repintar: si no,
  // el cartel viejo se queda en la pantalla de atrás con un código que el
  // estado ya no tiene, y su botón de reintentar sale a buscar nada.
  if (estado.codigoSinHallar) { estado.codigoSinHallar = ''; pintar(); }
  ventaCamara();

  let stream;
  try {
    // Cámara trasera, la mayor resolución que dé y enfoque continuo: con los
    // ajustes por omisión la imagen salía borrosa y costaba leer el código.
    // resizeMode 'none' evita que el navegador recorte o re-escale para cumplir
    // la medida pedida: se quiere el fotograma tal cual sale del sensor.
    //
    // Si en este teléfono ya se eligió a mano una cámara que lee bien, se abre
    // esa directo: encontrarla cuesta y no se puede pedir que la busque en cada
    // venta. Si ya no existe, se cae a la de siempre.
    const recordada = camaraRecordada();
    try {
      stream = recordada
        ? await navigator.mediaDevices.getUserMedia({
            video: pedidoDeVideo(recordada), audio: false })
        : null;
    } catch (_) { stream = null; }
    if (!stream) {
      stream = await navigator.mediaDevices.getUserMedia({ video: pedidoDeVideo(), audio: false });
    }
  } catch (err) {
    if (camara && camara.sesion === sesion) cerrarCamara();
    else { caja.remove(); document.removeEventListener('keydown', porTecla); }
    flash('No se pudo abrir la cámara. Revise el permiso.', 'mal');
    return;
  }
  // La cerraron mientras se pedía el permiso: se apaga lo que llegó tarde.
  if (!camara || camara.sesion !== sesion) {
    try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
    return;
  }
  camara.stream = stream;
  video.srcObject = stream;
  await video.play().catch(() => {});
  // Otra vez: arrancar el video también tarda, y si la cerraron en el medio todo
  // lo que sigue tocaría una cámara que ya no existe.
  if (!camara || camara.sesion !== sesion) return;

  // Tocar la imagen reenfoca, como en la cámara del teléfono. Es lo que saca de
  // apuros cuando el código quedó borroso y la cámara no se da cuenta sola.
  if (visor) {
    visor.addEventListener('click', async () => {
      const pista = stream.getVideoTracks()[0];
      if (!pista) return;
      visor.classList.add('is-enfocando');
      setTimeout(() => visor.classList.remove('is-enfocando'), 600);
      try {
        // Sacarlo de continuo y devolverlo obliga a enfocar de nuevo.
        await pista.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] });
        await pista.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      } catch (_) { /* la camara no deja tocar el enfoque: no pasa nada */ }
    });
  }

  // Con el permiso ya dado se puede ver qué cámaras hay. Si el navegador nos dio
  // una que no es la principal (pasa en los teléfonos con varias de atrás), se
  // cambia a la primera de la lista, que es la que el sistema pone primero.
  camara.camaras = await camarasDeAtras();
  camara.cual = 0;
  if (!camara || camara.sesion !== sesion) {
    try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
    return;
  }
  try {
    const actual = stream.getVideoTracks()[0].getSettings().deviceId;
    const donde = camara.camaras.findIndex((c) => c.deviceId === actual);
    if (donde >= 0) camara.cual = donde;
    camara.enfoca = sabeEnfocar(stream.getVideoTracks()[0]);

    // Si la que nos dieron NO sabe enfocar, se prueban las otras hasta dar con
    // una que sí. Es lo que decide de verdad: una cámara de enfoque fijo no lee
    // un código de cerca ni con el mejor lector. Pero si la cajera ya eligió una
    // a mano, manda la suya: ella vio cuál lee.
    if (camara.enfoca === false && !camaraRecordada()) {
      for (let i = 0; i < camara.camaras.length; i++) {
        const otra = camara.camaras[i];
        if (!otra.deviceId || i === camara.cual) continue;
        let probar;
        try {
          probar = await navigator.mediaDevices.getUserMedia({
            video: pedidoDeVideo(otra.deviceId), audio: false });
        } catch (_) { continue; }
        if (!camara || camara.sesion !== sesion) {
          try { probar.getTracks().forEach((t) => t.stop()); } catch (_) {}
          return;
        }
        const enfoca = sabeEnfocar(probar.getVideoTracks()[0]);
        if (enfoca !== false) {
          try { stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
          stream = probar;
          camara.stream = probar;
          camara.cual = i;
          camara.enfoca = enfoca;
          video.srcObject = probar;
          await video.play().catch(() => {});
          break;
        }
        try { probar.getTracks().forEach((t) => t.stop()); } catch (_) {}
      }
    }
  } catch (_) { /* si algo falla se sigue con la que ya estaba */ }
  if (!camara || camara.sesion !== sesion) return;

  // Botón para ir cambiando de cámara, si hay más de una atrás. Es la salida
  // cuando la que eligió el navegador no enfoca de cerca.
  if (camara.camaras.length > 1 && visor) {
    const btn = document.createElement('button');
    btn.className = 'camara__cambiar';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Cambiar de cámara');
    btn.innerHTML = svg('<path d="M3 8a2 2 0 0 1 2-2h2.2l1.2-2h6.8l1.2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>'
      + '<path d="M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0"></path>', 1.8)
      + '<span>cambiar</span>';
    btn.addEventListener('click', (ev) => { ev.stopPropagation(); cambiarDeCamara(); });
    visor.appendChild(btn);
  }
  pintarCualCamara();

  const pista = stream.getVideoTracks()[0];
  // Sin zoom automático: el de la cámara es digital y recorta píxeles de verdad,
  // así que ponerlo de entrada empeora la imagen para todos. Queda a mano, en
  // los botones de abajo, para cuando haga falta alejarse del producto.
  try {
    const s = pista.getSettings ? pista.getSettings() : {};
    if ((s.width || 0) < 1280) {   // el navegador dio poco: se insiste una vez
      await pista.applyConstraints({ width: { ideal: 1920 }, height: { ideal: 1080 } });
    }
  } catch (_) {}

  // Acercamiento a mano. Es la salida al problema de fondo: la camara no enfoca
  // de muy cerca, asi que hay que alejar el telefono; acercando con el zoom, el
  // codigo vuelve a llenar el cuadro sin salirse del rango de enfoque.
  try {
    const cap = pista.getCapabilities && pista.getCapabilities();
    if (cap && cap.zoom && cap.zoom.max > cap.zoom.min && visor) {
      let nivel = pista.getSettings().zoom || cap.zoom.min;
      const paso = Math.max((cap.zoom.max - cap.zoom.min) / 8, cap.zoom.step || 0.1);
      const mandos = document.createElement('div');
      mandos.className = 'camara__zoom';
      mandos.innerHTML = '<button type="button" data-zoom="+" aria-label="Acercar">+</button>'
        + '<button type="button" data-zoom="-" aria-label="Alejar">−</button>';
      mandos.addEventListener('click', async (ev) => {
        ev.stopPropagation();          // no vale como toque para reenfocar
        const b = ev.target.closest('[data-zoom]');
        if (!b) return;
        nivel = Math.min(cap.zoom.max, Math.max(cap.zoom.min,
          nivel + (b.dataset.zoom === '+' ? paso : -paso)));
        try { await pista.applyConstraints({ advanced: [{ zoom: nivel }] }); } catch (_) {}
      });
      visor.appendChild(mandos);
    }
  } catch (_) {}

  // Linterna: en la tienda el producto suele quedar a contraluz o en sombra.
  try {
    const puede = pista.getCapabilities && pista.getCapabilities();
    if (puede && puede.torch) {
      const btn = document.createElement('button');
      btn.className = 'camara__luz';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Encender la luz');
      btn.innerHTML = svg('<path d="M9 18h6"></path><path d="M10 22h4"></path>'
        + '<path d="M12 2a7 7 0 0 0-4 12.7V18h8v-3.3A7 7 0 0 0 12 2z"></path>', 1.8);
      let encendida = false;
      btn.addEventListener('click', async () => {
        encendida = !encendida;
        try {
          await pista.applyConstraints({ advanced: [{ torch: encendida }] });
          btn.classList.toggle('is-on', encendida);
        } catch (_) {}
      });
      caja.appendChild(btn);
    }
  } catch (_) {}
  // Vigila si la escena cambió desde el último producto que entró: es lo que
  // distingue "lo volvió a pasar" de "lo dejó delante de la cámara".
  camara.ojo = setInterval(() => {
    if (!camara || camara.escenaCambio) return;
    if (cambioLaEscena(firmaEscena(camara.video), camara.escenaRef)) {
      camara.escenaCambio = true;
    }
  }, 200);

  const motor = await armarMotor(video);
  if (!camara || camara.sesion !== sesion) return;   // la cerraron mientras tanto
  if (!motor) {
    cerrarCamara();
    flash('Este navegador no puede escanear con la cámara', 'mal');
    return;
  }
  camara.motor = motor.nombre;
  if (MODO_PRUEBA) panelDiagnostico();
  cicloEscaneo(motor, sesion);
}

// ── El ciclo de lectura ───────────────────────────────────────────────────────
// Encadenado, no por intervalo: la vuelta siguiente arranca cuando terminó la
// anterior. Con un intervalo fijo, en el teléfono se encimaban las llamadas
// (analizar un fotograma tarda más que el intervalo) y el escaneo se arrastraba.
async function cicloEscaneo(motor, sesion) {
  // Se corta si esta cámara ya no es la de ahora: al cerrar y volver a abrir, el
  // ciclo viejo seguía analizando en paralelo con el nuevo.
  if (!camara || camara.sesion !== sesion) return;
  const arranque = (window.performance || Date).now();
  try {
    const v = camara.video;
    if (v.readyState >= 2 && v.videoWidth) {
      const codigo = await motor.leer(v, camara.paso);
      camara.paso = (camara.paso + 1) % 3;
      camara.vueltas += 1;
      camara.ms = Math.round((window.performance || Date).now() - arranque);
      if (codigo) { camara.ultimaCruda = codigo; alLeer(codigo); }
    }
  } catch (_) { /* un fotograma que no se pudo leer no rompe el ciclo */ }
  if (!camara || camara.sesion !== sesion) return;
  camara.timer = setTimeout(() => cicloEscaneo(motor, sesion), 60);
}

// Cada vuelta mira UNA zona, rotando: el fotograma entero, la franja que se ve
// en el visor, y un recorte cerrado del centro con contraste (el que rescata los
// códigos chicos y los impresos sobre plástico brillante). Así cada vuelta es
// corta y entre tres se cubre todo.
const CONTRASTE = 'grayscale(1) contrast(2.2) brightness(1.1)';

async function armarMotor(video) {
  // 1) El lector del navegador, que va por hardware y es el bueno.
  if ('BarcodeDetector' in window) {
    try {
      let formatos = FORMATOS_CODIGO;
      if (window.BarcodeDetector.getSupportedFormats) {
        // Solo los que dice soportar: pidiéndole uno que no tiene, fallaba el
        // lector entero y se caía al de software, mucho más lento.
        const soportados = await window.BarcodeDetector.getSupportedFormats();
        formatos = FORMATOS_CODIGO.filter((f) => soportados.includes(f));
      }
      if (formatos.length) {
        const detector = new window.BarcodeDetector({ formats: formatos });
        const lienzo = document.createElement('canvas');
        await detector.detect(video);      // una prueba: si no sirve, tira acá
        return {
          nombre: 'navegador',
          leer: async (v, paso) => {
            if (paso === 0) {
              const r = await detector.detect(v);
              return r && r.length ? r[0].rawValue : '';
            }
            const zona = zonaVisible(v, camara.visor);
            if (!recorte(v, lienzo, paso === 1 ? zona : zonaCerca(zona),
                         paso === 1 ? null : CONTRASTE)) return '';
            const r = await detector.detect(lienzo);
            return r && r.length ? r[0].rawValue : '';
          },
        };
      }
    } catch (_) { /* sin lector propio: se usa el de software */ }
  }

  // 2) El de software, para los navegadores que no traen lector.
  try {
    await cargarZxing();
    const lector = new window.ZXing.BrowserMultiFormatReader();
    if (camara) camara.lector = lector;
    const lienzo = document.createElement('canvas');
    const leerDe = (cv) => {
      const fuente = new window.ZXing.HTMLCanvasElementLuminanceSource(cv);
      const mapa = new window.ZXing.BinaryBitmap(new window.ZXing.HybridBinarizer(fuente));
      const r = lector.decodeBitmap(mapa);
      return r ? r.getText() : '';
    };
    return {
      nombre: 'software',
      leer: async (v, paso) => {
        // El fotograma entero son casi cuatro millones de píxeles: en el
        // teléfono eso es carísimo, así que se achica antes de analizarlo.
        const zona = paso === 0 ? { w: 1, h: 1 }
                   : paso === 1 ? zonaVisible(v, camara.visor)
                   : zonaCerca(zonaVisible(v, camara.visor));
        if (!recorte(v, lienzo, zona, paso === 2 ? CONTRASTE : null, 1280)) return '';
        try { return leerDe(lienzo); } catch (_) { return ''; }
      },
    };
  } catch (_) {
    return null;
  }
}

// ── Qué se acepta y qué no ────────────────────────────────────────────────────
function alLeer(texto) {
  const codigo = String(texto || '').trim();
  if (!codigo || !camara) return;
  const ahora = Date.now();

  // Un código que ESTÁ en el catálogo entra con una sola lectura. Que una
  // lectura errada caiga justo sobre uno de los mil quinientos códigos de la
  // tienda es practicamente imposible, y exigir dos dejaba afuera los códigos
  // difíciles —que son los que se leen una vez cada tantos intentos— o sea
  // justo los que hay que rescatar.
  // Uno DESCONOCIDO pide dos lecturas iguales, sin apuro de tiempo: ahí sí lo
  // más probable es que sea una lectura errada (así se coló un 663350092868 que
  // no existe, mientras el frasco decía 663350092738).
  if (!estado.porBarcode.has(codigo)) {
    if (camara.candidato !== codigo) {
      camara.candidato = codigo;
      camara.candidatoN = 1;
      return;
    }
    camara.candidatoN += 1;
    if (camara.candidatoN < 2) return;
  }

  // Volver a pasar el mismo producto suma otra unidad, que es lo natural en el
  // mostrador. Pero uno quieto delante de la cámara se lee muchas veces por
  // segundo: para no cobrar de más, solo vuelve a contar cuando la imagen
  // cambió, o sea cuando el producto de verdad se movió.
  const visto = camara.leidos.get(codigo);
  if (visto !== undefined && (ahora - visto < 1200 || !camara.escenaCambio)) {
    const marcador = document.getElementById('camara-marcador');
    if (marcador && marcador.dataset.codigo !== codigo) fichaCamara(codigo);
    return;
  }

  camara.leidos.set(codigo, ahora);
  camara.candidato = '';
  camara.candidatoN = 0;
  camara.escenaRef = firmaEscena(camara.video);
  camara.escenaCambio = false;
  if (navigator.vibrate) navigator.vibrate(40);

  const antes = estado.venta.reduce((n, l) => n + l.cantidad, 0);
  procesarEscaneo(codigo);
  const entro = estado.venta.reduce((n, l) => n + l.cantidad, 0) > antes;
  if (entro) fichaCamara(codigo);
  else fichaCamara(codigo, 'Ese código no está en el catálogo');
  ventaCamara();
}

// ── Diagnóstico (solo en modo prueba) ─────────────────────────────────────────
// Con una foto de esta pantalla se sabe qué lector usó el teléfono, qué
// resolución dio y si está leyendo algo, en vez de andar adivinando.
function panelDiagnostico() {
  const caja = document.createElement('div');
  caja.className = 'camara__diag';
  camara.visor.appendChild(caja);
  const sesion = camara.sesion;
  let antes = 0, cuando = Date.now();
  const refresco = setInterval(() => {
    // Se apaga con SU cámara: mirando solo si hay cámara, tras cerrar y volver a
    // abrir seguía corriendo el de la anterior.
    if (!camara || camara.sesion !== sesion) { clearInterval(refresco); return; }
    const t = Date.now();
    const vps = Math.round((camara.vueltas - antes) * 1000 / Math.max(1, t - cuando));
    antes = camara.vueltas; cuando = t;
    const v = camara.video;
    const cam = (camara.camaras || [])[camara.cual];
    const nombre = cam && cam.label ? cam.label.slice(0, 24) : 'la que dio el navegador';
    const foco = camara.enfoca === true ? 'enfoca'
               : camara.enfoca === false ? 'SIN ENFOQUE' : 'foco: no lo dice';
    caja.innerHTML = `lector: ${esc(camara.motor)} · ${v.videoWidth}×${v.videoHeight}<br>`
      + `cámara ${camara.cual + 1}/${(camara.camaras || []).length || 1}: ${esc(nombre)}<br>`
      + `${esc(foco)} · ${vps}/s · ${camara.ms} ms<br>`
      + `leído: ${esc(camara.ultimaCruda || '—')}`;
  }, 700);
}

// ── Arranque ─────────────────────────────────────────────────────────────────
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') guardarVenta();
});

// El alto real de la barra de arriba y de la cinta de prueba. Escritos a mano en
// el CSS se desincronizan en cuanto se agrega un boton, y la pantalla deja de
// cuadrar por unos pixeles: aparece scroll donde no deberia haberlo.
function medirBarras() {
  const raiz = document.documentElement;
  const top = document.querySelector('.top');
  const cinta = document.querySelector('.cinta-prueba');
  if (top) raiz.style.setProperty('--alto-top',
    Math.ceil(top.getBoundingClientRect().height) + 'px');
  const alto = (cinta && cinta.offsetParent !== null)
    ? Math.ceil(cinta.getBoundingClientRect().height) : 0;
  raiz.style.setProperty('--alto-cinta', alto + 'px');
}

let relojesPuestos = false;

function arrancar() {
  mostrarCaja();
  const recuperada = recuperarVenta();
  if (MODO_PRUEBA) document.body.classList.add('es-prueba');
  pintar();
  medirBarras();
  window.addEventListener('resize', medirBarras);
  // Apenas está el catálogo, lo de último minuto: el servidor sirve su copia
  // de hasta dos minutos atrás, y recargar la página no la renovaba. Por eso
  // Ailin daba "refresh, refresh, refresh y nada que refresca".
  cargarCatalogo().then(repasarNovedades);
  cargarRecientes();
  detectarCamara();
  // Una sola vez aunque se vuelva a entrar: arrancar() corre otra vez después
  // del login, y eso dejaba dos relojes andando a la vez.
  if (!relojesPuestos) {
    relojesPuestos = true;
    // Lo cambiado hace poco: son 0,3 s contra los 17 que cuesta el catálogo
    // entero, así que se puede preguntar cada minuto.
    // Solo con la caja a la vista (5/12): si después se cerró la sesión o se
    // quedó sin permiso, los relojes seguían llamando y cada 403 sacaba un aviso.
    const cajaVisible = () => !$('caja-view').classList.contains('hidden');
    setInterval(() => { if (cajaVisible()) repasarNovedades(); }, 60000);
    // Y al volver a la caja, de una. Es justo el momento: fue a Shopify a
    // subir la cantidad de lo que acaba de llegar y vuelve a cobrarlo.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && cajaVisible()) repasarNovedades();
    });
    // El catálogo entero, de vez en cuando: es el único que se entera de lo
    // que desapareció de Shopify sin dejar rastro.
    setInterval(() => { if (cajaVisible()) repasarCatalogo(); }, 600000);
  }
  if (recuperada) {
    setTimeout(() => flash('Retomamos la venta que tenías a medias', 'ok'), 800);
  }
}

if (token && sesionVencida(token)) {
  token = null;
  localStorage.removeItem(TOKEN_KEY);
  olvidarPerfil();
  mostrarLogin('vencida');
} else if (token) {
  // Antes de abrir, quién es y qué puede (5/12). Mientras tanto se ve el
  // círculo de carga (`con-sesion`), no el login ni la caja.
  entrar();
} else {
  mostrarLogin();
}
