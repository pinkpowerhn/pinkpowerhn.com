/* Costos y precios — PinkPower (Ailin, 30/12: aprobado, L 3,000)
 *
 * Una pestaña del panel para:
 *   - saber cuánto vale lo que hay en la bodega (costo × existencias),
 *   - encontrar productos con el buscador, los atajos y los filtros,
 *   - corregir un producto ahí mismo (tocándolo) o marcar varios y cambiarles
 *     de una vez el costo, el precio de detalle y/o el de mayoreo: un monto
 *     fijo, o subir/bajar en lempiras o en porcentaje,
 *   - ver cómo queda mientras escribe, y deshacer si se equivoca.
 *
 * Todo pasa en la misma pantalla (David, 30/12: "que no sea modal tras modal"):
 * los filtros se despliegan en la barra, el cambio en bloque es una vista con
 * su vista previa en vivo, y el historial es otra vista.
 *
 * Script clásico. Usa lo del panel: api(), esc(), L(), N(), $(), PPSegmento y
 * Toast. El servidor (costos.py) recibe los valores ya calculados.
 */
(function () {
  const POR_PAGINA = 60;
  const CAMPOS = [
    { k: 'costo', t: 'Costo', corto: 'Costo', tl: 'el costo' },
    { k: 'precio', t: 'Precio de detalle', corto: 'Detalle', tl: 'el precio de detalle' },
    { k: 'mayoreo', t: 'Precio de mayoreo', corto: 'Mayoreo', tl: 'el precio de mayoreo' },
  ];
  // Filtros de sí/no (Ailin, 31/12: "Costo: con costo / sin costo", etc.).
  const OPCIONES = [
    { g: 'costo', t: 'Costo', ops: [['con', 'Con costo'], ['sin', 'Sin costo']] },
    { g: 'stock', t: 'Existencia', ops: [['con', 'Con existencia'], ['sin', 'Sin existencia']] },
    { g: 'mayoreo', t: 'Precio de mayoreo', ops: [['con', 'Con precio de mayoreo'], ['sin', 'Sin precio de mayoreo']] },
    { g: 'estado', t: 'Estado', ops: [['activo', 'Activo'], ['borrador', 'Borrador']] },
  ];
  const IC_FOTO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/>
    <circle cx="8.5" cy="8.5" r="1.6"/><path d="m21 15-5-5L5 21"/></svg>`;
  const IC_OK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;

  // Ordenar (Ailin, 31/12): por nombre, costo, detalle, mayoreo o existencias,
  // de menor a mayor o al revés. Lo que no tiene el dato va siempre al final.
  const ORDENES = [
    { k: 'titulo', t: 'Producto', asc: 'A a Z', desc: 'Z a A', ini: 'asc' },
    { k: 'costo', t: 'Costo', asc: 'Menor a mayor', desc: 'Mayor a menor', ini: 'desc' },
    { k: 'precio', t: 'Precio de detalle', asc: 'Menor a mayor', desc: 'Mayor a menor', ini: 'desc' },
    { k: 'mayoreo', t: 'Precio de mayoreo', asc: 'Menor a mayor', desc: 'Mayor a menor', ini: 'desc' },
    { k: 'existencias', t: 'Existencias', asc: 'Menos a más', desc: 'Más a menos', ini: 'desc' },
  ];
  let orden = null;            // { k, dir } · null = como viene de Shopify
  let datos = null;            // { filas, resumen }
  let cargando = false;
  let iniciado = false;
  let mostrar = POR_PAGINA;
  let abierta = null;          // variant_id del producto abierto para editar
  let vista = 'lista';         // lista · editor · hist
  let segmento = null;
  const marcados = new Set();  // variant_id
  const filtros = { marca: [], etiqueta: [], proveedor: [], costo: [], mayoreo: [],
                    stock: [], estado: [], desde: '', hasta: '', dueno: '' };

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const redondo = (n) => Math.round(n * 100) / 100;
  // En la lista, el monto corto: "L 390" o "L 204.50".
  const Lc = (n) => (n == null ? '—'
    : 'L ' + Number(n).toLocaleString('es-HN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }));
  const plural = (n, uno, varios) => `${N(n)} ${n === 1 ? uno : (varios || uno + 's')}`;

  // ── Datos ──
  async function cargar(forzar, silencioso) {
    if (cargando) return;
    cargando = true;
    if (!silencioso) $('cos-estado').textContent = forzar ? 'Leyendo de Shopify…' : '';
    if (!datos) esqueleto();
    try {
      datos = await api('/admin/costos' + (forzar ? '?forzar=1' : ''));
      const vivos = new Set(datos.filas.map((f) => f.variant_id));
      [...marcados].forEach((v) => { if (!vivos.has(v)) marcados.delete(v); });
      $('cos-estado').textContent = '';
      duenoInicial();
      pintarValor();
      if (!$('cos-fpanel').hidden) pintarPanelFiltros();
      pintar();
    } catch (ex) {
      $('cos-estado').textContent = ex.message;
    } finally {
      cargando = false;
    }
  }

  function esqueleto() {
    $('cos-valor').innerHTML = '<div class="cos-valor__cargando">Calculando lo que vale su inventario…</div>';
    if (window.PPEsqueleto) PPEsqueleto.pintar('cos-lista', 'lista', { filas: 8 });
  }

  // Lo que vale la bodega, recalculado de lo que hay en memoria (después de
  // guardar no hace falta volver a leer Shopify).
  // Si hay algo filtrado aparte de Pink Power / Kathe Shop (eso es la vista).
  const conFiltros = () => !!$('cos-q').value.trim()
    || Object.entries(filtros).some(([k, v]) => k !== 'dueno' && (Array.isArray(v) ? v.length : String(v).trim() !== ''));

  // Los borradores son mercadería que viene en camino (Ailin, 31/12): ya en la
  // tienda pasan a activos. Por eso no suman al valor, aunque salgan en la lista.
  function resumenLocal() {
    let valor = 0, tienda = 0, unidades = 0, sinCosto = 0, unidadesSin = 0, conStock = 0;
    // Con filtros o búsqueda, los números son de lo filtrado (Ailin, 31/12: "no se
    // cambian los valores cuando aplico los filtros").
    (conFiltros() ? resultados() : datos.filas.filter(deEseDueno)).forEach((f) => {
      const q = f.estado === 'borrador' ? 0 : (f.existencias || 0);
      if (q <= 0) return;
      conStock += 1; unidades += q; tienda += q * (f.precio || 0);
      if (f.costo) valor += q * f.costo; else { sinCosto += 1; unidadesSin += q; }
    });
    return { valor, tienda, unidades, sinCosto, unidadesSin, conStock };
  }

  // De quién es (Ailin, 31/12): lo de Kathe Shop está en consigna, no es suyo.
  // "Inventario Pink Power" es todo lo demás (Pink Power, Glam, …). Se separa
  // por el proveedor del producto en Shopify y se recuerda la última escogida.
  const CONSIGNA = ['Kathe Shop'];
  const DUENO_KEY = 'pp_costos_dueno';
  const esConsigna = (f) => CONSIGNA.includes(f.proveedor);
  const deEseDueno = (f) => !filtros.dueno || esConsigna(f) === (filtros.dueno === 'consigna');
  let duenoIniciado = false;
  function duenoInicial() {
    if (duenoIniciado) return;
    duenoIniciado = true;
    if (!datos.filas.some(esConsigna)) return;
    let d = null;
    try { d = localStorage.getItem(DUENO_KEY); } catch (_) { /* sin almacenamiento */ }
    filtros.dueno = d == null ? 'propio' : (['propio', 'consigna'].includes(d) ? d : '');
  }
  function guardarDueno() {
    try { localStorage.setItem(DUENO_KEY, filtros.dueno); } catch (_) { /* sin almacenamiento */ }
  }
  function duenosHTML() {
    if (!datos.filas.some(esConsigna)) return '';
    let propio = 0, consigna = 0;
    datos.filas.forEach((f) => {
      const q = f.estado === 'borrador' ? 0 : (f.existencias || 0);
      if (q <= 0 || !f.costo) return;
      if (esConsigna(f)) consigna += q * f.costo; else propio += q * f.costo;
    });
    const tile = (v, t, monto, nota) => {
      const on = filtros.dueno === v;
      return `<button type="button" class="cos-dueno${on ? ' is-on' : ''}" data-dueno="${v}" aria-pressed="${on}">
        <span class="cos-dato__lb">${t}</span><b>${L(monto)}</b><small>${nota}</small></button>`;
    };
    return `<div class="cos-duenos" role="group" aria-label="De quién es el inventario">
      ${tile('propio', 'Inventario Pink Power', propio, 'a costo')}
      ${tile('consigna', 'Inventario ' + esc(CONSIGNA[0]), consigna, 'en consigna, a costo')}
    </div>`;
  }

  function pintarValor() {
    const r = resumenLocal();
    const duenos = duenosHTML();
    const filtrado = conFiltros();
    const de = (filtros.dueno === 'propio' ? 'De Pink Power'
      : filtros.dueno === 'consigna' ? 'De ' + esc(CONSIGNA[0]) : 'De todo el inventario');
    const deTxt = filtrado ? 'Lo filtrado vale, a costo' : de;
    $('cos-valor').innerHTML = duenos + `
      ${duenos ? `<div class="cos-valor__de${filtrado ? ' is-filtrado' : ''}"><span>${deTxt}</span>${filtros.dueno && !filtrado
        ? '<button type="button" class="cos-enlace" data-dueno="">Ver todo junto</button>'
        : `<b>${L(r.valor)}</b>`}</div>` : ''}
      <div class="cos-valor__fila${duenos ? ' cos-valor__fila--dos' : ''}">
        ${duenos ? '' : `<div class="cos-dato cos-dato--grande">
          <span class="cos-dato__lb">Su inventario vale</span>
          <b class="cos-dato__nm">${L(r.valor)}</b>
          <small>a costo</small>
        </div>`}
        <div class="cos-dato">
          <span class="cos-dato__lb">A precio de tienda</span>
          <b class="cos-dato__nm">${L(r.tienda)}</b>
          <small>si se vendiera todo</small>
        </div>
        <div class="cos-dato">
          <span class="cos-dato__lb">En existencia</span>
          <b class="cos-dato__nm">${N(r.unidades)}</b>
          <small>unidades · ${plural(r.conStock, 'producto')}</small>
        </div>
      </div>
      ${r.sinCosto ? `<button type="button" class="cos-falta-aviso" data-ver-sin-costo>
          <span class="cos-falta-aviso__ic" aria-hidden="true">!</span>
          <span class="cos-falta-aviso__txt"><b>A ${plural(r.sinCosto, 'producto')} con existencias les falta el costo</b>
            <small>${N(r.unidadesSin)} unidades que todavía no suman al valor</small></span>
          <span class="cos-falta-aviso__ir">Ver cuáles</span>
        </button>`
        : `<p class="cos-completo">${IC_OK} Todo lo que hay en existencia tiene costo.</p>`}`;
  }

  // ── Filtros ──
  function pasa(f, q) {
    if (q && !f._q.includes(q)) return false;
    if (!deEseDueno(f)) return false;
    if (filtros.marca.length && !filtros.marca.includes(f.marca || 'Sin marca')) return false;
    if (filtros.proveedor.length && !filtros.proveedor.includes(f.proveedor || 'Sin proveedor')) return false;
    if (filtros.etiqueta.length && !f.etiquetas.some((t) => filtros.etiqueta.includes(t))) return false;
    if (filtros.costo.length && !filtros.costo.includes(f.costo ? 'con' : 'sin')) return false;
    if (filtros.mayoreo.length && !filtros.mayoreo.includes(f.mayoreo ? 'con' : 'sin')) return false;
    if (filtros.stock.length && !filtros.stock.includes((f.existencias || 0) > 0 ? 'con' : 'sin')) return false;
    if (filtros.estado.length && !filtros.estado.includes(f.estado)) return false;
    const d = parseFloat(filtros.desde), h = parseFloat(filtros.hasta);
    if (!Number.isNaN(d) && f.precio < d) return false;
    if (!Number.isNaN(h) && f.precio > h) return false;
    return true;
  }

  function resultados() {
    if (!datos) return [];
    const q = norm($('cos-q').value.trim());
    datos.filas.forEach((f) => {
      if (f._q == null) {
        f._q = norm([f.titulo, f.variante, f.marca, f.proveedor, f.etiquetas.join(' '),
                     f.sku, f.barcode, f.descripcion || ""].join(' '));
      }
    });
    const lista = datos.filas.filter((f) => pasa(f, q));
    if (orden) {
      const { k, dir } = orden;
      const signo = dir === 'asc' ? 1 : -1;
      lista.sort((a, b) => {
        if (k === 'titulo') {
          return signo * (a.titulo + ' ' + (a.variante || '')).localeCompare(b.titulo + ' ' + (b.variante || ''), 'es', { sensitivity: 'base', numeric: true });
        }
        const x = a[k], y = b[k];
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
        return signo * (x - y);
      });
    }
    return lista;
  }

  const cuantosFiltros = () => ['marca', 'etiqueta', 'proveedor', ...OPCIONES.map((o) => o.g)].filter((k) => filtros[k].length).length
    + (filtros.desde || filtros.hasta ? 1 : 0);
  const hayFiltro = () => Object.values(filtros)
    .some((v) => (Array.isArray(v) ? v.length : String(v).trim() !== ''));
  // Limpiar deja escogido Pink Power / Kathe Shop (es la vista de arriba, no un filtro).
  const limpiarFiltros = () => Object.keys(filtros).forEach((k) => {
    if (k !== 'dueno') filtros[k] = Array.isArray(filtros[k]) ? [] : '';
  });

  function pintarRapidos() {
    const n = cuantosFiltros();
    $('cos-filtrar-n').textContent = String(n);
    $('cos-filtrar-n').hidden = !n;
    $('cos-filtrar').classList.toggle('is-activo', !!n || !$('cos-fpanel').hidden);
  }

  function pintarOrden() {
    $('cos-ordenar-punto').hidden = !orden;
    $('cos-ordenar').classList.toggle('is-activo', !!orden || !$('cos-opanel').hidden);
    if ($('cos-opanel').hidden) return;
    const flecha = (dir) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"
      stroke-linejoin="round" aria-hidden="true"><path d="${dir === 'asc' ? 'M12 19V5M5 12l7-7 7 7' : 'M12 5v14M19 12l-7 7-7-7'}"/></svg>`;
    $('cos-opanel').innerHTML = `
      <p class="cos-opanel__tt">Ordenar por</p>
      ${ORDENES.map((o) => {
        const on = orden && orden.k === o.k;
        return `<button type="button" class="cos-orden${on ? ' is-on' : ''}" data-orden="${o.k}" aria-pressed="${!!on}">
          <span>${o.t}</span>${on ? `<em>${o[orden.dir]}${flecha(orden.dir)}</em>` : ''}</button>`;
      }).join('')}
      <div class="cos-fpanel__pie">
        ${orden ? '<button type="button" class="cos-enlace" data-orden-quitar>Quitar el orden</button>' : '<span class="cos-nota">Toque otra vez para invertir el orden.</span>'}
        <button type="button" class="btn btn--primary btn--sm" data-cerrar-orden>Listo</button>
      </div>`;
  }

  function textoPrecio() {
    const d = filtros.desde, h = filtros.hasta;
    return d && h ? (d === h ? `L ${d}` : `L ${d} a L ${h}`) : d ? `desde L ${d}` : `hasta L ${h}`;
  }

  // El panel de filtros se despliega en la barra y aplica al instante.
  function pintarPanelFiltros() {
    // Lo que ella dejó abierto sigue abierto al repintar.
    const abiertos = new Set([...$('cos-fpanel').querySelectorAll('details[open]')].map((d) => d.dataset.grupo));
    const conteo = (fn) => {
      const m = new Map();
      datos.filas.forEach((f) => [].concat(fn(f)).forEach((v) => m.set(v, (m.get(v) || 0) + 1)));
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const resumen = (k) => (filtros[k].length === 1 ? filtros[k][0] : `${filtros[k].length} escogidas`);
    const grupo = (titulo, clave, lista) => `
      <details class="cos-fgrupo" data-grupo="${clave}"${filtros[clave].length || abiertos.has(clave) ? ' open' : ''}>
        <summary><span>${titulo}</span><em>${filtros[clave].length ? esc(resumen(clave)) : ''}</em></summary>
        ${lista.length > 8 ? `<input type="search" class="cos-fbuscar" placeholder="Buscar ${titulo.toLowerCase()}"
          aria-label="Buscar ${titulo.toLowerCase()}" />` : ''}
        <div class="cos-fops">${lista.map(([v, c]) => `
          <label class="cos-fop" data-txt="${esc(norm(v))}"><input type="checkbox" value="${esc(v)}"${
            filtros[clave].includes(v) ? ' checked' : ''} /><span>${esc(v)}</span><small>${N(c)}</small></label>`).join('')}
        </div>
      </details>`;
    // Costo, Existencia, Mayoreo y Estado se abren y cierran igual que Marca
    // (Ailin, 31/12: "esos que vayan igual que los de abajo").
    const opciones = OPCIONES.map((o) => {
      const escogida = o.ops.find(([v]) => filtros[o.g].includes(v));
      const clave = 'op:' + o.g;
      return `
      <details class="cos-fgrupo" data-grupo="${clave}"${escogida || abiertos.has(clave) ? ' open' : ''}>
        <summary><span>${o.t}</span><em>${escogida ? esc(escogida[1]) : ''}</em></summary>
        <div class="cos-fopcion__ops" role="group" aria-label="${o.t}">${o.ops.map(([v, t]) => {
          const on = filtros[o.g].includes(v);
          return `<button type="button" class="cos-fop${on ? ' is-on' : ''}" data-opcion="${o.g}:${v}" aria-pressed="${on}">${t}</button>`;
        }).join('')}</div>
      </details>`;
    }).join('');
    $('cos-fpanel').innerHTML = opciones + `
      ${grupo('Marca', 'marca', conteo((f) => f.marca || 'Sin marca'))}
      ${grupo('Etiqueta', 'etiqueta', conteo((f) => f.etiquetas))}
      <details class="cos-fgrupo" data-grupo="precio"${filtros.desde || filtros.hasta || abiertos.has('precio') ? ' open' : ''}>
        <summary><span>Precio de detalle</span><em>${filtros.desde || filtros.hasta ? esc(textoPrecio()) : ''}</em></summary>
        <div class="cos-rango">
          <label>Desde <span class="cos-lps"><i>L</i><input type="number" inputmode="decimal" min="0" step="any" id="cos-f-desde" value="${esc(filtros.desde)}" /></span></label>
          <label>Hasta <span class="cos-lps"><i>L</i><input type="number" inputmode="decimal" min="0" step="any" id="cos-f-hasta" value="${esc(filtros.hasta)}" /></span></label>
        </div>
        <p class="cos-nota">Para un precio exacto, por ejemplo 390, ponga el mismo en los dos.</p>
      </details>
      ${grupo('Proveedor', 'proveedor', conteo((f) => f.proveedor || 'Sin proveedor'))}
      <div class="cos-fpanel__pie">
        <button type="button" class="cos-enlace" data-limpiar>Quitar todos los filtros</button>
        <button type="button" class="btn btn--primary btn--sm" data-cerrar-filtros>Listo</button>
      </div>`;
  }

  function activosHTML() {
    // Las pastillas de lo filtrado (los atajos ya se ven prendidos arriba).
    const a = [];
    if (filtros.dueno) a.push(['dueno', filtros.dueno === 'propio' ? 'Inventario Pink Power' : 'Inventario ' + CONSIGNA[0]]);
    OPCIONES.forEach((o) => {
      if (filtros[o.g].length) a.push([o.g, o.ops.filter(([v]) => filtros[o.g].includes(v)).map(([, t]) => t).join(', ')]);
    });
    if (filtros.marca.length) a.push(['marca', 'Marca: ' + filtros.marca.join(', ')]);
    if (filtros.etiqueta.length) a.push(['etiqueta', 'Etiqueta: ' + filtros.etiqueta.join(', ')]);
    if (filtros.desde || filtros.hasta) a.push(['precio', 'Precio: ' + textoPrecio()]);
    if (filtros.proveedor.length) a.push(['proveedor', 'Proveedor: ' + filtros.proveedor.join(', ')]);
    return a.length ? `<div class="cos-activos">${a.map(([k, t]) => `
      <button type="button" class="ped-activo" data-quitar="${k}" aria-label="Quitar el filtro ${esc(t)}">
        ${esc(t)}<span aria-hidden="true">×</span></button>`).join('')}
      ${a.some(([k]) => k !== 'dueno')
        ? `<button type="button" class="cos-limpiar" data-limpiar>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"
                 stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>Limpiar filtros</button>` : ''}</div>` : '';
  }

  // ── La lista ──
  function datosHTML(f) {
    const exist = f.existencias == null ? '—' : N(f.existencias);
    return `<dl class="cos-datos">
      <div class="${f.costo ? '' : 'is-falta'}"><dt>Costo</dt><dd>${f.costo ? Lc(f.costo) : 'Falta'}</dd></div>
      <div><dt>Detalle</dt><dd>${Lc(f.precio)}</dd></div>
      <div class="${f.mayoreo ? '' : 'is-tenue'}"><dt>Mayoreo</dt><dd>${f.mayoreo ? Lc(f.mayoreo) : '—'}</dd></div>
      <div class="${(f.existencias || 0) > 0 ? '' : 'is-tenue'}"><dt>Exist.</dt><dd>${exist}</dd></div>
    </dl>`;
  }

  function editorHTML(f) {
    const hermanos = datos.filas.filter((x) => x.product_id === f.product_id).length;
    const campo = (k, t, valor, nota) => `
      <label class="cos-campo">
        <span class="cos-campo__lb">${t}</span>
        <span class="cos-lps"><i>L</i><input type="number" inputmode="decimal" min="0" step="any"
          data-campo="${k}" value="${valor == null ? '' : valor}" placeholder="${k === 'costo' ? 'Sin costo' : k === 'mayoreo' ? 'Sin mayoreo' : ''}" /></span>
        <small>${nota || ''}</small>
      </label>`;
    const margen = f.costo && f.precio ? `Margen ${Math.round((1 - f.costo / f.precio) * 100)}%` : '';
    return `
      <div class="cos-edit">
        <div class="cos-edit__campos">
          ${campo('costo', 'Costo', f.costo)}
          ${campo('precio', 'Detalle', f.precio, `<span data-margen>${margen}</span>`)}
          ${campo('mayoreo', 'Mayoreo', f.mayoreo, hermanos > 1 ? 'Uno para todas sus presentaciones' : '')}
        </div>
        <p class="cos-edit__aviso" data-aviso hidden></p>
        <div class="cos-edit__pie">
          <button type="button" class="cos-enlace" data-cancelar>Cancelar</button>
          <button type="button" class="btn btn--primary btn--sm" data-guardar-uno>Guardar</button>
        </div>
      </div>`;
  }

  function filaHTML(f) {
    const marcado = marcados.has(f.variant_id);
    const abiertaAqui = abierta === f.variant_id;
    const sub = [f.variante, f.marca, f.etiquetas.slice(0, 2).join(', ')].filter(Boolean).map(esc).join(' · ');
    const nombre = esc(f.titulo) + (f.variante ? ' ' + esc(f.variante) : '');
    return `
      <article class="cos-fila${marcado ? ' is-marcada' : ''}${abiertaAqui ? ' is-abierta' : ''}" data-fila="${esc(f.variant_id)}">
        <div class="cos-fila__cab">
          <label class="cos-chk"><input type="checkbox" data-v="${esc(f.variant_id)}"${marcado ? ' checked' : ''}
            aria-label="Marcar ${nombre}" /></label>
          <button type="button" class="cos-fila__abrir" data-abrir aria-expanded="${abiertaAqui}"
                  aria-label="${abiertaAqui ? 'Cerrar' : 'Editar'} ${nombre}">
            <span class="cos-foto">${f.imagen ? `<img src="${esc(f.imagen)}" alt="" loading="lazy" />` : IC_FOTO}</span>
            <span class="cos-fila__txt">
              <b>${esc(f.titulo)}</b>
              <small>${sub}${f.estado === 'borrador' ? ' <em class="cos-borrador">Borrador</em>' : ''}</small>
            </span>
            <svg class="cos-fila__flecha" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
                 stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
          </button>
        </div>
        ${datosHTML(f)}
        ${abiertaAqui ? editorHTML(f) : ''}
      </article>`;
  }

  // "Seleccionar todos (N)": casilla a la izquierda (Ailin, 31/12).
  function pintarTodos(lista) {
    const n = lista.filter((f) => marcados.has(f.variant_id)).length;
    const chk = $('cos-todos-chk');
    chk.checked = !!lista.length && n === lista.length;
    chk.indeterminate = n > 0 && n < lista.length;
    $('cos-todos-t').textContent = `Seleccionar todos (${N(lista.length)})`;
  }

  function pintar() {
    if (!datos) return;
    if (duenoIniciado) guardarDueno();
    pintarRapidos();
    pintarOrden();
    pintarValor();
    const lista = resultados();
    if (window.PPEsqueleto) PPEsqueleto.quitar('cos-lista');
    let valor = 0, sinCosto = 0;
    lista.forEach((f) => {
      const q = f.estado === 'borrador' ? 0 : (f.existencias || 0);
      if (q <= 0) return;
      if (f.costo) valor += q * f.costo; else sinCosto += q;
    });
    const filtrando = hayFiltro() || $('cos-q').value.trim();
    const cuanto = !filtrando ? ''
      : !valor && !sinCosto ? '<span>ninguno tiene existencias</span>'
      : !valor && sinCosto ? `<span>${N(sinCosto)} unidades sin costo</span>`
      : `<span>valen <b>${L(valor)}</b> a costo${sinCosto ? ` · ${N(sinCosto)} unidades sin costo` : ''}</span>`;
    // El número de productos ya va en "Seleccionar todos (N)".
    $('cos-cuenta').innerHTML = lista.length ? cuanto : '';
    $('cos-todos').hidden = !lista.length;
    pintarTodos(lista);
    const visibles = lista.slice(0, mostrar);
    // Si el producto abierto ya no sale con este filtro, se cierra.
    if (abierta && !visibles.some((f) => f.variant_id === abierta)) abierta = null;
    $('cos-lista').innerHTML = activosHTML() + (lista.length
      ? visibles.map(filaHTML).join('')
        + (lista.length > mostrar
          ? `<button type="button" class="cos-mas" data-mas>Ver ${N(Math.min(POR_PAGINA, lista.length - mostrar))} más
              <small>van ${N(mostrar)} de ${N(lista.length)}</small></button>` : '')
      : `<div class="cos-vacio"><b>Ningún producto con eso</b>
          <span>Pruebe con otra palabra o quite algún filtro.</span>
          ${hayFiltro() ? '<button type="button" class="cos-enlace" data-limpiar>Quitar los filtros</button>' : ''}</div>`);
    pintarBarra();
  }

  function pintarBarra() {
    const n = marcados.size;
    $('cos-sel').hidden = !n || vista !== 'lista';
    $('cos-sel-n').innerHTML = `<b>${N(n)}</b> marcado${n === 1 ? '' : 's'}`;
  }

  // ── Editar uno, ahí mismo ──
  function abrirFila(vid) {
    abierta = abierta === vid ? null : vid;
    pintar();
    if (abierta) {
      const el = document.querySelector(`[data-fila="${CSS.escape(vid)}"]`);
      const inp = el && el.querySelector('input[data-campo="costo"]');
      if (inp) { inp.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    }
  }

  function revisarUno(el) {
    const f = datos.filas.find((x) => x.variant_id === abierta);
    if (!f || !el) return null;
    const val = (k) => {
      const t = el.querySelector(`input[data-campo="${k}"]`).value.trim();
      return t === '' ? null : parseFloat(t);
    };
    const v = { costo: val('costo'), precio: val('precio'), mayoreo: val('mayoreo') };
    const aviso = el.querySelector('[data-aviso]');
    const margen = el.querySelector('[data-margen]');
    if (margen) margen.textContent = v.costo && v.precio ? `Margen ${Math.round((1 - v.costo / v.precio) * 100)}%` : '';
    let error = '';
    if (v.precio == null || !(v.precio > 0)) error = 'El precio de detalle no puede quedar vacío ni en cero.';
    else if (v.costo != null && !(v.costo > 0)) error = 'El costo tiene que ser mayor que cero.';
    else if (v.mayoreo != null && !(v.mayoreo > 0)) error = 'El precio de mayoreo tiene que ser mayor que cero.';
    else if (f.costo && v.costo == null) error = 'Para quitar el costo hágalo en Shopify; aquí solo se cambia.';
    else if (f.mayoreo && v.mayoreo == null) error = 'Para quitar el precio de mayoreo hágalo en Shopify; aquí solo se cambia.';
    const avisos = [];
    if (!error && v.costo && v.precio < v.costo) avisos.push('El precio de detalle queda por debajo del costo.');
    if (!error && v.mayoreo && v.mayoreo >= v.precio) avisos.push('El mayoreo queda igual o más caro que el detalle.');
    if (!error && !f.mayoreo && v.mayoreo) avisos.push('Con precio de mayoreo, este producto les sale a las mayoristas.');
    aviso.hidden = !(error || avisos.length);
    aviso.className = 'cos-edit__aviso' + (error ? ' is-error' : '');
    aviso.textContent = error || avisos.join(' ');
    return { f, v, error };
  }

  async function guardarUno(el, boton) {
    const r = revisarUno(el);
    if (!r || r.error) return;
    const { f, v } = r;
    const variantes = [], mayoreo = [];
    const cambiaC = v.costo != null && v.costo !== f.costo;
    const cambiaP = v.precio !== f.precio;
    if (cambiaC || cambiaP) {
      variantes.push({ variant_id: f.variant_id, costo: cambiaC ? redondo(v.costo) : null,
                       precio: cambiaP ? redondo(v.precio) : null });
    }
    if (v.mayoreo != null && v.mayoreo !== f.mayoreo) {
      mayoreo.push({ product_id: f.product_id, variant_id: f.variant_id, precio: redondo(v.mayoreo) });
    }
    if (!variantes.length && !mayoreo.length) { abierta = null; pintar(); return; }
    boton.disabled = true; boton.textContent = 'Guardando…';
    try {
      const res = await api('/admin/costos/aplicar', { method: 'POST', body: JSON.stringify({
        variantes, mayoreo, descripcion: `${f.titulo}${f.variante ? ' · ' + f.variante : ''}: editado a mano` }) });
      abierta = null;
      aplicarLocal(variantes, mayoreo, res.errores || []);
      mostrarResultado(res, `${f.titulo} quedó guardado`);
    } catch (ex) {
      boton.disabled = false; boton.textContent = 'Guardar';
      const aviso = el.querySelector('[data-aviso]');
      aviso.hidden = false; aviso.className = 'cos-edit__aviso is-error'; aviso.textContent = ex.message;
    }
  }

  // Lo guardado se pone en la lista sin volver a leer Shopify (son 11 segundos).
  function aplicarLocal(variantes, mayoreo, errores) {
    const fallo = new Set((errores || []).map((e) => e.titulo));
    const porId = new Map(datos.filas.map((f) => [f.variant_id, f]));
    variantes.forEach((c) => {
      const f = porId.get(c.variant_id);
      if (!f || fallo.has(f.titulo + (f.variante ? ' · ' + f.variante : ''))) return;
      if (c.costo != null) f.costo = c.costo;
      if (c.precio != null) f.precio = c.precio;
    });
    mayoreo.forEach((c) => datos.filas.forEach((f) => {
      if (f.product_id === c.product_id && !fallo.has(f.titulo)) f.mayoreo = c.precio;
    }));
    pintarValor();
    pintar();
  }

  // El aviso de lo que se hizo, en la página, con "Deshacer" a la mano.
  let resultadoT = null;
  function mostrarResultado(r, titulo) {
    const caja = $('cos-resultado');
    clearTimeout(resultadoT);
    if (r.sin_cambio) {
      caja.className = 'cos-aviso';
      caja.innerHTML = `<span class="cos-aviso__txt"><b>No había nada que cambiar</b><small>Ya tenían esos valores.</small></span>
        <button type="button" class="cos-aviso__x" data-cerrar-aviso aria-label="Cerrar">×</button>`;
    } else {
      const errores = r.errores || [];
      caja.className = 'cos-aviso ' + (errores.length ? 'cos-aviso--medio' : 'cos-aviso--ok');
      caja.innerHTML = `
        <span class="cos-aviso__ic" aria-hidden="true">${IC_OK}</span>
        <span class="cos-aviso__txt"><b>${esc(titulo)}</b>
          <small>${plural(r.cambiados, 'valor cambiado', 'valores cambiados')} en Shopify${
            errores.length ? ` · Shopify no dejó cambiar ${N(errores.length)}: ${esc(errores.slice(0, 3).map((e) => e.titulo).join(', '))}` : ''}</small></span>
        ${r.lote ? `<button type="button" class="cos-aviso__deshacer" data-deshacer="${r.lote}">Deshacer</button>` : ''}
        <button type="button" class="cos-aviso__x" data-cerrar-aviso aria-label="Cerrar">×</button>`;
    }
    caja.hidden = false;
    resultadoT = setTimeout(() => { caja.hidden = true; }, 30000);
  }

  // Deshacer pide un segundo toque (sin ventana): el botón cambia a "¿Seguro?".
  async function deshacer(boton) {
    if (!boton.classList.contains('is-confirmar')) {
      boton.classList.add('is-confirmar');
      boton.textContent = '¿Seguro? Toque otra vez';
      setTimeout(() => {
        if (boton.isConnected && boton.classList.contains('is-confirmar') && !boton.disabled) {
          boton.classList.remove('is-confirmar'); boton.textContent = 'Deshacer';
        }
      }, 4000);
      return;
    }
    boton.disabled = true; boton.textContent = 'Deshaciendo…';
    try {
      const r = await api(`/admin/costos/lotes/${boton.dataset.deshacer}/deshacer`, { method: 'POST', body: '{}' });
      $('cos-resultado').hidden = true;
      Toast.fire({ icon: r.errores && r.errores.length ? 'warning' : 'success',
        title: `Deshecho: ${plural(r.revertidos, 'valor volvió', 'valores volvieron')} a como estaba${r.revertidos === 1 ? '' : 'n'}`
          + (r.saltados ? ` · ${N(r.saltados)} ya se habían cambiado después y se dejaron` : '') });
      if (vista === 'hist') pintarHistorial();
      await cargar(true, true);
    } catch (ex) {
      boton.disabled = false; boton.classList.remove('is-confirmar'); boton.textContent = 'Deshacer';
      Toast.fire({ icon: 'error', title: ex.message });
    }
  }

  // ── Cambiar en bloque (una vista, con cómo queda en vivo) ──
  function calcular(actual, regla, esPrecio) {
    if (!regla || regla.modo === 'nada') return { omitir: true };
    const n = parseFloat(regla.monto);
    if (!(n > 0)) return { omitir: true };
    if (regla.modo === 'poner') return { valor: redondo(n) };
    if (actual == null) return { sinBase: true };
    let nuevo = regla.unidad === '%'
      ? actual * (1 + (regla.modo === 'subir' ? n : -n) / 100)
      : actual + (regla.modo === 'subir' ? n : -n);
    // Un precio subido en porcentaje va a lempira entero (390 + 10% = 429);
    // el costo se queda con sus centavos.
    nuevo = esPrecio && regla.unidad === '%' ? Math.round(nuevo) : redondo(nuevo);
    return { valor: nuevo };
  }

  function plan(filas, reglas) {
    const variantes = [], mayoreo = [], vistos = new Set(), filasPlan = [];
    const av = { sinBase: { costo: 0, precio: 0, mayoreo: 0 }, bajoCosto: 0, mayoreoAlto: 0,
                 nuevosMayoreo: 0, malos: 0, varias: 0 };
    filas.forEach((f) => {
      const cambios = {};
      [['costo', false], ['precio', true]].forEach(([k, esPrecio]) => {
        const r = calcular(f[k], reglas[k], esPrecio);
        if (r.sinBase) av.sinBase[k] += 1;
        else if (!r.omitir) {
          if (!(r.valor > 0)) av.malos += 1;
          else if (r.valor !== f[k]) cambios[k] = r.valor;
        }
      });
      // El mayoreo es por PRODUCTO: si se marcaron dos presentaciones, se cambia una vez.
      if (!vistos.has(f.product_id)) {
        vistos.add(f.product_id);
        const r = calcular(f.mayoreo, reglas.mayoreo, true);
        if (r.sinBase) av.sinBase.mayoreo += 1;
        else if (!r.omitir) {
          if (!(r.valor > 0)) av.malos += 1;
          else if (r.valor !== f.mayoreo) {
            cambios.mayoreo = r.valor;
            if (!f.mayoreo) av.nuevosMayoreo += 1;
            if (datos.filas.filter((x) => x.product_id === f.product_id).length > 1) av.varias += 1;
          }
        }
      }
      const costo = cambios.costo ?? f.costo, precio = cambios.precio ?? f.precio, may = cambios.mayoreo ?? f.mayoreo;
      if (costo && precio < costo && ('costo' in cambios || 'precio' in cambios)) av.bajoCosto += 1;
      if (may && may >= precio && ('mayoreo' in cambios || 'precio' in cambios)) av.mayoreoAlto += 1;
      if ('costo' in cambios || 'precio' in cambios) {
        variantes.push({ variant_id: f.variant_id, costo: cambios.costo ?? null, precio: cambios.precio ?? null });
      }
      if ('mayoreo' in cambios) mayoreo.push({ product_id: f.product_id, variant_id: f.variant_id, precio: cambios.mayoreo });
      if (Object.keys(cambios).length) filasPlan.push({ f, cambios });
    });
    return { variantes, mayoreo, filas: filasPlan, av };
  }

  function reglaHTML(c) {
    return `
      <fieldset class="cos-regla" data-regla="${c.k}">
        <legend>${c.t}</legend>
        <div class="cos-pastillas" role="radiogroup" aria-label="${c.t}">
          ${[['nada', 'No cambiar'], ['poner', 'Poner'], ['subir', 'Subir'], ['bajar', 'Bajar']].map(([v, t]) => `
            <label class="cos-pastilla"><input type="radio" name="cos-m-${c.k}" value="${v}"${v === 'nada' ? ' checked' : ''} />
              <span>${t}</span></label>`).join('')}
        </div>
        <div class="cos-regla__monto" hidden>
          <span class="cos-lps cos-lps--grande"><i data-unidad-ic>L</i><input type="number" inputmode="decimal" min="0" step="any"
            placeholder="0" aria-label="Monto para ${c.tl}" /></span>
          <div class="cos-pastillas cos-pastillas--chicas" data-unidad hidden>
            <label class="cos-pastilla"><input type="radio" name="cos-u-${c.k}" value="L" checked /><span>Lempiras</span></label>
            <label class="cos-pastilla"><input type="radio" name="cos-u-${c.k}" value="%" /><span>Porcentaje</span></label>
          </div>
        </div>
      </fieldset>`;
  }

  function leerReglas() {
    const caja = $('cos-v-editor');
    const out = {};
    CAMPOS.forEach((c) => {
      const fs = caja.querySelector(`[data-regla="${c.k}"]`);
      out[c.k] = {
        modo: fs.querySelector(`input[name="cos-m-${c.k}"]:checked`).value,
        monto: fs.querySelector('.cos-regla__monto input[type="number"]').value.trim(),
        unidad: fs.querySelector(`input[name="cos-u-${c.k}"]:checked`).value,
      };
    });
    return out;
  }

  function describir(reglas) {
    return CAMPOS.filter((c) => reglas[c.k].modo !== 'nada' && reglas[c.k].monto).map((c) => {
      const r = reglas[c.k];
      const m = r.unidad === '%' && r.modo !== 'poner' ? `${r.monto}%` : `L ${r.monto}`;
      return `${c.t}: ${r.modo} ${m}`;
    }).join(' · ');
  }

  function abrirEditor() {
    const filas = datos.filas.filter((f) => marcados.has(f.variant_id));
    if (!filas.length) return;
    vista = 'editor';
    $('cos-v-lista').hidden = true;
    $('cos-vistas').hidden = true;
    $('cos-v-editor').hidden = false;
    pintarBarra();
    const fotos = filas.filter((f) => f.imagen).slice(0, 5);
    $('cos-v-editor').innerHTML = `
      <div class="card cos-ed">
        <button type="button" class="cos-volver" data-volver>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"
               stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>
          Volver a la lista</button>
        <div class="cos-ed__cab">
          ${fotos.length ? `<span class="cos-ed__fotos" aria-hidden="true">${fotos.map((f) => `<img src="${esc(f.imagen)}" alt="" />`).join('')}</span>` : ''}
          <div><h2 class="cos-ed__tt">Cambiar ${plural(filas.length, 'producto')}</h2>
            <p class="cos-ed__sub">Escoja qué cambiar. Abajo ve cómo queda cada uno antes de guardar.</p></div>
        </div>
        <div class="cos-reglas">${CAMPOS.map(reglaHTML).join('')}</div>
      </div>
      <div class="card cos-ed cos-previa" id="cos-previa" aria-live="polite"></div>
      <div class="cos-ed__pie">
        <button type="button" class="btn btn--ghost" data-volver>Cancelar</button>
        <button type="button" class="btn btn--primary" id="cos-guardar" disabled>Guardar en Shopify</button>
      </div>`;
    const top = $('cos-v-editor').getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo({ top: Math.max(0, top) });
    actualizarPrevia();
  }

  let planActual = null;
  function actualizarPrevia() {
    const filas = datos.filas.filter((f) => marcados.has(f.variant_id));
    const reglas = leerReglas();
    const caja = $('cos-previa');
    const boton = $('cos-guardar');
    const activas = CAMPOS.filter((c) => reglas[c.k].modo !== 'nada');
    planActual = null;
    boton.disabled = true;
    const vacio = (t, error) => { caja.innerHTML = `<p class="cos-previa__vacio${error ? ' is-error' : ''}">${t}</p>`; };
    if (!activas.length) return vacio('Escoja arriba qué quiere cambiar: el costo, el precio de detalle o el de mayoreo.');
    const sinMonto = activas.filter((c) => !(parseFloat(reglas[c.k].monto) > 0));
    if (sinMonto.length) return vacio(`Escriba el monto para ${sinMonto.map((c) => c.tl).join(' y ')}.`);
    if (activas.some((c) => reglas[c.k].modo === 'bajar' && reglas[c.k].unidad === '%' && parseFloat(reglas[c.k].monto) >= 100)) {
      return vacio('No se puede bajar 100% o más.', true);
    }
    const p = plan(filas, reglas);
    if (p.av.malos) return vacio(`Con eso ${plural(p.av.malos, 'producto quedaría', 'productos quedarían')} en cero o negativo.`, true);
    if (!p.filas.length) return vacio('Con eso ningún producto cambia: ya tienen esos valores.');
    planActual = { p, reglas };
    boton.disabled = false;
    const av = p.av, sb = av.sinBase;
    const avisos = [];
    if (av.nuevosMayoreo) avisos.push(['fuerte', `${plural(av.nuevosMayoreo, 'producto no tenía', 'productos no tenían')} precio de mayoreo: desde ahora les salen a las mayoristas.`]);
    if (av.bajoCosto) avisos.push(['fuerte', `${plural(av.bajoCosto, 'quedaría', 'quedarían')} con el precio de detalle por debajo del costo.`]);
    if (av.mayoreoAlto) avisos.push(['', `${plural(av.mayoreoAlto, 'quedaría', 'quedarían')} con el mayoreo igual o más caro que el detalle.`]);
    if (sb.costo) avisos.push(['', `${plural(sb.costo, 'no tiene', 'no tienen')} costo: no se le puede subir ni bajar, se queda${sb.costo === 1 ? '' : 'n'} como está${sb.costo === 1 ? '' : 'n'}.`]);
    if (sb.mayoreo) avisos.push(['', `${plural(sb.mayoreo, 'no tiene', 'no tienen')} precio de mayoreo: no se le puede subir ni bajar.`]);
    if (av.varias) avisos.push(['', `${plural(av.varias, 'tiene', 'tienen')} varias presentaciones: el precio de mayoreo es uno para todo el producto.`]);
    const cols = CAMPOS.filter((c) => p.filas.some((x) => c.k in x.cambios));
    const celda = (x, k) => {
      if (!(k in x.cambios)) return `<td class="cos-igual">${Lc(x.f[k])}</td>`;
      return x.f[k] == null ? `<td><b>${Lc(x.cambios[k])}</b><small>nuevo</small></td>`
        : `<td><s>${Lc(x.f[k])}</s><b>${Lc(x.cambios[k])}</b></td>`;
    };
    const tope = 50;
    const iguales = filas.length - p.filas.length;
    caja.innerHTML = `
      <h3 class="cos-previa__tt">Así quedaría</h3>
      <p class="cos-previa__res"><b>${plural(p.filas.length, 'producto cambia', 'productos cambian')}</b>${
        iguales ? ` · ${plural(iguales, 'se queda', 'se quedan')} igual` : ''}</p>
      ${avisos.length ? `<ul class="cos-avisos">${avisos.map(([c, t]) => `<li class="${c ? 'is-fuerte' : ''}">${t}</li>`).join('')}</ul>` : ''}
      <div class="cos-tabla-caja"><table class="cos-tabla">
        <thead><tr><th>Producto</th>${cols.map((c) => `<th>${c.corto}</th>`).join('')}</tr></thead>
        <tbody>${p.filas.slice(0, tope).map((x) => `<tr>
          <td>${esc(x.f.titulo)}${x.f.variante ? `<small>${esc(x.f.variante)}</small>` : ''}</td>
          ${cols.map((c) => celda(x, c.k)).join('')}</tr>`).join('')}</tbody>
      </table></div>
      ${p.filas.length > tope ? `<p class="cos-nota">Y ${N(p.filas.length - tope)} más con la misma regla.</p>` : ''}
      <p class="cos-nota">Se guarda directo en Shopify: la tienda, la caja y el mayoreo lo ven de una vez. Si se equivoca, lo puede deshacer.</p>`;
  }

  async function guardarBloque() {
    if (!planActual) return;
    const { p, reglas } = planActual;
    const boton = $('cos-guardar');
    boton.disabled = true; boton.textContent = 'Guardando…';
    try {
      const r = await api('/admin/costos/aplicar', { method: 'POST', body: JSON.stringify({
        variantes: p.variantes, mayoreo: p.mayoreo,
        descripcion: `${describir(reglas)} — ${plural(p.filas.length, 'producto')}` }) });
      marcados.clear();
      cerrarEditor();
      aplicarLocal(p.variantes, p.mayoreo, r.errores || []);
      mostrarResultado(r, `Listo: ${plural(p.filas.length, 'producto cambiado', 'productos cambiados')}`);
      $('cos-resultado').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (ex) {
      boton.disabled = false; boton.textContent = 'Guardar en Shopify';
      Toast.fire({ icon: 'error', title: ex.message });
    }
  }

  function cerrarEditor() {
    vista = 'lista';
    $('cos-v-editor').hidden = true;
    $('cos-v-editor').innerHTML = '';
    $('cos-v-lista').hidden = false;
    $('cos-vistas').hidden = false;
    pintar();
  }

  // ── Historial (otra vista) ──
  async function pintarHistorial() {
    const caja = $('cos-v-hist');
    caja.innerHTML = '<div class="card cos-hist"><p class="cos-previa__vacio">Cargando…</p></div>';
    let lotes;
    try { lotes = (await api('/admin/costos/lotes')).lotes || []; }
    catch (ex) { caja.innerHTML = `<div class="card cos-hist"><p class="cos-previa__vacio is-error">${esc(ex.message)}</p></div>`; return; }
    const fecha = (iso) => new Date(iso).toLocaleString('es-HN', { day: 'numeric', month: 'short',
      hour: 'numeric', minute: '2-digit' });
    caja.innerHTML = `<div class="card cos-hist">${lotes.length ? lotes.map((l) => {
      const muestra = l.cambios.slice(0, 3).map((c) => esc(c.titulo)).join(', ');
      return `
        <div class="cos-hist__i${l.deshecho_en ? ' is-deshecho' : ''}">
          <div class="cos-hist__txt">
            <b>${esc(l.descripcion || 'Cambio de costos y precios')}</b>
            <small>${fecha(l.creado)} · ${esc(l.quien)} · ${plural(l.productos, 'producto')}</small>
            ${muestra ? `<small class="cos-hist__prod">${muestra}${l.cambios.length > 3 ? '…' : ''}</small>` : ''}
            ${l.deshecho_en ? `<small class="cos-hist__deshecho">Deshecho el ${fecha(l.deshecho_en)}${l.deshecho_por ? ' por ' + esc(l.deshecho_por) : ''}</small>` : ''}
          </div>
          ${l.deshecho_en ? '' : `<button type="button" class="cos-aviso__deshacer" data-deshacer="${l.id}">Deshacer</button>`}
        </div>`;
    }).join('') : `<div class="cos-vacio"><b>Todavía no hay cambios</b>
        <span>Aquí van a salir los cambios de costos y precios que haga, para deshacerlos si hace falta.</span></div>`}</div>`;
  }

  function ponerVista(v) {
    vista = v;
    $('cos-v-lista').hidden = v !== 'lista';
    $('cos-v-hist').hidden = v !== 'hist';
    pintarBarra();
    if (v === 'hist') pintarHistorial();
  }

  // ── Arranque ──
  function iniciar() {
    if (iniciado) { pintarBarra(); if (!datos) cargar(); return; }
    iniciado = true;
    segmento = PPSegmento.crear($('cos-vistas'), {
      opciones: [{ v: 'lista', t: 'Productos' }, { v: 'hist', t: 'Historial de cambios' }],
      valor: 'lista', al: ponerVista,
    });
    const tab = document.querySelector('.tab-panel[data-tab="costos"]');
    let t = null;
    $('cos-q').addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(() => { mostrar = POR_PAGINA; pintar(); }, 150);
    });
    $('cos-filtrar').addEventListener('click', () => {
      if (!datos) return;
      const panel = $('cos-fpanel');
      panel.hidden = !panel.hidden;
      $('cos-filtrar').setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) {
        pintarPanelFiltros();
        $('cos-opanel').hidden = true;
        $('cos-ordenar').setAttribute('aria-expanded', 'false');
        pintarOrden();
      }
      pintarRapidos();
    });
    $('cos-ordenar').addEventListener('click', () => {
      if (!datos) return;
      const panel = $('cos-opanel');
      panel.hidden = !panel.hidden;
      $('cos-ordenar').setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) {
        $('cos-fpanel').hidden = true;
        $('cos-filtrar').setAttribute('aria-expanded', 'false');
        pintarRapidos();
      }
      pintarOrden();
    });
    const repintarFiltros = () => { if (!$('cos-fpanel').hidden) pintarPanelFiltros(); mostrar = POR_PAGINA; pintar(); };
    // Todo lo que se toca dentro de la pestaña, en un solo lugar.
    tab.addEventListener('click', (e) => {
      const el = e.target;
      const ord = el.closest('[data-orden]');
      if (ord) {
        const o = ORDENES.find((x) => x.k === ord.dataset.orden);
        orden = orden && orden.k === o.k ? { k: o.k, dir: orden.dir === 'asc' ? 'desc' : 'asc' } : { k: o.k, dir: o.ini };
        mostrar = POR_PAGINA; pintar(); return;
      }
      if (el.closest('[data-orden-quitar]')) { orden = null; mostrar = POR_PAGINA; pintar(); return; }
      if (el.closest('[data-cerrar-orden]')) {
        $('cos-opanel').hidden = true;
        $('cos-ordenar').setAttribute('aria-expanded', 'false');
        pintarOrden(); return;
      }
      const op = el.closest('[data-opcion]');
      if (op) {
        const [g, v] = op.dataset.opcion.split(':');
        filtros[g] = filtros[g].includes(v) ? [] : [v];
        repintarFiltros(); return;
      }
      const dn = el.closest('[data-dueno]');
      if (dn) {
        // Tocar el que ya está escogido vuelve a "todo junto".
        filtros.dueno = dn.dataset.dueno === filtros.dueno ? '' : dn.dataset.dueno;
        repintarFiltros(); return;
      }
      if (el.closest('[data-ver-sin-costo]')) {
        // Respeta lo que ya está filtrado: solo agrega "sin costo" y "con existencia".
        filtros.costo = ['sin']; filtros.stock = ['con'];
        if (segmento) segmento.poner('lista');
        ponerVista('lista');
        repintarFiltros();
        $('cos-barra').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const quitar = el.closest('[data-quitar]');
      if (quitar) {
        const k = quitar.dataset.quitar;
        if (k === 'precio') { filtros.desde = ''; filtros.hasta = ''; } else filtros[k] = Array.isArray(filtros[k]) ? [] : '';
        repintarFiltros(); return;
      }
      if (el.closest('[data-limpiar]')) { limpiarFiltros(); $('cos-q').value = ''; repintarFiltros(); return; }
      if (el.closest('[data-cerrar-filtros]')) {
        $('cos-fpanel').hidden = true;
        $('cos-filtrar').setAttribute('aria-expanded', 'false');
        pintarRapidos(); return;
      }
      if (el.closest('[data-mas]')) { mostrar += POR_PAGINA; pintar(); return; }
      const abrir = el.closest('[data-abrir]');
      if (abrir) { abrirFila(abrir.closest('[data-fila]').dataset.fila); return; }
      if (el.closest('[data-cancelar]')) { abierta = null; pintar(); return; }
      const g1 = el.closest('[data-guardar-uno]');
      if (g1) { guardarUno(g1.closest('.cos-fila'), g1); return; }
      const des = el.closest('[data-deshacer]');
      if (des) { deshacer(des); return; }
      if (el.closest('[data-cerrar-aviso]')) { $('cos-resultado').hidden = true; return; }
      if (el.closest('[data-volver]')) { cerrarEditor(); return; }
      if (el.closest('#cos-guardar')) { guardarBloque(); return; }
      if (el.closest('#cos-sel-quitar')) { marcados.clear(); pintar(); return; }
      if (el.closest('#cos-sel-cambiar')) abrirEditor();
    });
    tab.addEventListener('change', (e) => {
      const el = e.target;
      if (el.id === 'cos-todos-chk') {
        const lista = resultados();
        lista.forEach((f) => (el.checked ? marcados.add(f.variant_id) : marcados.delete(f.variant_id)));
        pintar(); return;
      }
      const chk = el.closest('input[data-v]');
      if (chk) {
        if (chk.checked) marcados.add(chk.dataset.v); else marcados.delete(chk.dataset.v);
        chk.closest('.cos-fila').classList.toggle('is-marcada', chk.checked);
        pintarTodos(resultados());
        pintarBarra(); return;
      }
      const grupo = el.closest('.cos-fgrupo[data-grupo]');
      if (grupo && el.type === 'checkbox') {
        const g = grupo.dataset.grupo;
        filtros[g] = [...grupo.querySelectorAll('.cos-fops input:checked')].map((x) => x.value);
        grupo.querySelector('summary em').textContent = !filtros[g].length ? ''
          : filtros[g].length === 1 ? filtros[g][0] : `${filtros[g].length} escogidas`;
        mostrar = POR_PAGINA; pintar(); return;
      }
      // Cambio en bloque: modo y unidad.
      const regla = el.closest('.cos-regla');
      if (regla && el.type === 'radio') {
        if (el.name.startsWith('cos-m-')) {
          const modo = el.value;
          regla.classList.toggle('is-activa', modo !== 'nada');
          regla.querySelector('.cos-regla__monto').hidden = modo === 'nada';
          regla.querySelector('[data-unidad]').hidden = modo === 'nada' || modo === 'poner';
          if (modo === 'poner') {
            regla.querySelector('input[value="L"]').checked = true;
            regla.querySelector('[data-unidad-ic]').textContent = 'L';
          }
          if (modo !== 'nada') regla.querySelector('.cos-regla__monto input[type="number"]').focus();
        } else {
          regla.querySelector('[data-unidad-ic]').textContent = el.value === '%' ? '%' : 'L';
        }
        actualizarPrevia();
      }
    });
    tab.addEventListener('input', (e) => {
      const el = e.target;
      if (el.matches('.cos-fbuscar')) {
        const q = norm(el.value.trim());
        el.parentElement.querySelectorAll('.cos-fop').forEach((x) => { x.hidden = !!q && !x.dataset.txt.includes(q); });
        return;
      }
      if (el.id === 'cos-f-desde' || el.id === 'cos-f-hasta') {
        filtros.desde = $('cos-f-desde').value.trim();
        filtros.hasta = $('cos-f-hasta').value.trim();
        const em = el.closest('.cos-fgrupo').querySelector('summary em');
        em.textContent = filtros.desde || filtros.hasta ? textoPrecio() : '';
        mostrar = POR_PAGINA; pintar(); return;
      }
      if (el.closest('.cos-regla')) { actualizarPrevia(); return; }
      if (el.closest('.cos-edit')) revisarUno(el.closest('.cos-fila'));
    });
    tab.addEventListener('keydown', (e) => {
      // Enter guarda el producto abierto; Escape lo cierra.
      const fila = e.target.closest('.cos-fila.is-abierta');
      if (!fila || !e.target.matches('input')) return;
      if (e.key === 'Enter') { e.preventDefault(); guardarUno(fila, fila.querySelector('[data-guardar-uno]')); }
      if (e.key === 'Escape') { abierta = null; pintar(); }
    });
    cargar();
  }

  window.Costos = { iniciar, salir: () => {} };
  // Si se recargó estando en esta pestaña, el panel la abrió antes de que este
  // archivo cargara: se arranca aquí.
  if (document.querySelector('.tab-panel[data-tab="costos"].is-active')) iniciar();
})();
