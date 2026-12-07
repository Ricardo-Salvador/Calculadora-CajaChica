// Base de datos SQLite embebida (módulo nativo node:sqlite, sin dependencias externas)
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

const DATA_DIR = process.env.ING360_DATA || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'comprobantes'), { recursive: true });

const DB_FILE = process.env.ING360_DB || path.join(DATA_DIR, 'ing360.db');
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin','residente')) DEFAULT 'residente',
  activo INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS obras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  cliente TEXT,
  ubicacion TEXT,
  residente_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  presupuesto_total REAL NOT NULL DEFAULT 0,
  fecha_inicio TEXT,
  activa INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS categorias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('gasto','ingreso')),
  color TEXT NOT NULL DEFAULT '#64748b',
  palabras_clave TEXT NOT NULL DEFAULT '',
  activa INTEGER NOT NULL DEFAULT 1,
  UNIQUE (nombre, tipo)
);

CREATE TABLE IF NOT EXISTS gastos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  folio TEXT NOT NULL,
  fecha TEXT NOT NULL,
  residente_id INTEGER NOT NULL REFERENCES usuarios(id),
  obra_id INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  lugar TEXT NOT NULL,
  concepto TEXT NOT NULL,
  comprobante TEXT,
  rfc_emisor TEXT,
  monto REAL NOT NULL CHECK (monto > 0),
  metodo_pago TEXT NOT NULL DEFAULT 'Efectivo',
  comentarios TEXT,
  archivo TEXT,
  creado_por INTEGER REFERENCES usuarios(id),
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_gastos_fecha ON gastos(fecha);
CREATE INDEX IF NOT EXISTS ix_gastos_res ON gastos(residente_id, fecha);

CREATE TABLE IF NOT EXISTS depositos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT NOT NULL,
  residente_id INTEGER NOT NULL REFERENCES usuarios(id),
  obra_id INTEGER REFERENCES obras(id) ON DELETE SET NULL,
  categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
  quien_deposita TEXT NOT NULL,
  motivo TEXT,
  monto REAL NOT NULL CHECK (monto > 0),
  creado_por INTEGER REFERENCES usuarios(id),
  creado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_dep_res ON depositos(residente_id, fecha);

CREATE TABLE IF NOT EXISTS presupuestos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  periodo TEXT NOT NULL,              -- 'YYYY-MM'
  obra_id INTEGER REFERENCES obras(id) ON DELETE CASCADE,       -- NULL = todas las obras
  categoria_id INTEGER REFERENCES categorias(id) ON DELETE CASCADE, -- NULL = todas las categorías
  monto REAL NOT NULL CHECK (monto >= 0),
  UNIQUE (periodo, obra_id, categoria_id)
);

CREATE TABLE IF NOT EXISTS bitacora (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER,
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL,
  entidad_id INTEGER,
  detalle TEXT,
  fecha TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

const CATEGORIAS_BASE = [
  ['Materiales', 'gasto', '#2563eb', 'tubo,tuberia,codo,pvc,cobre,conector,ducto,tapon,registro,madera,tablon,pasta,soldadura,sellador,cable,material,vacopla,cortes,vermont,mavisa'],
  ['Tornillería y soportería', 'gasto', '#0891b2', 'tornillo,tornilleria,tuerca,rondana,pija,taquete,abrazadera,mordaza,soporteria,soporte,tobico,gama,dmt'],
  ['Herramienta y consumibles', 'gasto', '#7c3aed', 'broca,segueta,taladro,herramienta,candado,maskin,masking,tinner,thinner,comex,playo,bolsa,ferreteria,herreria'],
  ['Equipo de protección (EPP)', 'gasto', '#ea580c', 'casco,visera,lentes,guantes,chaleco,seguridad,epp,goban,kalaan'],
  ['Combustible y casetas', 'gasto', '#dc2626', 'gasolina,diesel,combustible,tag,caseta,lt '],
  ['Caja chica y transferencias a personal', 'gasto', '#ca8a04', 'caja chica,transferencia,retiro,efectivo,deposito tarjeta'],
  ['Mano de obra y anticipos', 'gasto', '#16a34a', 'anticipo,mano de obra,nomina,raya,destajo'],
  ['Servicios (telefonía, internet, renta)', 'gasto', '#0d9488', 'telcel,celular,izzi,internet,departamento,renta,luz,agua'],
  ['Fletes y envíos', 'gasto', '#9333ea', 'envio,flete,paqueteria'],
  ['Residuos y limpieza', 'gasto', '#4d7c0f', 'residuos,basura,recoleccion,simar,limpieza'],
  ['Alimentos y viáticos', 'gasto', '#db2777', 'hielo,comida,alimento,viatico,hotel,colchon,oxxo,soriana,tienda'],
  ['Gastos médicos', 'gasto', '#be123c', 'farmacia,medicamento,medico'],
  ['Otros gastos', 'gasto', '#64748b', ''],
  ['Depósito de oficina', 'ingreso', '#16a34a', 'banco,azteca,deposito,oficina'],
  ['Reposición de gastos', 'ingreso', '#0891b2', 'reposicion,reembolso'],
  ['Saldo inicial / semana anterior', 'ingreso', '#64748b', 'saldo inicial,semana pasada'],
  ['Otros ingresos', 'ingreso', '#7c3aed', ''],
];

function seed() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM categorias').get().n;
  if (n === 0) {
    const ins = db.prepare('INSERT INTO categorias (nombre, tipo, color, palabras_clave) VALUES (?,?,?,?)');
    for (const c of CATEGORIAS_BASE) ins.run(...c);
  }
  const u = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n;
  if (u === 0) {
    const email = process.env.ING360_ADMIN_EMAIL || 'admin@ing360.local';
    const pass = process.env.ING360_ADMIN_PASSWORD || 'admin360';
    db.prepare("INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?,?,?, 'admin')")
      .run('Administrador', email, hashPassword(pass));
    console.log(`\n  Usuario administrador creado: ${email} / ${pass}  (cámbialo al entrar)\n`);
  }
}
seed();

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

function log(usuarioId, accion, entidad, entidadId, detalle) {
  db.prepare('INSERT INTO bitacora (usuario_id, accion, entidad, entidad_id, detalle) VALUES (?,?,?,?,?)')
    .run(usuarioId ?? null, accion, entidad, entidadId ?? null, detalle ? JSON.stringify(detalle) : null);
}

module.exports = { db, tx, log, DATA_DIR };
