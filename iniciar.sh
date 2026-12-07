#!/bin/sh
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "No se encontró Node.js. Instala la versión LTS desde https://nodejs.org"; exit 1; }
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)" || { echo "Se necesita Node.js 22.5 o superior (tienes $(node --version))."; exit 1; }
[ -d node_modules/express ] || npm install || exit 1
ING360_OPEN=1 npm start
