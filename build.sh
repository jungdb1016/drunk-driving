#!/bin/bash
# src/ 의 모듈(원본)을 js/app.js 하나로 묶습니다. (three.js 포함)
# 필요: Node.js.  사용: bash build.sh
cd "$(dirname "$0")"
[ -d node_modules/three ] || npm i --no-save three@0.160.0 esbuild@0.28 >/dev/null
npx esbuild src/main.js --bundle --format=iife --target=es2020 --minify --legal-comments=none \
  --define:import.meta.url=window.__ddJs --outfile=js/app.js
