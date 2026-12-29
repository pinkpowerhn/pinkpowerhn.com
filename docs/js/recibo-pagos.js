// Las filas de pago del recibo, en un solo lugar (29/12). Antes estaban copiadas
// en la caja, en el ticket impreso y en la página del recibo, y cada arreglo
// había que hacerlo tres veces. Es un script normal (no módulo): la página del
// recibo lo carga con <script src>, y la caja y el ticket con un import.
(function () {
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
  // el total. Crédito y contra entrega no dicen con qué se pagó al final: ahí
  // no se inventa.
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
  // cada tarjeta que pagó, cuánto pagó y su saldo disponible.
  function filasGift(r) {
    const filas = [];
    for (const g of (r.giftcard_pagos || [])) {
      filas.push({ forma: `Pagado con gift card ${g.codigo}`, monto: Number(g.monto) || 0 });
      filas.push({ forma: `Saldo disponible ${g.codigo}`, monto: Number(g.saldo) || 0 });
    }
    for (const g of (r.giftcards || [])) filas.push({ forma: `Gift card ${g.codigo} vence`, texto: g.vence || '' });
    return filas;
  }

  globalThis.ReciboPagos = { estadoDePago, filasDePago, filasGift };
})();
