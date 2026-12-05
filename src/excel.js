// Importación y exportación de Excel con el formato del "Informe de Gastos" de Ingeniería Electromecánica 360
const ExcelJS = require('exceljs');
const crypto = require('node:crypto');
const { db, tx, log } = require('./db');
const { hashPassword } = require('./auth');
const U = require('./util');

const MONEY = '"$"#,##0.00';
const AZUL = 'FF1E3A8A';

function cellVal(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return cellVal(v.result);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;
    return null;
  }
  return v;
}
const txt = (v) => { const x = cellVal(v); return x === null ? '' : String(x).trim(); };
const num = (v) => { const x = cellVal(v); if (x === null || x === '') return null; const n = Number(String(x).replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const fecha = (v) => { const x = cellVal(v); if (x instanceof Date) return U.toISODate(x); const d = U.parseDate(x); if (d) return U.toISODate(d);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(String(x || '').trim()); if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return U.toISODate(new Date(Date.UTC(y, +m[2] - 1, +m[1]))); } return null; };

function styleHeader(row) {
  row.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  });
}
function borders(row, from, to) {
  for (let i = from; i <= to; i++) row.getCell(i).border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
}

// ---------- Lectura del informe semanal ----------
async function parseInforme(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const informes = [];
  wb.eachSheet((ws) => {
    const inf = { hoja: ws.name, semana: null, mes: null, anio: null, residente: null, obra: null, gastos: [], depositos: [], semanaPasada: null, advertencias: [] };
    let modo = null;
    ws.eachRow({ includeEmpty: false }, (row, rn) => {
      const c = (i) => row.getCell(i).value;
      const a = txt(c(1)).toUpperCase();
      for (let i = 1; i <= 12; i++) {
        const label = txt(c(i)).toUpperCase().replace(/\s+/g, ' ');
        if (label === 'SEMANA:') inf.semana = num(c(i + 1));
        if (label === 'MES:') inf.mes = txt(c(i + 1));
        if (label === 'AÑO:' || label === 'ANO:') inf.anio = num(c(i + 1));
        if (label === 'RESIDENTE:') inf.residente = txt(c(i + 1));
        if (label === 'OBRA:') inf.obra = txt(c(i + 1));
        if (label === 'SEMANA PASADA') inf.semanaPasada = num(c(i + 1));
      }
      if (a === 'NO.' || a === 'NO') { modo = a === 'NO.' ? 'gastos' : 'depositos'; return; }
      if (a === 'DEPOSITOS' || a === 'DEPÓSITOS') { modo = 'pre-depositos'; return; }
      if (modo === 'gastos') {
        const lugar = txt(c(2)); const concepto = txt(c(3)); const monto = num(c(7));
        if (!lugar && !concepto && monto === null) return;
        const f = fecha(c(6));
        if (!monto || monto <= 0 || !f) { inf.advertencias.push(`Fila ${rn}: gasto sin fecha o monto válido, se omitió`); return; }
        const comp = txt(c(4)); const rfc = txt(c(5));
        inf.gastos.push({ fila: rn, folio: txt(c(1)) || null, lugar: lugar || 'Sin especificar', concepto: concepto || lugar, comprobante: comp && comp !== 'N/A' ? comp : null,
          rfc_emisor: rfc && rfc !== 'N/A' ? rfc : null, fecha: f, monto: U.round2(monto), comentarios: txt(c(8)) || null });
      } else if (modo === 'depositos') {
        const quien = txt(c(2)); const monto = num(c(5));
        if (!quien && monto === null) return;
        const f = fecha(c(4));
        if (!monto || monto <= 0 || !f) { inf.advertencias.push(`Fila ${rn}: depósito sin fecha o cantidad válida, se omitió`); return; }
        inf.depositos.push({ fila: rn, quien_deposita: quien || 'Sin especificar', motivo: txt(c(3)) || null, fecha: f, monto: U.round2(monto) });
      }
    });
    if (inf.gastos.length || inf.depositos.length) {
      if (!inf.semana && inf.gastos[0]) inf.semana = U.isoWeek(inf.gastos[0].fecha).semana;
      const fechas = [...inf.gastos, ...inf.depositos].map((x) => x.fecha).sort();
      inf.desde = fechas[0]; inf.hasta = fechas[fechas.length - 1];
      inf.totalGastos = U.round2(inf.gastos.reduce((s, g) => s + g.monto, 0));
      inf.totalDepositos = U.round2(inf.depositos.reduce((s, d) => s + d.monto, 0));
      inf.cajaChica = U.round2(inf.totalDepositos - inf.totalGastos + (inf.semanaPasada || 0));
      informes.push(inf);
    }
  });
  return informes;
}

function buscarOCrearResidente(nombre, usuarioActual) {
  if (usuarioActual.rol !== 'admin') return { id: usuarioActual.id, creado: false };
  if (!nombre) return { id: usuarioActual.id, creado: false };
  const u = db.prepare('SELECT id FROM usuarios WHERE nombre = ? COLLATE NOCASE').get(nombre);
  if (u) return { id: u.id, creado: false };
  const slug = U.normaliza(nombre).replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '') || 'residente';
  let email = `${slug}@ing360.local`; let k = 1;
  while (db.prepare('SELECT 1 FROM usuarios WHERE email = ?').get(email)) email = `${slug}${++k}@ing360.local`;
  const pass = crypto.randomBytes(6).toString('base64url');
  const r = db.prepare("INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?,?,?,'residente')").run(nombre, email, hashPassword(pass));
  return { id: Number(r.lastInsertRowid), creado: true, email, password: pass };
}

function buscarOCrearObra(nombre, residenteId) {
  if (!nombre) return null;
  const o = db.prepare('SELECT id FROM obras WHERE nombre = ? COLLATE NOCASE').get(nombre);
  if (o) return o.id;
  return Number(db.prepare('INSERT INTO obras (nombre, residente_id) VALUES (?,?)').run(nombre, residenteId).lastInsertRowid);
}

function importarInformes(informes, usuario) {
  return tx(() => {
    const resumen = [];
    const catSaldo = db.prepare("SELECT id FROM categorias WHERE tipo='ingreso' AND nombre LIKE 'Saldo inicial%'").get();
    for (const inf of informes) {
      const res = buscarOCrearResidente(inf.residente, usuario);
      const obraId = buscarOCrearObra(inf.obra, res.id);
      let gIns = 0, gDup = 0, dIns = 0, dDup = 0; const notas = [...inf.advertencias];
      const dupG = db.prepare('SELECT 1 FROM gastos WHERE residente_id=? AND fecha=? AND monto=? AND concepto=? COLLATE NOCASE');
      const insG = db.prepare(`INSERT INTO gastos (folio, fecha, residente_id, obra_id, categoria_id, lugar, concepto, comprobante, rfc_emisor, monto, comentarios, metodo_pago, creado_por)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      for (const g of inf.gastos) {
        if (dupG.get(res.id, g.fecha, g.monto, g.concepto)) { gDup++; continue; }
        const cat = U.sugerirCategoria(`${g.lugar} ${g.concepto}`);
        const metodo = /transferencia/i.test(g.lugar) ? 'Transferencia' : /retiro/i.test(g.lugar) ? 'Retiro de efectivo' : 'Efectivo';
        insG.run(g.folio || U.siguienteFolio(res.id, g.fecha), g.fecha, res.id, obraId, cat?.id ?? null, g.lugar, g.concepto, g.comprobante, g.rfc_emisor, g.monto, g.comentarios, metodo, usuario.id);
        gIns++;
      }
      const dupD = db.prepare('SELECT 1 FROM depositos WHERE residente_id=? AND fecha=? AND monto=? AND quien_deposita=? COLLATE NOCASE');
      const insD = db.prepare('INSERT INTO depositos (fecha, residente_id, obra_id, categoria_id, quien_deposita, motivo, monto, creado_por) VALUES (?,?,?,?,?,?,?,?)');
      for (const d of inf.depositos) {
        if (dupD.get(res.id, d.fecha, d.monto, d.quien_deposita)) { dDup++; continue; }
        const cat = U.sugerirCategoria(`${d.quien_deposita} ${d.motivo || ''}`, 'ingreso');
        insD.run(d.fecha, res.id, obraId, cat?.id ?? null, d.quien_deposita, d.motivo, d.monto, usuario.id);
        dIns++;
      }
      // Saldo de la semana pasada: si el residente no tiene historial previo, se registra como saldo inicial
      const semana = inf.anio && inf.semana ? U.weekRange(inf.anio, inf.semana) : { desde: inf.desde };
      if (inf.semanaPasada) {
        const previo = U.saldoAntesDe(res.id, semana.desde);
        const hayHistorial = db.prepare('SELECT (SELECT COUNT(*) FROM gastos WHERE residente_id=? AND fecha<?) + (SELECT COUNT(*) FROM depositos WHERE residente_id=? AND fecha<?) n')
          .get(res.id, semana.desde, res.id, semana.desde).n > 0;
        if (!hayHistorial) {
          const dia = U.parseDate(semana.desde); dia.setUTCDate(dia.getUTCDate() - 1);
          insD.run(U.toISODate(dia), res.id, obraId, catSaldo?.id ?? null, 'Saldo semana anterior', `Importado de "${inf.hoja}"`, U.round2(inf.semanaPasada), usuario.id);
          notas.push(`Se registró el saldo de la semana pasada (${inf.semanaPasada.toFixed(2)}) como saldo inicial.`);
        } else if (Math.abs(previo - inf.semanaPasada) > 0.01) {
          notas.push(`La "semana pasada" del Excel (${inf.semanaPasada.toFixed(2)}) no coincide con el saldo calculado por el sistema (${previo.toFixed(2)}).`);
        }
      }
      log(usuario.id, 'importar', 'informe', null, { hoja: inf.hoja, gIns, dIns });
      resumen.push({ hoja: inf.hoja, residente: inf.residente, residenteNuevo: res.creado ? { email: res.email, password: res.password } : null,
        obra: inf.obra, gastosImportados: gIns, gastosDuplicados: gDup, depositosImportados: dIns, depositosDuplicados: dDup, notas });
    }
    return resumen;
  });
}

// ---------- Exportación del informe semanal (mismo formato que la plantilla) ----------
async function exportarSemanal(rep) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ing 360';
  const ws = wb.addWorksheet(`Semana ${rep.semana}`.slice(0, 31), { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 8 }, { width: 22 }, { width: 38 }, { width: 22 }, { width: 16 }, { width: 12 }, { width: 14 }, { width: 26 }, { width: 26 }, { width: 22 }];
  ws.mergeCells('A1:J1'); ws.getCell('A1').value = 'INGENIERÍA ELECTROMECÁNICA 360';
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: AZUL } }; ws.getCell('A1').alignment = { horizontal: 'center' };
  ws.mergeCells('A2:J2'); ws.getCell('A2').value = 'INFORME DE GASTOS'; ws.getCell('A2').font = { bold: true, size: 13 }; ws.getCell('A2').alignment = { horizontal: 'center' };
  const r3 = ws.getRow(3); r3.values = ['SEMANA:', rep.semana, 'MES:', rep.mes, 'AÑO:', rep.anio, `Del ${rep.desde} al ${rep.hasta}`];
  const r4 = ws.getRow(4); r4.values = ['RESIDENTE:', rep.residente.nombre, 'OBRA:', rep.obras.join(' / ') || '—'];
  for (const r of [r3, r4]) [1, 3, 5].forEach((i) => { r.getCell(i).font = { bold: true }; });
  const h = ws.getRow(6); h.values = ['No.', 'Lugar', 'Conceptos', 'No de factura, ticket o descrip', 'RFC EMISOR', 'Fecha', 'Monto', 'Comentarios', 'Categoría', 'Obra']; styleHeader(h);
  let r = 7; const g0 = r;
  for (const g of rep.gastos) {
    const row = ws.getRow(r++);
    row.values = [isNaN(+g.folio) ? g.folio : +g.folio, g.lugar, g.concepto, g.comprobante || '', g.rfc_emisor || '', U.parseDate(g.fecha), g.monto, g.comentarios || '', g.categoria || '', g.obra || ''];
    row.getCell(6).numFmt = 'dd/mm/yyyy'; row.getCell(7).numFmt = MONEY; borders(row, 1, 10);
  }
  if (!rep.gastos.length) { ws.getRow(r++).getCell(2).value = 'Sin gastos registrados en la semana'; }
  const g1 = r - 1;
  r += 1;
  ws.getRow(r).getCell(1).value = 'DEPOSITOS'; ws.getRow(r).getCell(1).font = { bold: true, size: 12, color: { argb: AZUL } }; r++;
  const hd = ws.getRow(r++); hd.values = ['NO', 'QUIEN LO DEPOSITA', 'MOTIVO', 'FECHA', 'CANTIDAD']; styleHeader(hd);
  const d0 = r;
  rep.depositos.forEach((d, i) => {
    const row = ws.getRow(r++); row.values = [i + 1, d.quien_deposita, d.motivo || '', U.parseDate(d.fecha), d.monto];
    row.getCell(4).numFmt = 'dd/mm/yyyy'; row.getCell(5).numFmt = MONEY; borders(row, 1, 5);
  });
  if (!rep.depositos.length) ws.getRow(r++).getCell(2).value = 'Sin depósitos en la semana';
  const d1 = r - 1;
  // Totales con fórmulas, igual que la plantilla
  const tot = d0;
  const put = (row, label, value, bold) => { const x = ws.getRow(row); x.getCell(6).value = label; x.getCell(7).value = value; x.getCell(7).numFmt = MONEY; x.getCell(6).font = { bold: true }; if (bold) x.getCell(7).font = { bold: true, size: 12 }; };
  put(tot, 'GASTOS', { formula: `SUM(G${g0}:G${Math.max(g0, g1)})`, result: rep.totalGastos });
  put(tot + 1, 'DEPOSITOS', { formula: `SUM(E${d0}:E${Math.max(d0, d1)})`, result: rep.totalDepositos });
  put(tot + 2, 'SEMANA PASADA', rep.saldoAnterior);
  put(tot + 4, 'CAJA CHICA', { formula: `(G${tot + 1}-G${tot})+G${tot + 2}`, result: rep.cajaChica }, true);

  // Hoja de resumen por categoría
  const ws2 = wb.addWorksheet('Resumen por categoría');
  ws2.columns = [{ header: 'Categoría', width: 40 }, { header: 'Gastos', width: 10 }, { header: 'Monto', width: 16, style: { numFmt: MONEY } }, { header: '% del total', width: 12, style: { numFmt: '0.0%' } }];
  styleHeader(ws2.getRow(1));
  for (const c of rep.porCategoria) ws2.addRow([c.categoria, c.n, c.monto, rep.totalGastos ? c.monto / rep.totalGastos : 0]);
  const tr = ws2.addRow(['TOTAL', rep.gastos.length, rep.totalGastos, 1]); tr.font = { bold: true };
  return wb.xlsx.writeBuffer();
}

// ---------- Exportación de reporte por periodo ----------
async function exportarPeriodo(rep) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Ing 360';
  const resumen = wb.addWorksheet('Resumen');
  resumen.columns = [{ width: 34 }, { width: 18 }];
  resumen.addRow(['INGENIERÍA ELECTROMECÁNICA 360']).font = { bold: true, size: 14, color: { argb: AZUL } };
  resumen.addRow([`Reporte del ${rep.desde} al ${rep.hasta}`]);
  if (rep.filtros) resumen.addRow([rep.filtros]);
  resumen.addRow([]);
  for (const [k, v] of [['Total ingresos (depósitos)', rep.totalIngresos], ['Total gastos', rep.totalGastos], ['Balance del periodo', rep.balance]]) {
    const row = resumen.addRow([k, v]); row.getCell(2).numFmt = MONEY; row.getCell(1).font = { bold: true };
  }
  const tabla = (nombre, cols, rows) => {
    const ws = wb.addWorksheet(nombre);
    ws.columns = cols.map(([header, width, numFmt]) => ({ header, width, style: numFmt ? { numFmt } : {} }));
    styleHeader(ws.getRow(1));
    for (const r of rows) ws.addRow(r);
    ws.autoFilter = { from: 'A1', to: { row: 1, column: cols.length } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  tabla('Por categoría', [['Categoría', 40], ['Gastos', 10], ['Monto', 16, MONEY], ['% del total', 12, '0.0%']],
    rep.porCategoria.map((c) => [c.categoria, c.n, c.monto, rep.totalGastos ? c.monto / rep.totalGastos : 0]));
  tabla('Por obra', [['Obra', 34], ['Ingresos', 16, MONEY], ['Gastos', 16, MONEY], ['Presupuesto total', 18, MONEY], ['% ejercido', 12, '0.0%']],
    rep.porObra.map((o) => [o.obra, o.ingresos, o.gastos, o.presupuesto_total || null, o.presupuesto_total ? o.gastos_acumulados / o.presupuesto_total : null]));
  tabla('Por proveedor', [['Lugar / proveedor', 34], ['Compras', 10], ['Monto', 16, MONEY]], rep.porProveedor.map((p) => [p.lugar, p.n, p.monto]));
  tabla('Por mes', [['Mes', 12], ['Ingresos', 16, MONEY], ['Gastos', 16, MONEY], ['Balance', 16, MONEY]], rep.porMes.map((m) => [m.mes, m.ingresos, m.gastos, m.ingresos - m.gastos]));
  if (rep.presupuestos?.length) {
    tabla('Presupuesto vs real', [['Periodo', 10], ['Obra', 30], ['Categoría', 34], ['Presupuesto', 16, MONEY], ['Real', 16, MONEY], ['Diferencia', 16, MONEY], ['% ejercido', 12, '0.0%']],
      rep.presupuestos.map((p) => [p.periodo, p.obra || 'Todas', p.categoria || 'Todas', p.monto, p.real, p.monto - p.real, p.monto ? p.real / p.monto : null]));
  }
  tabla('Gastos', [['Folio', 8], ['Fecha', 12, 'dd/mm/yyyy'], ['Residente', 24], ['Obra', 24], ['Categoría', 30], ['Lugar', 22], ['Concepto', 38], ['Comprobante', 18], ['RFC', 15], ['Método', 16], ['Monto', 14, MONEY], ['Comentarios', 30]],
    rep.gastos.map((g) => [g.folio, U.parseDate(g.fecha), g.residente, g.obra || '', g.categoria || '', g.lugar, g.concepto, g.comprobante || '', g.rfc_emisor || '', g.metodo_pago, g.monto, g.comentarios || '']));
  tabla('Depósitos', [['Fecha', 12, 'dd/mm/yyyy'], ['Residente', 24], ['Obra', 24], ['Categoría', 28], ['Quién deposita', 24], ['Motivo', 30], ['Monto', 14, MONEY]],
    rep.depositos.map((d) => [U.parseDate(d.fecha), d.residente, d.obra || '', d.categoria || '', d.quien_deposita, d.motivo || '', d.monto]));
  return wb.xlsx.writeBuffer();
}

module.exports = { parseInforme, importarInformes, exportarSemanal, exportarPeriodo };
