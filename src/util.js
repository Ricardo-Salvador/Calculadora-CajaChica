// Utilidades: semanas ISO (lunes a domingo, como el Informe de Gastos), fechas y sugerencia de categoría
const { db } = require('./db');

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

function toISODate(d) {
  const y = d.getUTCFullYear(); const m = String(d.getUTCMonth() + 1).padStart(2, '0'); const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDate(s) {
  if (s instanceof Date) return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()));
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return isNaN(d) ? null : d;
}

function isoWeek(dateLike) {
  const d = parseDate(dateLike);
  const t = new Date(d); const dow = (t.getUTCDay() + 6) % 7; // lunes = 0
  t.setUTCDate(t.getUTCDate() - dow + 3); // jueves de esa semana
  const anio = t.getUTCFullYear();
  const jan4 = new Date(Date.UTC(anio, 0, 4));
  const semana = 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return { anio, semana };
}

function weekRange(anio, semana) {
  const jan4 = new Date(Date.UTC(anio, 0, 4));
  const lunes1 = new Date(jan4); lunes1.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7));
  const desde = new Date(lunes1); desde.setUTCDate(lunes1.getUTCDate() + (semana - 1) * 7);
  const hasta = new Date(desde); hasta.setUTCDate(desde.getUTCDate() + 6);
  return { desde: toISODate(desde), hasta: toISODate(hasta) };
}

function normaliza(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// Busca la categoría cuyas palabras clave aparecen en el texto. Prioriza coincidencias más largas.
function sugerirCategoria(texto, tipo = 'gasto') {
  const t = normaliza(texto);
  const cats = db.prepare('SELECT id, nombre, palabras_clave FROM categorias WHERE tipo = ? AND activa = 1').all(tipo);
  let mejor = null; let largo = 0;
  for (const c of cats) {
    for (const k of c.palabras_clave.split(',').map((x) => normaliza(x)).filter((x) => x.trim())) {
      if (t.includes(k) && k.length > largo) { mejor = c; largo = k.length; }
    }
  }
  if (!mejor) mejor = cats.find((c) => /^otros/i.test(c.nombre)) || null;
  return mejor ? { id: mejor.id, nombre: mejor.nombre } : null;
}

// Siguiente folio con el formato del informe: semana * 100 + consecutivo (ej. 1901, 1902...)
function siguienteFolio(residenteId, fecha) {
  const { anio, semana } = isoWeek(fecha);
  const { desde, hasta } = weekRange(anio, semana);
  const rows = db.prepare('SELECT folio FROM gastos WHERE residente_id = ? AND fecha BETWEEN ? AND ?').all(residenteId, desde, hasta);
  const base = semana * 100;
  let max = base;
  for (const r of rows) { const n = parseInt(r.folio, 10); if (n > max && n < base + 100) max = n; }
  return String(max + 1);
}

function saldoAntesDe(residenteId, fecha) {
  const dep = db.prepare('SELECT COALESCE(SUM(monto),0) s FROM depositos WHERE residente_id = ? AND fecha < ?').get(residenteId, fecha).s;
  const gas = db.prepare('SELECT COALESCE(SUM(monto),0) s FROM gastos WHERE residente_id = ? AND fecha < ?').get(residenteId, fecha).s;
  return round2(dep - gas);
}

function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

module.exports = { MESES, toISODate, parseDate, isoWeek, weekRange, sugerirCategoria, siguienteFolio, saldoAntesDe, round2, normaliza };
