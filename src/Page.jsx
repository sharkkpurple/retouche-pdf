import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { memo } from 'preact/compat'
import { S, assets, call, set, commit, addObj, patchObjs, undo, uid, fit, endMerge, objOf, removeObjs, setPage, toast, finishEdit } from './store.js'
import { dispSize, s2d, inv, rectT, normRect, rotV, center, pt, cropOf, covered } from './geom.js'
import { paths, textLines } from './shapes.js'
import { layout, fileOf, css, baseline0, lhOf, ensureFont } from './text.js'
import { pinch } from './touch.js'
import { linesOf, annotsOf, shapesOf, writeSpot, editLine, decoObjs } from './actions.js'

// ---------- Rendu d'un objet en SVG
export const Obj = memo(function Obj({ o, hide }) {
  const P = l => l.map((p, i) => <path key={i} d={p.d} fill={p.fill || 'none'} stroke={p.stroke && p.width ? p.stroke : 'none'} stroke-width={p.width} stroke-linecap={p.cap} stroke-linejoin="round" stroke-dasharray={p.dash?.join(' ')} opacity={p.opacity} style={p.blend ? 'mix-blend-mode:multiply' : null} />)
  const [cx, cy] = center(o), t = `${o.rot ? `rotate(${o.rot} ${cx} ${cy}) ` : ''}translate(${o.x} ${o.y})`
  let body
  if (o.type === 'image') body = <image href={assets[o.asset]?.url} width={o.w} height={o.h} preserveAspectRatio="none" opacity={o.opacity ?? 1} />
  else if (o.type === 'note') body = <g><path d="M3 2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6l-5 4v-4H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#ffcc33" stroke="#7a5b00" stroke-width="1" /><path d="M5 6h10M5 9.5h7" stroke="#7a5b00" stroke-width="1.2" stroke-linecap="round" /></g>
  else if (o.type === 'link') body = <rect width={o.w} height={o.h} fill="#1f4bd8" fill-opacity=".08" stroke="#1f4bd8" stroke-width=".8" stroke-dasharray="3 2" />
  else if (o.type === 'field') body = <g><rect width={o.w} height={o.h} fill="#fff" stroke="#8a919e" stroke-width=".8" />{o.kind === 'text' && o.w > 30 && <text x="5" y={Math.min(o.h / 2 + 3, 14)} font-size="8" fill="#6a7180" font-family="Hanken Grotesk Variable">{o.name}</text>}</g>
  else if (o.type === 'text') { const L = layout(o); body = <g>{P(paths(o))}{!hide && <g font-family={css(fileOf(o))} font-size={o.size} fill={o.color} opacity={o.opacity ?? 1} style="font-kerning:none;font-variant-ligatures:none;white-space:pre">{L.lines.map((l, i) => <text key={i} x={l.x} y={l.y} letter-spacing={o.spacing || null}>{l.t}</text>)}</g>}{!hide && P(textLines(o, L))}</g> } else body = P(paths(o))
  return <g transform={t}>{body}</g>
})

// ---------- Bitmap de la page, rendue par le worker
export function Raster({ page, scale, live, free, cover = '[]' }) {
  const ref = useRef(), [busy, setBusy] = useState(true), { w, h } = dispSize(page)
  useEffect(() => {
    if (!live) { if (free && ref.current) { ref.current.width = ref.current.height = 0; setBusy(true) } return } // Page hors écran : mémoire rendue.
    let dead = false
    const t = setTimeout(async () => {
      try {
        const r = await call('render', { page: { src: page.src, w: page.w, h: page.h, rot: page.rot, crop: page.crop }, scale: Math.min(scale, Math.sqrt(16e6 / (w * h))), rem: [...page.removals, ...JSON.parse(cover)] })
        if (dead || !ref.current) return
        ref.current.width = r.w; ref.current.height = r.h; ref.current.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h), 0, 0); setBusy(false)
      } catch (e) { console.error(e) }
    }, busy ? 0 : 90)
    return () => { dead = true; clearTimeout(t) }
  }, [live, page.src, page.rot, page.crop, page.removals, cover, scale])
  return <canvas ref={ref} class={busy ? 'wait' : ''} aria-hidden="true" />
}

// ---------- Champs du formulaire d'origine
function Widgets({ page, zoom, active, rem }) {
  const ws = S.widgets[page.src]?.filter(w => !covered(rem, w)); if (!ws?.length) return null
  const M = s2d(page), form = S.doc.form, put = (k, v) => commit(d => ({ ...d, form: { ...d.form, [k]: v } }), 'form' + k)
  return <div class={'widgets' + (active ? ' active' : '')}>{ws.map(w => {
    const r = rectT(M, w), fs = Math.max(6, w.size || Math.min(12, (w.multiline ? 12 : w.h * .62)))
    const st = { left: r.x * zoom, top: r.y * zoom, width: r.w * zoom, height: r.h * zoom, fontSize: fs * zoom }, lab = w.name || 'Champ du formulaire', dis = w.readonly || !active
    if (w.type === 'text') { const p = { key: w.key, style: st, 'aria-label': lab, title: lab, disabled: dis, value: form[w.name] ?? w.value, maxLength: w.maxLen || undefined, onInput: e => put(w.name, e.target.value), onBlur: endMerge }; return w.multiline ? <textarea {...p} /> : <input type="text" {...p} /> }
    if (w.type === 'combobox' || w.type === 'listbox') return <select key={w.key} style={st} aria-label={lab} title={lab} disabled={dis} value={form[w.name] ?? w.value} onChange={e => put(w.name, e.target.value)}>{!w.options.includes(form[w.name] ?? w.value) && <option value={form[w.name] ?? w.value}>{form[w.name] ?? w.value}</option>}{w.options.map(o => <option key={o} value={o}>{o}</option>)}</select>
    if (w.type === 'checkbox') return <input key={w.key} type="checkbox" style={st} aria-label={lab} title={lab} disabled={dis} checked={form[w.key] ?? w.on} onChange={e => put(w.key, e.target.checked)} />
    if (w.type === 'radiobutton') return <input key={w.key} type="radio" name={'r' + page.id + w.name} style={st} aria-label={lab} title={lab} disabled={dis} checked={form[w.name] ? form[w.name] === w.key : w.on} onChange={() => put(w.name, w.key)} />
    return w.type === 'signature' ? <span key={w.key} class="sigfield" style={st} title="Zone de signature : utilisez l’outil Signature" /> : null
  })}</div>
}

// ---------- Saisie de texte directement sur la page
let lastDown = null; const inPanel = () => !!lastDown?.closest?.('.panel')
addEventListener('pointerdown', e => { lastDown = e.target }, true); addEventListener('keydown', () => { lastDown = null }, true)
function TextEditor({ o, zoom, next }) {
  const ref = useRef(), L = layout(o)
  useLayoutEffect(() => { const e = ref.current; e.focus({ preventScroll: true }); S.editing?.fresh && S.editing.text != null ? e.setSelectionRange(e.value.length, e.value.length) : e.select() }, [])
  // Cliquer dans le panneau de réglages ne met pas fin à la saisie.
  const blur = e => { if (S.editing?.id === o.id && !e.relatedTarget?.closest?.('.panel') && !inPanel()) finishEdit() }
  return <textarea ref={ref} class="textedit" value={o.text} spellcheck={false} aria-label="Texte" wrap={o.wrap ? 'soft' : 'off'}
    style={{ left: (o.x + (o.pad || 0)) * zoom, top: (o.y + (o.pad || 0)) * zoom, width: (o.w - 2 * (o.pad || 0)) * zoom + (o.wrap ? 1 : o.size * zoom), height: (o.h - 2 * (o.pad || 0)) * zoom + 2, font: `${o.size * zoom}px/${lhOf(o) * zoom}px ${css(fileOf(o))}`, color: o.color, textAlign: o.align, letterSpacing: (o.spacing || 0) * zoom + 'px', transform: o.rot ? `rotate(${o.rot}deg)` : null, transformOrigin: `${o.w / 2 * zoom}px ${o.h / 2 * zoom}px` }}
    onInput={e => patchObjs([o.id], x => fit({ ...x, text: e.target.value }), 'type' + o.id)}
    onBlur={blur} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); return next(o) } if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); finishEdit() } }} onPointerDown={e => e.stopPropagation()} />
}

const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
const ratioLocked = o => o.type === 'image' || o.type === 'check' || o.type === 'cross'
function Handles({ o, zoom, start }) {
  const [cx, cy] = center(o), k = 1 / zoom, small = Math.min(o.w, o.h) * zoom < 26
  const hs = o.type === 'note' ? [] : o.type === 'text' ? HANDLES.filter(h => h[1] === 0 || (h[0] && !small)) : o.type === 'line' || o.type === 'arrow' ? HANDLES.filter(h => h[0] && h[1]) : HANDLES.filter(h => !small || (h[0] === 1 && h[1] === 1) || (o.w * zoom > 26 && h[1] === 0) || (o.h * zoom > 26 && h[0] === 0))
  const cur = (hx, hy) => ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(((Math.atan2(hy, hx) * 180 / Math.PI + (o.rot || 0)) % 180 + 180) % 180 / 45) % 4]
  return <g transform={o.rot ? `rotate(${o.rot} ${cx} ${cy})` : null}>
    <rect x={o.x - 3 * k} y={o.y - 3 * k} width={o.w + 6 * k} height={o.h + 6 * k} fill="none" stroke="var(--accent)" stroke-width={1.5 * k} pointer-events="none" />
    {!['note', 'link', 'field', 'mark', 'redact'].includes(o.type) && <g onPointerDown={e => start(e, 'rotate')} style="cursor:grab" data-h="rotate"><line x1={cx} x2={cx} y1={o.y - 3 * k} y2={o.y - 22 * k} stroke="var(--accent)" stroke-width={1.5 * k} /><circle cx={cx} cy={o.y - 26 * k} r={11 * k} fill="transparent" /><circle cx={cx} cy={o.y - 26 * k} r={5 * k} fill="#fff" stroke="var(--accent)" stroke-width={1.5 * k} /></g>}
    {hs.map(([hx, hy]) => { const x = o.x + o.w / 2 + hx * (o.w / 2 + 3 * k), y = o.y + o.h / 2 + hy * (o.h / 2 + 3 * k); return <g key={hx + ',' + hy} data-h={hx + ',' + hy} onPointerDown={e => start(e, 'resize', [hx, hy])} style={{ cursor: cur(hx, hy) }}><rect x={x - 9 * k} y={y - 9 * k} width={18 * k} height={18 * k} fill="transparent" /><rect x={x - 4 * k} y={y - 4 * k} width={8 * k} height={8 * k} rx={2 * k} fill="#fff" stroke="var(--accent)" stroke-width={1.5 * k} /></g> })}
  </g>
}

/** Portion de texte comprise entre deux points, ligne par ligne. */
function textSpan(lines, a, b) {
  const near = p => { let best = null, bd = 1e9; lines.forEach((l, i) => { const dy = p[1] < l.y ? l.y - p[1] : p[1] > l.y + l.h ? p[1] - l.y - l.h : 0, dx = p[0] < l.x ? l.x - p[0] : p[0] > l.x + l.w ? p[0] - l.x - l.w : 0, d = dy * 4 + dx; if (d < bd) { bd = d; best = i } }); if (best == null) return null; const l = lines[best]; let k = l.chars.findIndex(c => p[0] < (c[1] + c[3]) / 2); if (k < 0) k = l.chars.length; return { i: best, k, d: bd } }
  const s = near(a), e = near(b); if (!s || !e || s.d > 14) return null
  const [f, t] = s.i < e.i || (s.i === e.i && s.k <= e.k) ? [s, e] : [e, s], out = []
  for (let i = f.i; i <= t.i; i++) { const l = lines[i]; if (i !== f.i && i !== t.i && (l.x + l.w < Math.min(lines[f.i].x, lines[t.i].x) || l.x > Math.max(lines[f.i].x + lines[f.i].w, lines[t.i].x + lines[t.i].w))) continue; const cs = l.chars.slice(i === f.i ? f.k : 0, i === t.i ? t.k : undefined); if (cs.length) { const x = Math.min(...cs.map(c => c[1])), x2 = Math.max(...cs.map(c => c[3])); out.push({ x, y: l.y, w: x2 - x, h: l.h, t: cs.map(c => c[0]).join('') }) } }
  return out
}

const CURSOR = { select: 'default', edit: 'text', text: 'text', ink: 'crosshair', mark: 'text', shape: 'crosshair', redact: 'crosshair', erase: 'crosshair', link: 'crosshair', field: 'crosshair', note: 'copy', crop: 'crosshair' }

/** Ne se redessine que si quelque chose le concerne : indispensable sur les longs documents. */
export const PageView = memo(PageBody)
function PageBody({ page, index, zoom, total }) {
  const wrap = useRef(), svg = useRef(), [live, setLive] = useState(false), [lines, setLines] = useState(null), [annots, setAnnots] = useState([]), [found, setBoxes] = useState([]), [rules, setRules] = useState([]), [draft, setDraft] = useState(null), [hover, setHover] = useState(null)
  const { w, h } = dispSize(page), objs = S.doc.objs[page.id] || [], tool = S.tool, M = s2d(page)
  useEffect(() => { const io = new IntersectionObserver(([e]) => setLive(e.isIntersecting), { root: document.querySelector('.stage'), rootMargin: '900px 0px' }); io.observe(wrap.current); return () => io.disconnect() }, [])
  const wants = live && (tool === 'edit' || tool === 'mark' || tool === 'select' || tool === 'shape')
  useEffect(() => { let dead = false; if (wants) Promise.all([linesOf(page), annotsOf(page)]).then(([l, a]) => { if (dead) return; setLines(l); setAnnots(a) }).catch(() => {}); return () => { dead = true } }, [wants, page.src, page.removals, page.ocr])
  useEffect(() => {
    if (!live || !['select', 'shape', 'text'].includes(tool)) return; let dead = false
    const t = setTimeout(() => shapesOf(page).then(s => { if (dead) return; setBoxes(s.boxes); setRules(s.rules); if (!S.hinted && s.boxes.length > 1) { S.hinted = true; toast('Ce document contient des cases : touchez-les pour les cocher.') } }).catch(() => {}), 250)
    return () => { dead = true; clearTimeout(t) }
  }, [live, tool, page.src, page.removals])
  useEffect(() => { setHover(null); setDraft(null) }, [tool])
  const at = e => { const r = svg.current.getBoundingClientRect(); return [(e.clientX - r.left) * w / r.width, (e.clientY - r.top) * h / r.height] }
  const clamp = p => [Math.max(0, Math.min(w, p[0])), Math.max(0, Math.min(h, p[1]))]
  // Ligne sous le pointeur, ou la plus proche à quelques points près (plus large au doigt).
  const lineAt = (p, tol = 5) => { const q = pt(inv(M), ...p); let best = null, bd = tol; lines?.forEach(l => { const dx = Math.max(l.x - q[0], 0, q[0] - l.x - l.w), dy = Math.max(l.y - q[1], 0, q[1] - l.y - l.h), d = Math.hypot(dx, dy) + (d0(q, l) * .001); if (d < bd) { bd = d; best = l } }); return best }
  const d0 = (q, l) => Math.abs(q[1] - l.y - l.h / 2)
  const track = (e, move, up) => {
    const el = svg.current; try { el.setPointerCapture(e.pointerId) } catch { /* pointeur déjà relâché */ }
    const mv = x => x.pointerId === e.pointerId && !pinch.on && move(at(x), x), end = x => { if (x.pointerId !== e.pointerId) return; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); up?.(at(x), x) }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
  const startObj = (e, mode, hd) => {
    e.stopPropagation(); e.preventDefault(); if (e.button) return
    const id = S.sel[0], o = objOf(id), a = at(e), [cx, cy] = center(o), key = mode + uid()
    track(e, (p, ev) => {
      if (mode === 'rotate') { let r = Math.atan2(p[1] - cy, p[0] - cx) * 180 / Math.PI + 90; r = ev.shiftKey ? Math.round(r / 15) * 15 : [0, 90, 180, 270, 360].reduce((x, s) => Math.abs(((r % 360) + 360) % 360 - s) < 3 ? s : x, r); return patchObjs([id], { rot: ((r % 360) + 360) % 360 }, key) }
      const [hx, hy] = hd, r = o.rot || 0, [lx, ly] = rotV(p[0] - cx, p[1] - cy, -r), [ax, ay] = [-hx * o.w / 2, -hy * o.h / 2]
      let nw = hx ? Math.max(4, (lx - ax) * hx) : o.w, nh = hy ? Math.max(4, (ly - ay) * hy) : o.h
      const lock = hx && hy && (o.type === 'text' || (ratioLocked(o) !== ev.shiftKey && o.type !== 'line' && o.type !== 'arrow'))
      if (lock) { const s = Math.max(nw / o.w, nh / o.h); nw = o.w * s; nh = o.h * s }
      const place = (W, H) => { const [dx, dy] = rotV(ax + hx * W / 2, ay + hy * H / 2, r); return { x: cx + dx - W / 2, y: cy + dy - H / 2, w: W, h: H } }
      if (o.type === 'text') {
        if (hy) { const s = Math.max(4 / o.size, nw / o.w), n = { ...o, size: +(o.size * s).toFixed(2), pad: (o.pad || 0) * s, spacing: (o.spacing || 0) * s, w: o.w * s, h: o.h * s }, L = layout(n); return patchObjs([id], { ...n, ...place(L.w, L.h) }, key) }
        const n = { ...o, wrap: true, w: Math.max(o.size * 1.2 + 2 * (o.pad || 0), nw) }, L = layout(n), P0 = place(L.w, L.h), [ux, uy] = rotV(0, (L.h - o.h) / 2, r); return patchObjs([id], { ...n, ...P0, x: P0.x + ux, y: P0.y + uy }, key)
      }
      patchObjs([id], { ...o, ...place(nw, nh) }, key)
    }, endMerge)
  }
  // Cases vides repérées sur la page : un clic pose la coche, un second l'enlève. Les vrais champs gardent leur fonctionnement.
  const boxes = found.filter(b => !(S.widgets[page.src] || []).some(f => covered([{ mode: 'area', ...f }], b))).map(b => rectT(M, b))
  const ticking = tool === 'select' || (tool === 'shape' && ['check', 'cross'].includes(S.style.shape.kind))
  /** Case visée : la plus proche du doigt ou du pointeur, car elles sont souvent minuscules. */
  const boxAt = (e, px) => { const p = at(e); let best = null, bd = px / zoom; for (const b of boxes) { const d = Math.hypot(Math.max(b.x - p[0], 0, p[0] - b.x - b.w), Math.max(b.y - p[1], 0, p[1] - b.y - b.h)); if (d < bd) { bd = d; best = b } } return best }
  // Endroits où écrire : au-dessus d'une ligne vide, ou après un libellé terminé par deux-points.
  const zones = (() => {
    if (tool !== 'select' || !lines) return []
    const txt = lines.map(l => ({ ...rectT(M, l), label: /[:：]\s*$/.test(l.text) && l.annot == null && rotV(l.dir[0], l.dir[1], page.rot)[0] > .99 })), hitText = z => txt.some(t => t.x < z.x + z.w && t.x + t.w > z.x && t.y + t.h * .25 < z.y + z.h && t.y + t.h * .75 > z.y), out = []
    for (const q of rules) { const r = rectT(M, q); if (r.w > r.h) out.push({ x: r.x, y: r.y - 14, w: r.w, h: 14, rule: true }) }
    for (const t of txt) if (t.label && t.h < 30) { const x = t.x + t.w + 2, right = Math.min(w - 20, x + 240, ...txt.filter(o => o.x >= x && o.y < t.y + t.h && o.y + o.h > t.y).map(o => o.x - 4), ...boxes.filter(o => o.x >= x && o.y < t.y + t.h && o.y + o.h > t.y).map(o => o.x - 4)); if (right - x > 24) out.push({ x, y: t.y, w: right - x, h: t.h }) }
    return out.filter(z => !hitText(z.rule ? { ...z, y: z.y + 6, h: 7 } : z) && !objs.some(o => o.type === 'text' && o.x < z.x + z.w && o.x + o.w > z.x && Math.abs(o.y + o.h / 2 - z.y - z.h / 2) < z.h * .5 && o.w > z.w * .8) && !(S.widgets[page.src] || []).some(f => { const r = rectT(M, f); return r.x < z.x + z.w && r.x + r.w > z.x && r.y < z.y + z.h && r.y + r.h > z.y }))
  })()
  const zoneAt = e => { const p = at(e); return zones.find(z => p[0] >= z.x && p[0] <= z.x + z.w && p[1] >= z.y && p[1] <= z.y + z.h) }
  const writeAt = async p => {
    const { auto, ...sty } = S.style.text, spot = auto ? await writeSpot(page, p).catch(() => ({})) : {}
    const b = { ...sty, ...(spot.size ? { size: +spot.size.toFixed(1) } : {}), id: uid(), type: 'text', text: '', wrap: false, x: spot.x ?? p[0], y: 0, w: 1, h: 1, rot: 0, spacing: 0 }
    try { await ensureFont(b) } catch { return toast('La police n’a pas pu être chargée. Vérifiez votre connexion, puis réessayez.', 'error') }
    const L = layout(b); addObj(page.id, { ...b, w: L.w, h: L.h, y: spot.base != null ? spot.base - (b.pad || 0) - baseline0(b) : p[1] - L.h / 2 }, null, 'type' + b.id); set({ sel: [b.id], editing: { id: b.id, fresh: true, mark: S.past.length }, tool: 'select', panel: null, cur: index })
  }
  /** Tabulation pendant la saisie : ligne à remplir suivante, à la même hauteur de colonne. */
  const nextLine = o => { const y = o.y + o.h, z = zones.filter(r => r.y + r.h / 2 > y && o.x >= r.x - 2 && o.x < r.x + r.w).sort((a, b) => a.y - b.y)[0]; finishEdit(); if (z) writeAt([o.x, z.y + z.h - 3]) }
  const idle = useRef(true)
  const tick = r => {
    const b = r, cx = b.x + b.w / 2, cy = b.y + b.h / 2, old = objs.filter(o => o.tick && Math.hypot(center(o)[0] - cx, center(o)[1] - cy) < b.w * .6)
    if (old.length) return removeObjs(old.map(o => o.id))
    const s = Math.max(b.w, b.h) * 1.1, cross = tool === 'shape' && S.style.shape.kind === 'cross'
    addObj(page.id, { id: uid(), type: cross ? 'cross' : 'check', tick: true, x: cx - s / 2, y: cy - s / 2, w: s, h: s, rot: 0, color: '#1b1d22', width: Math.max(1, s * .16), opacity: 1, fill: null }); set({ sel: [], cur: index })
  }
  const create = (o, stay) => { addObj(page.id, o); set({ sel: stay ? [] : [o.id], tool: stay ? S.tool : 'select', panel: null }) }
  const down = async e => {
    idle.current = !S.annot && (!!S.editing || S.sel.every(i => objOf(i)?.type === 'text')) // Après un texte, un seul clic suffit pour écrire ailleurs.
    if (e.button || e.target.closest?.('[data-h]')) return
    if (e.target.closest?.('[data-hot]') || (ticking && !e.target.closest?.('[data-obj]') && boxAt(e, e.pointerType === 'touch' ? 14 : 4))) { if (S.sel.length || S.editing) set({ sel: [], editing: null }); return } // Géré au clic.
    // Au doigt, on attend la fin du geste : un glissement fait défiler la page.
    if (e.type === 'pointerdown' && e.pointerType === 'touch' && ['edit', 'text', 'note'].includes(tool)) return
    const p = at(e), st = S.style; if (S.cur !== index) set({ cur: index })
    const hit = e.target.closest?.('[data-obj]')?.dataset.obj
    if (tool === 'select' || (hit && ['text', 'edit', 'note'].includes(tool))) {
      if (!hit) { set({ sel: [], editing: null, picked: [] }); return }
      if (tool !== 'select' && objOf(hit).type === 'text') { e.preventDefault(); set({ sel: [hit], editing: { id: hit } }); return }
      const ids = e.shiftKey ? S.sel.includes(hit) ? S.sel.filter(i => i !== hit) : [...S.sel, hit] : S.sel.includes(hit) ? S.sel : [hit]
      const isTick = objOf(hit).tick && !e.shiftKey && !S.sel.includes(hit)
      if (!isTick) set({ sel: ids, panel: null, tool: 'select' }); let last = p, moved = false; const key = 'move' + uid()
      return track(e, q => { if (!moved && Math.hypot(q[0] - p[0], q[1] - p[1]) * zoom < 3) return; if (!moved && isTick) set({ sel: ids, panel: null, tool: 'select' }); moved = true; const dx = q[0] - last[0], dy = q[1] - last[1]; last = q; patchObjs(S.sel, o => ({ ...o, x: o.x + dx, y: o.y + dy }), key) }, () => { endMerge(); if (moved) keepIn(); else if (isTick) removeObjs([hit]) })
    }
    e.preventDefault(); document.activeElement?.blur?.()
    if (tool === 'edit') { const l = lineAt(p, e.pointerType === 'touch' ? 12 : 5); if (l) editLine(page, l, lines, sample(l)); return }
    if (tool === 'text') return writeAt(p)
    if (tool === 'note') return create({ id: uid(), type: 'note', x: Math.min(w - 20, p[0]), y: Math.min(h - 20, p[1]), w: 20, h: 20, text: '', rot: 0 })
    if (tool === 'ink') { const pts = [p]; setDraft({ ink: pts }); return track(e, (q, ev) => { const l = pts[pts.length - 1]; if (ev.shiftKey) pts.splice(1, pts.length, q); else if (Math.hypot(q[0] - l[0], q[1] - l[1]) * zoom > 1.5) pts.push(q); setDraft({ ink: [...pts] }) }, () => { setDraft(null); if (!pinch.on) create(inkObj(pts, st.ink), true) }) }
    const q0 = clamp(p); let q1 = q0, sh = false
    track(e, (q, ev) => { q1 = clamp(q); sh = ev.shiftKey; if (sh && tool === 'shape') q1 = snap(q0, q1, st.shape.kind); setDraft({ a: q0, b: q1 }) }, () => {
      setDraft(null); if (pinch.on) return; const r = normRect(q0, q1), tiny = Math.max(r.w, r.h) * zoom < 5
      if (tool === 'mark') { const o = markObj(q0, q1, st.mark); if (o && !(tiny && !o.text)) create(o, true); return }
      if (tool === 'shape') { const k = st.shape.kind, lin = k === 'line' || k === 'arrow'; let b = r; if (tiny) { const s = k === 'check' || k === 'cross' ? 16 : 90; b = { x: q0[0] - (lin ? 0 : s / 2), y: q0[1] - (lin ? 0 : s / 2), w: s, h: lin ? 1 : k === 'rect' ? s * .6 : s } } const { kind, ...sty } = st.shape; const pts = lin ? tiny ? [[0, 0], [1, 1]] : [[+(q1[0] < q0[0]), +(q1[1] < q0[1])], [+(q1[0] >= q0[0]), +(q1[1] >= q0[1])]] : undefined; return create({ ...sty, id: uid(), type: k, ...b, w: Math.max(1, b.w), h: Math.max(1, b.h), rot: 0, pts, ...(lin || k === 'check' || k === 'cross' ? { fill: null } : {}) }, k === 'check' || k === 'cross') }
      if (tool === 'field' && st.field.kind === 'check' && tiny) Object.assign(r, { x: q0[0] - 7, y: q0[1] - 7, w: 14, h: 14 })
      else if ((tool === 'field' || tool === 'link') && tiny) Object.assign(r, { x: q0[0], y: q0[1] - 11, w: 160, h: 22 })
      else if (tiny) return tool === 'crop' ? null : toast('Faites glisser la souris pour délimiter une zone.')
      if (tool === 'redact') return create({ id: uid(), type: 'redact', ...r, rot: 0, ...st.redact }, true)
      if (tool === 'erase') return commit(d => ({ ...d, pages: d.pages.map(x => x.id === page.id ? { ...x, removals: [...x.removals, { mode: 'area', ...rectT(inv(M), r) }] } : x) }))
      if (tool === 'link') return create({ id: uid(), type: 'link', ...r, rot: 0, url: '' })
      if (tool === 'field') { const n = Object.values(S.doc.objs).flat().filter(o => o.type === 'field').length + 1; return create({ id: uid(), type: 'field', kind: st.field.kind, name: `${st.field.kind === 'check' ? 'Case' : 'Champ'} ${n}`, ...r, rot: 0 }) }
      if (tool === 'crop') { if (r.w < 30 || r.h < 30) return toast('La zone est trop petite pour recadrer la page.', 'error'); const s = rectT(inv(M), r); setPage(page.id, x => ({ ...x, crop: s })); set({ tool: 'select', panel: null }); toast('Page recadrée', 'info', { label: 'Annuler', run: undo }) }
    })
  }
  const keepIn = () => patchObjs(S.sel, o => ({ ...o, x: Math.max(12 - o.w, Math.min(w - 12, o.x)), y: Math.max(12 - o.h, Math.min(h - 12, o.y)) }), 'keep')
  const snap = (a, b, k) => { const dx = b[0] - a[0], dy = b[1] - a[1]; if (k === 'line' || k === 'arrow') { const L = Math.hypot(dx, dy), t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4; return [a[0] + L * Math.cos(t), a[1] + L * Math.sin(t)] } const s = Math.max(Math.abs(dx), Math.abs(dy)); return [a[0] + Math.sign(dx || 1) * s, a[1] + Math.sign(dy || 1) * s] }
  const inkObj = (pts, st) => { const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x = Math.min(...xs), y = Math.min(...ys), W = Math.max(1, Math.max(...xs) - x), H = Math.max(1, Math.max(...ys) - y); return { ...st, id: uid(), type: 'ink', x, y, w: W, h: H, rot: 0, pts: pts.map(q => [(q[0] - x) / W, (q[1] - y) / H]) } }
  const markObj = (a, b, st) => {
    const im = inv(M), span = lines && textSpan(lines, pt(im, ...a), pt(im, ...b)); let rs = span?.map(r => rectT(M, r))
    if (!rs?.length) { if (st.kind !== 'high') return null; const r = normRect(a, b); if (r.w < 2 || r.h < 2) return null; rs = [r] }
    const x = Math.min(...rs.map(r => r.x)), y = Math.min(...rs.map(r => r.y)), W = Math.max(...rs.map(r => r.x + r.w)) - x, H = Math.max(...rs.map(r => r.y + r.h)) - y; if (W < 1 || H < 1) return null
    return { ...st, id: uid(), type: 'mark', x, y, w: W, h: H, rot: 0, rects: rs.map(r => [(r.x - x) / W, (r.y - y) / H, r.w / W, r.h / H]), text: span?.map(s => s.t).join(' ') }
  }
  const sample = l => { try { const c = wrap.current.querySelector('canvas'), k = c.width / w, r = rectT(M, l), x = Math.max(0, Math.round((r.x - 2) * k)), y = Math.max(0, Math.round((r.y - 1) * k)), d = c.getContext('2d').getImageData(x, y, 1, 1).data; return '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('') } catch { return '#ffffff' } }
  const dbl = e => { const id = e.target.closest?.('[data-obj]')?.dataset.obj; if (id) { if (objOf(id)?.type === 'text') set({ sel: [id], editing: { id } }); return } if (tool === 'select' && !boxAt(e, 4)) { const l = lineAt(at(e)); if (l) editLine(page, l, lines, sample(l)) } }
  const ed = S.editing && objs.find(o => o.id === S.editing.id), sel = objs.filter(o => S.sel.includes(o.id)), deco = decoObjs(page, index, total, S.doc.deco)
  const preview = () => { if (!draft) return null; if (draft.ink) return <Obj o={inkObj(draft.ink, S.style.ink)} />; const r = normRect(draft.a, draft.b); if (tool === 'mark') { const o = markObj(draft.a, draft.b, S.style.mark); return o && <Obj o={o} /> } if (tool === 'shape') { const { kind, ...st } = S.style.shape, lin = kind === 'line' || kind === 'arrow'; return <Obj o={{ ...st, type: kind, ...r, w: Math.max(1, r.w), h: Math.max(1, r.h), rot: 0, pts: lin ? [[+(draft.b[0] < draft.a[0]), +(draft.b[1] < draft.a[1])], [+(draft.b[0] >= draft.a[0]), +(draft.b[1] >= draft.a[1])]] : null }} /> } if (tool === 'crop') return <path d={`M0 0H${w}V${h}H0ZM${r.x} ${r.y}V${r.y + r.h}H${r.x + r.w}V${r.y}Z`} fill="#14161a" fill-opacity=".45" /> ; return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={tool === 'redact' ? S.style.redact.color : 'var(--accent)'} fill-opacity={tool === 'redact' ? .75 : .12} stroke="var(--accent)" stroke-width={1 / zoom} stroke-dasharray={`${4 / zoom} ${3 / zoom}`} /> }
  const hits = S.hits?.list.filter(x => x.pid === page.id && x.rect) || []
  // Les zones masquées sont déjà retirées à l'écran : l'aperçu montre exactement ce qui sera supprimé.
  const cover = JSON.stringify(objs.filter(o => o.type === 'redact').map(o => ({ mode: 'area', ...rectT(inv(M), o) })))
  return <section class="pagewrap" ref={wrap} data-page={page.id} aria-label={`Page ${index + 1}`}>
    <div class="sheet" style={{ width: w * zoom, height: h * zoom, cursor: tool === 'edit' && !hover ? 'default' : CURSOR[tool] }} onPointerDown={e => !e.target.closest('.widgets>*,.textedit') && down(e)} onClick={e => { if (ticking && !e.target.closest('[data-obj],.widgets>*,.textedit')) { const b = boxAt(e, e.pointerType === 'touch' ? 14 : 4); if (b) return tick(b); if (tool === 'select' && idle.current && !pinch.on && !e.target.closest('[data-hot=annot]') && zoneAt(e)) return writeAt(at(e)) } if (e.pointerType === 'touch' && ['edit', 'text', 'note'].includes(tool) && !e.target.closest('.textedit')) down(e) }} onDblClick={e => !e.target.closest('.widgets>*,.textedit') && dbl(e)}>
      <Raster free page={page} cover={cover} live={live} scale={zoom * Math.min(2, window.devicePixelRatio || 1)} />
      <Widgets page={page} zoom={zoom} active={tool === 'select'} rem={[...page.removals, ...JSON.parse(cover)]} />
      <svg ref={svg} class={'layer t-' + tool} viewBox={`0 0 ${w} ${h}`}
        onPointerMove={e => { if (tool === 'edit' && e.pointerType === 'mouse') { const l = lineAt(at(e)); if (l !== hover) setHover(l) } }} onPointerLeave={() => setHover(null)}>
        {/* Une surface transparente capte les gestes, sauf en sélection où les champs restent cliquables. */}
        <rect width={w} height={h} fill="transparent" class="ground" />
        {tool === 'edit' && lines?.map((l, i) => { const r = rectT(M, l); return <rect key={i} class={'line' + (l === hover ? ' on' : '')} x={r.x - 2} y={r.y - .5} width={r.w + 4} height={r.h + 1} rx="1.5" /> })}
        {tool === 'select' && annots.map(a => { const r = rectT(M, a), on = S.annot?.pid === page.id && S.annot.k === a.k; return <rect key={'a' + a.k} data-hot="annot" class={'hot annot' + (on ? ' on' : '')} x={r.x - 2} y={r.y - 1} width={r.w + 4} height={r.h + 2} rx="1.5" onClick={() => set({ annot: { ...a, pid: page.id }, sel: [], panel: null, cur: index })} /> })}
        {ticking && boxes.map((r, i) => <rect key={'b' + i} data-hot="case" class="hot box" x={r.x - 2.5} y={r.y - 2.5} width={r.w + 5} height={r.h + 5} rx="1.5"><title>Cocher</title></rect>)}
        {tool === 'select' && zones.map((r, i) => <rect key={'z' + i} class="zone" x={r.x} y={r.y} width={r.w} height={r.h} rx="1.5"><title>Écrire ici</title></rect>)}
        {hits.map((x, i) => { const r = rectT(M, x.rect); return <rect key={i} class={'hit' + (S.hits.list[S.hits.at] === x ? ' on' : '')} x={r.x - 1} y={r.y} width={r.w + 2} height={r.h} /> })}
        {objs.map(o => <g key={o.id} data-obj={o.id} class={'obj' + (S.hits?.list[S.hits.at]?.obj === o.id ? ' hit on' : '')}>
          <Obj o={o} hide={ed?.id === o.id} /><rect x={o.x - 3} y={o.y - 3} width={o.w + 6} height={o.h + 6} transform={o.rot ? `rotate(${o.rot} ${center(o).join(' ')})` : null} fill="transparent" class="grab"><title>{o.type === 'note' ? o.text : o.type === 'link' ? o.url : ''}</title></rect></g>)}
        <g pointer-events="none">{deco.map(o => <Obj key={o.id} o={o} />)}{preview()}</g>
        {!ed && sel.map(o => sel.length === 1 && S.sel.length === 1 ? <Handles key={o.id} o={o} zoom={zoom} start={startObj} /> : <rect key={o.id} x={o.x - 2} y={o.y - 2} width={o.w + 4} height={o.h + 4} transform={o.rot ? `rotate(${o.rot} ${center(o).join(' ')})` : null} fill="none" stroke="var(--accent)" stroke-width={1.5 / zoom} pointer-events="none" />)}
      </svg>
      {ed && <TextEditor key={ed.id} o={ed} zoom={zoom} next={nextLine} />}
    </div>
  </section>
}
export const Mini = memo(MiniBody)
function MiniBody({ page, width, index, total }) {
  const { w, h } = dispSize(page), k = width / Math.max(w, h), ref = useRef(), [live, setLive] = useState(false)
  useEffect(() => { const io = new IntersectionObserver(([e]) => e.isIntersecting && setLive(true), { rootMargin: '300px' }); io.observe(ref.current); return () => io.disconnect() }, [])
  return <div class="mini" ref={ref} style={{ width: w * k, height: h * k }}><Raster page={page} live={live} scale={k * Math.min(2, window.devicePixelRatio || 1)} /><svg viewBox={`0 0 ${w} ${h}`}>{(S.doc.objs[page.id] || []).map(o => <Obj key={o.id} o={o} />)}{decoObjs(page, index, total, S.doc.deco).map(o => <Obj key={o.id} o={o} />)}</svg></div>
}
