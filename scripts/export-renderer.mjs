// Wraps dist-renderer/renderer.html as a TypeScript module the app can import:
//   node scripts/export-renderer.mjs ../ndc-fresh/src/badge/renderer/rendererHtml.ts
import fs from 'node:fs'
const out = process.argv[2]
if (!out) throw new Error('usage: node scripts/export-renderer.mjs <output.ts>')
const html = fs.readFileSync('dist-renderer/renderer.html', 'utf8')
fs.writeFileSync(out, `// Generated from the badge-buddy repo (npx vite build -c vite.renderer.config.ts &&\n// node scripts/export-renderer.mjs). Do not edit by hand.\n/* eslint-disable */\nexport const RENDERER_HTML = ${JSON.stringify(html)};\n`)
console.log('wrote', out, Math.round(html.length / 1024), 'KB')
