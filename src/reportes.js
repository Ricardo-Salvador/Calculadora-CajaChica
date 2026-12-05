// Consultas de reportes: informe semanal, reporte por periodo, presupuestos y tablero
const { db } = require('./db');
const U = require('./util');

const SQL_GASTOS = `SELECT g.*, u.nombre AS residente, o.nombre AS obra, c.nombre AS categoria, c.color AS color
  FROM gastos g JOIN usuarios u ON u.id = g.residente_id
  LEFT JOIN obras o ON o.id = g.obra_id LEFT JOIN categorias c ON c.id = g.categoria_id`;
const SQL_DEPOSITOS = `SELECT d.*, u.nombre AS residente, o.nombre AS obra, c.nombre AS categoria
  FROM depositos d JOIN usuarios u ON u.id = d.residente_id
  LEFT JOIN obras o ON o.id = d.obra_id LEFT JOIN categorias c ON c.id = d.categoria_id`;

// Construye el WHERE común para gastos (g) o depósitos (d)
function filtros(alias, f) {
  const w = []; const p = [];
  if (f.desde) { w.push(`${alias}.fecha >= ?`); p.push(f.desde); }
  if (f.hasta) { w.push(`${alias}.fecha <= ?`); p.push(f.hasta); }
  if (f.residente_id) { w.push(`${alias}.residente_id = ?`); p.push(+f.residente_id); }
  if (f.obra_id) { w.push(`${alias}.obra_id = ?`); p.push(+f.obra_id); }
  if (f.categoria_id) { w.push(`${alias}.categoria_id = ?`); p.push(+f.categoria_id); }
  if (f.q) {
    const cols = alias === 'g' ? ['g.lugar', 'g.concepto', 'g.comprobante', 'g.comentarios', 'g.folio', 'g.rfc_emisor'] : ['d.quien_deposita', 'd.motivo'];
    w.push(`(${cols.map((c) => `${c} LIKE ?`).join(' OR ')})`); cols.forEach(() => p.push(`%${f.q}%`));
  }
  return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', params: p };
}

function listarGastos(f) { const { where, params } = filtros('g', f); return db.prepare(`${SQL_GASTOS} ${where} ORDER BY g.fecha DESC, g.id DESC`).all(...params); }
function listarDepositos(f) { const { where, params } = filtros('d', f); return db.prepare(`${SQL_DEPOSITOS} ${where} ORDER BY d.fecha DESC, d.id DESC`).all(...params); }

function agrupaCategorias(gastos) {
  const m = new Map();
  for (const g of gastos) {
    const k = g.categoria || 'Sin categoría';
    const x = m.get(k) || { categoria: k, color: g.color || '#94a3b8', n: 0, monto: 0 };
    x.n++; x.monto = U.round2(x.monto + g.monto); m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.monto - a.monto);
}

function reporteSemanal(anio, semana, residenteId) {
  const { desde, hasta } = U.weekRange(anio, semana);
  const residente = db.prepare('SELECT id, nombre FROM usuarios WHERE id = ?').get(residenteId);
  if (!residente) throw Object.assign(new Error('Residente no encontrado'), { status: 404 });
  const gastos = db.prepare(`${SQL_GASTOS} WHERE g.residente_id = ? AND g.fecha BETWEEN ? AND ? ORDER BY CAST(g.folio AS INTEGER), g.fecha, g.id`).all(residenteId, desde, hasta);
  const depositos = db.prepare(`${SQL_DEPOSITOS} WHERE d.residente_id = ? AND d.fecha BETWEEN ? AND ? ORDER BY d.fecha, d.id`).all(residenteId, desde, hasta);
  const totalGastos = U.round2(gastos.reduce((s, g) => s + g.monto, 0));
  const totalDepositos = U.round2(depositos.reduce((s, d) => s + d.monto, 0));
  const saldoAnterior = U.saldoAntesDe(residenteId, desde);
  const obras = [...new Set([...gastos, ...depositos].map((x) => x.obra).filter(Boolean))];
  return { anio, semana, desde, hasta, mes: U.MESES[U.parseDate(desde).getUTCMonth()], residente, obras, gastos, depositos,
    totalGastos, totalDepositos, saldoAnterior, cajaChica: U.round2(totalDepositos - totalGastos + saldoAnterior), porCategoria: agrupaCategorias(gastos) };
}

function presupuestosConReal(f) {
  const w = []; const p = [];
  if (f.periodo) { w.push('p.periodo = ?'); p.push(f.periodo); }
  if (f.desde) { w.push('p.periodo >= ?'); p.push(f.desde.slice(0, 7)); }
  if (f.hasta) { w.push('p.periodo <= ?'); p.push(f.hasta.slice(0, 7)); }
  if (f.obra_id) { w.push('(p.obra_id = ? OR p.obra_id IS NULL)'); p.push(+f.obra_id); }
  const rows = db.prepare(`SELECT p.*, o.nombre AS obra, c.nombre AS categoria, c.color FROM presupuestos p
    LEFT JOIN obras o ON o.id = p.obra_id LEFT JOIN categorias c ON c.id = p.categoria_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.periodo DESC, o.nombre, c.nombre`).all(...p);
  const real = db.prepare(`SELECT COALESCE(SUM(monto),0) s FROM gastos WHERE substr(fecha,1,7) = ?
    AND (? IS NULL OR obra_id = ?) AND (? IS NULL OR categoria_id = ?)`);
  return rows.map((r) => {
    const s = U.round2(real.get(r.periodo, r.obra_id, r.obra_id, r.categoria_id, r.categoria_id).s);
    const pct = r.monto ? s / r.monto : 0;
    return { ...r, real: s, disponible: U.round2(r.monto - s), porcentaje: pct, estado: pct > 1 ? 'excedido' : pct >= 0.8 ? 'alerta' : 'ok' };
  });
}

function reportePeriodo(f) {
  const gastos = listarGastos(f);
  const depositos = listarDepositos({ ...f, categoria_id: null, q: null });
  const totalGastos = U.round2(gastos.reduce((s, g) => s + g.monto, 0));
  const totalIngresos = U.round2(depositos.reduce((s, d) => s + d.monto, 0));

  const obras = new Map();
  const obraKey = (x) => x.obra || 'Sin obra';
  for (const g of gastos) { const o = obras.get(obraKey(g)) || { obra: obraKey(g), obra_id: g.obra_id, ingresos: 0, gastos: 0 }; o.gastos = U.round2(o.gastos + g.monto); obras.set(obraKey(g), o); }
  for (const d of depositos) { const o = obras.get(obraKey(d)) || { obra: obraKey(d), obra_id: d.obra_id, ingresos: 0, gastos: 0 }; o.ingresos = U.round2(o.ingresos + d.monto); obras.set(obraKey(d), o); }
  const acum = db.prepare('SELECT o.presupuesto_total, (SELECT COALESCE(SUM(monto),0) FROM gastos WHERE obra_id = o.id) AS gastos_acumulados FROM obras o WHERE o.id = ?');
  const porObra = [...obras.values()].map((o) => ({ ...o, ...(o.obra_id ? acum.get(o.obra_id) : {}) })).sort((a, b) => b.gastos - a.gastos);

  const prov = new Map();
  for (const g of gastos) { const k = g.lugar.trim(); const x = prov.get(k.toLowerCase()) || { lugar: k, n: 0, monto: 0 }; x.n++; x.monto = U.round2(x.monto + g.monto); prov.set(k.toLowerCase(), x); }
  const meses = new Map();
  const mes = (k) => meses.get(k) || { mes: k, ingresos: 0, gastos: 0 };
  for (const g of gastos) { const m = mes(g.fecha.slice(0, 7)); m.gastos = U.round2(m.gastos + g.monto); meses.set(m.mes, m); }
  for (const d of depositos) { const m = mes(d.fecha.slice(0, 7)); m.ingresos = U.round2(m.ingresos + d.monto); meses.set(m.mes, m); }

  return { desde: f.desde, hasta: f.hasta, totalGastos, totalIngresos, balance: U.round2(totalIngresos - totalGastos),
    porCategoria: agrupaCategorias(gastos), porObra, porProveedor: [...prov.values()].sort((a, b) => b.monto - a.monto),
    porMes: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)), presupuestos: presupuestosConReal(f), gastos, depositos };
}

function saldosResidentes(residenteId) {
  const rows = db.prepare(`SELECT u.id, u.nombre,
      (SELECT COALESCE(SUM(monto),0) FROM depositos WHERE residente_id = u.id) AS depositos,
      (SELECT COALESCE(SUM(monto),0) FROM gastos WHERE residente_id = u.id) AS gastos,
      (SELECT MAX(fecha) FROM gastos WHERE residente_id = u.id) AS ultimo_gasto
    FROM usuarios u WHERE u.activo = 1 ${residenteId ? 'AND u.id = ?' : ''} ORDER BY u.nombre`).all(...(residenteId ? [residenteId] : []));
  return rows.filter((r) => r.depositos || r.gastos || residenteId).map((r) => ({ ...r, saldo: U.round2(r.depositos - r.gastos) }));
}

function tablero(f) {
  const rep = reportePeriodo(f);
  const periodo = (f.hasta || U.toISODate(new Date())).slice(0, 7);
  const alertas = presupuestosConReal({ periodo, obra_id: f.obra_id }).filter((p) => p.estado !== 'ok');
  return { ...rep, gastos: rep.gastos.slice(0, 8), depositos: rep.depositos.slice(0, 5), numGastos: rep.gastos.length,
    porProveedor: rep.porProveedor.slice(0, 8), saldos: saldosResidentes(f.residente_id), alertas };
}

module.exports = { listarGastos, listarDepositos, reporteSemanal, reportePeriodo, presupuestosConReal, saldosResidentes, tablero };
