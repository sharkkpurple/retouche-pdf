import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
// MuPDF est servi compressé depuis moteur/mupdf.bin : on retire la copie brute que le bundler ajouterait.
const slim = { name: 'mupdf-sans-copie', enforce: 'pre', transform(code, id) {
  if (id.includes('mupdf-wasm.js')) return code.replace(/new URL\(\s*["']mupdf-wasm\.wasm["']\s*,\s*import\.meta\.url\s*\)/g, 'new URL("about:blank")')
  if (id.endsWith('dist/mupdf.js')) return code.replace('await import("node:fs")', 'null')
} }
// Le navigateur refuse tout échange avec un autre site : même un PDF piégé ne pourrait rien envoyer.
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self'; font-src 'self' blob: data:; frame-src blob:; form-action 'none'; base-uri 'none'"
const guard = { name: 'securite', apply: 'build', transformIndexHtml: { order: 'post', handler: html => html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${CSP}">\n<meta name="referrer" content="no-referrer">`) } }
export default defineConfig({ base: './', plugins: [slim, preact(), guard], build: { target: 'es2022', chunkSizeWarningLimit: 2000, modulePreload: { polyfill: false } }, worker: { format: 'es', plugins: () => [slim] }, server: { host: '127.0.0.1' } })
