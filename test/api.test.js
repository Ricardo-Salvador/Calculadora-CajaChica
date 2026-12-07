// Pruebas de punta a punta de la API: node --test test/
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');

process.env.ING360_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ing360-test-'));
const app = require('../src/server');
let server, base;
before(() => new Promise((r) => { server = app.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); }); }));
after(() => { server.close(); fs.rmSync(process.env.ING360_DATA, { recursive: true, force: true }); });

function cliente() {
  let cookie = '';
  return async (method, url, body, type) => {
    const headers = { cookie };
    let payload;
    if (Buffer.isBuffer(body)) { payload = body; headers['Content-Type'] = type; } else if (body) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const r = await fetch(base + url, { method, headers, body: payload });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
  };
}
const admin = cliente(); const res = cliente();
let residente;

test('login rechaza credenciales malas y acepta las correctas', async () => {
  assert.equal((await admin('POST', '/api/login', { email: 'admin@ing360.local', password: 'x' })).status, 401);
  assert.equal((await admin('GET', '/api/me')).status, 401);
  const r = await admin('POST', '/api/login', { email: 'admin@ing360.local', password: 'admin360' });
  assert.equal(r.status, 200); assert.equal(r.body.rol, 'admin');
});

test('importa el Informe de Gastos y cuadra la caja chica con el Excel', async () => {
  const xlsx = fs.readFileSync(path.join(__dirname, 'fixtures', 'informe-semana19.xlsx'));
  const t = 'application/octet-stream';
  const prev = await admin('POST', '/api/importar/informe', xlsx, t);
  assert.equal(prev.status, 200); assert.equal(prev.body.informes[0].gastos.length, 43);
  const imp = await admin('POST', '/api/importar/informe?confirmar=1', xlsx, t);
  assert.equal(imp.body.resultado[0].gastosImportados, 43);
  residente = imp.body.resultado[0].residenteNuevo;
  const again = await admin('POST', '/api/importar/informe?confirmar=1', xlsx, t);
  assert.equal(again.body.resultado[0].gastosImportados, 0, 'no duplica');
  const rep = (await admin('GET', '/api/reportes/semanal?anio=2025&semana=19&residente_id=2')).body;
  assert.equal(rep.totalGastos, 107517.41); assert.equal(rep.totalDepositos, 128427.15);
  assert.equal(rep.saldoAnterior, 25537.79); assert.equal(rep.cajaChica, 46447.53);
});

test('exporta el informe semanal y el reporte por periodo en Excel', async () => {
  const a = await admin('GET', '/api/reportes/semanal.xlsx?anio=2025&semana=19&residente_id=2');
  assert.equal(a.status, 200); assert.equal(a.body.subarray(0, 2).toString(), 'PK');
  const b = await admin('GET', '/api/reportes/periodo.xlsx?desde=2025-05-01&hasta=2025-05-31');
  assert.equal(b.status, 200); assert.equal(b.body.subarray(0, 2).toString(), 'PK');
});

test('registra gastos con folio de semana, categoría automática y validaciones', async () => {
  const g = await admin('POST', '/api/gastos', { residente_id: 2, fecha: '2025-05-10', lugar: 'Pemex', concepto: 'Gasolina', monto: 500 });
  assert.equal(g.status, 201); assert.equal(g.body.folio, '1944');
  const lista = (await admin('GET', '/api/gastos?q=Pemex')).body;
  assert.equal(lista[0].categoria, 'Combustible y casetas');
  assert.equal((await admin('POST', '/api/gastos', { fecha: '2025-05-10', lugar: 'X', concepto: 'Y', monto: -3 })).status, 400);
  assert.equal((await admin('POST', '/api/gastos', { fecha: 'mañana', lugar: 'X', concepto: 'Y', monto: 3 })).status, 400);
  assert.equal((await admin('POST', '/api/gastos', { fecha: '2025-05-10', lugar: 'X', concepto: 'Y', monto: 3, rfc_emisor: 'MAL' })).status, 400);
});

test('presupuestos calculan lo gastado y el estado', async () => {
  await admin('POST', '/api/presupuestos', { periodo: '2025-05', monto: 200000 });
  const cat = (await admin('GET', '/api/catalogos')).body.categorias.find((c) => c.nombre === 'Materiales');
  await admin('POST', '/api/presupuestos', { periodo: '2025-05', categoria_id: cat.id, monto: 40000 });
  const p = (await admin('GET', '/api/presupuestos?periodo=2025-05')).body;
  const gen = p.find((x) => !x.categoria_id); const mat = p.find((x) => x.categoria_id === cat.id);
  assert.equal(gen.real, 108017.41); assert.equal(gen.estado, 'ok');
  assert.equal(mat.real, 39446.4); assert.equal(mat.estado, 'alerta');
});

test('un residente solo ve y modifica lo suyo', async () => {
  const nuevo = await admin('POST', '/api/usuarios', { nombre: 'Otro Residente', email: 'otro@ing360.local', password: 'secreto123' });
  assert.equal(nuevo.status, 201);
  assert.equal((await res('POST', '/api/login', { email: residente.email, password: residente.password })).status, 200);
  const mios = (await res('GET', '/api/gastos')).body;
  assert.ok(mios.length > 40 && mios.every((g) => g.residente_id === 2));
  const g = await res('POST', '/api/gastos', { residente_id: nuevo.body.id, fecha: '2025-05-11', lugar: 'Oxxo', concepto: 'Agua', monto: 20 });
  const creado = (await res('GET', '/api/gastos?q=Agua')).body[0];
  assert.equal(g.status, 201); assert.equal(creado.residente_id, 2, 'no puede registrar a nombre de otro');
  const otro = cliente(); await otro('POST', '/api/login', { email: 'otro@ing360.local', password: 'secreto123' });
  assert.equal((await otro('DELETE', `/api/gastos/${creado.id}`)).status, 403);
  assert.equal((await otro('GET', '/api/reportes/semanal?anio=2025&semana=19&residente_id=2')).body.residente.id, nuevo.body.id);
  assert.equal((await res('GET', '/api/usuarios')).status, 403);
  assert.equal((await res('POST', '/api/presupuestos', { periodo: '2025-05', monto: 1 })).status, 403);
});
