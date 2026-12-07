// Ing 360 — servidor web y API REST
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const { db, tx, log, DATA_DIR } = require('./db');
const auth = require('./auth');
const U = require('./util');
const R = require('./reportes');
const X = require('./excel');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.static(path.join(__dirname, '..', 'public')));

// ---------- helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const h = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };

function requireAuth(req, res, next) {
  const uid = auth.sessionUserId(req);
  const u = uid && db.prepare('SELECT id, nombre, email, rol, activo FROM usuarios WHERE id = ?').get(uid);
  if (!u || !u.activo) return res.status(401).json({ error: 'Sesión no válida. Inicia sesión.' });
  req.user = u; next();
}
const requireAdmin = (req, res, next) => (req.user.rol === 'admin' ? next() : res.status(403).json({ error: 'Solo el administrador puede hacer esto.' }));
const isAdmin = (req) => req.user.rol === 'admin';

function texto(v, campo, { req = false, max = 200 } = {}) {
  const s = v === undefined || v === null ? '' : String(v).trim();
  if (req && !s) throw bad(`El campo "${campo}" es obligatorio.`);
  if (s.length > max) throw bad(`El campo "${campo}" es demasiado largo (máx. ${max}).`);
  return s || null;
}
function monto(v, campo = 'monto', { min0 = false } = {}) {
  const n = Number(v);
  if (!Number.isFinite(n) || (min0 ? n < 0 : n <= 0)) throw bad(`El ${campo} debe ser un número ${min0 ? 'mayor o igual a 0' : 'mayor a 0'}.`);
  if (n > 1e10) throw bad(`El ${campo} es demasiado grande.`);
  return U.round2(n);
}
function fechaReq(v) {
  const d = U.parseDate(v);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(String(v))) throw bad('La fecha no es válida (AAAA-MM-DD).');
  return U.toISODate(d);
}
function idOpt(v, tabla, nombre) {
  if (v === undefined || v === null || v === '') return null;
  const id = Number(v);
  if (!Number.isInteger(id) || !db.prepare(`SELECT 1 FROM ${tabla} WHERE id = ?`).get(id)) throw bad(`${nombre} no existe.`);
  return id;
}
// Un residente solo opera sobre sus propios registros; el admin puede elegir residente
function residenteDe(req, v) {
  if (!isAdmin(req)) return req.user.id;
  const id = v ? Number(v) : req.user.id;
  if (!db.prepare('SELECT 1 FROM usuarios WHERE id = ?').get(id)) throw bad('El residente no existe.');
  return id;
}
function filtrosDe(req) {
  const q = req.query; const f = {};
  for (const k of ['desde', 'hasta']) if (q[k]) f[k] = fechaReq(q[k]);
  for (const k of ['obra_id', 'categoria_id', 'residente_id']) if (q[k]) f[k] = Number(q[k]);
  if (q.q) f.q = String(q.q).slice(0, 100);
  if (!isAdmin(req)) f.residente_id = req.user.id;
  return f;
}
function propio(req, row) {
  if (!row) throw new HttpError(404, 'Registro no encontrado.');
  if (!isAdmin(req) && row.residente_id !== req.user.id) throw new HttpError(403, 'No puedes modificar registros de otro residente.');
  return row;
}

// ---------- sesión ----------
const intentos = new Map(); // limitador simple de intentos de inicio de sesión
app.post('/api/login', h((req, res) => {
  const ip = req.ip; const now = Date.now();
  const k = intentos.get(ip) || { n: 0, t: now };
  if (now - k.t > 15 * 60 * 1000) { k.n = 0; k.t = now; }
  if (k.n >= 10) throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos.');
  const { email, password } = req.body || {};
  const u = db.prepare('SELECT * FROM usuarios WHERE email = ?').get(String(email || '').trim());
  if (!u || !u.activo || !auth.verifyPassword(password || '', u.password_hash)) {
    k.n++; intentos.set(ip, k); throw new HttpError(401, 'Correo o contraseña incorrectos.');
  }
  intentos.delete(ip);
  auth.setSession(res, u); log(u.id, 'login', 'usuario', u.id);
  res.json({ id: u.id, nombre: u.nombre, email: u.email, rol: u.rol });
}));
app.post('/api/logout', (req, res) => { auth.clearSession(res); res.json({ ok: true }); });

app.use('/api', requireAuth);
app.get('/api/me', (req, res) => res.json(req.user));
app.post('/api/me/password', h((req, res) => {
  const { actual, nueva } = req.body || {};
  const u = db.prepare('SELECT password_hash FROM usuarios WHERE id = ?').get(req.user.id);
  if (!auth.verifyPassword(actual || '', u.password_hash)) throw bad('La contraseña actual no es correcta.');
  if (!nueva || String(nueva).length < 8) throw bad('La nueva contraseña debe tener al menos 8 caracteres.');
  db.prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?').run(auth.hashPassword(nueva), req.user.id);
  log(req.user.id, 'cambiar_password', 'usuario', req.user.id);
  res.json({ ok: true });
}));

// ---------- catálogos ----------
app.get('/api/catalogos', h((req, res) => {
  res.json({
    usuarios: db.prepare('SELECT id, nombre, rol, activo FROM usuarios ORDER BY nombre').all(),
    obras: db.prepare('SELECT o.*, u.nombre AS residente FROM obras o LEFT JOIN usuarios u ON u.id = o.residente_id ORDER BY o.activa DESC, o.nombre').all(),
    categorias: db.prepare('SELECT * FROM categorias ORDER BY tipo, nombre').all(),
    metodos: ['Efectivo', 'Tarjeta de débito', 'Tarjeta de crédito', 'Transferencia', 'Retiro de efectivo', 'Otro'],
  });
}));

// Usuarios (admin)
app.get('/api/usuarios', requireAdmin, (req, res) => res.json(db.prepare('SELECT id, nombre, email, rol, activo, creado_en FROM usuarios ORDER BY nombre').all()));
app.post('/api/usuarios', requireAdmin, h((req, res) => {
  const b = req.body || {};
  const nombre = texto(b.nombre, 'nombre', { req: true }); const email = texto(b.email, 'correo', { req: true });
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw bad('El correo no es válido.');
  const rol = b.rol === 'admin' ? 'admin' : 'residente';
  const password = b.password ? String(b.password) : crypto.randomBytes(6).toString('base64url');
  if (password.length < 8 && b.password) throw bad('La contraseña debe tener al menos 8 caracteres.');
  if (db.prepare('SELECT 1 FROM usuarios WHERE email = ?').get(email)) throw bad('Ya existe un usuario con ese correo.');
  const r = db.prepare('INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?,?,?,?)').run(nombre, email, auth.hashPassword(password), rol);
  log(req.user.id, 'crear', 'usuario', Number(r.lastInsertRowid), { nombre, email, rol });
  res.status(201).json({ id: Number(r.lastInsertRowid), password: b.password ? undefined : password });
}));
app.put('/api/usuarios/:id', requireAdmin, h((req, res) => {
  const id = Number(req.params.id); const b = req.body || {};
  const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id); if (!u) throw new HttpError(404, 'Usuario no encontrado.');
  const nombre = texto(b.nombre ?? u.nombre, 'nombre', { req: true }); const email = texto(b.email ?? u.email, 'correo', { req: true });
  const rol = (b.rol ?? u.rol) === 'admin' ? 'admin' : 'residente';
  const activo = b.activo === undefined ? u.activo : (b.activo ? 1 : 0);
  if (id === req.user.id && (rol !== 'admin' || !activo)) throw bad('No puedes quitarte el rol de administrador ni desactivarte.');
  if (db.prepare('SELECT 1 FROM usuarios WHERE email = ? AND id <> ?').get(email, id)) throw bad('Ya existe un usuario con ese correo.');
  db.prepare('UPDATE usuarios SET nombre=?, email=?, rol=?, activo=? WHERE id=?').run(nombre, email, rol, activo, id);
  let password;
  if (b.resetPassword) { password = crypto.randomBytes(6).toString('base64url'); db.prepare('UPDATE usuarios SET password_hash=? WHERE id=?').run(auth.hashPassword(password), id); }
  log(req.user.id, 'editar', 'usuario', id, { nombre, email, rol, activo, resetPassword: !!b.resetPassword });
  res.json({ ok: true, password });
}));

// Obras
app.post('/api/obras', requireAdmin, h((req, res) => {
  const b = req.body || {};
  const nombre = texto(b.nombre, 'nombre', { req: true });
  if (db.prepare('SELECT 1 FROM obras WHERE nombre = ?').get(nombre)) throw bad('Ya existe una obra con ese nombre.');
  const r = db.prepare('INSERT INTO obras (nombre, cliente, ubicacion, residente_id, presupuesto_total, fecha_inicio, activa) VALUES (?,?,?,?,?,?,1)')
    .run(nombre, texto(b.cliente, 'cliente'), texto(b.ubicacion, 'ubicación'), idOpt(b.residente_id, 'usuarios', 'El residente'),
      b.presupuesto_total ? monto(b.presupuesto_total, 'presupuesto', { min0: true }) : 0, b.fecha_inicio ? fechaReq(b.fecha_inicio) : null);
  log(req.user.id, 'crear', 'obra', Number(r.lastInsertRowid), { nombre });
  res.status(201).json({ id: Number(r.lastInsertRowid) });
}));
app.put('/api/obras/:id', requireAdmin, h((req, res) => {
  const id = Number(req.params.id); const b = req.body || {};
  if (!db.prepare('SELECT 1 FROM obras WHERE id = ?').get(id)) throw new HttpError(404, 'Obra no encontrada.');
  const nombre = texto(b.nombre, 'nombre', { req: true });
  if (db.prepare('SELECT 1 FROM obras WHERE nombre = ? AND id <> ?').get(nombre, id)) throw bad('Ya existe una obra con ese nombre.');
  db.prepare('UPDATE obras SET nombre=?, cliente=?, ubicacion=?, residente_id=?, presupuesto_total=?, fecha_inicio=?, activa=? WHERE id=?')
    .run(nombre, texto(b.cliente, 'cliente'), texto(b.ubicacion, 'ubicación'), idOpt(b.residente_id, 'usuarios', 'El residente'),
      b.presupuesto_total ? monto(b.presupuesto_total, 'presupuesto', { min0: true }) : 0, b.fecha_inicio ? fechaReq(b.fecha_inicio) : null, b.activa === false || b.activa === 0 ? 0 : 1, id);
  log(req.user.id, 'editar', 'obra', id, { nombre });
  res.json({ ok: true });
}));

// Categorías
app.post('/api/categorias', requireAdmin, h((req, res) => {
  const b = req.body || {};
  const nombre = texto(b.nombre, 'nombre', { req: true }); const tipo = b.tipo === 'ingreso' ? 'ingreso' : 'gasto';
  if (db.prepare('SELECT 1 FROM categorias WHERE nombre = ? AND tipo = ?').get(nombre, tipo)) throw bad('Ya existe esa categoría.');
  const color = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#64748b';
  const r = db.prepare('INSERT INTO categorias (nombre, tipo, color, palabras_clave) VALUES (?,?,?,?)').run(nombre, tipo, color, texto(b.palabras_clave, 'palabras clave', { max: 1000 }) || '');
  log(req.user.id, 'crear', 'categoria', Number(r.lastInsertRowid), { nombre, tipo });
  res.status(201).json({ id: Number(r.lastInsertRowid) });
}));
app.put('/api/categorias/:id', requireAdmin, h((req, res) => {
  const id = Number(req.params.id); const b = req.body || {};
  const c = db.prepare('SELECT * FROM categorias WHERE id = ?').get(id); if (!c) throw new HttpError(404, 'Categoría no encontrada.');
  const nombre = texto(b.nombre, 'nombre', { req: true });
  if (db.prepare('SELECT 1 FROM categorias WHERE nombre = ? AND tipo = ? AND id <> ?').get(nombre, c.tipo, id)) throw bad('Ya existe esa categoría.');
  const color = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : c.color;
  db.prepare('UPDATE categorias SET nombre=?, color=?, palabras_clave=?, activa=? WHERE id=?')
    .run(nombre, color, texto(b.palabras_clave, 'palabras clave', { max: 1000 }) || '', b.activa === false || b.activa === 0 ? 0 : 1, id);
  log(req.user.id, 'editar', 'categoria', id, { nombre });
  res.json({ ok: true });
}));
app.get('/api/categorias/sugerir', (req, res) => res.json(U.sugerirCategoria(String(req.query.texto || ''), req.query.tipo === 'ingreso' ? 'ingreso' : 'gasto')));

// ---------- gastos ----------
function datosGasto(req, b, previo) {
  const residente_id = residenteDe(req, b.residente_id ?? previo?.residente_id);
  const fecha = fechaReq(b.fecha);
  const lugar = texto(b.lugar, 'lugar', { req: true }); const concepto = texto(b.concepto, 'concepto', { req: true, max: 500 });
  let categoria_id = idOpt(b.categoria_id, 'categorias', 'La categoría');
  if (!categoria_id) categoria_id = U.sugerirCategoria(`${lugar} ${concepto}`)?.id ?? null;
  const rfc = texto(b.rfc_emisor, 'RFC', { max: 13 });
  if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/i.test(rfc)) throw bad('El RFC del emisor no tiene un formato válido (12 o 13 caracteres).');
  return { residente_id, fecha, lugar, concepto, categoria_id, rfc_emisor: rfc ? rfc.toUpperCase() : null,
    obra_id: idOpt(b.obra_id, 'obras', 'La obra'), comprobante: texto(b.comprobante, 'comprobante'), monto: monto(b.monto),
    metodo_pago: texto(b.metodo_pago, 'método de pago', { max: 40 }) || 'Efectivo', comentarios: texto(b.comentarios, 'comentarios', { max: 1000 }) };
}
app.get('/api/gastos', h((req, res) => res.json(R.listarGastos(filtrosDe(req)))));
app.post('/api/gastos', h((req, res) => {
  const d = datosGasto(req, req.body || {});
  const folio = U.siguienteFolio(d.residente_id, d.fecha);
  const r = db.prepare(`INSERT INTO gastos (folio, fecha, residente_id, obra_id, categoria_id, lugar, concepto, comprobante, rfc_emisor, monto, metodo_pago, comentarios, creado_por)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(folio, d.fecha, d.residente_id, d.obra_id, d.categoria_id, d.lugar, d.concepto, d.comprobante, d.rfc_emisor, d.monto, d.metodo_pago, d.comentarios, req.user.id);
  const id = Number(r.lastInsertRowid); log(req.user.id, 'crear', 'gasto', id, { folio, monto: d.monto });
  res.status(201).json({ id, folio });
}));
app.put('/api/gastos/:id', h((req, res) => {
  const prev = propio(req, db.prepare('SELECT * FROM gastos WHERE id = ?').get(Number(req.params.id)));
  const d = datosGasto(req, req.body || {}, prev);
  const cambiaSemana = U.isoWeek(prev.fecha).semana !== U.isoWeek(d.fecha).semana || prev.residente_id !== d.residente_id;
  const folio = cambiaSemana ? U.siguienteFolio(d.residente_id, d.fecha) : prev.folio;
  db.prepare(`UPDATE gastos SET folio=?, fecha=?, residente_id=?, obra_id=?, categoria_id=?, lugar=?, concepto=?, comprobante=?, rfc_emisor=?, monto=?, metodo_pago=?, comentarios=? WHERE id=?`)
    .run(folio, d.fecha, d.residente_id, d.obra_id, d.categoria_id, d.lugar, d.concepto, d.comprobante, d.rfc_emisor, d.monto, d.metodo_pago, d.comentarios, prev.id);
  log(req.user.id, 'editar', 'gasto', prev.id, { antes: { monto: prev.monto, fecha: prev.fecha }, despues: { monto: d.monto, fecha: d.fecha } });
  res.json({ ok: true, folio });
}));
app.delete('/api/gastos/:id', h((req, res) => {
  const prev = propio(req, db.prepare('SELECT * FROM gastos WHERE id = ?').get(Number(req.params.id)));
  db.prepare('DELETE FROM gastos WHERE id = ?').run(prev.id);
  if (prev.archivo) fs.rmSync(path.join(DATA_DIR, 'comprobantes', prev.archivo), { force: true });
  log(req.user.id, 'eliminar', 'gasto', prev.id, prev);
  res.json({ ok: true });
}));
// Comprobante (foto o PDF del ticket/factura)
const TIPOS = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
app.post('/api/gastos/:id/comprobante', express.raw({ type: Object.keys(TIPOS), limit: '8mb' }), h((req, res) => {
  const prev = propio(req, db.prepare('SELECT * FROM gastos WHERE id = ?').get(Number(req.params.id)));
  const ext = TIPOS[req.headers['content-type']];
  if (!ext || !Buffer.isBuffer(req.body) || !req.body.length) throw bad('Sube una imagen (JPG, PNG, WEBP) o un PDF de hasta 8 MB.');
  const nombre = `gasto-${prev.id}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(DATA_DIR, 'comprobantes', nombre), req.body);
  if (prev.archivo) fs.rmSync(path.join(DATA_DIR, 'comprobantes', prev.archivo), { force: true });
  db.prepare('UPDATE gastos SET archivo = ? WHERE id = ?').run(nombre, prev.id);
  log(req.user.id, 'adjuntar', 'gasto', prev.id, { archivo: nombre });
  res.json({ ok: true, archivo: nombre });
}));
app.get('/api/gastos/:id/comprobante', h((req, res) => {
  const g = db.prepare('SELECT * FROM gastos WHERE id = ?').get(Number(req.params.id));
  if (!g || (!isAdmin(req) && g.residente_id !== req.user.id) || !g.archivo) throw new HttpError(404, 'Comprobante no encontrado.');
  res.sendFile(path.join(DATA_DIR, 'comprobantes', path.basename(g.archivo)));
}));

// ---------- depósitos (ingresos) ----------
function datosDeposito(req, b, previo) {
  return { residente_id: residenteDe(req, b.residente_id ?? previo?.residente_id), fecha: fechaReq(b.fecha),
    quien_deposita: texto(b.quien_deposita, 'quién deposita', { req: true }), motivo: texto(b.motivo, 'motivo', { max: 500 }), monto: monto(b.monto),
    obra_id: idOpt(b.obra_id, 'obras', 'La obra'),
    categoria_id: idOpt(b.categoria_id, 'categorias', 'La categoría') ?? U.sugerirCategoria(`${b.quien_deposita} ${b.motivo || ''}`, 'ingreso')?.id ?? null };
}
app.get('/api/depositos', h((req, res) => res.json(R.listarDepositos(filtrosDe(req)))));
app.post('/api/depositos', h((req, res) => {
  const d = datosDeposito(req, req.body || {});
  const r = db.prepare('INSERT INTO depositos (fecha, residente_id, obra_id, categoria_id, quien_deposita, motivo, monto, creado_por) VALUES (?,?,?,?,?,?,?,?)')
    .run(d.fecha, d.residente_id, d.obra_id, d.categoria_id, d.quien_deposita, d.motivo, d.monto, req.user.id);
  const id = Number(r.lastInsertRowid); log(req.user.id, 'crear', 'deposito', id, { monto: d.monto });
  res.status(201).json({ id });
}));
app.put('/api/depositos/:id', h((req, res) => {
  const prev = propio(req, db.prepare('SELECT * FROM depositos WHERE id = ?').get(Number(req.params.id)));
  const d = datosDeposito(req, req.body || {}, prev);
  db.prepare('UPDATE depositos SET fecha=?, residente_id=?, obra_id=?, categoria_id=?, quien_deposita=?, motivo=?, monto=? WHERE id=?')
    .run(d.fecha, d.residente_id, d.obra_id, d.categoria_id, d.quien_deposita, d.motivo, d.monto, prev.id);
  log(req.user.id, 'editar', 'deposito', prev.id, { antes: prev.monto, despues: d.monto });
  res.json({ ok: true });
}));
app.delete('/api/depositos/:id', h((req, res) => {
  const prev = propio(req, db.prepare('SELECT * FROM depositos WHERE id = ?').get(Number(req.params.id)));
  db.prepare('DELETE FROM depositos WHERE id = ?').run(prev.id);
  log(req.user.id, 'eliminar', 'deposito', prev.id, prev);
  res.json({ ok: true });
}));

// ---------- presupuestos ----------
app.get('/api/presupuestos', h((req, res) => {
  const f = {}; if (req.query.periodo) f.periodo = String(req.query.periodo); if (req.query.obra_id) f.obra_id = Number(req.query.obra_id);
  res.json(R.presupuestosConReal(f));
}));
app.post('/api/presupuestos', requireAdmin, h((req, res) => {
  const b = req.body || {};
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b.periodo || '')) throw bad('El periodo debe ser un mes (AAAA-MM).');
  const obra = idOpt(b.obra_id, 'obras', 'La obra'); const cat = idOpt(b.categoria_id, 'categorias', 'La categoría');
  const m = monto(b.monto, 'monto', { min0: true });
  const ex = db.prepare('SELECT id FROM presupuestos WHERE periodo = ? AND obra_id IS ? AND categoria_id IS ?').get(b.periodo, obra, cat);
  if (ex) db.prepare('UPDATE presupuestos SET monto = ? WHERE id = ?').run(m, ex.id);
  else db.prepare('INSERT INTO presupuestos (periodo, obra_id, categoria_id, monto) VALUES (?,?,?,?)').run(b.periodo, obra, cat, m);
  log(req.user.id, ex ? 'editar' : 'crear', 'presupuesto', ex?.id, { periodo: b.periodo, obra, cat, monto: m });
  res.status(ex ? 200 : 201).json({ ok: true });
}));
app.post('/api/presupuestos/copiar', requireAdmin, h((req, res) => {
  const { de, a } = req.body || {};
  if (!/^\d{4}-\d{2}$/.test(de || '') || !/^\d{4}-\d{2}$/.test(a || '')) throw bad('Indica el mes de origen y destino (AAAA-MM).');
  const n = tx(() => {
    let k = 0;
    for (const p of db.prepare('SELECT * FROM presupuestos WHERE periodo = ?').all(de)) {
      if (db.prepare('SELECT 1 FROM presupuestos WHERE periodo = ? AND obra_id IS ? AND categoria_id IS ?').get(a, p.obra_id, p.categoria_id)) continue;
      db.prepare('INSERT INTO presupuestos (periodo, obra_id, categoria_id, monto) VALUES (?,?,?,?)').run(a, p.obra_id, p.categoria_id, p.monto); k++;
    }
    return k;
  });
  log(req.user.id, 'copiar', 'presupuesto', null, { de, a, n });
  res.json({ copiados: n });
}));
app.delete('/api/presupuestos/:id', requireAdmin, h((req, res) => {
  db.prepare('DELETE FROM presupuestos WHERE id = ?').run(Number(req.params.id));
  log(req.user.id, 'eliminar', 'presupuesto', Number(req.params.id));
  res.json({ ok: true });
}));

// ---------- reportes ----------
app.get('/api/tablero', h((req, res) => {
  const f = filtrosDe(req);
  if (!f.desde) { const hoy = new Date(); f.desde = U.toISODate(new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), 1))); }
  if (!f.hasta) f.hasta = U.toISODate(new Date());
  res.json(R.tablero(f));
}));
function semanalReq(req) {
  const anio = Number(req.query.anio); const semana = Number(req.query.semana);
  if (!Number.isInteger(anio) || !Number.isInteger(semana) || semana < 1 || semana > 53) throw bad('Indica año y semana válidos.');
  return R.reporteSemanal(anio, semana, residenteDe(req, req.query.residente_id));
}
app.get('/api/reportes/semanal', h((req, res) => res.json(semanalReq(req))));
app.get('/api/reportes/semanal.xlsx', h(async (req, res) => {
  const rep = semanalReq(req);
  const buf = await X.exportarSemanal(rep);
  const nombre = `Informe de Gastos S${rep.semana}-${rep.anio} ${rep.residente.nombre}.xlsx`.replace(/[^\w .\-áéíóúñÁÉÍÓÚÑ]/g, '');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="informe.xlsx"; filename*=UTF-8''${encodeURIComponent(nombre)}`);
  res.send(Buffer.from(buf));
}));
function periodoReq(req) {
  const f = filtrosDe(req);
  if (!f.desde || !f.hasta) throw bad('Indica la fecha inicial y final.');
  if (f.desde > f.hasta) throw bad('La fecha inicial debe ser anterior a la final.');
  return f;
}
app.get('/api/reportes/periodo', h((req, res) => res.json(R.reportePeriodo(periodoReq(req)))));
app.get('/api/reportes/periodo.xlsx', h(async (req, res) => {
  const f = periodoReq(req); const rep = R.reportePeriodo(f);
  const partes = [];
  if (f.residente_id) partes.push(`Residente: ${db.prepare('SELECT nombre FROM usuarios WHERE id=?').get(f.residente_id)?.nombre}`);
  if (f.obra_id) partes.push(`Obra: ${db.prepare('SELECT nombre FROM obras WHERE id=?').get(f.obra_id)?.nombre}`);
  if (f.categoria_id) partes.push(`Categoría: ${db.prepare('SELECT nombre FROM categorias WHERE id=?').get(f.categoria_id)?.nombre}`);
  rep.filtros = partes.join(' · ');
  const buf = await X.exportarPeriodo(rep);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Reporte Ing360 ${f.desde} a ${f.hasta}.xlsx"`);
  res.send(Buffer.from(buf));
}));
app.get('/api/gastos.csv', h((req, res) => {
  const rows = R.listarGastos(filtrosDe(req));
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const cols = ['folio', 'fecha', 'residente', 'obra', 'categoria', 'lugar', 'concepto', 'comprobante', 'rfc_emisor', 'metodo_pago', 'monto', 'comentarios'];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="gastos.csv"');
  res.send('﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n'));
}));

// ---------- importar Excel con el formato del Informe de Gastos ----------
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
app.post('/api/importar/informe', express.raw({ type: [XLSX, 'application/octet-stream'], limit: '10mb' }), h(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('Sube un archivo .xlsx.');
  let informes;
  try { informes = await X.parseInforme(req.body); } catch { throw bad('No se pudo leer el archivo. Asegúrate de que sea un Excel (.xlsx).'); }
  if (!informes.length) throw bad('No encontré gastos ni depósitos con el formato del Informe de Gastos.');
  if (req.query.confirmar !== '1') return res.json({ vistaPrevia: true, informes });
  res.json({ vistaPrevia: false, resultado: X.importarInformes(informes, req.user) });
}));

// ---------- bitácora ----------
app.get('/api/bitacora', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT b.*, u.nombre AS usuario FROM bitacora b LEFT JOIN usuarios u ON u.id = b.usuario_id ORDER BY b.id DESC LIMIT 300`).all());
});

// ---------- errores ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Error interno del servidor.' : err.message });
});

const PORT = Number(process.env.PORT) || 3600;
function abrirNavegador(url) {
  const { spawn } = require('node:child_process');
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* sin navegador */ }
}
if (require.main === module) {
  const server = app.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log(`Ing 360 listo en ${url}`);
    if (process.env.ING360_OPEN) abrirNavegador(url);
  });
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error(`\n  El puerto ${PORT} ya está en uso. Probablemente Ing 360 ya está abierto en otra ventana:`);
      console.error(`  entra a http://localhost:${PORT} o cierra la otra ventana. También puedes usar otro puerto (PORT=3700).\n`);
      if (process.env.ING360_OPEN) abrirNavegador(`http://localhost:${PORT}`);
    } else console.error(e);
    process.exitCode = 1;
  });
}
module.exports = app;
