# Ing 360 · Sistema de control de ingresos y gastos

Aplicación web para **Ingeniería Electromecánica 360** que reemplaza el "Informe de Gastos" semanal en Excel: los residentes de obra registran sus gastos y depósitos, el sistema calcula la caja chica, controla presupuestos y genera reportes, y exporta el informe con el mismo formato de la plantilla.

## Cómo arrancarlo

Requisito: **Node.js 22.5 o superior** (https://nodejs.org, versión LTS). No necesita instalar ninguna base de datos.

- **Windows:** doble clic en `Iniciar Ing360.bat`. Si no tienes Node.js (o tu versión es menor a 22.5), te ofrece instalarlo automáticamente con winget.
- **macOS / Linux:** `./iniciar.sh`
- **Manual:** `npm install` y luego `npm start`.

Abre http://localhost:3600 y entra con:

| Usuario | Contraseña |
|---|---|
| `admin@ing360.local` | `admin360` |

Cambia la contraseña en **Mi cuenta** al entrar. Para que otros equipos de la misma red lo usen, abre `http://IP-de-tu-equipo:3600`.

Variables opcionales: `PORT` (puerto, 3600), `ING360_DATA` (carpeta de datos), `ING360_ADMIN_EMAIL` / `ING360_ADMIN_PASSWORD` (admin inicial).

## Funciones

| Módulo | Qué hace |
|---|---|
| **Tablero** | Ingresos, gastos, balance y caja chica del periodo; gráficas por categoría, por mes, por obra y por proveedor; alertas de presupuesto; saldo de cada residente. |
| **Gastos** | Alta, edición y baja con los campos de la plantilla (lugar, concepto, factura/ticket, RFC emisor, fecha, monto, comentarios) más obra, categoría, método de pago y foto/PDF del comprobante. Folio automático `semana×100 + consecutivo` (1901, 1902…). Categoría sugerida automáticamente. Filtros y exportación CSV. |
| **Depósitos** | Ingresos recibidos por cada residente (quién deposita, motivo, fecha, cantidad). |
| **Informe semanal** | Réplica del "Informe de Gastos": semana ISO (lunes a domingo), residente, obra, gastos, depósitos, semana pasada y **caja chica = depósitos − gastos + semana pasada**. Descarga en Excel con fórmulas, e impresión. |
| **Reportes** | Cualquier rango de fechas con filtros por obra, categoría y residente: totales, por categoría, por obra (con % del presupuesto total de la obra), por proveedor, por mes y presupuesto vs real. Excel con 7 hojas. |
| **Presupuestos** | Montos mensuales generales, por obra y/o por categoría. Compara contra lo gastado y marca *En control*, *Alerta* (≥ 80 %) o *Excedido*. Se pueden copiar del mes anterior. |
| **Importar Excel** | Sube informes con el formato de la plantilla (todas las hojas). Vista previa, omite duplicados, crea residente y obra si no existen y toma la "semana pasada" como saldo inicial. |
| **Obras, Categorías, Usuarios** | Catálogos (solo administrador). Las categorías tienen palabras clave para la clasificación automática. |
| **Bitácora** | Registro de quién creó, editó, eliminó o importó cada cosa. |

### Roles
- **Administrador:** ve todo y administra catálogos, presupuestos y usuarios.
- **Residente:** solo ve y registra sus propios gastos y depósitos, y su informe semanal.

## Técnico

- Backend: Node.js + Express, API REST en `src/server.js`.
- Base de datos: SQLite embebida (`node:sqlite`), archivo `data/ing360.db`. **Para respaldar, copia la carpeta `data/`.**
- Excel: ExcelJS (`src/excel.js`). Reportes: `src/reportes.js`.
- Frontend: HTML/CSS/JS sin dependencias en `public/`.
- Seguridad: contraseñas con scrypt, sesión con cookie HttpOnly firmada (12 h), límite de intentos de inicio de sesión, validación de datos en el servidor y permisos por rol.
- Pruebas: `npm test` (login, importación del Excel real y cuadre de caja chica, exportaciones, validaciones, presupuestos y permisos).

### Modelo de datos
`usuarios` · `obras` · `categorias` (gasto/ingreso) · `gastos` · `depositos` · `presupuestos` (periodo, obra, categoría) · `bitacora`

## Integración continua

Cada push y pull request a `develop` o `master` ejecuta [`.github/workflows/ci.yml`](.github/workflows/ci.yml) en GitHub Actions con Node.js 22 y 24: instala dependencias con `npm ci`, revisa la sintaxis, corre `npm test` y verifica que el servidor arranque. Los resultados se ven en la pestaña **Actions** del repositorio.
