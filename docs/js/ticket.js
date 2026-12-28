// El ticket de la impresora térmica: el dibujo (lo usan la página del recibo y
// la caja) y el envío directo a la impresora por el cable USB.
//
// Antes el ticket solo salía como imagen por el menú de compartir del teléfono
// y lo imprimía una app aparte, que trata el rollo como hojas con su propio
// "alto de página": según cómo estuviera configurada, el ticket salía gigante o
// cortado. Por USB (WebUSB, Chrome en Android con la impresora en el USB-C) se
// le habla a la impresora directo en ESC/POS y sale siempre a tamaño real.

const L = (n) => 'L. ' + (Number(n) || 0).toLocaleString('es-HN', {
  minimumFractionDigits: 2, maximumFractionDigits: 2 });

const PAGOS = { 'gift card': 'Gift card', efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia',
                credito: 'Crédito', contraentrega: 'Contraentrega' };

function fecha(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('es-HN', { day: '2-digit', month: 'long', year: 'numeric' })
    + ' · ' + d.toLocaleTimeString('es-HN', { hour: '2-digit', minute: '2-digit' });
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

function textoDePago(r) {
  // Hay recibos viejos con el banco anotado pero sin la forma de pago (#1823):
  // con banco, fue transferencia; decir solo "Pagado" quedaba raro.
  // Pago mixto (efectivo + tarjeta): arriba solo "Mixto"; cuánto entró por
  // cada forma va abajo del total (#2065; Ailin, 7/12).
  if (r.pagos && r.pagos.length > 1) {
    return 'Mixto' + (r.pagado === false ? ' · pendiente' : '');
  }
  const forma = PAGOS[r.pago] || r.pago || (r.banco ? 'Transferencia' : '');
  const banco = r.banco ? ' · ' + r.banco : '';
  if (!forma) return r.pagado === false ? 'Pendiente' : 'Pagado';
  return forma + banco + (r.pagado === false ? ' · pendiente' : '');
}

// Cómo se entrega, en las mismas tres palabras del reporte (Ailin, 9/12). El
// flete se llame como se llame: el nombre lo dice casi siempre y si no, manda
// el monto (el local cuesta 95 y el nacional 110). Sin flete es en la tienda.
function tipoDeEntrega(r) {
  const f = r.flete;
  if (!f || !(Number(f.monto) > 0)) return r.direccion ? '' : 'Entrega en tienda';
  const t = String(f.titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (t.includes('nacional') || t.includes('c807')) return 'Envío nacional';
  if (t.includes('local') || t.includes('sps')) return 'Envío local';
  return Number(f.monto) >= 110 ? 'Envío nacional' : 'Envío local';
}

function cuentaDeArticulos(lineas) {
  const n = (lineas || []).length;
  const u = (lineas || []).reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
  return `${n} producto${n !== 1 ? 's' : ''} · ${u} unidad${u !== 1 ? 'es' : ''}`;
}

// ── El ticket de la impresora térmica ────────────────────────────────────────
// La impresora de la tienda es de 58 mm: imprime 384 puntos de ancho y nada
// más. Mandarle el PDF de la hoja del recibo no sirve —la app lo encoge de
// tamaño carta a 5 cm y la letra desaparece—, así que aquí se vuelve a dibujar
// el recibo a 384 px, en blanco y negro puro y sin fotos.
const TICKET = 384;
const MT = 12;                  // el margen, a cada lado

function cargarImagen(src) {
  return new Promise((ok) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => ok(null);
    setTimeout(() => ok(null), 6000);
    im.src = src;
  });
}

// El papel térmico no tiene grises: lo que no es blanco se imprime negro. El
// logo rosado saldría como una mancha sucia, así que se le pasa un umbral.
function aNegro(c, y, alto) {
  const img = c.getImageData(0, y, TICKET, alto);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const claro = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 > 200;
    d[i] = d[i + 1] = d[i + 2] = claro ? 255 : 0;
    d[i + 3] = 255;
  }
  c.putImageData(img, 0, y);
}

function tPartir(c, texto, ancho) {
  const palabras = String(texto == null ? '' : texto).split(/\s+/).filter(Boolean);
  const lineas = [];
  let act = '';
  for (let p of palabras) {
    // Una palabra sola más ancha que el papel (un nombre larguísimo) se corta.
    while (c.measureText(p).width > ancho) {
      let n = 1;
      while (n < p.length && c.measureText(p.slice(0, n + 1)).width <= ancho) n++;
      if (act) { lineas.push(act); act = ''; }
      lineas.push(p.slice(0, n));
      p = p.slice(n);
    }
    const prueba = act ? act + ' ' + p : p;
    if (!act || c.measureText(prueba).width <= ancho) act = prueba;
    else { lineas.push(act); act = p; }
  }
  if (act) lineas.push(act);
  return lineas.length ? lineas : [''];
}

export async function dibujarTicket(r) {
  const lienzo = document.createElement('canvas');
  lienzo.width = TICKET; lienzo.height = 4000;
  const c = lienzo.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, TICKET, 4000);
  c.fillStyle = '#000'; c.textBaseline = 'top';

  const F = (px, peso) => { c.font = `${peso || 500} ${px}px Montserrat, sans-serif`; };
  const util = TICKET - MT * 2;
  const der = TICKET - MT;
  let y = 8;

  const centro = (texto, px, peso, salto) => {
    F(px, peso); c.textAlign = 'center';
    for (const ln of tPartir(c, texto, util)) { c.fillText(ln, TICKET / 2, y); y += salto; }
  };
  const izq = (texto, px, peso, salto, sangria) => {
    F(px, peso); c.textAlign = 'left';
    for (const ln of tPartir(c, texto, util - (sangria || 0))) {
      c.fillText(ln, MT + (sangria || 0), y); y += salto;
    }
  };
  const fila = (etq, val, px, peso, salto) => {
    F(px, peso); c.textAlign = 'left'; c.fillText(etq, MT, y);
    c.textAlign = 'right'; c.fillText(val, der, y);
    y += salto;
  };
  const raya = () => {
    c.fillStyle = '#000';
    for (let x = MT; x < der; x += 6) c.fillRect(x, y, 3, 1);
    y += 9;
  };

  const logo = await cargarImagen('/img/logo.png');
  if (logo && logo.width) {
    const w = 168, h = Math.round(logo.height * (w / logo.width));
    c.drawImage(logo, Math.round((TICKET - w) / 2), y, w, h);
    aNegro(c, y, h);
    y += h + 12;
  }

  const numero = r.numero && r.numero !== '(prueba)' ? ' ' + r.numero : '';
  centro((r.cotizacion ? 'COTIZACIÓN' : 'RECIBO') + numero, 23, 700, 30);
  if (r.ensayo) centro('PRUEBA · SIN VALOR', 16, 700, 22);
  y += 2;

  izq('Fecha: ' + fecha(r.fecha), 16, 500, 21);
  if (r.cliente) izq('Clienta: ' + r.cliente, 16, 500, 21);
  if (!r.cotizacion) izq('Pago: ' + textoDePago(r), 16, 500, 21);
  // Detalle o mayoreo, y cómo se entrega: en el recibo y en la cotización
  // (Ailin, 9/12).
  izq('Precios: ' + (r.mayoreo ? 'MAYOREO' : 'DETALLE'), 16, 700, 21);
  if (tipoDeEntrega(r)) izq('Entrega: ' + tipoDeEntrega(r), 16, 700, 21);
  // Para quien empaca: normal o de regalo, y a dónde va (Ailin, 7/12).
  if ('regalo' in r) izq('Empaque: ' + (r.regalo ? 'REGALO' : 'normal'), 16, r.regalo ? 700 : 500, 21);
  if (r.direccion) izq('Envío a: ' + r.direccion, 16, 500, 21);

  y += 6; raya(); y += 4;
  for (const it of (r.items || [])) {
    izq(it.nombre, 18, 700, 22);
    if (it.variante) izq(it.variante, 16, 500, 20, 10);
    F(17, 500); c.textAlign = 'left';
    c.fillText(`${it.cantidad} × ${L(it.precio)}`, MT + 10, y);
    F(18, 700); c.textAlign = 'right';
    c.fillText(L(it.importe), der, y);
    y += 27;
  }
  raya(); y += 4;

  const d = r.descuento;
  const conFlete = r.flete && r.flete.monto > 0;
  fila('Artículos', cuentaDeArticulos(r.items), 17, 500, 23);
  if ((d && d.monto > 0) || conFlete) fila('Subtotal', L(r.subtotal), 17, 500, 23);
  if (d && d.monto > 0) {
    fila('Descuento' + (d.tipo === 'porcentaje' ? ` (${d.valor}%)` : ''),
         '- ' + L(d.monto), 17, 500, 23);
  }
  if (conFlete) fila(r.flete.titulo, L(r.flete.monto), 17, 500, 23);
  y += 2;
  fila('TOTAL', L(r.total), 23, 700, 32);
  if (!r.cotizacion) {
    fila('Estado', { pagado: '✓ PAGADO', parcial: 'ABONO PARCIAL',
                     pendiente: 'PENDIENTE DE PAGO' }[estadoDePago(r)], 18, 700, 27);
  }
  if (r.recibido) fila('Recibido', L(r.recibido), 17, 500, 23);
  if (r.cambio) fila('Cambio', L(r.cambio), 17, 500, 23);
  for (const p of filasDePago(r)) fila(p.forma, L(p.monto), 17, 500, 23);
  for (const p of filasGift(r)) fila(p.forma, p.texto !== undefined ? p.texto : L(p.monto), 17, 500, 23);
  if (r.pendiente > 0) {
    fila('Abonado', L(Math.max(0, (Number(r.total) || 0) - Number(r.pendiente))), 17, 500, 23);
    fila('PENDIENTE', L(r.pendiente), 19, 700, 27);
  }

  y += 6; raya(); y += 8;
  centro(r.cotizacion ? '¡Gracias por su interés!' : '¡Gracias por su compra!', 18, 700, 25);
  centro('@pinkpowerhn · pinkpowerhn.com', 16, 500, 21);
  centro('Pink Power · Honduras', 16, 500, 21);
  centro(r.cotizacion
    ? 'Cotización sujeta a disponibilidad. No es un comprobante de compra.'
    : 'Este comprobante no sustituye una factura fiscal.', 14, 500, 18);
  y += 30;                      // papel de sobra, para cortar sin comerse el pie

  // Recortado al alto que se usó: si se manda el lienzo entero, la impresora
  // escupe los cuatro metros de blanco que sobran.
  const alto = Math.min(4000, Math.ceil(y));
  const final = document.createElement('canvas');
  final.width = TICKET; final.height = alto;
  const f = final.getContext('2d');
  f.fillStyle = '#fff'; f.fillRect(0, 0, TICKET, alto);
  f.drawImage(lienzo, 0, 0);
  return final;
}

// ── Directo a la impresora por USB ───────────────────────────────────────────
// La de la tienda es una SAT Q15U (proveedor 0x2AAF). Se acepta también
// cualquier otra impresora USB (clase 7), por si un día se cambia.
const FILTROS = [{ vendorId: 0x2AAF }, { classCode: 7 }];

export function hayUSB() {
  return !!(typeof navigator !== 'undefined' && navigator.usb);
}

// El lienzo a ESC/POS: imagen de trama (GS v 0), en bandas de 256 líneas
// porque hay impresoras que no aguantan una sola imagen muy larga. Lo que no
// es claro sale negro: el papel térmico no tiene grises.
export function ticketEnEscPos(lienzo) {
  const w = lienzo.width, h = lienzo.height;
  const bytesFila = Math.ceil(w / 8);
  const px = lienzo.getContext('2d').getImageData(0, 0, w, h).data;
  const partes = [new Uint8Array([0x1B, 0x40])];              // ESC @: reinicia
  for (let y0 = 0; y0 < h; y0 += 256) {
    const alto = Math.min(256, h - y0);
    const banda = new Uint8Array(8 + bytesFila * alto);
    banda.set([0x1D, 0x76, 0x30, 0x00, bytesFila & 255, bytesFila >> 8, alto & 255, alto >> 8]);
    let k = 8;
    for (let y = y0; y < y0 + alto; y++) {
      for (let xb = 0; xb < bytesFila; xb++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = xb * 8 + bit;
          if (x >= w) continue;
          const i = (y * w + x) * 4;
          if (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < 160) b |= 0x80 >> bit;
        }
        banda[k++] = b;
      }
    }
    partes.push(banda);
  }
  // Papel de sobra para cortar, y el corte si la impresora tiene cuchilla.
  partes.push(new Uint8Array([0x1B, 0x64, 0x04, 0x1D, 0x56, 0x42, 0x00]));
  const total = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
}

// La impresora a la que ya se le dio permiso; si no hay, se le pide a la
// usuaria que la elija (Chrome lo pregunta una sola vez por impresora).
async function laImpresora(soloConocida = false) {
  const ya = await navigator.usb.getDevices();
  const conocida = ya.find((d) => d.vendorId === 0x2AAF)
    || ya.find((d) => d.configurations.some((c) => c.interfaces.some(
         (i) => i.alternates.some((a) => a.interfaceClass === 7))));
  if (conocida) return conocida;
  // Reintentando ya no se puede preguntar (Chrome exige el toque de la usuaria).
  if (soloConocida) throw new Error('disconnected: la impresora todavía no aparece');
  try {
    return await navigator.usb.requestDevice({ filters: FILTROS });
  } catch (ex) {
    if (ex && ex.name === 'NotFoundError') {
      throw new Error('No se eligió la impresora. Revise que esté conectada y encendida.');
    }
    throw ex;
  }
}

// La interfaz y la salida por donde se le mandan los datos.
function laSalida(disp) {
  for (const i of disp.configuration.interfaces) {
    for (const a of i.alternates) {
      const fuera = a.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
      if (fuera && (a.interfaceClass === 7 || a.interfaceClass === 255)) {
        return { interfaz: i.interfaceNumber, alterna: a.alternateSetting, salida: fuera.endpointNumber };
      }
    }
  }
  throw new Error('La impresora no tiene por dónde recibir datos.');
}

// "The device was disconnected" (Ailin, 27/12): la impresora se apagó, se
// durmió o se volvió a conectar, y Chrome le da un objeto nuevo; el que se
// tenía ya no sirve. Se vuelve a buscar y se reintenta, sin que ella tenga que
// tocar nada.
function seDesconecto(ex) {
  return !!ex && (ex.name === 'NotFoundError' || ex.name === 'NetworkError'
    || ex.name === 'InvalidStateError' || /disconnected|desconect/i.test(ex.message || ''));
}
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function mandarAlDispositivo(disp, datos) {
  try {
    if (!disp.opened) await disp.open();
    if (!disp.configuration) await disp.selectConfiguration(1);
    const s = laSalida(disp);
    await disp.claimInterface(s.interfaz);
    if (s.alterna) await disp.selectAlternateInterface(s.interfaz, s.alterna);
    for (let i = 0; i < datos.length; i += 16384) {
      const r = await disp.transferOut(s.salida, datos.subarray(i, i + 16384));
      if (r.status !== 'ok') throw new Error('La impresora no recibió el ticket (' + r.status + ').');
    }
    await disp.releaseInterface(s.interfaz).catch(() => {});
  } finally {
    await disp.close().catch(() => {});
  }
}

export async function imprimirPorUSB(lienzo) {
  if (!hayUSB()) throw new Error('Este navegador no puede usar la impresora por cable. Use Chrome.');
  const datos = ticketEnEscPos(lienzo);
  let ultimo = null;
  for (let intento = 0; intento < 4; intento++) {
    if (intento) await espera(700 * intento);   // le da tiempo a que vuelva a aparecer
    let disp;
    try {
      disp = await laImpresora(intento > 0);
    } catch (ex) {
      if (intento && seDesconecto(ex)) { ultimo = ex; continue; }
      throw ex;
    }
    try {
      await mandarAlDispositivo(disp, datos);
      return;
    } catch (ex) {
      ultimo = ex;
      if (ex && ex.name === 'SecurityError') break;
      if (!seDesconecto(ex)) throw ex;
    }
  }
  if (ultimo && (seDesconecto(ultimo) || ultimo.name === 'SecurityError')) {
    throw new Error('No se pudo abrir la impresora. Revise que esté encendida y con el cable puesto, y pruebe de nuevo.');
  }
  throw ultimo || new Error('No se pudo imprimir.');
}
