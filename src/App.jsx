import { useEffect, useRef, useState } from 'preact/hooks'
import { S, useStore, set, undo, redo, call, engine, targets, rotatePages, deletePages, duplicatePages, movePages, copySel, pasteClip, removeObjs, patchObjs, endMerge, dismiss, resetDoc, finishEdit, addObj, uid, fit, DEF, objOf, toast, busy } from './store.js'
import * as A from './actions.js'
import { gestures } from './touch.js'
import { dispSize } from './geom.js'
import { ensureFont, layout } from './text.js'
import { PageView, Mini } from './Page.jsx'
import { Panel, Btn, Swatches } from './Panel.jsx'
import { MousePointer2, TextCursorInput, Type, Highlighter, Pencil, Shapes, Image as Img, Signature, EyeOff, Eraser, MessageSquare, Link2, Stamp, SquarePen, Undo2, Redo2, Search, Printer, Download, ZoomIn, ZoomOut, RotateCcw, RotateCw, Trash2, Copy, FilePlus, Files, FileUp, X, SlidersHorizontal, ArrowUp, ArrowDown, FolderOpen, Combine, Minimize2, Lock, FileText, Maximize } from 'lucide-preact'

export const Logo = ({ s = 28 }) => <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true"><path d="M7 3h12l7 7v17a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="var(--accent)" /><path d="M19 3l7 7h-5a2 2 0 0 1-2-2z" fill="#b9c8fa" /><path d="M10 23l1-4 7.5-7.5 3 3L14 22z" fill="#fff" /></svg>
const useTool = t => () => { set({ tool: t, sel: [], editing: null, panel: null, drawer: false }) }

function Home() {
  const [over, setOver] = useState(false), open = async then => A.openFiles(await A.pick(A.ACCEPT, true), then)
  const tasks = [['Modifier le texte', TextCursorInput, useTool('edit')], ['Remplir et signer', Signature, () => set({ dialog: { type: 'sign' } })], ['Fusionner des PDF', Combine, null], ['Réorganiser les pages', Files, () => set({ drawer: 'pages' })], ['Compresser', Minimize2, () => set({ panel: 'zip', drawer: 'panel' })], ['Masquer des données', EyeOff, useTool('redact')], ['Annoter', Highlighter, useTool('mark')], ['Protéger par mot de passe', Lock, () => set({ panel: 'lock', drawer: 'panel' })]]
  useEffect(() => { const t = setTimeout(() => call('boot').catch(() => {}), 600); return () => clearTimeout(t) }, [])
  return <div class="home" onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={e => e.currentTarget === e.target && setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); A.openFiles([...e.dataTransfer.files]) }}>
    <header><Logo /><strong>Retouche PDF</strong></header>
    <main>
      <h1>Modifiez vos PDF, gratuitement et sans inscription</h1>
      <p class="lead">Votre fichier reste sur votre appareil : il n’est jamais envoyé sur un serveur.</p>
      <div class={'drop' + (over ? ' over' : '')}>
        <FileUp size={34} strokeWidth={1.4} aria-hidden="true" />
        <Btn class="primary big" icon={FolderOpen} onClick={() => open()}>Choisir un PDF</Btn>
        <p>ou déposez-le ici. Les images JPG et PNG sont acceptées aussi.</p>
      </div>
      <p class="alt"><button type="button" class="linkish" onClick={() => A.openSample()}>Essayer avec un exemple</button><button type="button" class="linkish" onClick={A.openBlank}>Partir d’une page blanche</button></p>
      <h2>Que voulez-vous faire ?</h2>
      <ul class="tasks">{tasks.map(([l, I, f]) => <li key={l}><button type="button" onClick={() => open(f)}><I size={20} strokeWidth={1.7} aria-hidden="true" /><span>{l}</span></button></li>)}</ul>
    </main>
    <footer>{['source.zip', 'licences.txt'].map((f, i) => <a key={f} href={f} download={i ? undefined : ''} onClick={e => { if (A.framed) { e.preventDefault(); A.saveOwn(f) } }}>{i ? 'Licences' : 'Code source'}</a>)}</footer>
  </div>
}

const STAMPS = [['APPROUVÉ', '#0b7a4b'], ['REFUSÉ', '#d92d20'], ['CONFIDENTIEL', '#d92d20'], ['BROUILLON', '#4a4f59'], ['PAYÉ', '#0b7a4b'], ['COPIE', '#1f4bd8'], ['Lu et approuvé', '#1f4bd8'], ['Date du jour', '#1b1d22']]
async function stamp([t, color]) {
  const date = t === 'Date du jour', b = { ...DEF.text, id: uid(), type: 'text', text: date ? new Date().toLocaleDateString('fr-FR') : t, color, bold: !date, size: date ? 12 : 20, border: date ? 0 : 1.8, pad: date ? 0 : 9, wrap: false, rot: 0, x: 0, y: 0, w: 1, h: 1 }
  A.seenPage(); await ensureFont(b); const L = layout(b), [x, y] = A.viewCenter(); addObj(S.doc.pages[S.cur].id, { ...b, w: L.w, h: L.h, x: x - L.w / 2, y: y - L.h / 2 }); set({ sel: [b.id], tool: 'select', panel: null })
}
function Menu({ label, icon: I, items }) {
  const [pos, setPos] = useState(null), ref = useRef()
  useEffect(() => { if (!pos) return; const c = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setPos(null) }; addEventListener('pointerdown', c); addEventListener('keydown', c); addEventListener('resize', c); return () => { removeEventListener('pointerdown', c); removeEventListener('keydown', c); removeEventListener('resize', c) } }, [pos])
  return <div class="menuwrap" ref={ref}><button type="button" class={'tool' + (pos ? ' on' : '')} aria-haspopup="menu" aria-expanded={!!pos} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setPos(pos ? null : innerWidth < 860 ? { left: Math.max(8, Math.min(innerWidth - 210, r.left)), bottom: innerHeight - r.top + 6 } : { left: Math.min(innerWidth - 210, r.left), top: r.bottom + 6 }) }}><I size={21} strokeWidth={1.6} aria-hidden="true" /><span>{label}</span></button>
    {pos && <div class="menu" role="menu" style={pos}>{items.map(([l, f, c]) => <button key={l} type="button" role="menuitem" style={c ? { color: c, fontWeight: 650 } : null} onClick={() => { setPos(null); f() }}>{l}</button>)}</div>}</div>
}
const TOOLS = [[['select', 'Sélection', MousePointer2]], [['edit', 'Modifier le texte', TextCursorInput], ['text', 'Ajouter du texte', Type]], [['mark', 'Surligner', Highlighter], ['ink', 'Dessiner', Pencil], ['shape', 'Formes', Shapes], ['note', 'Commenter', MessageSquare]], [['!img', 'Image', Img], ['!sign', 'Signature', Signature], ['!stamp', 'Tampon', Stamp]], [['redact', 'Masquer', EyeOff], ['erase', 'Effacer', Eraser]], [['link', 'Lien', Link2], ['field', 'Champ', SquarePen]]]
function Toolbar() {
  const act = { '!img': async () => A.addImages(await A.pick('image/*', true)), '!sign': () => set({ dialog: { type: 'sign' } }) }
  return <nav class="tools" aria-label="Outils">{TOOLS.map((g, i) => <div class="tgroup" key={i}>{g.map(([k, l, I]) => k === '!stamp' ? <Menu key={k} label={l} icon={I} items={STAMPS.map(s => [s[0], () => stamp(s), s[1]])} /> : <button key={k} type="button" class={'tool' + (S.tool === k ? ' on' : '')} aria-pressed={k[0] === '!' ? undefined : S.tool === k} onClick={act[k] || (() => set({ tool: k, sel: [], editing: null, panel: null, drawer: false }))}><I size={21} strokeWidth={1.6} aria-hidden="true" /><span>{l}</span></button>)}</div>)}</nav>
}
function Top({ zoom, setZoom }) {
  const name = S.doc.name
  return <header class="top">
    <button type="button" class="brand" title="Ouvrir un autre fichier" aria-label="Retouche PDF : ouvrir un autre fichier" onClick={() => S.dirty ? set({ dialog: { type: 'leave' } }) : resetDoc()}><Logo /></button>
    <label class="fname"><input type="text" value={name} aria-label="Nom du fichier" onInput={e => { S.doc = { ...S.doc, name: e.target.value }; set({}) }} onKeyDown={e => e.key === 'Enter' && e.target.blur()} size={Math.max(6, Math.min(30, name.length + 1))} /><span>.pdf</span></label>
    <div class="cluster"><Btn class="icon" icon={Undo2} label="Annuler (Ctrl+Z)" disabled={!S.past.length} onClick={undo} /><Btn class="icon" icon={Redo2} label="Rétablir (Ctrl+Y)" disabled={!S.future.length} onClick={redo} /></div>
    <div class="cluster zoom"><Btn class="icon" icon={ZoomOut} label="Zoom arrière" onClick={() => setZoom(zoom / 1.2)} /><button type="button" class="pct" title="Revenir à 100 %" onClick={() => setZoom(1.333)}>{Math.round(zoom / 1.3333 * 100)} %</button><Btn class="icon" icon={ZoomIn} label="Zoom avant" onClick={() => setZoom(zoom * 1.2)} /><Btn class="icon" icon={Maximize} label="Ajuster à la largeur" onClick={() => set({ zoom: null })} /></div>
    <div class="cluster end"><Btn class="icon" icon={Search} label="Rechercher (Ctrl+F)" onClick={() => set({ panel: S.panel === 'find' ? null : 'find', hits: null, sel: [], drawer: 'panel' })} />{!A.framed && <Btn class="icon" icon={Printer} label="Imprimer (Ctrl+P)" onClick={A.printDoc} />}<Btn class="primary dl" icon={Download} label="Télécharger le PDF" onClick={() => A.download()}>Télécharger</Btn></div>
  </header>
}
function Pages() {
  const { pages } = S.doc, [drop, setDrop] = useState(null), tg = targets(), last = useRef(0)
  const click = (e, i) => {
    const id = pages[i].id; if (e.shiftKey) { const [a, b] = [Math.min(last.current, i), Math.max(last.current, i)]; return set({ picked: pages.slice(a, b + 1).map(p => p.id), cur: i }) }
    last.current = i; if (e.ctrlKey || e.metaKey) { const cur = S.picked.length ? S.picked : [pages[S.cur].id]; return set({ picked: cur.includes(id) && cur.length > 1 ? cur.filter(x => x !== id) : [...cur, id], cur: i }) }
    set({ picked: [id], cur: i }); A.goto(i)
  }
  const shift = dir => { const ix = tg.map(id => pages.findIndex(p => p.id === id)); dir < 0 ? movePages(tg, Math.max(0, Math.min(...ix) - 1)) : movePages(tg, Math.min(pages.length, Math.max(...ix) + 2)); S.cur = S.doc.pages.findIndex(p => p.id === tg[0]); set({ picked: tg }) }
  const dragAt = (e, i) => { const r = e.currentTarget.getBoundingClientRect(); return i + (e.clientY > r.top + r.height / 2 ? 1 : 0) }
  useEffect(() => { document.querySelector('.pages li.cur')?.scrollIntoView({ block: 'nearest' }) }, [S.cur])
  return <aside class={'pages' + (S.drawer === 'pages' ? ' show' : '')} aria-label="Pages">
    <header class="phead"><h2>{tg.length > 1 ? `${tg.length} pages choisies` : 'Pages'}</h2>{S.drawer === 'pages' && <button type="button" class="icon closer" aria-label="Fermer" onClick={() => set({ drawer: false })}><X size={18} aria-hidden="true" /></button>}</header>
    <div class="pact"><Btn class="icon" icon={RotateCcw} label="Pivoter à gauche" onClick={() => rotatePages(tg, -90)} /><Btn class="icon" icon={RotateCw} label="Pivoter à droite" onClick={() => rotatePages(tg, 90)} /><Btn class="icon" icon={ArrowUp} label="Monter" onClick={() => shift(-1)} /><Btn class="icon" icon={ArrowDown} label="Descendre" onClick={() => shift(1)} /><Btn class="icon" icon={Copy} label="Dupliquer" onClick={() => duplicatePages(tg)} /><Btn class="icon" icon={Trash2} label="Supprimer" onClick={() => deletePages(tg)} /></div>
    <ol onDragOver={e => { e.preventDefault() }} onDrop={e => { e.preventDefault(); const at = drop ?? pages.length; setDrop(null); if (e.dataTransfer.files.length) return A.appendFiles([...e.dataTransfer.files], at); movePages(tg, at); S.cur = S.doc.pages.findIndex(p => p.id === tg[0]); set({}) }}>
      {pages.map((p, i) => <li key={p.id} class={(i === S.cur ? 'cur ' : '') + (S.picked.includes(p.id) ? 'pick ' : '') + (drop === i ? 'before ' : '') + (drop === pages.length && i === pages.length - 1 ? 'after' : '')} draggable onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); if (!S.picked.includes(p.id)) set({ picked: [p.id], cur: i }) }} onDragOver={e => { e.preventDefault(); setDrop(dragAt(e, i)) }} onDragEnd={() => setDrop(null)}>
        <button type="button" aria-label={`Page ${i + 1}`} aria-current={i === S.cur ? 'page' : undefined} onClick={e => click(e, i)}><Mini page={p} width={132} index={i} total={pages.length} objs={S.doc.objs[p.id]} deco={S.doc.deco} /><span>{i + 1}</span></button></li>)}
    </ol>
    <div class="pfoot"><Btn icon={Files} onClick={async () => A.appendFiles(await A.pick(A.ACCEPT, true))}>Ajouter</Btn><Btn icon={FilePlus} onClick={() => busy('Ajout…', A.addBlank)}>Page blanche</Btn></div>
  </aside>
}

// ---------- Boîtes de dialogue
function Dialog({ title, children, close }) {
  const ref = useRef(); useEffect(() => { const d = ref.current; d.showModal(); return () => d.open && d.close() }, [])
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); close() }} onKeyDown={e => e.stopPropagation()} onPointerDown={e => e.target === ref.current && close()}><div class="dlg"><header class="phead"><h2>{title}</h2><button type="button" class="icon" aria-label="Fermer" onClick={close}><X size={18} aria-hidden="true" /></button></header>{children}</div></dialog>
}
function Password({ d }) {
  const [v, setV] = useState('')
  return <Dialog title="Document protégé" close={() => d.ok(null)}><form onSubmit={e => { e.preventDefault(); v && d.ok(v) }}><p>{d.code === 'owner' ? <>« {d.name} » est protégé contre la modification. Saisissez le mot de passe de son propriétaire pour l’éditer.</> : <>Saisissez le mot de passe de « {d.name} » pour l’ouvrir.</>}</p><label class="field"><span>Mot de passe</span><input type="password" autocomplete="off" autofocus value={v} onInput={e => setV(e.target.value)} aria-invalid={d.code === 'badpassword'} />{d.code === 'badpassword' && <small class="err" role="alert">Mot de passe incorrect. Réessayez.</small>}</label><div class="dfoot"><Btn onClick={() => d.ok(null)}>Annuler</Btn><button type="submit" class="primary" disabled={!v}><span>Ouvrir</span></button></div></form></Dialog>
}
const HANDS = [['GreatVibes-Regular', 1], ['Sacramento-Regular', 1.05], ['HomemadeApple-Regular', .68], ['MrsSaintDelafield-Regular', 1.2]]
let past = []
function Sign() {
  const [tab, setTab] = useState('draw'), [color, setColor] = useState('#1b1d22'), [name, setName] = useState(''), [hand, setHand] = useState(0), [ready, setReady] = useState(false), [strokes, setStrokes] = useState([]), [clean, setClean] = useState(true), cv = useRef(), cur = useRef(null)
  const close = () => set({ dialog: null })
  useEffect(() => { Promise.all(HANDS.map(h => ensureFont(h[0]))).then(() => setReady(true)).catch(() => {}) }, [])
  const render = (c, k, w, h) => { const x = c.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, w, h); x.strokeStyle = x.fillStyle = color; x.lineCap = x.lineJoin = 'round'; for (const s of cur.current ? [...strokes, cur.current] : strokes) { for (let i = 1; i < s.length; i++) { const a = s[i - 1], b = s[i], p = s[i - 2] || a; x.beginPath(); x.lineWidth = b[2]; x.moveTo((p[0] + a[0]) / 2, (p[1] + a[1]) / 2); x.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); x.stroke() } if (s.length === 1) { x.beginPath(); x.arc(s[0][0], s[0][1], 1.6, 0, 7); x.fill() } } }
  const paint = () => { const c = cv.current; if (c) render(c, 2, 480, 200) }
  useEffect(paint, [strokes, color, tab])
  const pos = e => { const r = cv.current.getBoundingClientRect(); return [(e.clientX - r.left) * 480 / r.width, (e.clientY - r.top) * 200 / r.height] }
  const down = e => { e.preventDefault(); cv.current.setPointerCapture(e.pointerId); const p = pos(e); cur.current = [[...p, 2.6]]; paint() }
  const move = e => { if (!cur.current) return; const p = pos(e), l = cur.current[cur.current.length - 1], d = Math.hypot(p[0] - l[0], p[1] - l[1]); if (d < 1.2) return; cur.current.push([...p, l[2] * .7 + Math.max(1.3, 3.4 - d * .09) * .3]); paint() }
  const up = () => { if (!cur.current) return; const s = cur.current; cur.current = null; setStrokes(x => [...x, s]) }
  const trim = async c => { const x = c.getContext('2d'), { width: W, height: H } = c, a = x.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = 0, y1 = 0; for (let i = 3, p = 0; i < a.length; i += 4, p++) if (a[i] > 8) { const X = p % W, Y = p / W | 0; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y } if (x1 < x0) return null; const o = document.createElement('canvas'); o.width = x1 - x0 + 9; o.height = y1 - y0 + 9; o.getContext('2d').drawImage(c, 4 - x0, 4 - y0); const b = await new Promise(r => o.toBlob(r)); return { bytes: new Uint8Array(await b.arrayBuffer()), mime: 'image/png', w: o.width, h: o.height } }
  const place = im => { if (!im) return toast('La signature est vide.', 'error'); past = [{ ...im, url: URL.createObjectURL(new Blob([im.bytes], { type: im.mime })) }, ...past.filter(p => p.bytes !== im.bytes)].slice(0, 3); A.placeImage(im, .28, true); close() }
  const useDraw = async () => { const c = document.createElement('canvas'); c.width = 1920; c.height = 800; render(c, 4, 480, 200); place(await trim(c)) }
  const useType = async () => { const c = document.createElement('canvas'), [f, k] = HANDS[hand], s = 150 * k; let x = c.getContext('2d'); x.font = `${s}px "${f}"`; c.width = Math.min(6000, x.measureText(name).width + 200); c.height = 420; x = c.getContext('2d'); x.font = `${s}px "${f}"`; x.fillStyle = color; x.fillText(name, 90, 250); place(await trim(c)) }
  const useFile = async () => { const [f] = await A.pick('image/*'); if (!f) return; const im = await A.readImage(f, { max: 1600, clean }).catch(() => null); if (!im) return toast('Cette image n’a pas pu être lue. Essayez en PNG ou en JPG.', 'error'); place(im) }
  return <Dialog title="Ajouter une signature" close={close}>
    <div class="seg tabs" role="tablist">{[['draw', 'Dessiner'], ['type', 'Écrire'], ['file', 'Importer']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'draw' && <div class="pad"><canvas ref={cv} width="960" height="400" aria-label="Zone de dessin de la signature" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />{!strokes.length && !cur.current && <span>Signez ici, à la souris ou au doigt</span>}</div>}
    {tab === 'type' && <><label class="field"><span>Votre nom</span><input type="text" autofocus value={name} onInput={e => setName(e.target.value)} maxLength={60} /></label><div class="hands">{HANDS.map(([f, k], i) => <button key={f} type="button" class={hand === i ? 'on' : ''} aria-pressed={hand === i} aria-label={`Écriture ${i + 1}`} style={{ fontFamily: ready ? `"${f}"` : null, fontSize: 32 * k, color }} onClick={() => setHand(i)}>{name || 'Votre nom'}</button>)}</div></>}
    {tab === 'file' && <div class="filetab"><p>Choisissez une photo ou un scan de votre signature.</p><label class="check"><input type="checkbox" checked={clean} onChange={e => setClean(e.target.checked)} />Rendre le fond blanc transparent</label></div>}
    {tab !== 'file' && <Swatches label="Couleur" value={color} list={['#1b1d22', '#1f4bd8', '#0b2a8a']} onChange={setColor} />}
    {past.length > 0 && <div class="field"><span>Signatures de cette session</span><div class="hist">{past.map((p, i) => <button key={i} type="button" aria-label={`Réutiliser la signature ${i + 1}`} onClick={() => { A.placeImage(p, .28, true); close() }}><img src={p.url} alt="" /></button>)}</div></div>}
    <div class="dfoot">{tab === 'draw' && <Btn onClick={() => setStrokes([])} disabled={!strokes.length}>Recommencer</Btn>}<Btn class="primary" disabled={tab === 'draw' ? !strokes.length : tab === 'type' ? !name.trim() || !ready : false} onClick={tab === 'draw' ? useDraw : tab === 'type' ? useType : useFile}>{tab === 'file' ? 'Choisir une image' : 'Placer la signature'}</Btn></div>
  </Dialog>
}
const Leave = () => <Dialog title="Fermer ce document ?" close={() => set({ dialog: null })}><p>Vos dernières modifications n’ont pas été téléchargées. Elles seront perdues.</p><div class="dfoot"><Btn onClick={() => resetDoc()}>Fermer sans télécharger</Btn><Btn class="primary" onClick={() => { set({ dialog: null }); A.download() }}>Télécharger</Btn></div></Dialog>

const own = pid => { const l = S.doc.objs[pid]; return l && S.sel.length ? S.sel.filter(i => l.some(o => o.id === i)).join() + '|' + S.sel.length + '|' + (l.some(o => o.id === S.editing?.id) ? S.editing.id : '') : l && S.editing ? S.editing.id : '' }
function Editor() {
  const stage = useRef(), [vw, setVw] = useState(800), { pages } = S.doc, W = Math.max(...pages.map(p => dispSize(p).w)), fitZ = Math.max(.2, Math.min(1.8, (vw - (vw < 700 ? 24 : 72)) / W)), zoom = S.zoom || fitZ
  useEffect(() => { const ro = new ResizeObserver(([e]) => setVw(e.contentRect.width)); ro.observe(stage.current); return () => ro.disconnect() }, [])
  const setZoom = (z, at) => {
    const el = stage.current, n = Math.max(.2, Math.min(6, z)), r = el.getBoundingClientRect(), ax = at ? at[0] - r.left : r.width / 2, ay = at ? at[1] - r.top : r.height / 2, k = n / zoom, sx = el.scrollLeft, sy = el.scrollTop
    set({ zoom: n }); requestAnimationFrame(() => requestAnimationFrame(() => { el.scrollLeft = (sx + ax) * k - ax; el.scrollTop = (sy + ay) * k - ay }))
  }
  const zr = useRef(); zr.current = [zoom, setZoom]
  useEffect(() => {
    const el = stage.current, wheel = e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zr.current[1](zr.current[0] * Math.exp(-e.deltaY * .0025), [e.clientX, e.clientY]) }; let raf
    const scroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const m = el.getBoundingClientRect(), y = m.top + m.height * .4; let best = 0, bd = 1e9; el.querySelectorAll('[data-page]').forEach((p, i) => { const r = p.getBoundingClientRect(), d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (d < bd) { bd = d; best = i } }); if (best !== S.cur && !S.sel.length) set({ cur: best }) }) }
    const key = e => {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !['checkbox', 'radio', 'range', 'color'].includes(e.target.type)
      if (S.dialog || S.busy) return; if (S.editing && !inField) finishEdit()
      if (mod && k === 's') { e.preventDefault(); return A.download() } if (mod && k === 'p') { e.preventDefault(); return A.framed ? undefined : A.printDoc() } if (mod && k === 'f') { e.preventDefault(); return set({ panel: 'find', sel: [], drawer: 'panel' }) }
      if (inField) return
      if (mod && k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo() } if (mod && k === 'y') { e.preventDefault(); return redo() }
      if (mod && k === 'c' && S.sel.length) { e.preventDefault(); return copySel() } if (mod && k === 'x' && S.sel.length) { e.preventDefault(); copySel(); return removeObjs(S.sel) } if (mod && k === 'd' && S.sel.length) { e.preventDefault(); copySel(); return pasteClip() }
      if (mod && k === 'a') { e.preventDefault(); return set({ sel: (S.doc.objs[S.doc.pages[S.cur].id] || []).map(o => o.id), tool: 'select' }) }
      if (mod && (k === '+' || k === '=')) { e.preventDefault(); return zr.current[1](zr.current[0] * 1.2) } if (mod && k === '-') { e.preventDefault(); return zr.current[1](zr.current[0] / 1.2) } if (mod && k === '0') { e.preventDefault(); return set({ zoom: null }) }
      if (e.key === 'Escape') return set({ sel: [], annot: null, tool: 'select', panel: S.panel === 'find' ? null : S.panel, hits: null, drawer: false })
      if ((e.key === 'Delete' || e.key === 'Backspace') && S.annot) { e.preventDefault(); return A.removeAnnot(S.annot) }
      if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel.length) { e.preventDefault(); return removeObjs(S.sel) }
      if (e.key === 'Enter' && S.sel.length === 1 && objOf(S.sel[0])?.type === 'text' && e.target === document.body) { e.preventDefault(); return set({ editing: { id: S.sel[0] } }) }
      const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (mv && S.sel.length && !/^(checkbox|radio|range)$/.test(e.target.type)) { e.preventDefault(); const s = e.shiftKey ? 10 : 1; patchObjs(S.sel, o => ({ ...o, x: o.x + mv[0] * s, y: o.y + mv[1] * s }), 'nudge' + S.sel) }
    }
    const paste = async e => { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || S.dialog) return; const f = [...(e.clipboardData?.files || [])].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); return A.addImages(f) } pasteClip() }
    const leave = e => { if (S.dirty) { e.preventDefault(); e.returnValue = '' } }
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('scroll', scroll); addEventListener('keydown', key); addEventListener('paste', paste); addEventListener('beforeunload', leave)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('scroll', scroll); removeEventListener('keydown', key); removeEventListener('paste', paste); removeEventListener('beforeunload', leave); cancelAnimationFrame(raf) }
  }, [])
  useEffect(() => gestures(stage.current, () => zr.current[0], (z, m) => zr.current[1](z, m)), [])
  // Sur petit écran, un texte trop petit pour être lu est agrandi pendant la saisie.
  useEffect(() => { const o = S.editing && objOf(S.editing.id); if (!o || vw > 700 || o.size * zoom >= 12) return; const el = document.querySelector('.textedit')?.getBoundingClientRect(); if (el) setZoom(Math.min(3, 14 / o.size), [el.left, el.top + el.height / 2]) }, [S.editing?.id])
  return <div class="app">
    <Top zoom={zoom} setZoom={setZoom} /><Toolbar /><Pages />
    <main class="stage" ref={stage} onPointerDown={e => { if (e.target === stage.current || e.target.classList.contains('pagewrap') || e.target.classList.contains('flow')) set({ sel: [], editing: null }) }} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={e => { const f = [...e.dataTransfer.files]; if (!f.length) return; e.preventDefault(); const im = f.filter(x => x.type.startsWith('image/')); im.length === f.length ? A.addImages(im) : A.appendFiles(f) }}>
      <div class="flow">{pages.map((p, i) => <PageView key={p.id} page={p} index={i} zoom={zoom} total={pages.length} objs={S.doc.objs[p.id]} deco={S.doc.deco} tool={S.tool} hits={S.hits} form={S.widgets[p.src] && S.doc.form} sel={own(p.id)} annot={S.annot?.pid === p.id && S.annot.k} shape={S.style.shape.kind} />)}</div></main>
    <Panel />
    <div class="mobile"><Btn icon={Files} on={S.drawer === 'pages'} onClick={() => set({ drawer: S.drawer === 'pages' ? false : 'pages' })}>Pages</Btn>{S.sel.length > 0 || S.annot ? <Btn class="danger" icon={Trash2} onClick={() => S.annot ? A.removeAnnot(S.annot) : removeObjs(S.sel)}>Supprimer</Btn> : <span>{S.cur + 1} / {pages.length}</span>}<Btn icon={SlidersHorizontal} on={S.drawer === 'panel'} onClick={() => set({ drawer: S.drawer === 'panel' ? false : 'panel' })}>Options</Btn></div>
    {S.drawer && <div class="scrim" onClick={() => set({ drawer: false })} />}
  </div>
}
export function App() {
  useStore(); const d = S.dialog
  useEffect(() => { document.title = S.open ? `${S.doc.name || 'document'}.pdf · Retouche PDF` : 'Retouche PDF : modifier un PDF gratuitement' }, [S.open, S.doc.name])
  return <>{S.open ? <Editor /> : <Home />}
    {d?.type === 'password' && <Password key={d.id} d={d} />}{d?.type === 'sign' && <Sign />}{d?.type === 'leave' && <Leave />}
    {S.busy && <div class="busy" role="status"><div><i /><p>{engine.progress != null && engine.progress < 1 ? `Premier lancement : chargement du moteur, ${Math.round(engine.progress * 100)} %` : S.busy}</p></div></div>}
    <div class="toasts" role="status" aria-live="polite">{S.toasts.map(t => <div key={t.id} class={'toast ' + t.kind}><span>{t.text}</span>{t.action && <button type="button" onClick={() => { t.action.run(); dismiss(t.id) }}>{t.action.label}</button>}<button type="button" class="icon" aria-label="Fermer" onClick={() => dismiss(t.id)}><X size={16} aria-hidden="true" /></button></div>)}</div></>
}
