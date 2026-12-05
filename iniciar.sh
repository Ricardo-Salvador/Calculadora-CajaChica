#!/bin/sh
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
(sleep 2; (xdg-open http://localhost:3600 || open http://localhost:3600) >/dev/null 2>&1) &
npm start
