/* Código de barras Code 128 para las gift cards (23/12).
 *
 * Lo lee cualquier pistola (la de la caja incluida) y la cámara de la caja. El
 * código de la tarjeta es "GC" + 12 dígitos: las letras van en el juego B y los
 * dígitos en el C (de dos en dos), que sale más corto y cabe en una etiqueta.
 *
 * Uso: CodigoBarras.svg('GC123456789012', { alto: 60, texto: 'GC 1234 5678 9012' })
 * devuelve el <svg> como texto. Las barras se miden en "módulos" y el svg
 * escala sin perder nitidez: se imprime al tamaño que se quiera.
 */
(function (global) {
  'use strict';
  // Anchos barra-espacio-barra... de cada símbolo 0..106 (el 106 es el final).
  // Sacados de la norma (verificados contra la tabla de reportlab).
  const T = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 '
    + '231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 '
    + '312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 '
    + '131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 '
    + '133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 '
    + '332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 '
    + '122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 '
    + '114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 '
    + '114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
  const INICIO_B = 104, INICIO_C = 105, A_C = 99, FIN = 106;

  // Los valores de los símbolos (sin el verificador ni el final).
  function valores(texto) {
    const s = String(texto || '');
    if (!s || /[^\x20-\x7e]/.test(s)) throw new Error('Código no válido para Code 128');
    // Desde dónde lo que queda son solo dígitos, en cantidad par (4 o más).
    let corte = s.length;
    while (corte > 0 && /\d/.test(s[corte - 1])) corte -= 1;
    if ((s.length - corte) % 2) corte += 1;
    if (s.length - corte < 4) corte = s.length;
    const v = [];
    if (corte === 0) {
      v.push(INICIO_C);
    } else {
      v.push(INICIO_B);
      for (let i = 0; i < corte; i += 1) v.push(s.charCodeAt(i) - 32);
      if (corte < s.length) v.push(A_C);
    }
    for (let i = corte; i < s.length; i += 2) v.push(Number(s.substr(i, 2)));
    return v;
  }

  // Todos los anchos, del primer símbolo al final, con su verificador.
  function anchos(texto) {
    const v = valores(texto);
    let suma = v[0];
    for (let i = 1; i < v.length; i += 1) suma += v[i] * i;
    v.push(suma % 103, FIN);
    return v.map((x) => T[x]).join('').split('').map(Number);
  }

  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // margen: la zona en blanco de cada lado (10 módulos pide la norma).
  function svg(texto, op) {
    const o = Object.assign({ alto: 50, margen: 10, texto: '', tamTexto: 9 }, op || {});
    const w = anchos(texto);
    const largo = w.reduce((a, b) => a + b, 0) + o.margen * 2;
    const altoTxt = o.texto ? o.tamTexto + 4 : 0;
    let x = o.margen, barras = '';
    w.forEach((ancho, i) => {
      if (i % 2 === 0) barras += `<rect x="${x}" y="0" width="${ancho}" height="${o.alto}"/>`;
      x += ancho;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largo} ${o.alto + altoTxt}"`
      + ` preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="${esc(texto)}">`
      + `<rect width="100%" height="100%" fill="#fff"/><g fill="#000">${barras}</g>`
      + (o.texto ? `<text x="${largo / 2}" y="${o.alto + o.tamTexto + 2}" text-anchor="middle"`
        + ` font-family="monospace" font-size="${o.tamTexto}" fill="#000">${esc(o.texto)}</text>` : '')
      + '</svg>';
  }

  global.CodigoBarras = { svg, anchos, valores };
})(typeof window !== 'undefined' ? window : globalThis);
