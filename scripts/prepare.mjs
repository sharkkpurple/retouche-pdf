// Copie les moteurs dans public/ et prépare l'archive du code source (obligation de la licence AGPL de MuPDF).
import fs from 'node:fs'; import path from 'node:path'; import { gzipSync } from 'node:zlib'; import { zipSync } from 'fflate'
const nm = 'node_modules/', out = p => { fs.mkdirSync(path.dirname('public/' + p), { recursive: true }); return 'public/' + p }
fs.writeFileSync(out('moteur/mupdf.bin'), gzipSync(fs.readFileSync(nm + 'mupdf/dist/mupdf-wasm.wasm'), { level: 9 }))
fs.copyFileSync(nm + 'tesseract.js/dist/worker.min.js', out('ocr/worker.min.js'))
for (const f of ['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm']) fs.copyFileSync(`${nm}tesseract.js-core/${f}.wasm.js`, out(`ocr/${f}.wasm.js`))
for (const l of ['fra', 'eng']) fs.copyFileSync(`${nm}@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, out(`ocr/${l}.traineddata.gz`))
const pk = p => JSON.parse(fs.readFileSync(`${nm}${p}/package.json`)), lic = p => { const f = fs.readdirSync(nm + p).find(x => /^licen[sc]e/i.test(x)); return f ? fs.readFileSync(`${nm}${p}/${f}`, 'utf8') : '' }
const deps = ['mupdf', '@cantoo/pdf-lib', '@cantoo/fontkit', 'preact', 'lucide-preact', 'fflate', 'tesseract.js', 'tesseract.js-core', '@fontsource-variable/hanken-grotesk']
fs.writeFileSync(out('licences.txt'), `Retouche PDF est distribué sous licence GNU AGPL v3. Son code source complet : source.zip\n\nPolices : Liberation, Carlito, Great Vibes, Sacramento, Mrs Saint Delafield (SIL Open Font License 1.1), Homemade Apple (Apache 2.0).\n\n` + deps.map(d => `${'='.repeat(70)}\n${d} ${pk(d).version} (${pk(d).license})\n${'='.repeat(70)}\n${lic(d)}`).join('\n\n'))
const zip = {}; const add = p => fs.statSync(p).isDirectory() ? fs.readdirSync(p).forEach(f => add(p + '/' + f)) : (zip[p] = new Uint8Array(fs.readFileSync(p)))
for (const p of ['src', 'scripts', 'tests', 'index.html', 'vite.config.js', 'package.json', 'package-lock.json', 'README.md', 'public/fonts', 'public/icone.svg', 'public/_headers']) if (fs.existsSync(p)) add(p)
fs.writeFileSync('public/source.zip', zipSync(zip))
