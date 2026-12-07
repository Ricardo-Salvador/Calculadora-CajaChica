/* Ing 360 — interfaz web (JavaScript sin dependencias) */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const S = { me: null, cat: null };

// ---------- utilidades ----------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = (n) => fmt.format(Number(n) || 0);
const pct = (n) => `${((Number(n) || 0) * 100).toFixed(1)}%`;
const fdate = (s) => (s ? s.split('-').reverse().join('/') : '');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const monthStart = (s = today()) => `${s.slice(0, 7)}-01`;
const isAdmin = () => S.me?.rol === 'admin';
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const mesLabel = (ym) => `${MESES[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

function isoWeek(s) {
  const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7) + 3);
  const anio = t.getUTCFullYear(); const j4 = new Date(Date.UTC(anio, 0, 4));
  return { anio, semana: 1 + Math.round(((t - j4) / 864e5 - 3 + ((j4.getUTCDay() + 6) % 7)) / 7) };
}

function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = `toast show${err ? ' err' : ''}`;
  clearTimeout(t._h); t._h = setTimeout(() => { t.className = 'toast'; }, err ? 5000 : 2500);
}

async function api(method, url, body, headers = {}) {
  const opt = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (body instanceof Blob || body instanceof ArrayBuffer) opt.body = body;
  else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(url, opt);
  if (r.status === 401 && !url.endsWith('/login')) { showLogin(); throw new Error('Tu sesión expiró. Vuelve a entrar.'); }
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok) throw new Error(data?.error || `Error ${r.status}`);
  return data;
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();

const options = (list, sel, empty, label = (x) => x.nombre) =>
  (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  list.map((x) => `<option value="${esc(x.id)}" ${String(x.id) === String(sel ?? '') ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
const catTag = (nombre, color) => (nombre ? `<span class="tag"><span class="dot" style="background:${esc(color || '#94a3b8')}"></span>${esc(nombre)}</span>` : '<span class="muted">Sin categoría</span>');
const residentes = () => S.cat.usuarios.filter((u) => u.activo);
const obrasActivas = () => S.cat.obras.filter((o) => o.activa);
const cats = (tipo) => S.cat.categorias.filter((c) => c.tipo === tipo && c.activa);

async function loadCatalogos() { S.cat = await api('GET', '/api/catalogos'); }

function setHeader(title, actions = '') { $('#title').textContent = title; $('#actions').innerHTML = actions; document.title = `${title} · Ing 360`; }
const view = () => $('#view');

// ---------- modal de formularios ----------
function field(f) {
  const v = f.value ?? '';
  const req = f.required ? 'required' : '';
  let input;
  if (f.type === 'select') input = `<select name="${f.name}" ${req}>${f.options}</select>`;
  else if (f.type === 'textarea') input = `<textarea name="${f.name}" ${req}>${esc(v)}</textarea>`;
  else if (f.type === 'checkbox') return `<label class="${f.full ? 'full' : ''}" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
  else input = `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(v)}" ${req} ${f.attrs || ''}>`;
  return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}${f.required ? ' *' : ''}${input}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</label>`;
}

function openForm({ title, fields, submit = 'Guardar', onSubmit, onRender }) {
  const dlg = $('#modal'); const form = $('#modalForm');
  form.innerHTML = `<h2>${esc(title)}</h2><div class="form-grid">${fields.map(field).join('')}</div>
    <p class="error" id="formError"></p>
    <div class="modal-actions"><button type="button" class="btn" value="cancel" id="mCancel">Cancelar</button><button class="btn primary" id="mOk">${esc(submit)}</button></div>`;
  $('#mCancel').onclick = () => dlg.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = {};
    for (const el of form.elements) if (el.name) data[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'file' ? el.files[0] : el.value;
    $('#mOk').disabled = true;
    try { await onSubmit(data, form); dlg.close(); } catch (err) { $('#formError').textContent = err.message; } finally { $('#mOk').disabled = false; }
  };
  onRender?.(form);
  dlg.showModal();
}
function confirmar(msg) {
  return new Promise((res) => {
    openForm({ title: 'Confirmar', fields: [], submit: 'Sí, continuar', onSubmit: async () => res(true) });
    $('#modalForm .form-grid').innerHTML = `<p class="full">${esc(msg)}</p>`;
    $('#mCancel').onclick = () => { $('#modal').close(); res(false); };
  });
}

// ---------- gráficas SVG ----------
function donut(items, total) {
  if (!total) return '<p class="empty">Sin gastos en el periodo</p>';
  const R = 60; const C = 2 * Math.PI * R; let off = 0;
  const arcs = items.map((x) => { const len = (x.monto / total) * C; const s = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${esc(x.color)}" stroke-width="26" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}"><title>${esc(x.categoria)}: ${money(x.monto)}</title></circle>`; off += len; return s; }).join('');
  return `<div class="donut-wrap"><svg width="160" height="160" viewBox="0 0 160 160"><g transform="rotate(-90 80 80)">${arcs}</g>
    <text x="80" y="76" text-anchor="middle" font-size="11" fill="#64748b">Total</text><text x="80" y="94" text-anchor="middle" font-size="13" font-weight="700">${esc(money(total).replace('.00', ''))}</text></svg>
    <div class="legend">${items.map((x) => `<div><span class="dot" style="background:${esc(x.color)}"></span>${esc(x.categoria)}<span class="v">${money(x.monto)} · ${pct(x.monto / total)}</span></div>`).join('')}</div></div>`;
}
function hbars(rows, color = '#2563eb') {
  if (!rows.length) return '<p class="empty">Sin datos</p>';
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return `<div class="hbars">${rows.map((r) => `<div class="row"><span class="name" title="${esc(r.name)}">${esc(r.name)}</span><div class="bar"><span style="width:${(r.value / max) * 100}%;background:${esc(r.color || color)}"></span></div><span class="num">${money(r.value)}</span></div>`).join('')}</div>`;
}
function columnas(meses) {
  if (!meses.length) return '<p class="empty">Sin movimientos</p>';
  const W = Math.max(320, meses.length * 70); const H = 180; const max = Math.max(...meses.flatMap((m) => [m.ingresos, m.gastos])) || 1; const bw = 22;
  const bars = meses.map((m, i) => {
    const x = 30 + i * 70; const hi = (m.ingresos / max) * (H - 40); const hg = (m.gastos / max) * (H - 40);
    return `<rect x="${x}" y="${H - 20 - hi}" width="${bw}" height="${hi}" fill="#16a34a" rx="3"><title>Ingresos ${money(m.ingresos)}</title></rect>
      <rect x="${x + bw + 2}" y="${H - 20 - hg}" width="${bw}" height="${hg}" fill="#dc2626" rx="3"><title>Gastos ${money(m.gastos)}</title></rect>
      <text x="${x + bw}" y="${H - 5}" font-size="11" text-anchor="middle" fill="#64748b">${mesLabel(m.mes)}</text>`;
  }).join('');
  return `<div style="overflow:auto"><svg width="${W}" height="${H}">${bars}<line x1="20" x2="${W}" y1="${H - 20}" y2="${H - 20}" stroke="#e2e8f0"/></svg></div>
    <div class="small muted"><span class="dot" style="background:#16a34a"></span> Ingresos &nbsp; <span class="dot" style="background:#dc2626"></span> Gastos</div>`;
}

// ---------- filtros comunes ----------
function filtrosHTML(f, { categoria = false, texto = false, residente = true } = {}) {
  return `<form class="filters" id="filtros">
    <label>Desde<input type="date" name="desde" value="${esc(f.desde || '')}"></label>
    <label>Hasta<input type="date" name="hasta" value="${esc(f.hasta || '')}"></label>
    <label>Obra<select name="obra_id">${options(S.cat.obras, f.obra_id, 'Todas')}</select></label>
    ${categoria ? `<label>Categoría<select name="categoria_id">${options(cats(categoria), f.categoria_id, 'Todas')}</select></label>` : ''}
    ${residente && isAdmin() ? `<label>Residente<select name="residente_id">${options(S.cat.usuarios, f.residente_id, 'Todos')}</select></label>` : ''}
    ${texto ? `<label>Buscar<input name="q" placeholder="Lugar, concepto, folio…" value="${esc(f.q || '')}"></label>` : ''}
    <button class="btn primary">Aplicar</button></form>`;
}
function leerFiltros() { return Object.fromEntries(new FormData($('#filtros'))); }
const filtrosGuardados = {};

// ---------- vistas ----------
const RUTAS = {
  '': { t: 'Tablero', i: '📊', fn: vTablero },
  gastos: { t: 'Gastos', i: '🧾', fn: vGastos },
  depositos: { t: 'Depósitos (ingresos)', i: '💰', fn: vDepositos },
  semanal: { t: 'Informe semanal', i: '📅', fn: vSemanal },
  reportes: { t: 'Reportes', i: '📈', fn: vReportes },
  presupuestos: { t: 'Presupuestos', i: '🎯', fn: vPresupuestos },
  importar: { t: 'Importar Excel', i: '📥', fn: vImportar },
  obras: { t: 'Obras', i: '🏗️', fn: vObras, admin: true, sep: 'Administración' },
  categorias: { t: 'Categorías', i: '🏷️', fn: vCategorias, admin: true },
  usuarios: { t: 'Usuarios', i: '👥', fn: vUsuarios, admin: true },
  bitacora: { t: 'Bitácora', i: '🕑', fn: vBitacora, admin: true },
  cuenta: { t: 'Mi cuenta', fn: vCuenta, hidden: true },
};

function renderNav(active) {
  $('#nav').innerHTML = Object.entries(RUTAS).filter(([, r]) => !r.hidden && (!r.admin || isAdmin()))
    .map(([k, r]) => `${r.sep ? `<div class="sep">${r.sep}</div>` : ''}<a href="#/${k}" class="${k === active ? 'active' : ''}"><span>${r.i}</span>${r.t}</a>`).join('');
}

async function router() {
  const key = location.hash.replace(/^#\/?/, '').split('?')[0];
  const r = RUTAS[key] && (!RUTAS[key].admin || isAdmin()) ? RUTAS[key] : RUTAS[''];
  renderNav(RUTAS[key] ? key : '');
  $('.sidebar').classList.remove('open');
  setHeader(r.t); view().innerHTML = '<p class="muted">Cargando…</p>';
  try { await r.fn(); } catch (e) { view().innerHTML = `<div class="alert excedido">${esc(e.message)}</div>`; }
}

// Tablero
async function vTablero() {
  const f = filtrosGuardados.tablero || { desde: monthStart(), hasta: today() };
  const d = await api('GET', `/api/tablero?${qs(f)}`);
  setHeader('Tablero', `<button class="btn primary" id="nuevoGasto">+ Gasto</button><button class="btn" id="nuevoDep">+ Depósito</button>`);
  $('#nuevoGasto').onclick = () => formGasto(null, vTablero); $('#nuevoDep').onclick = () => formDeposito(null, vTablero);
  const saldoTotal = d.saldos.reduce((s, x) => s + x.saldo, 0);
  view().innerHTML = `${filtrosHTML(f)}
    ${d.alertas.map((a) => `<div class="alert ${a.estado}">${a.estado === 'excedido' ? '⛔ Presupuesto excedido' : '⚠️ Presupuesto al ' + pct(a.porcentaje)}: <b>${esc(a.obra || 'Todas las obras')} · ${esc(a.categoria || 'Todas las categorías')}</b> (${mesLabel(a.periodo)}): ${money(a.real)} de ${money(a.monto)}</div>`).join('')}
    <div class="grid g4">
      <div class="card kpi"><div class="label">Ingresos (depósitos)</div><div class="val pos">${money(d.totalIngresos)}</div><div class="sub">${fdate(d.desde)} – ${fdate(d.hasta)}</div></div>
      <div class="card kpi"><div class="label">Gastos</div><div class="val neg">${money(d.totalGastos)}</div><div class="sub">${d.numGastos} movimientos</div></div>
      <div class="card kpi"><div class="label">Balance del periodo</div><div class="val ${d.balance >= 0 ? 'pos' : 'neg'}">${money(d.balance)}</div><div class="sub">Ingresos − gastos</div></div>
      <div class="card kpi"><div class="label">Caja chica actual</div><div class="val ${saldoTotal >= 0 ? '' : 'neg'}">${money(saldoTotal)}</div><div class="sub">${isAdmin() ? 'Suma de todos los residentes' : 'Tu saldo disponible'}</div></div>
    </div>
    <div class="grid g2 mt">
      <div class="card"><h3>Gastos por categoría</h3>${donut(d.porCategoria, d.totalGastos)}</div>
      <div class="card"><h3>Ingresos vs gastos por mes</h3>${columnas(d.porMes)}</div>
    </div>
    <div class="grid g2 mt">
      <div class="card"><h3>Gasto por obra</h3>${hbars(d.porObra.filter((o) => o.gastos).map((o) => ({ name: o.obra, value: o.gastos })), '#7c3aed')}</div>
      <div class="card"><h3>Principales proveedores</h3>${hbars(d.porProveedor.map((p) => ({ name: p.lugar, value: p.monto })), '#0891b2')}</div>
    </div>
    <div class="grid g2 mt">
      <div class="card"><h3>Caja chica por residente</h3>
        <div class="table-wrap"><table><thead><tr><th>Residente</th><th class="num">Depósitos</th><th class="num">Gastos</th><th class="num">Saldo</th></tr></thead>
        <tbody>${d.saldos.map((s) => `<tr><td>${esc(s.nombre)}</td><td class="num">${money(s.depositos)}</td><td class="num">${money(s.gastos)}</td><td class="num ${s.saldo < 0 ? 'neg' : ''}"><b>${money(s.saldo)}</b></td></tr>`).join('') || '<tr><td colspan="4" class="empty">Sin movimientos</td></tr>'}</tbody></table></div></div>
      <div class="card"><h3>Últimos gastos</h3>
        <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Lugar / concepto</th><th class="num">Monto</th></tr></thead>
        <tbody>${d.gastos.map((g) => `<tr><td>${fdate(g.fecha)}</td><td>${esc(g.lugar)}<div class="small muted">${esc(g.concepto)}</div></td><td class="num">${money(g.monto)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">Sin gastos</td></tr>'}</tbody></table></div></div>
    </div>`;
  $('#filtros').onsubmit = (e) => { e.preventDefault(); filtrosGuardados.tablero = leerFiltros(); vTablero(); };
}

// Gastos
async function vGastos() {
  const f = filtrosGuardados.gastos || { desde: monthStart(), hasta: today() };
  const rows = await api('GET', `/api/gastos?${qs(f)}`);
  setHeader('Gastos', `<button class="btn primary" id="nuevo">+ Registrar gasto</button><a class="btn" href="/api/gastos.csv?${qs(f)}">⬇ CSV</a>`);
  $('#nuevo').onclick = () => formGasto(null, vGastos);
  const total = rows.reduce((s, r) => s + r.monto, 0);
  view().innerHTML = `${filtrosHTML(f, { categoria: 'gasto', texto: true })}
    <div class="table-wrap"><table><thead><tr><th>No.</th><th>Fecha</th>${isAdmin() ? '<th>Residente</th>' : ''}<th>Lugar</th><th>Concepto</th><th>Categoría</th><th>Obra</th><th>Comprobante</th><th class="num">Monto</th><th></th></tr></thead>
    <tbody>${rows.map((g) => `<tr><td>${esc(g.folio)}</td><td>${fdate(g.fecha)}</td>${isAdmin() ? `<td>${esc(g.residente)}</td>` : ''}<td>${esc(g.lugar)}</td>
      <td>${esc(g.concepto)}${g.comentarios ? `<div class="small muted">${esc(g.comentarios)}</div>` : ''}</td><td>${catTag(g.categoria, g.color)}</td><td>${esc(g.obra || '')}</td>
      <td>${esc(g.comprobante || '')}${g.rfc_emisor ? `<div class="small muted">${esc(g.rfc_emisor)}</div>` : ''}${g.archivo ? ` <a href="/api/gastos/${g.id}/comprobante" target="_blank" title="Ver archivo">📎</a>` : ''}</td>
      <td class="num">${money(g.monto)}</td><td style="white-space:nowrap"><button class="btn sm" data-ed="${g.id}">Editar</button> <button class="btn sm danger" data-del="${g.id}">✕</button></td></tr>`).join('')
      || `<tr><td colspan="10" class="empty">No hay gastos con estos filtros</td></tr>`}</tbody>
    <tfoot><tr><td colspan="${isAdmin() ? 8 : 7}">${rows.length} gastos</td><td class="num">${money(total)}</td><td></td></tr></tfoot></table></div>`;
  $('#filtros').onsubmit = (e) => { e.preventDefault(); filtrosGuardados.gastos = leerFiltros(); vGastos(); };
  view().querySelectorAll('[data-ed]').forEach((b) => { b.onclick = () => formGasto(rows.find((r) => r.id === +b.dataset.ed), vGastos); });
  view().querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => {
    const g = rows.find((r) => r.id === +b.dataset.del);
    if (!(await confirmar(`¿Eliminar el gasto ${g.folio} (${g.concepto}, ${money(g.monto)})?`))) return;
    try { await api('DELETE', `/api/gastos/${g.id}`); toast('Gasto eliminado'); vGastos(); } catch (e) { toast(e.message, true); }
  }; });
}

function formGasto(g, after) {
  const def = g || { fecha: today(), metodo_pago: 'Efectivo', residente_id: S.me.id };
  const obraDef = def.obra_id ?? obrasActivas().find((o) => o.residente_id === S.me.id)?.id;
  openForm({
    title: g ? `Editar gasto ${g.folio}` : 'Registrar gasto',
    fields: [
      ...(isAdmin() ? [{ name: 'residente_id', label: 'Residente', type: 'select', options: options(residentes(), def.residente_id), required: true }] : []),
      { name: 'fecha', label: 'Fecha', type: 'date', value: def.fecha, required: true },
      { name: 'monto', label: 'Monto', type: 'number', value: def.monto, required: true, attrs: 'step="0.01" min="0.01" inputmode="decimal"' },
      { name: 'lugar', label: 'Lugar / proveedor', value: def.lugar, required: true, attrs: 'list="dlLugares" placeholder="Ej. Home Depot"' },
      { name: 'concepto', label: 'Concepto', value: def.concepto, required: true, attrs: 'placeholder="Ej. Tubería de cobre"' },
      { name: 'categoria_id', label: 'Categoría', type: 'select', options: options(cats('gasto'), def.categoria_id, 'Automática (según lugar y concepto)') },
      { name: 'obra_id', label: 'Obra', type: 'select', options: options(obrasActivas(), obraDef, 'Sin obra') },
      { name: 'metodo_pago', label: 'Método de pago', type: 'select', options: S.cat.metodos.map((m) => `<option ${m === def.metodo_pago ? 'selected' : ''}>${esc(m)}</option>`).join('') },
      { name: 'comprobante', label: 'No. de factura, ticket o descripción', value: def.comprobante },
      { name: 'rfc_emisor', label: 'RFC emisor', value: def.rfc_emisor, attrs: 'maxlength="13" style="text-transform:uppercase"' },
      { name: 'archivo', label: 'Foto o PDF del comprobante', type: 'file', attrs: 'accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment"', hint: g?.archivo ? 'Ya tiene un archivo; sube otro para reemplazarlo.' : 'Opcional, hasta 8 MB' },
      { name: 'comentarios', label: 'Comentarios', type: 'textarea', value: def.comentarios, full: true },
    ],
    onRender: (form) => {
      let dl = $('#dlLugares'); if (!dl) { dl = document.createElement('datalist'); dl.id = 'dlLugares'; document.body.append(dl); }
      api('GET', '/api/gastos?desde=2000-01-01').then((rows) => { dl.innerHTML = [...new Set(rows.map((r) => r.lugar))].slice(0, 300).map((l) => `<option value="${esc(l)}">`).join(''); }).catch(() => {});
      const sel = form.elements.categoria_id; let manual = !!def.categoria_id;
      sel.onchange = () => { manual = !!sel.value; };
      const sugerir = async () => {
        if (manual) return;
        const t = `${form.elements.lugar.value} ${form.elements.concepto.value}`.trim(); if (!t) return;
        const c = await api('GET', `/api/categorias/sugerir?${qs({ texto: t })}`).catch(() => null);
        if (c) { sel.value = c.id; sel.title = 'Sugerida automáticamente'; }
      };
      form.elements.lugar.addEventListener('change', sugerir); form.elements.concepto.addEventListener('change', sugerir);
    },
    onSubmit: async (d) => {
      const archivo = d.archivo; delete d.archivo;
      const r = g ? await api('PUT', `/api/gastos/${g.id}`, d) : await api('POST', '/api/gastos', d);
      const id = g ? g.id : r.id;
      if (archivo) await api('POST', `/api/gastos/${id}/comprobante`, archivo, { 'Content-Type': archivo.type });
      toast(g ? 'Gasto actualizado' : `Gasto registrado con folio ${r.folio}`);
      after?.();
    },
  });
}

// Depósitos
async function vDepositos() {
  const f = filtrosGuardados.depositos || { desde: monthStart(), hasta: today() };
  const rows = await api('GET', `/api/depositos?${qs(f)}`);
  setHeader('Depósitos (ingresos)', '<button class="btn primary" id="nuevo">+ Registrar depósito</button>');
  $('#nuevo').onclick = () => formDeposito(null, vDepositos);
  const total = rows.reduce((s, r) => s + r.monto, 0);
  view().innerHTML = `${filtrosHTML(f, { texto: true })}
    <div class="table-wrap"><table><thead><tr><th>Fecha</th>${isAdmin() ? '<th>Residente</th>' : ''}<th>Quién lo deposita</th><th>Motivo</th><th>Categoría</th><th>Obra</th><th class="num">Cantidad</th><th></th></tr></thead>
    <tbody>${rows.map((d) => `<tr><td>${fdate(d.fecha)}</td>${isAdmin() ? `<td>${esc(d.residente)}</td>` : ''}<td>${esc(d.quien_deposita)}</td><td>${esc(d.motivo || '')}</td><td>${esc(d.categoria || '')}</td><td>${esc(d.obra || '')}</td>
      <td class="num">${money(d.monto)}</td><td style="white-space:nowrap"><button class="btn sm" data-ed="${d.id}">Editar</button> <button class="btn sm danger" data-del="${d.id}">✕</button></td></tr>`).join('')
      || '<tr><td colspan="8" class="empty">No hay depósitos con estos filtros</td></tr>'}</tbody>
    <tfoot><tr><td colspan="${isAdmin() ? 6 : 5}">${rows.length} depósitos</td><td class="num">${money(total)}</td><td></td></tr></tfoot></table></div>`;
  $('#filtros').onsubmit = (e) => { e.preventDefault(); filtrosGuardados.depositos = leerFiltros(); vDepositos(); };
  view().querySelectorAll('[data-ed]').forEach((b) => { b.onclick = () => formDeposito(rows.find((r) => r.id === +b.dataset.ed), vDepositos); });
  view().querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => {
    const d = rows.find((r) => r.id === +b.dataset.del);
    if (!(await confirmar(`¿Eliminar el depósito de ${d.quien_deposita} por ${money(d.monto)}?`))) return;
    try { await api('DELETE', `/api/depositos/${d.id}`); toast('Depósito eliminado'); vDepositos(); } catch (e) { toast(e.message, true); }
  }; });
}

function formDeposito(d, after) {
  const def = d || { fecha: today(), residente_id: S.me.id };
  openForm({
    title: d ? 'Editar depósito' : 'Registrar depósito',
    fields: [
      ...(isAdmin() ? [{ name: 'residente_id', label: 'Residente que recibe', type: 'select', options: options(residentes(), def.residente_id), required: true }] : []),
      { name: 'fecha', label: 'Fecha', type: 'date', value: def.fecha, required: true },
      { name: 'monto', label: 'Cantidad', type: 'number', value: def.monto, required: true, attrs: 'step="0.01" min="0.01" inputmode="decimal"' },
      { name: 'quien_deposita', label: 'Quién lo deposita', value: def.quien_deposita, required: true, attrs: 'placeholder="Ej. Ing Francisco"' },
      { name: 'motivo', label: 'Motivo', value: def.motivo, attrs: 'placeholder="Ej. Banco Azteca, Reposición"' },
      { name: 'categoria_id', label: 'Tipo de ingreso', type: 'select', options: options(cats('ingreso'), def.categoria_id, 'Automático') },
      { name: 'obra_id', label: 'Obra', type: 'select', options: options(obrasActivas(), def.obra_id, 'Sin obra') },
    ],
    onSubmit: async (x) => {
      if (d) await api('PUT', `/api/depositos/${d.id}`, x); else await api('POST', '/api/depositos', x);
      toast(d ? 'Depósito actualizado' : 'Depósito registrado'); after?.();
    },
  });
}

// Informe semanal (mismo formato que la plantilla de Excel)
async function vSemanal() {
  const cur = filtrosGuardados.semanal || { ...isoWeek(today()), residente_id: S.me.id };
  const rep = await api('GET', `/api/reportes/semanal?${qs(cur)}`);
  const link = `/api/reportes/semanal.xlsx?${qs(cur)}`;
  setHeader('Informe semanal', `<a class="btn primary" href="${link}">⬇ Descargar Excel</a><button class="btn" onclick="print()">🖨 Imprimir</button>`);
  view().innerHTML = `<form class="filters no-print" id="filtros">
      <button type="button" class="btn" id="prev">◀</button>
      <label>Año<input type="number" name="anio" value="${rep.anio}" min="2000" max="2100" style="width:90px"></label>
      <label>Semana<input type="number" name="semana" value="${rep.semana}" min="1" max="53" style="width:80px"></label>
      <button type="button" class="btn" id="next">▶</button>
      ${isAdmin() ? `<label>Residente<select name="residente_id">${options(S.cat.usuarios, cur.residente_id)}</select></label>` : ''}
      <button class="btn primary">Ver</button> <button type="button" class="btn" id="hoy">Semana actual</button></form>
    <div class="informe">
      <div class="enc"><b>INGENIERÍA ELECTROMECÁNICA 360</b>INFORME DE GASTOS</div>
      <div class="meta"><b>SEMANA:</b><span>${rep.semana} (${fdate(rep.desde)} al ${fdate(rep.hasta)})</span><b>MES:</b><span>${rep.mes} &nbsp; <b>AÑO:</b> ${rep.anio}</span>
        <b>RESIDENTE:</b><span>${esc(rep.residente.nombre)}</span><b>OBRA:</b><span>${esc(rep.obras.join(' / ') || '—')}</span></div>
      <div class="table-wrap"><table><thead><tr><th>No.</th><th>Lugar</th><th>Conceptos</th><th>No de factura, ticket o descrip</th><th>RFC EMISOR</th><th>Fecha</th><th class="num">Monto</th><th>Comentarios</th><th>Categoría</th></tr></thead>
      <tbody>${rep.gastos.map((g) => `<tr><td>${esc(g.folio)}</td><td>${esc(g.lugar)}</td><td>${esc(g.concepto)}</td><td>${esc(g.comprobante || '')}</td><td>${esc(g.rfc_emisor || '')}</td><td>${fdate(g.fecha)}</td><td class="num">${money(g.monto)}</td><td>${esc(g.comentarios || '')}</td><td>${catTag(g.categoria, g.color)}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">Sin gastos esta semana</td></tr>'}</tbody></table></div>
      <h3 class="mt">Depósitos</h3>
      <div class="table-wrap"><table><thead><tr><th>No</th><th>Quién lo deposita</th><th>Motivo</th><th>Fecha</th><th class="num">Cantidad</th></tr></thead>
      <tbody>${rep.depositos.map((d, i) => `<tr><td>${i + 1}</td><td>${esc(d.quien_deposita)}</td><td>${esc(d.motivo || '')}</td><td>${fdate(d.fecha)}</td><td class="num">${money(d.monto)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Sin depósitos esta semana</td></tr>'}</tbody></table></div>
      <div class="grid g2 mt"><div>${rep.porCategoria.length ? `<h3>Resumen por categoría</h3>${hbars(rep.porCategoria.map((c) => ({ name: c.categoria, value: c.monto, color: c.color })))}` : ''}</div>
      <div class="totales"><span>GASTOS</span><b class="num">${money(rep.totalGastos)}</b><span>DEPÓSITOS</span><b class="num">${money(rep.totalDepositos)}</b>
        <span>SEMANA PASADA</span><b class="num">${money(rep.saldoAnterior)}</b><span class="big">CAJA CHICA</span><span class="big num ${rep.cajaChica < 0 ? 'neg' : ''}">${money(rep.cajaChica)}</span></div></div>
    </div>`;
  const go = (o) => { filtrosGuardados.semanal = { ...cur, ...o }; vSemanal(); };
  $('#filtros').onsubmit = (e) => { e.preventDefault(); go(leerFiltros()); };
  const mover = (dias) => { const [y, m, d] = rep.desde.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + dias)); go(isoWeek(t.toISOString().slice(0, 10))); };
  $('#prev').onclick = () => mover(-7); $('#next').onclick = () => mover(7); $('#hoy').onclick = () => go(isoWeek(today()));
}

// Reportes por periodo
async function vReportes() {
  const f = filtrosGuardados.reportes || { desde: `${today().slice(0, 4)}-01-01`, hasta: today() };
  const d = await api('GET', `/api/reportes/periodo?${qs(f)}`);
  setHeader('Reportes', `<a class="btn primary" href="/api/reportes/periodo.xlsx?${qs(f)}">⬇ Excel completo</a><a class="btn" href="/api/gastos.csv?${qs(f)}">⬇ CSV</a><button class="btn" onclick="print()">🖨 Imprimir</button>`);
  const tabla = (head, rows, foot = '') => `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows || '<tr><td colspan="9" class="empty">Sin datos</td></tr>'}</tbody>${foot}</table></div>`;
  view().innerHTML = `<div class="no-print">${filtrosHTML(f, { categoria: 'gasto' })}</div>
    <div class="grid g3"><div class="card kpi"><div class="label">Ingresos</div><div class="val pos">${money(d.totalIngresos)}</div></div>
      <div class="card kpi"><div class="label">Gastos</div><div class="val neg">${money(d.totalGastos)}</div><div class="sub">${d.gastos.length} movimientos</div></div>
      <div class="card kpi"><div class="label">Balance</div><div class="val ${d.balance >= 0 ? 'pos' : 'neg'}">${money(d.balance)}</div></div></div>
    <div class="grid g2 mt">
      <div class="card"><h3>Por categoría</h3>${tabla('<th>Categoría</th><th class="num">Gastos</th><th class="num">Monto</th><th class="num">%</th><th></th>',
        d.porCategoria.map((c) => `<tr><td>${catTag(c.categoria, c.color)}</td><td class="num">${c.n}</td><td class="num">${money(c.monto)}</td><td class="num">${pct(c.monto / d.totalGastos)}</td><td style="width:25%"><div class="bar"><span style="width:${(c.monto / d.totalGastos) * 100}%;background:${esc(c.color)}"></span></div></td></tr>`).join(''),
        `<tfoot><tr><td>Total</td><td class="num">${d.gastos.length}</td><td class="num">${money(d.totalGastos)}</td><td class="num">100%</td><td></td></tr></tfoot>`)}</div>
      <div class="card"><h3>Ingresos vs gastos por mes</h3>${columnas(d.porMes)}
        ${tabla('<th>Mes</th><th class="num">Ingresos</th><th class="num">Gastos</th><th class="num">Balance</th>', d.porMes.map((m) => `<tr><td>${mesLabel(m.mes)}</td><td class="num">${money(m.ingresos)}</td><td class="num">${money(m.gastos)}</td><td class="num ${m.ingresos - m.gastos < 0 ? 'neg' : ''}">${money(m.ingresos - m.gastos)}</td></tr>`).join(''))}</div>
    </div>
    <div class="grid g2 mt">
      <div class="card"><h3>Por obra</h3>${tabla('<th>Obra</th><th class="num">Ingresos</th><th class="num">Gastos</th><th class="num">Presupuesto total</th><th class="num">% ejercido</th>',
        d.porObra.map((o) => `<tr><td>${esc(o.obra)}</td><td class="num">${money(o.ingresos)}</td><td class="num">${money(o.gastos)}</td><td class="num">${o.presupuesto_total ? money(o.presupuesto_total) : '—'}</td><td class="num">${o.presupuesto_total ? pct(o.gastos_acumulados / o.presupuesto_total) : '—'}</td></tr>`).join(''))}</div>
      <div class="card"><h3>Por proveedor (top 15)</h3>${tabla('<th>Lugar</th><th class="num">Compras</th><th class="num">Monto</th>', d.porProveedor.slice(0, 15).map((p) => `<tr><td>${esc(p.lugar)}</td><td class="num">${p.n}</td><td class="num">${money(p.monto)}</td></tr>`).join(''))}</div>
    </div>
    ${d.presupuestos.length ? `<div class="card mt"><h3>Presupuesto vs real</h3>${tablaPresupuestos(d.presupuestos, false)}</div>` : ''}`;
  $('#filtros').onsubmit = (e) => { e.preventDefault(); filtrosGuardados.reportes = leerFiltros(); vReportes(); };
}

// Presupuestos
function tablaPresupuestos(rows, acciones) {
  return `<div class="table-wrap"><table><thead><tr><th>Mes</th><th>Obra</th><th>Categoría</th><th class="num">Presupuesto</th><th class="num">Gastado</th><th class="num">Disponible</th><th style="width:18%">Avance</th><th>Estado</th>${acciones ? '<th></th>' : ''}</tr></thead>
    <tbody>${rows.map((p) => `<tr><td>${mesLabel(p.periodo)}</td><td>${esc(p.obra || 'Todas')}</td><td>${p.categoria ? catTag(p.categoria, p.color) : 'Todas'}</td>
      <td class="num">${money(p.monto)}</td><td class="num">${money(p.real)}</td><td class="num ${p.disponible < 0 ? 'neg' : ''}">${money(p.disponible)}</td>
      <td><div class="bar"><span style="width:${Math.min(100, p.porcentaje * 100)}%;background:${p.estado === 'excedido' ? '#dc2626' : p.estado === 'alerta' ? '#d97706' : '#16a34a'}"></span></div><span class="small muted">${pct(p.porcentaje)}</span></td>
      <td><span class="badge ${p.estado}">${{ ok: 'En control', alerta: 'Alerta', excedido: 'Excedido' }[p.estado]}</span></td>
      ${acciones ? `<td style="white-space:nowrap"><button class="btn sm" data-ed="${p.id}">Editar</button> <button class="btn sm danger" data-del="${p.id}">✕</button></td>` : ''}</tr>`).join('')
      || '<tr><td colspan="9" class="empty">No hay presupuestos para este mes</td></tr>'}</tbody></table></div>`;
}
async function vPresupuestos() {
  const periodo = filtrosGuardados.presupuestos || today().slice(0, 7);
  const rows = await api('GET', `/api/presupuestos?periodo=${periodo}`);
  setHeader('Presupuestos', isAdmin() ? '<button class="btn primary" id="nuevo">+ Presupuesto</button><button class="btn" id="copiar">Copiar del mes anterior</button>' : '');
  const totP = rows.filter((r) => !r.categoria_id && !r.obra_id);
  view().innerHTML = `<form class="filters" id="filtros"><label>Mes<input type="month" name="periodo" value="${periodo}"></label><button class="btn primary">Ver</button></form>
    <div class="alert info">Define cuánto se puede gastar por mes, en general, por obra o por categoría. El sistema compara contra los gastos reales y avisa al llegar al 80% y al excederse.</div>
    ${totP.length ? `<div class="grid g3 mb">${totP.map((p) => `<div class="card kpi"><div class="label">Presupuesto general del mes</div><div class="val">${money(p.monto)}</div><div class="sub">Gastado ${money(p.real)} (${pct(p.porcentaje)})</div></div>`).join('')}</div><div class="mt"></div>` : ''}
    ${tablaPresupuestos(rows, isAdmin())}`;
  $('#filtros').onsubmit = (e) => { e.preventDefault(); filtrosGuardados.presupuestos = leerFiltros().periodo; vPresupuestos(); };
  if (!isAdmin()) return;
  const form = (p) => openForm({
    title: p ? 'Editar presupuesto' : 'Nuevo presupuesto',
    fields: [
      { name: 'periodo', label: 'Mes', type: 'month', value: p?.periodo || periodo, required: true },
      { name: 'monto', label: 'Monto', type: 'number', value: p?.monto, required: true, attrs: 'step="0.01" min="0"' },
      { name: 'obra_id', label: 'Obra', type: 'select', options: options(S.cat.obras, p?.obra_id, 'Todas las obras') },
      { name: 'categoria_id', label: 'Categoría', type: 'select', options: options(cats('gasto'), p?.categoria_id, 'Todas las categorías') },
    ],
    onSubmit: async (d) => { if (p && (p.periodo !== d.periodo || String(p.obra_id ?? '') !== d.obra_id || String(p.categoria_id ?? '') !== d.categoria_id)) await api('DELETE', `/api/presupuestos/${p.id}`); await api('POST', '/api/presupuestos', d); toast('Presupuesto guardado'); vPresupuestos(); },
  });
  $('#nuevo').onclick = () => form(null);
  $('#copiar').onclick = async () => {
    const [y, m] = periodo.split('-').map(Number); const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    try { const r = await api('POST', '/api/presupuestos/copiar', { de: prev, a: periodo }); toast(`${r.copiados} presupuestos copiados de ${mesLabel(prev)}`); vPresupuestos(); } catch (e) { toast(e.message, true); }
  };
  view().querySelectorAll('[data-ed]').forEach((b) => { b.onclick = () => form(rows.find((r) => r.id === +b.dataset.ed)); });
  view().querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (await confirmar('¿Eliminar este presupuesto?')) { await api('DELETE', `/api/presupuestos/${b.dataset.del}`); toast('Presupuesto eliminado'); vPresupuestos(); } }; });
}

// Importar Excel
async function vImportar() {
  setHeader('Importar Excel');
  view().innerHTML = `<div class="card"><h2>Importar un Informe de Gastos</h2>
    <p class="muted">Sube el archivo de Excel con el formato del "Informe de Gastos" (semana, residente, obra, tabla de gastos y tabla de depósitos). Se leen todas las hojas del archivo. Primero verás una vista previa; nada se guarda hasta que confirmes. Los movimientos repetidos se omiten.</p>
    <div class="filters"><label>Archivo .xlsx<input type="file" id="xfile" accept=".xlsx"></label><button class="btn primary" id="prev">Vista previa</button></div><div id="out"></div></div>`;
  let buf;
  $('#prev').onclick = async () => {
    const file = $('#xfile').files[0]; if (!file) return toast('Elige un archivo', true);
    buf = await file.arrayBuffer();
    try {
      const r = await api('POST', '/api/importar/informe', buf, { 'Content-Type': 'application/octet-stream' });
      $('#out').innerHTML = r.informes.map((i) => `<div class="card mt"><h3>Hoja "${esc(i.hoja)}"</h3>
        <p>Semana <b>${esc(i.semana)}</b> · Residente <b>${esc(i.residente || '(tú)')}</b> · Obra <b>${esc(i.obra || '—')}</b></p>
        <p>${i.gastos.length} gastos por <b>${money(i.totalGastos)}</b> · ${i.depositos.length} depósitos por <b>${money(i.totalDepositos)}</b> · Semana pasada ${money(i.semanaPasada)} · Caja chica <b>${money(i.cajaChica)}</b></p>
        ${i.advertencias.map((a) => `<div class="alert alerta">${esc(a)}</div>`).join('')}
        <details><summary>Ver gastos</summary><div class="table-wrap"><table><thead><tr><th>No.</th><th>Fecha</th><th>Lugar</th><th>Concepto</th><th class="num">Monto</th></tr></thead><tbody>
        ${i.gastos.map((g) => `<tr><td>${esc(g.folio)}</td><td>${fdate(g.fecha)}</td><td>${esc(g.lugar)}</td><td>${esc(g.concepto)}</td><td class="num">${money(g.monto)}</td></tr>`).join('')}</tbody></table></div></details></div>`).join('')
        + '<div class="mt"><button class="btn primary" id="conf">Confirmar importación</button></div>';
      $('#conf').onclick = async () => {
        try {
          const res = await api('POST', '/api/importar/informe?confirmar=1', buf, { 'Content-Type': 'application/octet-stream' });
          await loadCatalogos();
          $('#out').innerHTML = res.resultado.map((x) => `<div class="alert info"><b>${esc(x.hoja)}</b>: ${x.gastosImportados} gastos y ${x.depositosImportados} depósitos importados${x.gastosDuplicados + x.depositosDuplicados ? `, ${x.gastosDuplicados + x.depositosDuplicados} repetidos omitidos` : ''}.
            ${x.residenteNuevo ? `<br>Se creó el usuario del residente <b>${esc(x.residente)}</b>: ${esc(x.residenteNuevo.email)} / contraseña temporal <code>${esc(x.residenteNuevo.password)}</code>` : ''}
            ${x.notas.map((n) => `<br>${esc(n)}`).join('')}</div>`).join('') + '<a class="btn primary" href="#/semanal">Ver informe semanal</a>';
          toast('Importación completada');
        } catch (e) { toast(e.message, true); }
      };
    } catch (e) { $('#out').innerHTML = `<div class="alert excedido">${esc(e.message)}</div>`; }
  };
}

// Obras
async function vObras() {
  await loadCatalogos();
  setHeader('Obras', '<button class="btn primary" id="nuevo">+ Obra</button>');
  const form = (o) => openForm({
    title: o ? 'Editar obra' : 'Nueva obra',
    fields: [
      { name: 'nombre', label: 'Nombre', value: o?.nombre, required: true, full: true },
      { name: 'cliente', label: 'Cliente', value: o?.cliente }, { name: 'ubicacion', label: 'Ubicación', value: o?.ubicacion },
      { name: 'residente_id', label: 'Residente a cargo', type: 'select', options: options(residentes(), o?.residente_id, 'Sin asignar') },
      { name: 'presupuesto_total', label: 'Presupuesto total de la obra', type: 'number', value: o?.presupuesto_total || '', attrs: 'step="0.01" min="0"' },
      { name: 'fecha_inicio', label: 'Fecha de inicio', type: 'date', value: o?.fecha_inicio },
      ...(o ? [{ name: 'activa', label: 'Obra activa', type: 'checkbox', value: o.activa }] : []),
    ],
    onSubmit: async (d) => { if (o) await api('PUT', `/api/obras/${o.id}`, d); else await api('POST', '/api/obras', d); toast('Obra guardada'); vObras(); },
  });
  $('#nuevo').onclick = () => form(null);
  view().innerHTML = `<div class="table-wrap"><table><thead><tr><th>Obra</th><th>Cliente</th><th>Ubicación</th><th>Residente</th><th class="num">Presupuesto total</th><th>Estado</th><th></th></tr></thead>
    <tbody>${S.cat.obras.map((o) => `<tr><td><b>${esc(o.nombre)}</b></td><td>${esc(o.cliente || '')}</td><td>${esc(o.ubicacion || '')}</td><td>${esc(o.residente || '')}</td><td class="num">${o.presupuesto_total ? money(o.presupuesto_total) : '—'}</td>
      <td><span class="badge ${o.activa ? 'ok' : 'off'}">${o.activa ? 'Activa' : 'Cerrada'}</span></td><td><button class="btn sm" data-ed="${o.id}">Editar</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Aún no hay obras</td></tr>'}</tbody></table></div>`;
  view().querySelectorAll('[data-ed]').forEach((b) => { b.onclick = () => form(S.cat.obras.find((o) => o.id === +b.dataset.ed)); });
}

// Categorías
async function vCategorias() {
  await loadCatalogos();
  setHeader('Categorías', '<button class="btn primary" id="nuevo">+ Categoría</button>');
  const form = (c) => openForm({
    title: c ? 'Editar categoría' : 'Nueva categoría',
    fields: [
      { name: 'nombre', label: 'Nombre', value: c?.nombre, required: true },
      ...(c ? [] : [{ name: 'tipo', label: 'Tipo', type: 'select', options: '<option value="gasto">Gasto</option><option value="ingreso">Ingreso</option>' }]),
      { name: 'color', label: 'Color', type: 'color', value: c?.color || '#2563eb' },
      { name: 'palabras_clave', label: 'Palabras clave para clasificar automáticamente', value: c?.palabras_clave, full: true, hint: 'Separadas por coma. Ej.: gasolina, diesel, caseta' },
      ...(c ? [{ name: 'activa', label: 'Activa', type: 'checkbox', value: c.activa }] : []),
    ],
    onSubmit: async (d) => { if (c) await api('PUT', `/api/categorias/${c.id}`, d); else await api('POST', '/api/categorias', d); toast('Categoría guardada'); vCategorias(); },
  });
  $('#nuevo').onclick = () => form(null);
  const tabla = (tipo) => `<div class="table-wrap"><table><thead><tr><th>Categoría</th><th>Palabras clave</th><th>Estado</th><th></th></tr></thead><tbody>
    ${S.cat.categorias.filter((c) => c.tipo === tipo).map((c) => `<tr><td>${catTag(c.nombre, c.color)}</td><td class="small muted">${esc(c.palabras_clave)}</td><td><span class="badge ${c.activa ? 'ok' : 'off'}">${c.activa ? 'Activa' : 'Inactiva'}</span></td><td><button class="btn sm" data-ed="${c.id}">Editar</button></td></tr>`).join('')}</tbody></table></div>`;
  view().innerHTML = `<h3>Categorías de gasto</h3>${tabla('gasto')}<h3 class="mt">Categorías de ingreso</h3>${tabla('ingreso')}`;
  view().querySelectorAll('[data-ed]').forEach((b) => { b.onclick = () => form(S.cat.categorias.find((c) => c.id === +b.dataset.ed)); });
}

// Usuarios
async function vUsuarios() {
  const rows = await api('GET', '/api/usuarios');
  setHeader('Usuarios', '<button class="btn primary" id="nuevo">+ Usuario</button>');
  const avisoPass = (nombre, pass) => { if (pass) openForm({ title: 'Contraseña temporal', fields: [], submit: 'Entendido', onSubmit: async () => {} }); if (pass) $('#modalForm .form-grid').innerHTML = `<p class="full">Comparte esta contraseña con <b>${esc(nombre)}</b>. Podrá cambiarla en "Mi cuenta":</p><p class="full" style="font-size:22px;font-family:monospace">${esc(pass)}</p>`; };
  const form = (u) => openForm({
    title: u ? 'Editar usuario' : 'Nuevo usuario',
    fields: [
      { name: 'nombre', label: 'Nombre completo', value: u?.nombre, required: true }, { name: 'email', label: 'Correo (usuario)', type: 'email', value: u?.email, required: true },
      { name: 'rol', label: 'Rol', type: 'select', options: ['residente', 'admin'].map((r) => `<option value="${r}" ${u?.rol === r ? 'selected' : ''}>${r === 'admin' ? 'Administrador' : 'Residente'}</option>`).join('') },
      ...(u ? [{ name: 'activo', label: 'Activo', type: 'checkbox', value: u.activo }, { name: 'resetPassword', label: 'Generar nueva contraseña temporal', type: 'checkbox' }]
        : [{ name: 'password', label: 'Contraseña', type: 'password', hint: 'Déjala vacía para generar una temporal (mín. 8 caracteres)' }]),
    ],
    onSubmit: async (d) => { const r = u ? await api('PUT', `/api/usuarios/${u.id}`, d) : await api('POST', '/api/usuarios', d); toast('Usuario guardado'); await loadCatalogos(); await vUsuarios(); setTimeout(() => avisoPass(d.nombre, r.password), 50); },
  });
  $('#nuevo').onclick = () => form(null);
  view().innerHTML = `<div class="table-wrap"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Estado</th><th></th></tr></thead>
    <tbody>${rows.map((u) => `<tr><td>${esc(u.nombre)}</td><td>${esc(u.email)}</td><td>${u.rol === 'admin' ? 'Administrador' : 'Residente'}</td><td><span class="badge ${u.activo ? 'ok' : 'off'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td><td><button class="btn sm" data-ed="${u.id}">Editar</button></td></tr>`).join('')}</tbody></table></div>
    <p class="muted small mt">Los residentes solo ven y registran sus propios gastos y depósitos. Los administradores ven todo y administran obras, categorías, presupuestos y usuarios.</p>`;
  view().querySelectorAll('[data-ed]').forEach((b) => { b.onclick = () => form(rows.find((u) => u.id === +b.dataset.ed)); });
}

// Bitácora
async function vBitacora() {
  const rows = await api('GET', '/api/bitacora');
  view().innerHTML = `<p class="muted">Últimas 300 acciones registradas en el sistema.</p><div class="table-wrap"><table><thead><tr><th>Fecha (UTC)</th><th>Usuario</th><th>Acción</th><th>Registro</th><th>Detalle</th></tr></thead>
    <tbody>${rows.map((b) => `<tr><td style="white-space:nowrap">${esc(b.fecha)}</td><td>${esc(b.usuario || '')}</td><td>${esc(b.accion)}</td><td>${esc(b.entidad)}${b.entidad_id ? ` #${b.entidad_id}` : ''}</td><td class="small muted" style="max-width:420px;word-break:break-word">${esc(b.detalle || '')}</td></tr>`).join('')}</tbody></table></div>`;
}

// Mi cuenta
async function vCuenta() {
  view().innerHTML = `<div class="card" style="max-width:480px"><h2>${esc(S.me.nombre)}</h2><p class="muted">${esc(S.me.email)} · ${S.me.rol === 'admin' ? 'Administrador' : 'Residente'}</p>
    <form id="pf" class="grid"><label>Contraseña actual<input type="password" name="actual" required autocomplete="current-password"></label>
    <label>Nueva contraseña<input type="password" name="nueva" required minlength="8" autocomplete="new-password"></label>
    <label>Repite la nueva contraseña<input type="password" name="nueva2" required minlength="8" autocomplete="new-password"></label>
    <button class="btn primary">Cambiar contraseña</button></form></div>`;
  $('#pf').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    if (d.nueva !== d.nueva2) return toast('Las contraseñas no coinciden', true);
    try { await api('POST', '/api/me/password', d); toast('Contraseña actualizada'); e.target.reset(); } catch (err) { toast(err.message, true); }
  };
}

// ---------- arranque ----------
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
async function start() {
  try { S.me = await api('GET', '/api/me'); } catch { return showLogin(); }
  await loadCatalogos();
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#meName').textContent = S.me.nombre; $('#meRol').textContent = S.me.rol === 'admin' ? 'Administrador' : 'Residente';
  router();
}
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault(); $('#loginError').textContent = '';
  try { await api('POST', '/api/login', Object.fromEntries(new FormData(e.target))); e.target.reset(); start(); } catch (err) { $('#loginError').textContent = err.message; }
};
$('#logout').onclick = async (e) => { e.preventDefault(); await api('POST', '/api/logout'); S.me = null; showLogin(); };
$('#menuBtn').onclick = () => $('.sidebar').classList.toggle('open');
window.addEventListener('hashchange', () => S.me && router());
start();
