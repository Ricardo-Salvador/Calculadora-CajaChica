# Ing 360 · Sistema de control de ingresos y gastos

Aplicación web para **Ingeniería Electromecánica 360** que sustituye el "Informe de Gastos" semanal en Excel. Los residentes de obra registran gastos y depósitos desde el navegador o el celular. El sistema calcula la caja chica, controla presupuestos y genera reportes. También exporta el informe con el mismo formato de la plantilla original.

---

## Resumen ejecutivo

### Descripción

Ing 360 es un sistema web de control de ingresos y gastos para obras de ingeniería. Centraliza los movimientos de cada residente: gastos con comprobante, depósitos recibidos, saldo de caja chica, presupuestos por obra y categoría, y reportes. Funciona en una sola computadora o servidor, sin bases de datos externas ni servicios en la nube.

### Problema identificado

Hoy cada residente llena un archivo de Excel por semana ("Informe de Gastos"), y eso causa varios problemas:

* **Información dispersa:** hay un archivo por residente y por semana, y no existe una vista consolidada por obra, categoría o proveedor.
* **Errores manuales:** las fórmulas se copian a mano, el saldo de la "semana pasada" se captura a mano y los folios pueden repetirse.
* **Sin clasificación:** los gastos no tienen categoría, así que no se sabe en qué se gasta (materiales, EPP, combustible, etc.).
* **Sin control presupuestal:** no hay forma de saber a tiempo si una obra o categoría rebasó lo planeado.
* **Sin trazabilidad:** no queda registro de quién capturó o modificó un movimiento, y los comprobantes se pierden.
* **Sin control de acceso:** cualquiera con el archivo puede ver y cambiar la información de todos.

### Solución

Una aplicación web con estas funciones:

| Necesidad | Cómo la resuelve Ing 360 |
|---|---|
| Captura de gastos | Formulario con los mismos campos de la plantilla, folio automático (`semana × 100 + consecutivo`), foto o PDF del ticket y categoría sugerida automáticamente. |
| Depósitos | Registro de quién deposita, el motivo y la cantidad, por residente. |
| Caja chica | Se calcula sola: **depósitos − gastos + saldo de la semana pasada**. |
| Informe semanal | Réplica del formato de Excel, descargable con fórmulas e imprimible. |
| Presupuestos | Montos mensuales generales, por obra o por categoría, con alertas al 80 % y al excederse. |
| Reportes | Por periodo, obra, categoría, proveedor y mes, con tablero de gráficas y exportación a Excel/CSV. |
| Migración | Importa los informes de Excel existentes sin duplicar movimientos. |
| Seguridad | Usuarios con rol (administrador o residente), contraseñas cifradas y bitácora de cambios. |

### Arquitectura

Aplicación web de tres capas que corre en un solo proceso de Node.js:

```
┌────────────────────┐   HTTP / JSON    ┌──────────────────────────────┐   require   ┌──────────────┐   SQL   ┌──────────────────┐
│  Navegador         │ ───────────────▶ │  Servidor Express            │ ──────────▶ │  Módulos     │ ──────▶ │  data/           │
│  public/           │   cookie de      │  src/server.js               │             │  db.js       │         │  ing360.db       │
│  index.html        │   sesión         │  · middleware de seguridad   │             │  auth.js     │         │  (SQLite)        │
│  app.js (SPA)      │ ◀─────────────── │  · requireAuth / requireAdmin│             │  util.js     │         │  comprobantes/   │
│  styles.css        │                  │  · rutas /api/*              │             │  reportes.js │         │  secret.key      │
└────────────────────┘                  └──────────────────────────────┘             │  excel.js    │         └──────────────────┘
        ▲  .xlsx / .csv (importar y exportar)                                         └──────────────┘
```

| Capa | Componentes | Responsabilidad |
|---|---|---|
| Presentación | `public/index.html`, `public/app.js`, `public/styles.css` | Interfaz de una sola página (SPA) sin dependencias: vistas, formularios, filtros, gráficas SVG e impresión. |
| Aplicación | `src/server.js` | API REST con Express: sesión, permisos por rol, validación y rutas. |
| Lógica de negocio | `src/auth.js`, `src/util.js`, `src/reportes.js`, `src/excel.js` | Contraseñas y sesión; semana ISO, folio, categoría sugerida y saldo; reportes y presupuestos; importación y exportación de Excel. |
| Datos | `src/db.js` → `data/ing360.db` | Esquema SQLite, datos iniciales, transacciones y bitácora. |

**Modelo de datos (7 tablas):** `usuarios`, `obras`, `categorias` (gasto/ingreso), `gastos`, `depositos`, `presupuestos` (mes + obra + categoría) y `bitacora`. Gastos y depósitos pertenecen a un residente (usuario) y, opcionalmente, a una obra y una categoría.

---

## Tabla de contenidos

1. [Resumen ejecutivo](#resumen-ejecutivo)
   * [Descripción](#descripción) · [Problema identificado](#problema-identificado) · [Solución](#solución) · [Arquitectura](#arquitectura)
2. [Requerimientos](#requerimientos)
   * [Servidores](#servidores-de-aplicación-web-y-base-de-datos) · [Paquetes adicionales](#paquetes-adicionales) · [Versiones](#versiones-de-lenguaje-y-plataforma)
3. [Instalación](#instalación)
   * [Ambiente de desarrollo](#ambiente-de-desarrollo) · [Pruebas manuales](#cómo-ejecutar-pruebas-manualmente) · [Producción local](#implementación-en-producción-local) · [Producción en la nube](#implementación-en-la-nube)
4. [Configuración](#configuración)
   * [Configuración del producto](#configuración-del-producto) · [Configuración de los requerimientos](#configuración-de-los-requerimientos)
5. [Uso](#uso)
   * [Manual del usuario final (residente)](#manual-del-usuario-final-residente) · [Manual del administrador](#manual-del-administrador)
6. [Contribución](#contribución)
7. [Roadmap](#roadmap)

> La documentación ampliada (manuales con capturas de pantalla y preguntas frecuentes) puede publicarse en la [Wiki del repositorio](https://github.com/Ricardo-Salvador/calculadora-cajachica/wiki), usando estas mismas secciones como páginas.

---

## Requerimientos

### Servidores de aplicación, web y base de datos

| Componente | Qué se usa | ¿Hay que instalarlo aparte? |
|---|---|---|
| Servidor de aplicación | **Node.js** (proceso único) | Sí, solo Node.js. |
| Servidor web | **Express 4**, integrado en la aplicación; sirve la interfaz y la API en el mismo puerto (3600 por defecto) | No. |
| Base de datos | **SQLite**, embebida mediante el módulo nativo `node:sqlite`; un archivo `data/ing360.db` | No. |
| Almacenamiento de archivos | Sistema de archivos local (`data/comprobantes/`) | No. |
| Proxy inverso (opcional, producción) | Nginx, Caddy o el balanceador del proveedor de nube, para HTTPS | Solo en producción. |

### Paquetes adicionales

Dependencias de npm declaradas en `package.json` (se instalan con `npm install`):

| Paquete | Versión | Uso |
|---|---|---|
| `express` | ^4.21.2 | Servidor web y API REST. |
| `exceljs` | ^4.4.0 | Lectura y escritura de archivos `.xlsx`. |

No hay dependencias de desarrollo: las pruebas usan el ejecutor nativo `node:test`. El frontend no usa frameworks ni paso de compilación.

### Versiones de lenguaje y plataforma

| Requisito | Versión |
|---|---|
| Java | **No se requiere.** Todo el sistema está hecho en JavaScript. |
| Node.js | **22.5 o superior** (se recomienda la LTS vigente; la CI prueba con 22 y 24). |
| npm | 10 o superior (incluido con Node.js). |
| Navegador | Chrome, Edge, Firefox o Safari recientes, en computadora o celular. |
| Sistema operativo | Windows 10/11, macOS o Linux. |
| Git | Cualquier versión reciente (solo para desarrollo). |

---

## Instalación

### Ambiente de desarrollo

1. Instala **Node.js LTS** desde https://nodejs.org y **Git** desde https://git-scm.com.
2. Clona el repositorio y cámbiate al branch de desarrollo:

   ```bash
   git clone https://github.com/Ricardo-Salvador/calculadora-cajachica.git
   cd calculadora-cajachica
   git checkout develop
   ```

3. Instala las dependencias:

   ```bash
   npm install
   ```

4. Arranca en modo desarrollo (se reinicia solo al guardar cambios):

   ```bash
   npm run dev
   ```

5. Abre http://localhost:3600 y entra con el administrador inicial `admin@ing360.local` / `admin360`.

**Atajos:** en Windows, doble clic en `Iniciar Ing360.bat`; en macOS/Linux, `./iniciar.sh`. Ambos revisan la versión de Node.js, instalan las dependencias la primera vez y abren el navegador cuando el servidor está listo. En Windows, si Node.js no está instalado o es menor a 22.5, el `.bat` ofrece instalarlo automáticamente con winget.

**Estructura del proyecto**

```
├── public/              Interfaz web (HTML, CSS, JS)
├── src/
│   ├── server.js        Servidor Express y rutas de la API
│   ├── db.js            Esquema y conexión SQLite
│   ├── auth.js          Contraseñas y sesiones
│   ├── util.js          Semanas, folios, categorías, saldos
│   ├── reportes.js      Consultas de reportes y presupuestos
│   └── excel.js         Importación/exportación de Excel
├── test/                Pruebas automáticas y Excel de ejemplo
├── data/                Base de datos y archivos (se crea al arrancar, no se versiona)
└── .github/workflows/   Integración continua (GitHub Actions)
```

### Cómo ejecutar pruebas manualmente

**Pruebas automáticas** (usan una base de datos temporal y no tocan tus datos):

```bash
npm test
```

Cubren el inicio de sesión, la importación del Excel real de la semana 19 y el cuadre de la caja chica ($46,447.53), la exportación de Excel, las validaciones, los presupuestos y los permisos por rol. Las mismas pruebas corren en GitHub Actions en cada push y pull request a `develop` y `master`.

**Prueba manual de punta a punta** (lista de verificación):

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Entrar como `admin@ing360.local` | Se ve el tablero. |
| 2 | Importar Excel → subir `test/fixtures/informe-semana19.xlsx` → Vista previa → Confirmar | 43 gastos y 5 depósitos importados; se crea el residente. |
| 3 | Informe semanal → año 2025, semana 19 | Caja chica = **$46,447.53**. |
| 4 | Descargar Excel del informe | El archivo abre con el formato de la plantilla y fórmulas. |
| 5 | Gastos → Registrar gasto "Pemex / Gasolina" | Folio automático y categoría "Combustible y casetas". |
| 6 | Presupuestos → crear uno menor a lo gastado | Aparece "Excedido" y una alerta en el tablero. |
| 7 | Usuarios → crear un residente y entrar con él | Solo ve sus propios movimientos y no ve el menú de Administración. |
| 8 | Bitácora | Aparecen todas las acciones anteriores. |

### Implementación en producción local

Es la opción recomendada, porque la base de datos y los comprobantes quedan en el disco del servidor.

1. En una PC o servidor de la oficina, instala Node.js LTS y clona el branch `master`.
2. Instala solo dependencias de producción:

   ```bash
   npm ci --omit=dev
   ```

3. Define una contraseña inicial y una llave propias (ver [Configuración](#configuración-del-producto)) y arranca:

   ```bash
   ING360_ADMIN_PASSWORD="UnaClaveSegura2026" npm start
   ```

4. Para que arranque solo y se reinicie si falla, usa un gestor de procesos:

   ```bash
   npm install -g pm2
   pm2 start src/server.js --name ing360 --node-args="--no-warnings"
   pm2 save && pm2 startup
   ```

   En Windows puede usarse `pm2` o registrar `Iniciar Ing360.bat` en el Programador de tareas.

5. Los demás equipos de la red entran por `http://IP-del-servidor:3600`. Abre el puerto 3600 en el firewall.
6. Programa un respaldo diario de la carpeta `data/`.

### Implementación en la nube

**Nube con disco persistente (Render, Railway o un VPS).** Los pasos son los de la producción local, en un servidor en la nube. Define `ING360_DATA` apuntando al disco persistente y `ING360_SECRET` con una llave propia, y pon HTTPS delante (Render y Railway lo incluyen; en un VPS se usa Caddy o Nginx).

**Heroku.** La aplicación funciona sin cambios de código: Heroku detecta Node.js por `package.json`, respeta `engines.node` y ejecuta `npm start` con el `PORT` que asigna.

```bash
heroku login
heroku create ing360-empresa
heroku config:set ING360_SECRET="$(openssl rand -hex 32)" ING360_ADMIN_PASSWORD="UnaClaveSegura2026"
git push heroku master
heroku open
```

> ⚠️ El disco de Heroku es efímero: se borra en cada despliegue y en el reinicio diario. Con la versión actual (SQLite en disco) **se perderían los datos y los comprobantes**, así que Heroku solo sirve para demostraciones hasta que se haga la migración a PostgreSQL del [Roadmap](#roadmap).

---

## Configuración

### Configuración del producto

El sistema no necesita archivos de configuración: todo se controla con **variables de entorno** y tiene valores por defecto seguros para uso local.

| Variable | Por defecto | Descripción |
|---|---|---|
| `PORT` | `3600` | Puerto HTTP del servidor. |
| `ING360_DATA` | `./data` | Carpeta donde se guardan la base de datos, los comprobantes y la llave de sesión. |
| `ING360_DB` | `$ING360_DATA/ing360.db` | Ruta del archivo SQLite, si se quiere separar de los datos. |
| `ING360_ADMIN_EMAIL` | `admin@ing360.local` | Correo del administrador que se crea **solo la primera vez** (base de datos vacía). |
| `ING360_ADMIN_PASSWORD` | `admin360` | Contraseña de ese administrador inicial. Cámbiala en producción. |
| `ING360_SECRET` | se genera en `data/secret.key` | Llave para firmar las cookies de sesión. Defínela en la nube, donde el disco puede no ser persistente. |

Ejemplos:

```bash
# Linux / macOS
PORT=8080 ING360_DATA=/srv/ing360 npm start
```

```powershell
# Windows PowerShell
$env:PORT=8080; $env:ING360_DATA="D:\ing360"; npm start
```

Archivos del proyecto relevantes para la configuración:

| Archivo | Propósito |
|---|---|
| `package.json` | Dependencias, versión mínima de Node (`engines`) y scripts `start`, `dev`, `test`. |
| `package-lock.json` | Versiones exactas de dependencias (lo usa `npm ci`). |
| `.github/workflows/ci.yml` | Integración continua. |
| `.gitignore` | Excluye `node_modules/` y `data/` del repositorio. |
| `.gitattributes` | Mantiene el fin de línea de Windows (CRLF) en los archivos `.bat`. |
| `data/secret.key` | Llave de sesión generada automáticamente. **No compartir ni versionar.** |

**Catálogos configurables desde la aplicación** (menú Administración): obras, categorías con sus palabras clave para la clasificación automática, usuarios y roles, y presupuestos mensuales.

### Configuración de los requerimientos

* **Node.js:** comprueba la versión con `node --version` (debe ser ≥ 22.5). En Node 22 aparece un aviso de que `node:sqlite` es experimental; los scripts lo ocultan con `--no-warnings` y no afecta el funcionamiento.
* **npm:** usa `npm ci` en servidores y en la CI para instalar exactamente las versiones de `package-lock.json`.
* **Base de datos:** se crea sola al primer arranque, con las tablas, 17 categorías base (13 de gasto y 4 de ingreso) y el administrador inicial. No hay migraciones manuales.
* **Respaldo y restauración:** detén el servidor y copia la carpeta `data/` completa. Para restaurar, reemplázala y vuelve a arrancar.
* **HTTPS:** en producción en red o en la nube, publica el sistema detrás de un proxy con certificado (Caddy, Nginx o el del proveedor).
* **Red local:** permite el puerto configurado en el firewall del servidor.

---

## Uso

### Manual del usuario final (residente)

Este manual es para los **residentes de obra**: las personas que hacen compras, reciben dinero para la obra y antes llenaban el "Informe de Gastos" en Excel. Con Ing 360 capturas cada gasto el mismo día, desde la computadora o el celular, y el sistema arma el informe semanal y calcula tu caja chica.

> Solo ves y modificas **tu propia información**. Lo que captures lo puede consultar el administrador.

#### 1. Antes de empezar

Necesitas:

* La **dirección del sistema** que te da el administrador (por ejemplo `http://192.168.1.20:3600`).
* Tu **correo** y una **contraseña temporal**, que también te da el administrador.
* Un navegador actualizado (Chrome, Edge, Firefox o Safari). En el celular funciona igual que en la computadora.

#### 2. Entrar al sistema

1. Abre la dirección en el navegador.
2. Escribe tu correo y tu contraseña y pulsa **Entrar**.
3. La primera vez, cambia tu contraseña: pulsa **Mi cuenta** (abajo en el menú), escribe la contraseña actual y la nueva dos veces (mínimo 8 caracteres) y pulsa **Cambiar contraseña**.

Ten en cuenta que:

* La sesión dura **12 horas**. Después el sistema te pide entrar otra vez; lo que ya guardaste no se pierde.
* Si te equivocas de contraseña **10 veces**, debes esperar **15 minutos** para volver a intentar.
* Si olvidaste tu contraseña, pide al administrador que te genere una nueva.

#### 3. Conoce la pantalla

El menú de la izquierda (en el celular se abre con el botón **☰**) tiene estas secciones:

| Sección | Para qué sirve |
|---|---|
| **Tablero** | Resumen del periodo: tus depósitos, tus gastos, el balance y tu caja chica actual, con gráficas por categoría, mes, obra y proveedor. |
| **Gastos** | Capturar, buscar, corregir y eliminar tus gastos. |
| **Depósitos (ingresos)** | Capturar el dinero que recibes para la obra. |
| **Informe semanal** | Tu "Informe de Gastos" de cada semana, listo para descargar en Excel o imprimir. |
| **Reportes** | Totales de cualquier rango de fechas, por categoría, obra, proveedor y mes. |
| **Presupuestos** | Consulta cuánto se ha gastado contra lo planeado del mes (solo lectura). |
| **Importar Excel** | Subir informes que llenaste antes en Excel. |

#### 4. Registrar un gasto

Captura cada compra o pago **el mismo día**, con el ticket a la mano.

1. Entra a **Gastos** y pulsa **+ Registrar gasto** (también está en el Tablero como **+ Gasto**).
2. Llena el formulario:

   | Campo | ¿Obligatorio? | Qué escribir | Ejemplo |
   |---|---|---|---|
   | Fecha | Sí | Día en que se hizo el gasto. Por defecto es hoy. | 05/05/2025 |
   | Monto | Sí | Total pagado, mayor a 0, con centavos si los hay. | 288.86 |
   | Lugar / proveedor | Sí | Dónde compraste o a quién pagaste. El sistema te sugiere lugares que ya usaste. | Home Depot |
   | Concepto | Sí | Qué compraste o para qué fue el pago. | Tapón registro 4" |
   | Categoría | No | Déjala en "Automática": el sistema la elige según el lugar y el concepto. Puedes cambiarla si no es correcta. | Materiales |
   | Obra | No | La obra a la que corresponde el gasto. Si eres residente de una obra, aparece ya seleccionada. | EDO NAVE05 |
   | Método de pago | No | Efectivo, tarjeta de débito o crédito, transferencia, retiro de efectivo u otro. | Efectivo |
   | No. de factura, ticket o descripción | No | Número del comprobante. | A-15832 |
   | RFC emisor | No | RFC de quien emitió la factura: 12 caracteres (empresa) o 13 (persona). | HDM001017AS1 |
   | Foto o PDF del comprobante | No | Foto del ticket o PDF de la factura (JPG, PNG, WEBP o PDF, hasta 8 MB). En el celular abre la cámara. | — |
   | Comentarios | No | Cualquier aclaración. | Urgente para cuadrilla de plomería |

3. Pulsa **Guardar**. Aparece el mensaje "Gasto registrado con folio 1905" (por ejemplo).

**¿Cómo se forma el folio?** Es el número de la semana por 100 más un consecutivo, igual que en la plantilla: en la semana 19 los folios son 1901, 1902, 1903… Si después cambias la fecha a otra semana, el gasto recibe un folio nuevo de esa semana.

**Consejos:**

* Si la categoría sugerida no es correcta, cámbiala a mano; avísale al administrador para que ajuste las palabras clave.
* Un pago a una persona (anticipo, caja chica de otro compañero) también es un gasto: pon en *Lugar* "Transferencia" o "Efectivo" y en *Concepto* a quién y para qué.
* Toma la foto del ticket en el momento: los tickets térmicos se borran con el tiempo.

#### 5. Registrar un depósito

Cada vez que recibes dinero para la obra (transferencia de la oficina, reposición de gastos, efectivo), regístralo:

1. Entra a **Depósitos (ingresos)** y pulsa **+ Registrar depósito**.
2. Llena:
   * **Fecha** y **Cantidad** (obligatorios).
   * **Quién lo deposita** (obligatorio), por ejemplo "Ing Francisco".
   * **Motivo**, por ejemplo "Banco Azteca" o "Reposición".
   * **Tipo de ingreso** (se elige solo si lo dejas en "Automático") y **Obra**.
3. Pulsa **Guardar**.

#### 6. Buscar, corregir y eliminar

En **Gastos** y **Depósitos** puedes filtrar la lista:

* **Desde / Hasta:** rango de fechas (por defecto, el mes actual).
* **Obra** y **Categoría**.
* **Buscar:** cualquier texto del lugar, concepto, folio, comprobante, RFC o comentarios.

Pulsa **Aplicar** para ver los resultados. Al pie de la tabla aparece el número de movimientos y el total.

* Para **corregir**, pulsa **Editar** en el renglón, cambia lo necesario y guarda.
* Para **eliminar**, pulsa **✕** y confirma. Eliminar no se puede deshacer, y queda registrado en la bitácora.
* El ícono 📎 abre la foto o PDF adjunto. Para cambiarlo, edita el gasto y sube otro archivo.
* El botón **⬇ CSV** descarga la lista filtrada para abrirla en Excel.

#### 7. Informe semanal y caja chica

Es el equivalente al "Informe de Gastos" de Excel.

1. Entra a **Informe semanal**. Se abre la semana actual (de lunes a domingo).
2. Cambia de semana con **◀** y **▶**, escribe el año y el número de semana y pulsa **Ver**, o vuelve con **Semana actual**.
3. Revisa:
   * **Encabezado:** semana, mes, año, tu nombre y las obras de la semana.
   * **Tabla de gastos** con folio, lugar, concepto, comprobante, RFC, fecha, monto, comentarios y categoría.
   * **Tabla de depósitos.**
   * **Resumen por categoría.**
   * **Totales:** gastos, depósitos, semana pasada y **caja chica**.

**¿Cómo se calcula la caja chica?**

```
Caja chica = Depósitos de la semana − Gastos de la semana + Semana pasada
```

"Semana pasada" es lo que te quedó de todas las semanas anteriores; el sistema lo calcula solo. Ejemplo de la semana 19 de 2025: $128,427.15 − $107,517.41 + $25,537.79 = **$46,447.53**.

Si la caja chica sale **en rojo (negativa)**, gastaste más de lo que te depositaron: revisa que hayas capturado todos tus depósitos.

4. Para entregar el informe:
   * **⬇ Descargar Excel:** genera el archivo con el mismo formato de la plantilla, con fórmulas y una hoja de resumen por categoría.
   * **🖨 Imprimir:** imprime la página o guárdala como PDF desde el diálogo de impresión.

#### 8. Tablero y reportes

* **Tablero:** elige el rango de fechas y la obra y pulsa **Aplicar**. Muestra tus totales, tu caja chica actual, las gráficas y tus últimos gastos. Si un presupuesto del mes va en 80 % o más, aparece un aviso arriba.
* **Reportes:** para periodos más largos (por defecto, el año en curso). Muestra totales por categoría, por mes, por obra y por proveedor. **⬇ Excel completo** descarga todo en un archivo con varias hojas.

#### 9. Importar informes anteriores de Excel

Si tienes semanas que llenaste en la plantilla de Excel:

1. Entra a **Importar Excel** y elige el archivo `.xlsx`.
2. Pulsa **Vista previa**. Revisa la semana, los totales y la caja chica que detectó el sistema, y los avisos si alguna fila no se pudo leer.
3. Si todo está bien, pulsa **Confirmar importación**.

Los movimientos se guardan a tu nombre. Si importas el mismo archivo dos veces, los repetidos se omiten.

#### 10. Buenas prácticas

* Captura diario; no esperes al fin de semana.
* Adjunta siempre el comprobante cuando lo haya.
* Escribe conceptos claros ("Tubería de cobre 3/4" para NAVE05", no "material").
* Revisa tu informe semanal antes de entregarlo y compara la caja chica con el efectivo que tienes.
* Cierra sesión (**Salir**) si usas una computadora compartida.

#### 11. Problemas frecuentes

| Problema | Qué hacer |
|---|---|
| "Correo o contraseña incorrectos" | Revisa mayúsculas y que el correo esté completo. Si no recuerdas la contraseña, pide una nueva al administrador. |
| "Demasiados intentos" | Espera 15 minutos y vuelve a intentar. |
| "Tu sesión expiró" | Vuelve a entrar; tus datos guardados están completos. |
| "El monto debe ser un número mayor a 0" | Escribe solo números y punto decimal, sin signo de pesos ni comas. |
| "El RFC del emisor no tiene un formato válido" | Revisa que tenga 12 o 13 caracteres, o deja el campo vacío. |
| No aparece mi obra en la lista | Pide al administrador que la dé de alta o la reactive. |
| La categoría sugerida es incorrecta | Cámbiala a mano y avisa al administrador. |
| No puedo subir la foto del ticket | Debe ser JPG, PNG, WEBP o PDF de máximo 8 MB. |
| La página no carga | Confirma que estás en la red de la oficina y que el servidor está encendido; avisa al administrador. |

### Manual del administrador

El administrador ve la información de **todos** los residentes, da de alta usuarios, obras, categorías y presupuestos, y revisa los informes. Además de todo lo del [manual del residente](#manual-del-usuario-final-residente), tiene el menú **Administración** (Obras, Categorías, Usuarios y Bitácora) y, en todos los formularios y filtros, el campo **Residente**.

#### 1. Puesta en marcha (primer día)

Sigue este orden la primera vez:

1. **Entra** con `admin@ing360.local` / `admin360` (o con los valores de `ING360_ADMIN_EMAIL` y `ING360_ADMIN_PASSWORD` si se definieron) y **cambia la contraseña** en **Mi cuenta**.
2. **Da de alta las obras** activas (Administración → Obras).
3. **Revisa las categorías** y sus palabras clave (Administración → Categorías).
4. **Crea los usuarios** de los residentes y asígnalos a sus obras.
5. **Importa los informes históricos** de Excel (Importar Excel).
6. **Define los presupuestos** del mes (Presupuestos).
7. **Verifica** el informe semanal de cada residente y la caja chica en el Tablero.

#### 2. Usuarios

Administración → **Usuarios**.

| Acción | Cómo |
|---|---|
| Crear | **+ Usuario** → nombre completo, correo (es su usuario para entrar) y rol. Si dejas la contraseña vacía, el sistema genera una temporal y la muestra **una sola vez**: cópiala y compártela con el usuario. Si escribes una, debe tener al menos 8 caracteres. |
| Cambiar datos o rol | **Editar** → cambia nombre, correo o rol. |
| Restablecer contraseña | **Editar** → marca "Generar nueva contraseña temporal" → Guardar. Se muestra la nueva contraseña. |
| Dar de baja | **Editar** → desmarca "Activo". El usuario ya no puede entrar, pero su historial se conserva en reportes e informes. Los usuarios no se borran. |

**Roles:**

| Permiso | Residente | Administrador |
|---|:---:|:---:|
| Capturar y editar sus propios gastos y depósitos | ✅ | ✅ |
| Ver y editar movimientos de otros residentes | — | ✅ |
| Capturar a nombre de otro residente | — | ✅ |
| Informe semanal y reportes propios | ✅ | ✅ |
| Informe semanal y reportes de cualquier residente | — | ✅ |
| Consultar presupuestos | ✅ | ✅ |
| Crear y editar presupuestos | — | ✅ |
| Obras, categorías, usuarios y bitácora | — | ✅ |
| Importar Excel | ✅ (a su nombre) | ✅ (crea residentes y obras) |

No puedes quitarte a ti mismo el rol de administrador ni desactivarte. Se recomienda tener **al menos dos administradores**, para que uno pueda restablecer la contraseña del otro.

#### 3. Obras

Administración → **Obras** → **+ Obra** o **Editar**.

* **Nombre** (obligatorio y único), **cliente**, **ubicación** y **fecha de inicio**.
* **Residente a cargo:** al capturar un gasto, la obra aparece ya seleccionada para ese residente.
* **Presupuesto total de la obra:** en Reportes se muestra el **% ejercido** (gastos acumulados de la obra contra este monto).
* **Obra activa:** al desmarcarla, la obra deja de aparecer en los formularios de captura, pero su historial sigue en los reportes.

#### 4. Categorías

Administración → **Categorías**. Hay categorías de **gasto** (13 base, como Materiales, EPP, Combustible y casetas) y de **ingreso** (4 base, como Depósito de oficina o Reposición de gastos).

* **Palabras clave:** separadas por coma (`gasolina, diesel, caseta`). Al capturar, el sistema busca estas palabras en el lugar y el concepto, sin importar mayúsculas ni acentos, y elige la categoría con la coincidencia **más larga**. Si ninguna coincide, usa "Otros gastos" u "Otros ingresos".
* **Color:** se usa en las gráficas y en las etiquetas.
* **Activa:** al desactivarla deja de ofrecerse en los formularios; los movimientos que ya la tienen la conservan. Las categorías no se borran.
* Los cambios de palabras clave aplican a los movimientos **nuevos**; para reclasificar uno existente, edítalo y elige la categoría a mano.

#### 5. Presupuestos

Menú **Presupuestos**. Elige el **mes** y pulsa **+ Presupuesto**:

| Obra | Categoría | Qué controla |
|---|---|---|
| Todas | Todas | El gasto total de la empresa en el mes. |
| Una obra | Todas | Todo lo que se gaste en esa obra en el mes. |
| Todas | Una categoría | Esa categoría en todas las obras (por ejemplo, Combustible). |
| Una obra | Una categoría | Esa categoría en esa obra. |

* Cada presupuesto muestra **gastado**, **disponible**, una barra de avance y su **estado**: *En control* (menos de 80 %), *Alerta* (80 % a 100 %) o *Excedido* (más de 100 %). Las alertas del mes también aparecen en el Tablero.
* Si guardas otro presupuesto con el mismo mes, obra y categoría, se actualiza el monto en lugar de duplicarse.
* **Copiar del mes anterior** copia los presupuestos del mes previo al mes elegido, sin sobrescribir los que ya existan.

#### 6. Revisión semanal de residentes

Rutina sugerida cada lunes:

1. **Tablero → Caja chica por residente:** revisa depósitos, gastos y saldo de cada uno. Un saldo negativo indica depósitos sin capturar o gastos de más.
2. **Informe semanal:** elige el residente en el filtro y la semana anterior. Revisa que cada gasto tenga concepto claro, obra, categoría y comprobante (📎 en la lista de Gastos).
3. **Corrige o completa:** como administrador puedes editar cualquier gasto o depósito, o capturarlo a nombre del residente con el campo **Residente**.
4. **Descarga el Excel** del informe para archivarlo o para contabilidad.
5. **Registra el depósito** de reposición en **Depósitos**, a nombre del residente.

#### 7. Importación de históricos

Menú **Importar Excel**. El archivo debe tener el formato de la plantilla "Informe de Gastos"; se leen **todas las hojas**.

* **Vista previa:** muestra por hoja la semana, el residente, la obra, el número de gastos y depósitos, los totales, la caja chica y avisos de filas que no se pudieron leer (sin fecha o sin monto). Nada se guarda hasta que pulses **Confirmar importación**.
* **Residente:** se busca por nombre. Si no existe, se crea con un correo `nombre.apellido@ing360.local` y una contraseña temporal que se muestra al terminar: anótala.
* **Obra:** se busca por nombre; si no existe, se crea.
* **Duplicados:** se omite un gasto si ya existe otro del mismo residente con la misma fecha, monto y concepto (y un depósito con la misma fecha, monto y quién deposita). Puedes reimportar un archivo sin duplicar.
* **Semana pasada:** si el residente no tiene movimientos anteriores, el saldo de "semana pasada" del Excel se registra como un depósito de tipo "Saldo inicial / semana anterior" el día anterior a la semana. Si ya tiene historial y el saldo no coincide con el calculado, se muestra un aviso para revisarlo.
* **Categorías y método de pago** se asignan automáticamente (las transferencias y retiros se reconocen por el lugar).
* Importa las semanas **en orden cronológico**, empezando por la más antigua, para que el saldo inicial quede bien.

#### 8. Reportes y exportaciones

Menú **Reportes**. Filtra por fechas, obra, categoría y residente y pulsa **Aplicar**.

* **En pantalla:** ingresos, gastos y balance; tablas por categoría, mes, obra (con % del presupuesto total de la obra) y proveedor (los 15 principales); y presupuesto contra lo real.
* **⬇ Excel completo:** hojas *Resumen*, *Por categoría*, *Por obra*, *Por proveedor*, *Por mes*, *Presupuesto vs real* (si hay presupuestos en el periodo), *Gastos* (detalle) y *Depósitos*. Las tablas tienen filtros y encabezado fijo.
* **⬇ CSV:** el detalle de gastos filtrado.
* **Informe semanal en Excel:** desde **Informe semanal**, por residente y semana.

#### 9. Bitácora

Administración → **Bitácora**. Muestra las **últimas 300 acciones**: inicios de sesión, altas, ediciones (con monto y fecha antes y después), eliminaciones (con el registro completo eliminado), comprobantes adjuntos, importaciones y cambios de presupuesto. Las horas están en **UTC** (en el centro de México hay que restar 6 horas).

#### 10. Respaldos y seguridad

* **Respaldo:** toda la información está en la carpeta `data/` del servidor (`ing360.db`, `comprobantes/` y `secret.key`). Cópiala a diario a otro disco o a la nube, de preferencia con el servidor detenido.
* **Restaurar:** detén el servidor, reemplaza la carpeta `data/` por la copia y vuelve a arrancar.
* **Contraseñas:** cambia la del administrador inicial el primer día y no compartas cuentas. Cada persona debe tener su usuario para que la bitácora sirva.
* **Bajas de personal:** desactiva el usuario el mismo día; su historial se conserva.
* **Acceso desde fuera de la oficina:** publica el sistema solo detrás de HTTPS (ver [Configuración de los requerimientos](#configuración-de-los-requerimientos)).

#### 11. Problemas frecuentes del administrador

| Problema | Qué hacer |
|---|---|
| Un residente olvidó su contraseña | Usuarios → Editar → "Generar nueva contraseña temporal". |
| Olvidé mi contraseña de administrador | Pide a otro administrador que la restablezca. Si eres el único, se requiere apoyo técnico para restablecerla en la base de datos. |
| Un usuario está bloqueado por intentos | Espera 15 minutos; el bloqueo se libera solo. |
| El saldo de un residente no cuadra | Revisa en su Informe semanal las semanas anteriores; busca depósitos sin capturar o gastos duplicados, y consulta la Bitácora. |
| Un gasto quedó en una categoría equivocada | Edítalo y elige la categoría correcta; ajusta las palabras clave para que no vuelva a pasar. |
| "El puerto 3600 ya está en uso" al arrancar | El sistema ya está abierto en otra ventana: entra a http://localhost:3600 o cierra la otra ventana. |
| Los demás equipos no pueden entrar | Verifica la IP del servidor, que esté encendido y que el puerto 3600 esté permitido en el firewall. |

---

## Contribución

¡Las contribuciones son bienvenidas! El flujo de trabajo usa dos branches principales:

* `master`: versión estable en producción. Solo recibe cambios por pull request.
* `develop`: integración de nuevas funciones. Los branches de trabajo salen de aquí.

### Pasos para contribuir

1. **Clona el repositorio** (o haz un *fork* si no eres colaborador):

   ```bash
   git clone https://github.com/Ricardo-Salvador/calculadora-cajachica.git
   cd calculadora-cajachica
   npm install
   ```

2. **Actualiza `develop` y crea un branch nuevo** con un nombre descriptivo:

   ```bash
   git checkout develop
   git pull origin develop
   git checkout -b feature/nombre-de-la-mejora     # o fix/descripcion-del-error
   ```

3. **Haz tus cambios** y verifica que todo pase:

   ```bash
   npm test
   ```

   Si agregas una función, agrega también su prueba en `test/api.test.js`.

4. **Haz commit** con mensajes claros en español:

   ```bash
   git add .
   git commit -m "Agregar filtro por método de pago en reportes"
   ```

5. **Sube tu branch:**

   ```bash
   git push -u origin feature/nombre-de-la-mejora
   ```

6. **Abre el pull request** en GitHub: entra al repositorio, pulsa **Compare & pull request**, elige como destino (*base*) el branch **`develop`**, describe qué cambiaste, por qué y cómo probarlo, y envíalo.
7. **Espera la revisión y el merge:**
   * La integración continua (GitHub Actions) corre las pruebas en Node 22 y 24; deben salir en verde ✅.
   * Un responsable del proyecto revisa el código; si pide cambios, haz nuevos commits en el mismo branch y se agregan solos al pull request.
   * Con las pruebas aprobadas y la revisión aceptada, el responsable hace el **merge** a `develop`.
   * Periódicamente se abre un pull request de `develop` a `master` para liberar una versión estable.
8. **Limpia tu copia local** después del merge:

   ```bash
   git checkout develop
   git pull origin develop
   git branch -d feature/nombre-de-la-mejora
   ```

### Lineamientos

* No subas la carpeta `data/`, contraseñas ni la llave `secret.key`.
* Mantén el estilo del código existente (JavaScript sin frameworks, mensajes al usuario en español).
* Para reportar errores o proponer ideas, abre un *Issue* describiendo los pasos para reproducirlo o la necesidad.

---

## Roadmap

Requerimientos planeados para versiones futuras:

| Prioridad | Requerimiento | Descripción |
|---|---|---|
| Alta | Base de datos PostgreSQL | Opción de usar PostgreSQL para desplegar en la nube (Heroku, Render) sin perder datos. |
| Alta | Almacenamiento de comprobantes en la nube | Guardar fotos y PDF en S3, Cloudinary o Google Drive. |
| Alta | Despliegue con HTTPS | Cookie `Secure` y guía de despliegue con dominio y certificado. |
| Alta | Flujo de aprobación | El administrador revisa y aprueba o rechaza cada informe semanal antes de reembolsar. |
| Media | Lectura de CFDI | Cargar el XML de la factura para llenar RFC, monto y folio fiscal, y validarlo ante el SAT. |
| Media | OCR de tickets | Leer el monto y el proveedor desde la foto del ticket. |
| Media | Notificaciones | Correo o WhatsApp cuando un presupuesto llegue al 80 % o se exceda, o falte el informe semanal. |
| Media | Aplicación móvil instalable (PWA) | Funcionamiento sin conexión en obra y sincronización al recuperar la señal. |
| Media | Exportación a PDF | Informe semanal y reportes en PDF firmados. |
| Baja | Multiempresa | Varias empresas o centros de costo en la misma instalación. |
| Baja | Integración contable | Exportar pólizas a CONTPAQi, Aspel u otros sistemas contables. |
| Baja | Recuperación de contraseña por correo | Sin intervención del administrador. |
| Baja | Wiki y manual con capturas | Documentación ampliada en la Wiki del repositorio o en ReadTheDocs. |

---

**Licencia:** pendiente de definir por el propietario del repositorio.
**Contacto:** abre un *Issue* en el repositorio.
