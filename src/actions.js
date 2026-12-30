// Actions sur le document : ouverture, fusion, export, recherche, reconnaissance de texte.
import { S, assets, call, set, bump, commit, toast, busy, uid, newPage, resetDoc, fit, addObj, finishEdit, DEF } from './store.js'
import { layout, ensureFont, fileOf, measure, baseline0, css } from './text.js'
import { dispSize, s2d, pt, rotV, rectT, inv, remap } from './geom.js'
import { zipSync, strToU8 } from 'fflate'

export const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })
export const size = n => n < 1024 * 1024 ? `${nf.format(Math.max(1, Math.round(n / 1024)))} Ko` : `${nf.format(n / 1048576)} Mo`
export function pick(accept, multiple) {
  return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple; i.style.display = 'none'; document.body.append(i); i.onchange = () => { ok([...i.files]); i.remove() }; i.oncancel = () => { ok([]); i.remove() }; i.click() })
}
export const ACCEPT = '.pdf,application/pdf,image/png,image/jpeg,image/webp,image/gif,image/bmp'
const isPdf = async f => { const h = new Uint8Array(await f.slice(0, 1024).arrayBuffer()); return new TextDecoder('latin1').decode(h).includes('%PDF-') }

/** Normalise une image : orientation EXIF appliquée, format lisible par le PDF. */
export async function readImage(file, { max = 3600, clean = false } = {}) {
  let bm; try { bm = await createImageBitmap(file) } catch { throw { code: 'image' } }
  const s = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement('canvas'); c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s)
  const x = c.getContext('2d', { willReadFrequently: clean }); x.drawImage(bm, 0, 0, c.width, c.height); bm.close()
  if (clean) { const d = x.getImageData(0, 0, c.width, c.height), a = d.data; for (let i = 0; i < a.length; i += 4) { const m = Math.min(a[i], a[i + 1], a[i + 2]); if (m > 215) a[i + 3] = 0; else if (m > 150) a[i + 3] = Math.min(a[i + 3], (215 - m) / 65 * 255) } x.putImageData(d, 0, 0) }
  const mime = file.type === 'image/jpeg' && !clean ? 'image/jpeg' : 'image/png', b = await new Promise(r => c.toBlob(r, mime, .92))
  return { bytes: new Uint8Array(await b.arrayBuffer()), mime, w: c.width, h: c.height }
}
export function addAsset(im) { const id = uid(); assets[id] = { ...im, url: URL.createObjectURL(new Blob([im.bytes], { type: im.mime })) }; return id }

const askPassword = (name, code) => new Promise(ok => set({ dialog: { type: 'password', id: uid(), name, code, ok: v => { set({ dialog: null }); ok(v) } } }))
async function withPassword(name, run) {
  let password, label = S.busy
  for (;;) try { return await run(password) } catch (e) {
    if (!['password', 'badpassword', 'owner'].includes(e?.code)) throw e
    S.busy = null; password = await askPassword(name, e.code); if (password == null) return null; S.busy = label; bump()
  }
}
/** Lit un fichier et l'ouvre ou l'ajoute. Renvoie les pages créées, ou null si abandon. */
async function ingest(file, mode) {
  if (await isPdf(file)) return withPassword(file.name, async password => call(mode, { bytes: new Uint8Array(await file.arrayBuffer()), password }))
  if (!/^image\//.test(file.type)) { toast(`« ${file.name} » n’est ni un PDF ni une image.`, 'error'); return null }
  const im = await readImage(file).catch(() => null)
  if (!im) { toast(`L’image « ${file.name} » n’a pas pu être lue. Essayez en PNG ou en JPG.`, 'error'); return null }
  return call(mode, { bytes: im.bytes, kind: 'image' })
}
export const openFiles = (files, then) => files.length && busy('Ouverture du document…', async () => {
  let started = false, flat = false
  for (const f of files) {
    const r = await ingest(f, started ? 'append' : 'open').catch(e => { if (e?.code === 'corrupt' || e?.code === 'empty') { toast(`« ${f.name} » est endommagé ou vide.`, 'error'); return null } throw e })
    if (!r) continue
    flat ||= r.flattened
    if (!started) { resetDoc(); started = true; S.doc = { ...S.doc, name: f.name.replace(/\.[^.]+$/, ''), meta: r.meta, pages: r.pages.map(newPage) } } else S.doc = { ...S.doc, pages: [...S.doc.pages, ...r.pages.map(newPage)] }
  }
  if (!started) return
  S.widgets = await call('widgets', {}); set({ open: true, dirty: files.length > 1 }); if (flat) flatNote()
  await Promise.all(['LiberationSans-Regular', 'LiberationSans-Bold'].map(ensureFont)).catch(() => {}); then?.()
})
const flatNote = () => toast('Les champs des PDF ajoutés ont été figés : leur contenu reste visible, mais n’est plus modifiable.')
export const openBlank = () => busy('Création…', async () => { const r = await call('open', { kind: 'blank' }); resetDoc(); S.doc = { ...S.doc, name: 'document', meta: r.meta, pages: r.pages.map(newPage) }; S.widgets = {}; set({ open: true }) })
export const openSample = then => busy('Ouverture de l’exemple…', async () => {
  const b = await fetch(new URL('exemple.pdf', document.baseURI)).then(r => r.arrayBuffer()), r = await call('open', { bytes: new Uint8Array(b) })
  resetDoc(); S.doc = { ...S.doc, name: 'exemple', meta: r.meta, pages: r.pages.map(newPage) }; S.widgets = await call('widgets', {}); await Promise.all(['LiberationSans-Regular', 'LiberationSans-Bold'].map(ensureFont)).catch(() => {}); set({ open: true }); then?.()
})
const insertAt = () => { const t = S.picked.length ? Math.max(...S.picked.map(i => S.doc.pages.findIndex(p => p.id === i))) : S.cur; return t + 1 }
export const appendFiles = (files, at = insertAt()) => files.length && busy('Ajout des pages…', async () => {
  const add = []; let flat = false
  for (const f of files) { const r = await ingest(f, 'append'); if (r) { add.push(...r.pages.map(newPage)); flat ||= r.flattened } }
  if (!add.length) return
  commit(d => ({ ...d, pages: [...d.pages.slice(0, at), ...add, ...d.pages.slice(at)] })); set({ picked: [], cur: at }); goto(at)
  toast(add.length > 1 ? `${add.length} pages ajoutées` : 'Page ajoutée'); if (flat) flatNote()
})
export const addBlank = async () => { const at = insertAt(), { w, h } = dispSize(S.doc.pages[at - 1]), r = await call('append', { kind: 'blank', w, h }); commit(d => ({ ...d, pages: [...d.pages.slice(0, at), newPage(r.pages[0]), ...d.pages.slice(at)] })); set({ picked: [], cur: at }); goto(at) }
export const goto = i => requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(`[data-page="${S.doc.pages[i]?.id}"]`)?.scrollIntoView({ block: 'start' })))

// ---------- Placement au centre de la vue
export function viewCenter() {
  const v = document.querySelector('.stage'), el = document.querySelector(`[data-page="${S.doc.pages[S.cur].id}"] .sheet`); const { w, h } = dispSize(S.doc.pages[S.cur])
  if (!el) return [w / 2, h / 2]
  const a = v.getBoundingClientRect(), b = el.getBoundingClientRect(), k = w / b.width
  return [w / 2, Math.max(60, Math.min(h - 60, (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2 * k - b.top * k))]
}
/** Page la plus visible : c'est là qu'on pose un nouvel élément. */
export function seenPage() { const v = document.querySelector('.stage')?.getBoundingClientRect(); let bi = S.cur, ba = 0; if (v) document.querySelectorAll('[data-page]').forEach((e, i) => { const r = e.getBoundingClientRect(), a = Math.min(r.bottom, v.bottom) - Math.max(r.top, v.top); if (a > ba + 1) { ba = a; bi = i } }); S.cur = bi }
export async function placeImage(im, maxW = .5, sign) {
  seenPage()
  const asset = addAsset(im), pid = S.doc.pages[S.cur].id, pg = dispSize(S.doc.pages[S.cur]), s = Math.min(pg.w * maxW / im.w, pg.h * .5 / im.h, .75), w = im.w * s, h = im.h * s, [x, y] = viewCenter()
  const spot = sign && await signSpot(S.doc.pages[S.cur], w, h).catch(() => null), o = { id: uid(), type: 'image', asset, x: x - w / 2, y: Math.max(8, Math.min(pg.h - h - 8, y - h / 2)), w, h, rot: 0, opacity: 1, ...spot }
  addObj(pid, o); set({ sel: [o.id], tool: 'select', panel: null })
  if (spot) requestAnimationFrame(() => document.querySelector(`[data-obj="${o.id}"]`)?.scrollIntoView({ block: 'nearest' }))
}
export async function addImages(files) { for (const f of files) { const im = await readImage(f).catch(() => null); im ? placeImage(im) : toast(`L’image « ${f.name} » n’a pas pu être lue. Essayez en PNG ou en JPG.`, 'error') } }

// ---------- Texte existant
const textCache = new Map()
const readPage = p => { const k = p.src + JSON.stringify(p.removals); if (!textCache.has(k) || textCache.get(k).doc !== S.widgets) { textCache.set(k, { doc: S.widgets, v: call('text', { src: p.src, rem: p.removals }) }); if (textCache.size > 400) textCache.delete(textCache.keys().next().value) } return textCache.get(k).v }
export const linesOf = async p => { const { lines: l } = await readPage(p); return p.ocr ? [...l, ...p.ocr.map(o => ({ ...o, ocr: true }))] : l }
/** Annotations déjà présentes dans le PDF : réponses tapées, signatures, surlignages d'un autre logiciel. */
export const annotsOf = async p => (await readPage(p)).annots
const shapeCache = new Map()
/** Cases et lignes repérées par l'analyse de la page. */
export const shapesOf = p => { const k = p.src + JSON.stringify(p.removals), c = shapeCache.get(k); if (c?.doc === S.widgets) return c.v; const v = call('shapes', { src: p.src, rem: p.removals }); shapeCache.set(k, { doc: S.widgets, v }); if (shapeCache.size > 400) shapeCache.delete(shapeCache.keys().next().value); return v }
/** Style et ligne de base pour écrire au point p : s'aligne sur le texte voisin, sinon sur la ligne à remplir. */
export async function writeSpot(page, p) {
  const M = s2d(page), [all, { rules }] = await Promise.all([linesOf(page), shapesOf(page).catch(() => ({ rules: [] }))])
  const flat = all.filter(l => l.annot == null && l.chars.length > 1).map(l => { const d = rotV(l.dir[0], l.dir[1], page.rot); return { ...l, r: rectT(M, l), base: pt(M, l.ox, l.oy)[1], ok: d[0] > .99 } }).filter(l => l.ok)
  const sizes = flat.flatMap(l => Array(Math.min(80, l.chars.length)).fill(l.size)).sort((a, b) => a - b), body = Math.max(7, Math.min(16, sizes[sizes.length >> 1] || 0)) || null, clip = v => Math.max(7, Math.min(16, v))
  const rule = rules.map(q => rectT(M, q)).filter(q => q.w > q.h && p[0] > q.x - 4 && p[0] < q.x + q.w + 4 && q.y > p[1] - 4 && q.y - p[1] < 18).sort((a, b) => Math.abs(a.y - p[1]) - Math.abs(b.y - p[1]))[0]
  const row = flat.filter(l => p[1] > l.r.y - 2 && p[1] < l.r.y + l.r.h + 2).map(l => ({ l, d: Math.max(l.r.x - p[0], 0, p[0] - l.r.x - l.r.w) })).filter(q => q.d < 260).sort((a, b) => a.d - b.d)[0]?.l
  if (row) return { size: clip(row.size), base: row.base, x: p[0] < row.r.x + row.r.w + 3 && p[0] > row.r.x + row.r.w * .6 ? row.r.x + row.r.w + 4 : p[0] }
  if (rule) return { size: body || 11, base: rule.y - 2.5, x: Math.max(p[0], rule.x + 2) }
  return { size: body }
}
/** Où poser une signature : champ prévu, mention « Signature », sinon l'endroit libre le plus proche du centre. */
async function signSpot(page, w, h) {
  const M = s2d(page), D = dispSize(page), c = viewCenter(), field = (S.widgets[page.src] || []).find(f => f.type === 'signature'), all = (await linesOf(page)).map(l => ({ ...rectT(M, l), t: l.text }))
  if (field) { const r = rectT(M, field), s = Math.min(r.w / w, r.h / h, 1); return { x: r.x + (r.w - w * s) / 2, y: r.y + (r.h - h * s) / 2, w: w * s, h: h * s } }
  const busyAt = r => all.filter(l => l.x < r.x + r.w && l.x + l.w > r.x && l.y + 1 < r.y + r.h && l.y + l.h - 1 > r.y).length + (S.doc.objs[page.id] || []).filter(o => o.x < r.x + r.w && o.x + o.w > r.x && o.y < r.y + r.h && o.y + o.h > r.y).length
  const inside = r => r.x >= 4 && r.y >= 4 && r.x + r.w <= D.w - 4 && r.y + r.h <= D.h - 4
  for (const l of all.filter(l => /signature|signed|unterschrift|firma\b/i.test(l.t) && l.t.length < 45).sort((a, b) => Math.abs(a.y - c[1]) - Math.abs(b.y - c[1]))) for (const k of [1, .75, .55]) {
    const W = w * k, H = h * k, x = Math.max(8, Math.min(D.w - W - 8, l.x)); for (const r of [{ x, y: l.y + l.h + 2, w: W, h: H }, { x: l.x + l.w + 6, y: l.y + l.h / 2 - H / 2, w: W, h: H }]) if (inside(r) && !busyAt(r)) return r
  }
  let best = { x: (D.w - w) / 2, y: Math.max(8, Math.min(D.h - h - 8, c[1] - h / 2)), w, h }, n = busyAt(best); const y0 = best.y
  for (let d = 10; n && d < 260; d += 10) for (const s of [1, -1]) { const r = { ...best, y: y0 + s * d }, m = busyAt(r); if (inside(r) && m < n) { best = r; n = m } }
  return best
}
export const removeAnnot = a => { commit(d => ({ ...d, pages: d.pages.map(p => p.id === a.pid ? { ...p, removals: [...p.removals, { mode: 'annot', k: a.k }] } : p) })); set({ annot: null }) }
/** Toutes les lignes d'une même annotation vont ensemble. */
const mates = (l, all) => l.annot != null ? all.filter(x => x.annot === l.annot) : [l]
const removalOf = l => {
  if (l.annot != null) return [{ mode: 'annot', k: l.annot }]
  if (l.ocr) return [{ mode: 'area', x: l.x - 1, y: l.y - 1, w: l.w + 2, h: l.h + 2 }]
  const [dx, dy] = l.dir
  if (Math.abs(dy) < .01) { const cw = Math.min(1, l.w * .1); return [{ mode: 'text', x: l.x + cw, y: l.y + l.h * .45, w: Math.max(.5, l.w - 2 * cw), h: Math.max(.5, l.h * .1) }] }
  if (Math.abs(dx) < .01) { const ch = Math.min(1, l.h * .1); return [{ mode: 'text', x: l.x + l.w * .45, y: l.y + ch, w: Math.max(.5, l.w * .1), h: Math.max(.5, l.h - 2 * ch) }] }
  return l.chars.filter(c => c[0].trim()).map(c => ({ mode: 'text', x: (c[1] + c[3]) / 2 - .4, y: (c[2] + c[4]) / 2 - .4, w: .8, h: .8 }))
}
/** Transforme une ou plusieurs lignes du PDF en bloc de texte modifiable, au même endroit et au même style. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/
export async function lineToObj(page, ls, bg) {
  let l = ls[0]
  if (l.text.includes('\ufffd')) { ls = ls.map(x => ({ ...x, blur: true, text: x.text.replace(/\ufffd+/g, ' ').trim() })); l = ls[0] } // Police sans table de caractères.
  const base = { ...DEF.text, id: uid(), type: 'text', font: l.family, bold: l.bold, italic: l.italic, size: +l.size.toFixed(2), color: l.color, text: l.text, wrap: false, spacing: 0, w: 1, h: 1, x: 0, y: 0, src: true }
  await ensureFont(base)
  const n = [...l.text].length, gap = (l.len - measure(base, l.text)) / Math.max(1, n - 1); base.spacing = Math.max(-.08 * l.size, Math.min(.12 * l.size, gap)); if (Math.abs(base.spacing) < .01 || l.blur || RTL.test(l.text)) base.spacing = 0
  if (l.ocr && bg) { base.bg = bg; base.pad = 1 }
  if (ls.length > 1) {
    base.text = ls.map(x => x.text).join(l.annot != null ? '\n' : ' '); base.wrap = l.annot == null; base.w = Math.max(...ls.map(x => x.len)) + l.size * .35
    base.lh = Math.max(.9, Math.min(3, Math.hypot(ls[1].ox - l.ox, ls[1].oy - l.oy) / l.size)); base.spacing = 0
  }
  if (RTL.test(l.text) && Math.abs(l.dir[1]) < .01) { base.align = 'right'; base.wrap = true; base.w = Math.max(l.w * 1.5, measure(base, base.text) * 1.05); l = { ...l, dir: [1, 0], ox: l.x + l.w - base.w } }
  const L = layout(base), o = { ...base, w: L.w, h: L.h }, S0 = s2d(page), [bx, by] = pt(S0, l.ox, l.oy)
  o.rot = ((Math.round(Math.atan2(l.dir[1], l.dir[0]) * 1800 / Math.PI) / 10 + page.rot) % 360 + 360) % 360
  const [vx, vy] = rotV(-o.w / 2 + (o.pad || 0), (o.pad || 0) + baseline0(o) - o.h / 2, o.rot)
  o.x = bx - vx - o.w / 2; o.y = by - vy - o.h / 2
  return o
}
const paragraph = (all, l) => {
  const same = all.filter(x => x.block === l.block && !x.ocr && x.annot == null && Math.abs(x.size - l.size) < .3 && x.bold === l.bold && Math.abs(x.dir[0] - l.dir[0]) < .01); const i = same.indexOf(l); let a = i, b = i
  const near = (p, q) => { const g = Math.hypot(q.ox - p.ox, q.oy - p.oy); return g < l.size * 2.1 && g > l.size * .7 && Math.abs((q.ox - p.ox) * l.dir[0] + (q.oy - p.oy) * l.dir[1]) < l.size * 1.5 }
  while (a > 0 && near(same[a - 1], same[a])) a--; while (b < same.length - 1 && near(same[b], same[b + 1])) b++
  return same.slice(a, b + 1)
}
export async function editLine(page, line, all, bg) {
  const ls = line.annot != null ? mates(line, all) : S.style.edit.scope === 'para' && !line.ocr ? paragraph(all, line) : [line]
  let o; try { o = await lineToObj(page, ls, bg) } catch { return toast('La police n’a pas pu être chargée. Vérifiez votre connexion, puis réessayez.', 'error') }
  addObj(page.id, o, d => ({ pages: d.pages.map(p => p.id === page.id ? { ...p, removals: [...p.removals, ...ls.flatMap(removalOf)], ...(line.ocr ? { ocr: p.ocr.filter(x => x.id !== line.id) } : {}) } : p) }), 'type' + o.id)
  set({ sel: [o.id], panel: null, editing: { id: o.id, fresh: true, text: o.text, mark: S.past.length } })
}
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘]/g, "'")
export async function search(q) {
  if (!q.trim()) return set({ hits: null })
  const n = norm(q), hits = []
  for (const [i, p] of S.doc.pages.entries()) {
    for (const l of await linesOf(p)) {
      const map = [], hay = l.chars.map((c, k) => { const v = norm(c[0]) || ''; for (const _ of v) map.push(k); return v }).join('')
      for (let k = hay.indexOf(n); k >= 0; k = hay.indexOf(n, k + n.length)) {
        const cs = l.chars.slice(map[k], map[k + n.length - 1] + 1); hits.push({ i, pid: p.id, line: l, text: l.text, rect: { x: Math.min(...cs.map(c => c[1])), y: Math.min(...cs.map(c => c[2])), w: Math.max(...cs.map(c => c[3])) - Math.min(...cs.map(c => c[1])), h: Math.max(...cs.map(c => c[4])) - Math.min(...cs.map(c => c[2])) } })
      }
    }
    for (const o of S.doc.objs[p.id] || []) if (o.type === 'text' && norm(o.text).includes(n)) hits.push({ i, pid: p.id, obj: o.id, text: o.text })
  }
  set({ hits: { q, list: hits, at: 0 } }); if (hits[0]) showHit(0)
}
export function showHit(k) { const h = S.hits.list[k]; set({ hits: { ...S.hits, at: k }, cur: h.i }); requestAnimationFrame(() => requestAnimationFrame(() => (document.querySelector('.hit.on') || document.querySelector(`[data-page="${h.pid}"]`))?.scrollIntoView({ block: 'center' }))) }
const reAll = q => new RegExp([...q].map(c => { const b = norm(c); return /[a-z]/.test(b) ? `[${b}${b.toUpperCase()}\u00c0-\u017f]` : /['’]/.test(c) ? "['’‘]" : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') }).join(''), 'g')
const swap = (t, q, r) => t.replace(reAll(q), m => norm(m) === norm(q) ? r : m)
export const replaceAll = (q, r) => busy('Remplacement…', async () => {
  const lines = new Map(), objs = new Set(); S.hits.list.forEach(h => h.obj ? objs.add(h.obj) : lines.set(h.line, h.pid)); const add = {}, rem = {}, ocr = new Set()
  const seen = new Set()
  for (const [l, pid] of lines) { const p = S.doc.pages.find(x => x.id === pid); if (l.annot != null) { const k = pid + l.annot; if (seen.has(k)) continue; seen.add(k) } const o = await lineToObj(p, mates(l, await linesOf(p)), l.ocr ? '#ffffff' : null); (add[pid] ||= []).push(fit({ ...o, text: swap(o.text, q, r) })); (rem[pid] ||= []).push(...removalOf(l)); if (l.ocr) ocr.add(l.id) }
  const n = S.hits.list.length
  commit(d => ({ ...d, pages: d.pages.map(p => rem[p.id] ? { ...p, removals: [...p.removals, ...rem[p.id]], ...(p.ocr ? { ocr: p.ocr.filter(x => !ocr.has(x.id)) } : {}) } : p), objs: Object.fromEntries([...new Set([...Object.keys(d.objs), ...Object.keys(add)])].map(k => [k, [...(d.objs[k] || []).map(o => objs.has(o.id) ? fit({ ...o, text: swap(o.text, q, r) }) : o), ...(add[k] || [])]])) }))
  set({ hits: null }); toast(n > 1 ? `${n} remplacements effectués` : 'Remplacement effectué', 'info')
})

// ---------- Habillage : filigrane, numéros, en-tête, pied de page
export function decoObjs(page, i, total, deco) {
  const out = [], { w, h } = dispSize(page), day = new Date().toLocaleDateString('fr-FR')
  const fill = s => s.replace(/\{page\}/g, i + (deco.numbers?.start ?? 1)).replace(/\{total\}/g, total + (deco.numbers?.start ?? 1) - 1).replace(/\{date\}/g, day)
  const mk = (id, text, o, pos) => { if (!text.trim()) return; const b = { ...DEF.text, id: 'deco-' + id, type: 'text', x: 0, y: 0, w: 1, h: 1, rot: 0, ...o, text: fill(text) }, L = layout(b); pos(b, L); out.push({ ...b, w: L.w, h: L.h }) }
  const wm = deco.watermark
  if (wm?.text) { mk('wm', wm.text, { size: wm.size, color: wm.color, opacity: wm.opacity, bold: true, rot: wm.angle }, (b, L) => { b.x = (w - L.w) / 2; b.y = (h - L.h) / 2 }) }
  const nb = deco.numbers && !(deco.numbers.skipFirst && i === 0) ? deco.numbers : null
  // Numéro et texte au même endroit : le texte se décale d'une ligne vers l'intérieur.
  const gap = (v, a) => nb && nb.pos === `${v}-${a}` ? nb.size * 1.2 + 3 : 0
  const edge = (v, a, g = 0) => (b, L) => { b.x = a === 'left' ? 36 : a === 'right' ? w - 36 - L.w : (w - L.w) / 2; b.y = v === 'top' ? 20 + g : h - 20 - L.h - g }
  if (deco.header?.text) mk('head', deco.header.text, { size: 9, color: '#4a4f59' }, edge('top', deco.header.align, gap('top', deco.header.align)))
  if (deco.footer?.text) mk('foot', deco.footer.text, { size: 9, color: '#4a4f59' }, edge('bottom', deco.footer.align, gap('bottom', deco.footer.align)))
  if (nb) mk('num', nb.format, { size: nb.size, color: '#1b1d22' }, edge(...nb.pos.split('-')))
  return out
}

// ---------- Export
async function rasterText(o) { // Caractères absents des polices : le bloc devient une image nette.
  const k = 4, c = document.createElement('canvas'); c.width = Math.ceil(o.w * k); c.height = Math.ceil(o.h * k); const x = c.getContext('2d'); x.scale(k, k); x.font = `${o.size}px ${css(o.file)}, sans-serif`; x.fillStyle = o.color
  if (o.bg) { x.fillStyle = o.bg; x.fillRect(0, 0, o.w, o.h); x.fillStyle = o.color } for (const l of o.layout.lines) x.fillText(l.t, l.x, l.y)
  const b = await new Promise(r => c.toBlob(r)); return addAsset({ bytes: new Uint8Array(await b.arrayBuffer()), mime: 'image/png', w: c.width, h: c.height })
}
export async function build({ ids, flatten, compress, password } = {}) {
  finishEdit()
  const d = S.doc, all = d.pages, list = ids ? all.filter(p => ids.includes(p.id)) : all, used = {}, chars = {}
  const pages = []
  for (const p of list) {
    const objs = [], rem = [...p.removals]
    const deco = decoObjs(p, all.indexOf(p), all.length, d.deco)
    for (const o of [...(d.objs[p.id] || []), ...deco]) {
      if (o.type === 'redact') { const m = inv(s2d(p)); rem.push({ mode: 'area', ...rectT(m, o) }) }
      if (o.type === 'text') { await ensureFont(o); const file = fileOf(o); (chars[file] ||= new Set()); for (const c of o.text) chars[file].add(c); objs.push({ ...o, file, layout: layout(o) }) } else objs.push(o)
    }
    pages.push({ src: p.src, w: p.w, h: p.h, rot: p.rot, crop: p.crop, rem, objs, ocr: p.ocr })
  }
  for (const [file, set] of Object.entries(chars)) {
    const miss = await call('coverage', { file, text: [...set].join('') }); if (!miss.length && ![...set].some(c => RTL.test(c))) continue
    for (const p of pages) p.objs = await Promise.all(p.objs.map(async o => o.type === 'text' && o.file === file && (RTL.test(o.text) || miss.some(c => o.text.includes(c))) ? { ...o, type: 'image', asset: await rasterText(o) } : o))
  }
  pages.forEach(p => p.objs.forEach(o => { if (o.asset) used[o.asset] = { bytes: assets[o.asset].bytes, mime: assets[o.asset].mime } }))
  let { bytes, matrices, hidden } = await call('prepare', { pages, form: d.form, flatten })
  if (pages.some(p => p.objs.length || p.ocr?.length)) bytes = await call('draw', { bytes, pages, matrices, assets: used })
  return call('finish', { bytes, compress, password, meta: d.meta, hidden })
}
// Certains hébergeurs affichent le site dans un cadre qui bloque téléchargements et impression, et fournissent leur propre enregistrement.
export const framed = typeof window !== 'undefined' && !!window.claude?.use
const saver = framed ? window.claude.use('downloads').catch(() => null) : null
/** Enregistre un fichier. Lève { code: 'refus' } si la personne annule, { code: 'cadre' } si c'est impossible ici. */
export async function save(bytes, name, mime = 'application/pdf') {
  const blob = new Blob([bytes], { type: mime })
  if (framed) {
    const d = await saver; if (!d) throw { code: 'cadre' }
    try { await d.save({ filename: name, data: blob }) } catch (e) { throw { code: e?.code === 'declined' ? 'refus' : e?.code === 'rate_limited' ? 'attente' : 'cadre' } }
    return
  }
  const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 600000)
  return offer(blob, name, mime)
}
/** Sur téléphone et tablette : propose aussi le menu de partage du système (Fichiers, Mail, messagerie…), utile quand l'application bloque les téléchargements. */
const offer = (blob, name, mime) => {
  if (!matchMedia('(pointer: coarse)').matches) return
  const file = new File([blob], name, { type: mime }); try { if (!navigator.canShare?.({ files: [file] })) return } catch { return }
  return { long: true, label: 'Partager', run: () => navigator.share({ files: [file] }).catch(e => { if (e?.name !== 'AbortError') toast('Le partage n’a pas fonctionné sur cet appareil.', 'error') }) }
}
export const saveOwn = file => busy('Préparation du fichier…', async () => save(await fetch(new URL(file, document.baseURI)).then(r => r.arrayBuffer()), file, 'application/octet-stream'))
const fname = () => (S.doc.name || 'document').replace(/[\\/:*?"<>|]/g, '-').trim() || 'document'
export const download = (opt = {}, suffix = '') => busy(opt.compress ? 'Compression…' : 'Préparation du PDF…', async () => {
  const ref = opt.compress ? (await build({ ...opt, compress: null })).length : 0, b = await build(opt)
  const more = await save(b, `${fname()}${suffix}.pdf`); if (!opt.ids) S.dirty = false
  toast(opt.compress ? (b.length < ref * .97 ? `PDF compressé : ${size(ref)} → ${size(b.length)}` : `Ce PDF était déjà léger (${size(b.length)}) : la compression n’a presque rien changé.`) : opt.password ? 'PDF protégé téléchargé. Conservez bien le mot de passe : il est impossible à retrouver.' : `PDF téléchargé (${size(b.length)})`, 'info', more)
})
export const splitAll = () => busy('Découpage…', async () => { const z = {}, n = String(S.doc.pages.length).length; for (const [i, p] of S.doc.pages.entries()) { S.busy = `Découpage : page ${i + 1} sur ${S.doc.pages.length}`; bump(); z[`${fname()}-page-${String(i + 1).padStart(n, '0')}.pdf`] = await build({ ids: [p.id] }) } await save(zipSync(z, { level: 0 }), `${fname()}-pages.zip`, 'application/zip'); toast(`${S.doc.pages.length} fichiers réunis dans une archive ZIP`) })
export const exportImages = (format, dpi) => busy('Conversion en images…', async () => {
  const b = await build(), n = S.doc.pages.length, z = {}, ext = format === 'png' ? 'png' : 'jpg'
  for (let i = 0; i < n; i++) { S.busy = `Conversion : page ${i + 1} sur ${n}`; bump(); z[`${fname()}-${String(i + 1).padStart(String(n).length, '0')}.${ext}`] = await call('raster', { bytes: b, dpi, format, index: i }) }
  const k = Object.keys(z); const more = n === 1 ? await save(z[k[0]], k[0], format === 'png' ? 'image/png' : 'image/jpeg') : await save(zipSync(z, { level: 0 }), `${fname()}-images.zip`, 'application/zip'); toast(n > 1 ? `${n} images réunies dans une archive ZIP` : 'Image téléchargée', 'info', more)
})
export const exportText = () => busy('Extraction du texte…', async () => { const t = await call('plain', { bytes: await build() }); if (!t.join('').trim()) return toast('Aucun texte trouvé : ce PDF est sans doute un scan. Lancez d’abord la reconnaissance de texte.', 'error'); await save(strToU8('\ufeff' + t.join('\n\n')), `${fname()}.txt`, 'text/plain') })
export const printDoc = () => busy('Préparation de l’impression…', async () => {
  const u = URL.createObjectURL(new Blob([await build()], { type: 'application/pdf' })); document.getElementById('print')?.remove()
  const f = document.createElement('iframe'); f.id = 'print'; f.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;border:0;right:0;bottom:0'; f.src = u
  f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print() } catch { window.open(u) } }; document.body.append(f)
})

// ---------- Reconnaissance de texte (scans)
/** Découpe une ligne reconnue en cellules quand un grand vide la traverse (tableaux). */
const cells = l => {
  const ws = l.words.filter(w => w.text.trim() && (w.confidence > 20 || w.text.length > 3)); if (!ws.length) return []
  const h = l.bbox.y1 - l.bbox.y0, out = [[ws[0]]]
  for (let i = 1; i < ws.length; i++) ws[i].bbox.x0 - ws[i - 1].bbox.x1 > h * 1.8 ? out.push([ws[i]]) : out[out.length - 1].push(ws[i])
  return out.map(w => ({ ...l, words: w, bbox: { x0: w[0].bbox.x0, x1: w[w.length - 1].bbox.x1, y0: l.bbox.y0, y1: l.bbox.y1 } }))
}
export const ocr = lang => busy('Chargement de la reconnaissance de texte…', async () => {
  const { createWorker } = await import('tesseract.js'), root = new URL('ocr/', document.baseURI).href, ids = S.picked.length ? S.picked : S.doc.pages.map(p => p.id), found = {}
  const w = await createWorker(lang, 1, { workerPath: root + 'worker.min.js', corePath: root, langPath: root, workerBlobURL: false })
  await w.setParameters({ tessedit_pageseg_mode: '3' })
  try {
    for (const [k, id] of ids.entries()) {
      S.busy = `Lecture de la page ${k + 1} sur ${ids.length}…`; bump()
      const p = S.doc.pages.find(x => x.id === id), flat = { ...p, crop: null, rot: 0 }; if ((await call('text', { src: p.src, rem: p.removals })).lines.filter(l => l.annot == null).length > 2) continue
      const sc = Math.min(3, 3000 / Math.max(p.w, p.h)), r = await call('render', { page: flat, scale: sc, rem: p.removals }), c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h), 0, 0)
      const { data } = await w.recognize(c, {}, { blocks: true, text: false })
      found[id] = (data.blocks || []).flatMap(b => b.paragraphs.flatMap(q => q.lines)).flatMap(cells).map(l => {
        const b = l.bbox, x = b.x0 / sc, y = b.y0 / sc, W = (b.x1 - b.x0) / sc, H = (b.y1 - b.y0) / sc, chars = []
        l.words.forEach((q, j) => { if (j) chars.push([' ', chars[chars.length - 1][3], y, q.bbox.x0 / sc, y + H]); const cs = [...q.text], cw = (q.bbox.x1 - q.bbox.x0) / sc / cs.length; cs.forEach((ch, m) => chars.push([ch, q.bbox.x0 / sc + m * cw, y, q.bbox.x0 / sc + (m + 1) * cw, y + H])) })
        const text = chars.map(q => q[0]).join(''), oy = l.baseline ? (l.baseline.y0 + l.baseline.y1) / 2 / sc : y + H * .8
        return { id: uid(), text, block: -1, x, y, w: W, h: H, ox: x, oy, dir: [1, 0], len: W, size: Math.max(5, Math.min(H * 1.1, (l.rowAttributes?.rowHeight || H * sc) / sc * .8)), words: l.words.map(q => ({ text: q.text, x: q.bbox.x0 / sc, y, w: (q.bbox.x1 - q.bbox.x0) / sc, h: H })), color: '#1b1d22', family: 'sans', bold: false, italic: false, chars }
      })
    }
  } finally { await w.terminate() }
  const n = Object.values(found).flat().length; if (!n) return toast('Aucun texte à reconnaître : ces pages contiennent déjà du vrai texte, ou sont vides.')
  commit(d => ({ ...d, pages: d.pages.map(p => found[p.id] ? { ...p, ocr: found[p.id] } : p) })); toast(`${n} lignes reconnues. Le texte peut maintenant être recherché, copié et modifié.`)
})
