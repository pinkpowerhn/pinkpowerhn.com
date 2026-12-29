// La gift card digital (28/12): el enlace que abre quien la recibe y cómo se
// manda. Lo usan la caja (al cobrar) y el panel (para volver a mandarla), así
// que el mensaje sale igual desde los dos lados. Script normal: el panel lo
// carga con <script src> y la caja con un import.
(function () {
  // En el enlace de revisión (/panel-prueba/) la página de la revisión; si no,
  // la de la tienda.
  function url(enlace) {
    const base = location.pathname.startsWith('/panel-prueba/')
      ? location.origin + '/panel-prueba' : 'https://pinkpowerhn.com';
    return `${base}/egift/?t=${encodeURIComponent(enlace)}`;
  }

  // Va para quien la compró, que se la reenvía a quien la recibe (Ailin, 28/12).
  // montoTexto ya viene con el formato de lempiras de quien llama.
  function texto({ montoTexto, para, enlace }) {
    return `🎁 Aquí está su gift card de Pink Power por ${montoTexto}${para ? ' para ' + para : ''}.\n`
      + `Puede reenviarle este enlace para que la abra y la descargue en PDF: ${url(enlace)}\n`
      + 'Se usa en la tienda (en el teléfono o impresa) o en compras en línea enviando el PDF al pagar.';
  }

  // En el teléfono abre el menú de compartir, para escoger WhatsApp Business u
  // otra app (Ailin, 29/12: wa.me la mandaba siempre al WhatsApp normal). En la
  // computadora, donde no hay menú, abre WhatsApp Web (al número, si se sabe).
  function compartir(mensaje, telefono) {
    const wa = () => window.open(`https://wa.me/${telefono || ''}?text=${encodeURIComponent(mensaje)}`,
      '_blank', 'noopener');
    if (navigator.share && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      navigator.share({ text: mensaje }).catch((err) => { if (err && err.name !== 'AbortError') wa(); });
    } else wa();
  }

  // Copiar el enlace. Donde el navegador no deja usar el portapapeles (algunos
  // iPhone viejos), se selecciona en un campo para copiarlo a mano.
  async function copiar(texto) {
    try { await navigator.clipboard.writeText(texto); return true; } catch (_) { /* abajo */ }
    try {
      const t = document.createElement('textarea');
      t.value = texto; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;opacity:0';
      document.body.appendChild(t); t.select(); t.setSelectionRange(0, texto.length);
      const ok = document.execCommand('copy'); t.remove(); return ok;
    } catch (_) { return false; }
  }

  globalThis.Egift = { url, texto, compartir, copiar };
})();
