import { useReducer, useEffect } from 'preact/hooks'
import { remap, resizeKeepTL } from './geom.js'
import { layout, ensureFont } from './text.js'

// ---------- Appels au worker
let worker, seq = 0; const wait = new Map()
export const engine = { progress: null }
export function call(name, args, transfer = []) {
  worker ||= (() => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }) => {
      if (data.progress != null) { engine.progress = data.progress; if (S.busy) bump(); return }
      const p = wait.get(data.id); wait.delete(data.id); data.err ? p.no(data.err) : p.ok(data.out)
    }
    w.onerror = e => { e.preventDefault?.(); wait.forEach(p => p.no({ code: 'engine', message: e.message })); wait.clear(); worker = null }
    return w
  })()
  return new Promise((ok, no) => { const id = ++seq; wait.set(id, { ok, no }); worker.postMessage({ id, name, args }, transfer) })
}

// ---------- État
export const DEF = {
  text: { auto: true, font: 'sans', size: 14, color: '#1b1d22', bold: false, italic: false, underline: false, strike: false, align: 'left', lh: 1.2, opacity: 1, bg: null },
  ink: { color: '#1f4bd8', width: 2, opacity: 1 },
  shape: { kind: 'rect', color: '#d92d20', width: 2, fill: null, opacity: 1, dash: false },
  mark: { kind: 'high', color: '#ffe14d' },
  redact: { color: '#000000' },
  field: { kind: 'text' },
  edit: { scope: 'line' }
}
const empty = () => ({ pages: [], objs: {}, form: {}, deco: {}, meta: {}, name: 'document' })
export const S = {
  doc: empty(), past: [], future: [], open: false, tool: 'select', sel: [], editing: null, cur: 0, picked: [], zoom: null, fit: 'width', panel: null,
  style: structuredClone(DEF), busy: null, toasts: [], dialog: null, widgets: {}, hits: null, dirty: false, drawer: false, annot: null, hinted: false
}
export const assets = {}
const subs = new Set(); let queued = false
export const bump = () => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; subs.forEach(f => f()) }) }
export const set = patch => { if (S.editing && patch && 'editing' in patch && patch.editing?.id !== S.editing.id) finishEdit(); if (S.annot && !('annot' in patch) && ('tool' in patch || 'sel' in patch || patch.panel)) S.annot = null; Object.assign(S, patch); bump() }
export const useStore = () => { const [, f] = useReducer(x => x + 1, 0); useEffect(() => { subs.add(f); f(); return () => subs.delete(f) }, []); return S }
export const uid = () => Math.random().toString(36).slice(2, 10)

let mergeKey = null
/** Applique une modification annulable. Les changements de même clé (curseur, saisie) se fondent en une étape. */
export function commit(fn, key = null) {
  const next = fn(S.doc); if (!next || next === S.doc) return
  if (!key || key !== mergeKey) { S.past = [...S.past.slice(-99), S.doc]; }
  mergeKey = key; S.future = []; S.doc = next; S.dirty = true; bump()
}
export const endMerge = () => { mergeKey = null }
const settle = () => {
  mergeKey = null; S.editing = null; S.annot = null
  const all = new Set(Object.values(S.doc.objs).flat().map(o => o.id)); S.sel = S.sel.filter(i => all.has(i))
  const ids = new Set(S.doc.pages.map(p => p.id)); S.picked = S.picked.filter(i => ids.has(i)); S.cur = Math.min(S.cur, S.doc.pages.length - 1); bump()
}
export const undo = () => { if (!S.past.length) return; S.future = [S.doc, ...S.future]; S.doc = S.past[S.past.length - 1]; S.past = S.past.slice(0, -1); S.dirty = true; settle() }
export const redo = () => { if (!S.future.length) return; S.past = [...S.past, S.doc]; S.doc = S.future[0]; S.future = S.future.slice(1); settle() }

/** Termine la saisie en cours : un texte inchangé retrouve son original, un texte vidé disparaît. */
export function finishEdit() {
  const ed = S.editing; if (!ed) return; endMerge(); S.editing = null; bump(); const o = objOf(ed.id); if (!o) return
  const drop = () => { S.sel = []; undo(); S.future = [] }, alone = ed.fresh && S.past.length === ed.mark
  if (alone && (ed.text != null ? o.text === ed.text : !o.text.trim())) return drop()
  if (!o.text.trim()) removeObjs([o.id])
}

// ---------- Notifications
export function toast(text, kind = 'info', action) { const id = uid(); S.toasts = [...S.toasts.slice(-2), { id, text, kind, action }]; bump(); setTimeout(() => dismiss(id), action?.long ? 30000 : kind === 'error' ? 9000 : 5000) }
export const dismiss = id => { S.toasts = S.toasts.filter(t => t.id !== id); bump() }
export async function busy(label, fn) {
  S.busy = label; bump()
  try { return await fn() } catch (e) {
    if (e?.code === 'refus') return toast('Enregistrement annulé. Votre document est toujours ouvert.')
    console.error(e)
    toast({ engine: 'Le moteur PDF n’a pas pu se charger. Vérifiez votre connexion, puis réessayez.', corrupt: 'Ce fichier est endommagé ou n’est pas un PDF.', empty: 'Ce PDF ne contient aucune page.', cadre: 'Cette fenêtre bloque les téléchargements. Ouvrez le site dans Safari ou Chrome.', attente: 'Une demande d’enregistrement est déjà ouverte. Répondez-y, puis réessayez.', font: 'Une police n’a pas pu être chargée. Vérifiez votre connexion, puis réessayez.' }[e?.code] || 'L’opération a échoué. Votre document n’a pas été modifié : réessayez.', 'error')
  } finally { S.busy = null; bump() }
}

// ---------- Objets
export const pageOf = id => S.doc.pages.find(p => (S.doc.objs[p.id] || []).some(o => o.id === id))
export const objOf = id => { for (const l of Object.values(S.doc.objs)) { const o = l.find(x => x.id === id); if (o) return o } }
/** Recalcule la boîte d'un texte en gardant son coin haut-gauche. */
export const fit = o => { if (o.type !== 'text') return o; const L = layout(o); return resizeKeepTL(o, L.w, L.h) }
export const addObj = (pid, o, extra, key) => commit(d => ({ ...d, ...(extra?.(d) || {}), objs: { ...d.objs, [pid]: [...(d.objs[pid] || []), o] } }), key)
export const patchObjs = (ids, fn, key) => commit(d => {
  const objs = {}; for (const [k, l] of Object.entries(d.objs)) objs[k] = l.some(o => ids.includes(o.id)) ? l.map(o => ids.includes(o.id) ? (typeof fn === 'function' ? fn(o) : { ...o, ...fn }) : o) : l
  return { ...d, objs }
}, key)
export const removeObjs = ids => { commit(d => ({ ...d, objs: Object.fromEntries(Object.entries(d.objs).map(([k, l]) => [k, l.some(o => ids.includes(o.id)) ? l.filter(o => !ids.includes(o.id)) : l])) })); set({ sel: [], editing: null }) }
export const zOrder = (id, dir) => commit(d => { const pid = pageOf(id).id, l = d.objs[pid].filter(o => o.id !== id), o = objOf(id); return { ...d, objs: { ...d.objs, [pid]: dir > 0 ? [...l, o] : [o, ...l] } } })
export async function restyleText(ids, patch, key) {
  const t = ids.map(objOf).filter(Boolean); await Promise.all(t.filter(o => o.type === 'text').map(o => ensureFont({ ...o, ...patch })))
  patchObjs(ids, o => { const p = { ...o, ...patch }; if (o.type === 'text' && ('font' in patch || 'bold' in patch || 'italic' in patch || 'size' in patch) && o.spacing) p.spacing = 'size' in patch ? o.spacing * patch.size / o.size : 0; if ('border' in patch || 'bg' in patch) p.pad = p.border ? p.size * .45 : p.bg ? Math.max(o.pad || 0, 2) : 0; return fit(p) }, key)
}

// ---------- Pages
let clip = null
export const targets = () => S.picked.length ? S.picked : S.doc.pages[S.cur] ? [S.doc.pages[S.cur].id] : []
export const newPage = s => ({ id: uid(), src: s.src, w: s.w, h: s.h, rot: 0, crop: null, removals: [] })
export const setPage = (id, fn) => commit(d => {
  const p = d.pages.find(x => x.id === id), n = fn(p), moved = n.rot !== p.rot || n.crop !== p.crop
  return { ...d, pages: d.pages.map(x => x.id === id ? n : x), objs: moved && d.objs[id] ? { ...d.objs, [id]: remap(p, n, d.objs[id]) } : d.objs }
})
export const rotatePages = (ids, a) => commit(d => {
  const objs = { ...d.objs }; const pages = d.pages.map(p => { if (!ids.includes(p.id)) return p; const n = { ...p, rot: (p.rot + a + 360) % 360 }; if (objs[p.id]) objs[p.id] = remap(p, n, objs[p.id]); return n })
  return { ...d, pages, objs }
})
export function deletePages(ids) {
  if (ids.length >= S.doc.pages.length) return toast('Un PDF doit garder au moins une page.', 'error')
  commit(d => ({ ...d, pages: d.pages.filter(p => !ids.includes(p.id)) })); set({ picked: [], sel: [], cur: Math.min(S.cur, S.doc.pages.length - 1) })
  toast(ids.length > 1 ? `${ids.length} pages supprimées` : 'Page supprimée', 'info', { label: 'Annuler', run: undo })
}
export async function duplicatePages(ids) {
  const add = {}, objs = {}, form = {}
  for (const id of ids) {
    const p = S.doc.pages.find(x => x.id === id), { pages: [s], fields } = await call('duplicate', { src: p.src }), n = { ...p, id: uid(), src: s.src }
    // Les valeurs déjà saisies suivent la copie.
    const own = k => String(k).startsWith(p.src + ':') ? n.src + String(k).slice(String(p.src).length) : k
    for (const [k, v] of Object.entries(S.doc.form)) { if (k in fields) form[fields[k]] = own(v); else if (own(k) !== k) form[own(k)] = v }
    add[id] = n; objs[n.id] = (S.doc.objs[id] || []).map(o => ({ ...o, id: uid() }))
  }
  Object.assign(S.widgets, await call('widgets', { from: Math.min(...Object.values(add).map(p => p.src)) }))
  commit(d => ({ ...d, pages: d.pages.flatMap(p => add[p.id] ? [p, add[p.id]] : [p]), objs: { ...d.objs, ...objs }, form: { ...d.form, ...form } }))
}
export const movePages = (ids, at) => commit(d => {
  const mv = d.pages.filter(p => ids.includes(p.id)), before = d.pages.slice(0, at).filter(p => !ids.includes(p.id)), after = d.pages.slice(at).filter(p => !ids.includes(p.id))
  const pages = [...before, ...mv, ...after]; return pages.every((p, i) => p === d.pages[i]) ? d : { ...d, pages }
})
export function copySel() { const o = S.sel.map(objOf).filter(Boolean); if (o.length) clip = o; return o.length }
export function pasteClip(same) {
  if (!clip) return; const pid = S.doc.pages[S.cur].id, k = same === 0 ? 0 : 12
  const n = clip.map(o => ({ ...o, id: uid(), x: o.x + k, y: o.y + k })); clip = n
  commit(d => ({ ...d, objs: { ...d.objs, [pid]: [...(d.objs[pid] || []), ...n] } })); set({ sel: n.map(o => o.id), tool: 'select' })
}
export const resetDoc = () => { S.past = []; S.future = []; mergeKey = null; Object.assign(S, { doc: empty(), open: false, sel: [], editing: null, cur: 0, picked: [], panel: null, tool: 'select', hits: null, dirty: false, widgets: {}, dialog: null, zoom: null, fit: 'width', drawer: false, annot: null, hinted: false }); bump() }
