// Moteur PDF (MuPDF). Tourne dans un worker, et dans Node pour les tests.
import { detect } from './detect.js'
import { s2d, mul, inv, pt, rectT, cropOf, dispSize, inset, covered } from './geom.js'

export function createEngine(m) {
  const { PDFDocument, Document, DrawDevice, Pixmap, ColorSpace, Image, Matrix } = m
  let doc = null, temps = new Map()
  const bytesOf = (d, opt = 'garbage=compact,compress') => { const b = d.saveToBuffer(opt), u = b.asUint8Array().slice(); b.destroy?.(); return u }
  const kill = o => { try { o?.destroy?.() } catch { /* déjà libéré */ } }
  const withPage = (d, i, f) => { const p = d.loadPage(i); try { return f(p) } finally { kill(p) } }
  const clearTemps = () => { temps.forEach(t => kill(t.d)); temps.clear() }
  const sizeOf = (d, i) => withPage(d, i, p => { const b = p.getBounds(); return { w: b[2] - b[0], h: b[3] - b[1] } })

  /** Ouvre des octets en PDF non chiffré. Lève {code} si un mot de passe est requis. */
  function load(bytes, password) {
    let raw
    try { raw = Document.openDocument(bytes, 'application/pdf') } catch { throw { code: 'corrupt' } }
    const d = raw.asPDF?.() || raw
    if (!d.isPDF()) throw { code: 'corrupt' }
    if (d.needsPassword()) {
      if (password == null) throw { code: 'password' }
      if (!d.authenticatePassword(password)) throw { code: 'badpassword' }
    } else if (!d.hasPermission('edit')) {
      // Protégé contre la modification : on demande le mot de passe du propriétaire.
      if (password == null) throw { code: 'owner' }
      if (!d.authenticatePassword(password)) throw { code: 'badpassword' }
    }
    if (d.needsPassword() && !d.hasPermission('edit')) throw { code: 'owner' }
    if (!d.countPages()) throw { code: 'empty' }
    const clean = new PDFDocument(bytesOf(d, 'garbage,decrypt,compress'))
    kill(d)
    return clean
  }
  const imagePage = (d, bytes, fit) => {
    const im = new Image(bytes), iw = im.getWidth(), ih = im.getHeight()
    const land = iw > ih, W = fit ? (land ? 841.89 : 595.28) : iw * .75, H = fit ? (land ? 595.28 : 841.89) : ih * .75
    const mg = fit ? 28 : 0, s = Math.min((W - 2 * mg) / iw, (H - 2 * mg) / ih), w = iw * s, h = ih * s
    const res = d.addObject({ XObject: { Im0: d.addImage(im) } })
    d.insertPage(-1, d.addPage([0, 0, W, H], 0, res, `q ${w} 0 0 ${h} ${(W - w) / 2} ${(H - h) / 2} cm /Im0 Do Q`))
    kill(im)
  }

  // ---- Retraits définitifs (texte remplacé, zones effacées ou caviardées)
  const redactPass = (page, rects, ...how) => {
    if (!rects.length) return
    for (const r of rects) { const a = page.createAnnotation('Redact'); a.setRect([r.x, r.y, r.x + r.w, r.y + r.h]) }
    page.applyRedactions(false, ...how)
  }
  /** Boîte réellement visible d'une annotation : celle de son texte s'il y en a un (le cadre est souvent bien plus large). */
  const walkText = (st, v) => { st.walk(v); kill(st) }
  const annotBox = a => {
    const b = a.getBounds(); let box = { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] }
    if (a.getType() === 'FreeText') { const xs = [], ys = [], l = a.toDisplayList(); walkText(l.toStructuredText('preserve-whitespace'), { onChar(c, o, f, s, q) { if (c.trim()) { xs.push(q[0], q[2], q[4], q[6]); ys.push(q[1], q[3], q[5], q[7]) } } }); kill(l); if (xs.length) box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } }
    return box
  }
  /** Mots couverts par les zones masquées : ils ne doivent pas subsister ailleurs dans le fichier. */
  const hiddenIn = (d, i, rem) => {
    const zones = rem.filter(r => r.mode === 'area'), out = new Set(); if (!zones.length) return out
    withPage(d, i, p => { const st = p.toStructuredText(''), cur = zones.map(() => ''), end = () => cur.forEach((s, k) => { s = s.replace(/\s+/g, ' ').trim(); if (s.length > 3) out.add(s.toLowerCase()); cur[k] = '' })
      st.walk({ beginLine: end, endLine: end, onChar(c, o, f, s, q) { const x = (q[0] + q[6]) / 2, y = (q[1] + q[7]) / 2; zones.forEach((z, k) => { if (x > z.x && x < z.x + z.w && y > z.y && y < z.y + z.h) cur[k] += c }) } }); end(); kill(st) })
    return out
  }
  /** Efface ces mots du sommaire, des propriétés et des textes de remplacement. */
  const scrub = (d, words) => {
    const flat = s => s.replace(/\s+/g, ' ').trim().toLowerCase(), hit = s => { const t = flat(s); return t.length > 3 && words.some(w => t.includes(w) || (t.length > 5 && w.includes(t))) }
    const keys = ['Title', 'ActualText', 'Alt', 'E', 'Subject', 'Author', 'Keywords'], fix = (o, n) => { if (o.isDictionary()) { for (const k of keys) { const v = o.get(k); if (v.isString() && hit(v.asString())) o.put(k, d.newString('█████')) } if (n < 4) o.forEach(v => { if (!v.isIndirect() && (v.isDictionary() || v.isArray())) fix(v, n + 1) }) } else if (o.isArray() && n < 4) o.forEach(v => { if (!v.isIndirect()) fix(v, n + 1) }) }
    for (let i = 1; i < d.countObjects(); i++) { const o = d.newIndirect(i).resolve(); if (o.isDictionary() || o.isArray()) fix(o, 0) }
    const root = d.getTrailer().get('Root'), x = root.get('Metadata'); if (!x.isNull() && words.some(w => new TextDecoder().decode(x.readStream().asUint8Array()).toLowerCase().includes(w))) root.delete('Metadata')
  }
  const applyRemovals = (d, i, rem) => {
    const area = rem.filter(r => r.mode === 'area'), keys = new Set(rem.filter(r => r.mode === 'annot').map(r => r.k)); let kept = null
    // Annotations, champs et liens : retirés seulement s'ils sont visés ou recouverts, puis mis à l'abri.
    // Sans cela, le moteur supprime toute annotation dont le cadre touche la zone.
    withPage(d, i, page => {
      const drop = page.getAnnotations().filter((a, k) => keys.has(k) || covered(area, annotBox(a)))
      const ws = page.getWidgets().filter(w => { const b = w.getBounds(); return covered(area, { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] }) })
      ;[...drop, ...ws].forEach(a => page.deleteAnnotation(a))
      const an = page.getObject().get('Annots'), T = page.getTransform()
      if (an.isArray()) for (let k = an.length - 1; k >= 0; k--) { const o = an.get(k), s = o.get('Subtype'), r = o.get('Rect'); if (s.isName() && s.asName() === 'Link' && r.isArray()) { const v = [0, 1, 2, 3].map(z => r.get(z).asNumber()); if (covered(area, rectT(T, { x: Math.min(v[0], v[2]), y: Math.min(v[1], v[3]), w: Math.abs(v[2] - v[0]), h: Math.abs(v[3] - v[1]) }))) an.delete(k) } }
    })
    withPage(d, i, page => { const o = page.getObject(), an = o.get('Annots'); if (!an.isNull()) { kept = an; o.delete('Annots') } })
    withPage(d, i, page => {
      redactPass(page, [...rem.filter(r => r.mode === 'text'), ...area.map(inset)], 0, 0, 0)
      redactPass(page, area, 2, 1, 1)
    })
    withPage(d, i, page => { const o = page.getObject(); if (kept) o.put('Annots', kept) })
  }
  // ---- Copie complète d'une page. Le moteur, seul, ne copie ni annotations, ni liens, ni champs.
  const nameOf = o => o.isName() ? o.asName() : ''
  const copyDict = (d, o, skip) => { const n = d.newDictionary(); o.forEach((v, k) => { if (!skip.includes(k)) n.put(k, v) }); return n }
  const annotsOf = pg => { const a = pg.getObject().get('Annots'), out = []; if (a.isArray()) for (let i = 0; i < a.length; i++) if (a.get(i).isDictionary()) out.push(a.get(i)); return out }
  /** map : table de greffe entre deux documents, ou null dans un même document. */
  function copyAnnots(from, i, to, j, map) {
    withPage(from, i, a => withPage(to, j, b => {
      const list = to.newArray(), page = b.getObject()
      for (const o of annotsOf(a)) {
        const t = nameOf(o.get('Subtype')); if (t === 'Popup' || t === 'Widget' || (t === 'Link' && map && nameOf(o.get('A', 'S')) !== 'URI')) continue
        const c = copyDict(from, o, ['P', 'Popup', 'IRT', 'Parent', 'StructParent']), n = to.addObject(map ? map.graftObject(c) : c); n.put('P', page); list.push(n)
      }
      if (list.length) page.put('Annots', list)
    }))
  }
  /** Duplique les champs d'une page sous un nouveau nom, pour qu'ils se remplissent séparément. */
  function copyFields(d, i, j, suffix) {
    const names = {}, groups = {}
    withPage(d, i, a => withPage(d, j, b => {
      const ws = a.getWidgets(); if (!ws.length) return
      const page = b.getObject(), fields = d.getTrailer().get('Root', 'AcroForm', 'Fields'); let list = page.get('Annots'); if (!list.isArray()) { page.put('Annots', d.newArray()); list = page.get('Annots') }
      for (const w of ws) {
        const o = w.getObject(), name = w.getName(), to = names[name] ||= name + suffix, c = copyDict(d, o, ['P', 'Parent', 'Kids', 'T', 'StructParent'])
        const inherit = z => { for (const k of ['FT', 'Ff', 'V', 'DV', 'DA', 'Q', 'Opt', 'MaxLen']) if (z.get(k).isNull()) { const v = o.getInheritable(k); if (!v.isNull()) z.put(k, v) } }
        const n = d.addObject(c); n.put('P', page); list.push(n)
        if (w.getFieldType() === 'radiobutton') { let g = groups[name]; if (!g) { const q = d.newDictionary(); inherit(q); q.put('T', d.newString(to)); q.put('Kids', d.newArray()); g = groups[name] = d.addObject(q); if (fields.isArray()) fields.push(g) } g.get('Kids').push(n); n.put('Parent', g) } else { inherit(n); n.put('T', d.newString(to)); if (fields.isArray()) fields.push(n) }
      }
    }))
    return names
  }
  /** Renvoie [document, index] où les retraits de la page sont déjà appliqués. */
  function edited(idx, rem) {
    if (!rem?.length) return [doc, idx]
    const key = JSON.stringify(rem), t = temps.get(idx)
    if (t?.key === key) return [t.d, 0]
    if (t) kill(t.d)
    const d = new PDFDocument(); { const g = d.newGraftMap(); g.graftPage(0, doc, idx); copyAnnots(doc, idx, d, 0, g); kill(g) }
    withPage(d, 0, p => p.getAnnotations().forEach((a, k) => a.getObject().put('RetoucheK', k))) // Repère stable : l'indice change après un retrait.
    applyRemovals(d, 0, rem)
    const fresh = new PDFDocument(bytesOf(d, '')); kill(d) // Relu : le moteur garde sinon en cache une page sans ses annotations.
    temps.delete(idx); temps.set(idx, { key, d: fresh })
    if (temps.size > 24) { const k = temps.keys().next().value; kill(temps.get(k).d); temps.delete(k) }
    return [fresh, 0]
  }
  function paint(d, i, matrix, w, h, widgets) {
    const px = new Pixmap(ColorSpace.DeviceRGB, [0, 0, Math.max(1, Math.round(w)), Math.max(1, Math.round(h))], true)
    px.clear(255)
    const dev = new DrawDevice(Matrix.identity, px)
    try { withPage(d, i, p => { p.runPageContents(dev, matrix); p.runPageAnnots(dev, matrix); if (widgets) p.runPageWidgets(dev, matrix) }); dev.close() } finally { kill(dev) }
    return px
  }

  const styleOf = name => ({
    bold: /bold|black|heavy|semibold|demi|[-,]bd/i.test(name), italic: /ital|obli/i.test(name),
    family: /mono|courier|consol|menlo|typewriter/i.test(name) ? 'mono'
      : /calibri|carlito|lato|candara/i.test(name) ? 'carlito'
        : /times|serif(?!.*sans)|georgia|garamond|cambria|minion|roman|palatino|bookman|cmr|baskerville|didot|century/i.test(name) && !/sans/i.test(name) ? 'serif' : 'sans'
  })

  const api = {
    open({ bytes, password, kind }) {
      let d
      if (kind === 'image') { d = new PDFDocument(); imagePage(d, bytes, true) } else if (kind === 'blank') { d = new PDFDocument(); d.insertPage(-1, d.addPage([0, 0, 595.28, 841.89], 0, d.addObject({}), '')) } else d = load(bytes, password)
      clearTemps(); kill(doc); doc = d
      const g = k => { try { return doc.getMetaData(k) || '' } catch { return '' } }
      return { pages: api.sizes(0), meta: { title: g('info:Title'), author: g('info:Author'), subject: g('info:Subject'), keywords: g('info:Keywords') } }
    },
    sizes(from) { const out = []; for (let i = from; i < doc.countPages(); i++) out.push({ src: i, ...sizeOf(doc, i) }); return out },
    /** Ajoute des pages à la fin du document mère. L'ordre visible est géré par l'interface. */
    append({ bytes, password, kind, w = 595.28, h = 841.89 }) {
      const from = doc.countPages(); let flattened = false
      if (kind === 'image') imagePage(doc, bytes, true)
      else if (kind === 'blank') doc.insertPage(-1, doc.addPage([0, 0, w, h], 0, doc.addObject({}), ''))
      else {
        let o = load(bytes, password), forms = false
        for (let i = 0; i < o.countPages() && !forms; i++) forms = withPage(o, i, p => p.getWidgets().length > 0)
        if (forms) { o.bake(false, true); const b = bytesOf(o); kill(o); o = new PDFDocument(b); flattened = true }
        const map = doc.newGraftMap()
        const N = o.countPages(); for (let i = 0; i < N; i++) { map.graftPage(-1, o, i); copyAnnots(o, i, doc, from + i, map) }
        // Liens internes : recréés vers les pages ajoutées.
        for (let i = 0; i < N; i++) { const ls = withPage(o, i, p => p.getLinks().map(l => { let n = -1; try { if (!l.isExternal()) n = o.resolveLink(l) } catch { /* cible perdue */ } return [l.getBounds(), n] })); for (const [b, n] of ls) if (n >= 0 && n < N) withPage(doc, from + i, p => p.createLink(b, `#page=${from + n + 1}`)) }
        kill(map); kill(o)
      }
      return { pages: api.sizes(from), flattened }
    },
    duplicate({ src }) { const from = doc.countPages(); doc.graftPage(-1, doc, src); copyAnnots(doc, src, doc, from, null); return { fields: copyFields(doc, src, from, ` (${from + 1})`), pages: api.sizes(from) } },
    render({ page, scale, rem }) {
      const { w, h } = dispSize(page), [d, i] = edited(page.src, rem)
      const px = paint(d, i, mul(s2d(page), [scale, 0, 0, scale, 0, 0]), w * scale, h * scale)
      const out = { w: px.getWidth(), h: px.getHeight(), data: px.getPixels().slice().buffer }
      kill(px); return out
    },
    text({ src, rem }) {
      const [d, i] = edited(src, rem), lines = [], annots = []
      withPage(d, i, page => {
        let block = -1, cur = null, annot
        const flush = () => {
          if (cur && cur.chars.some(c => c.c.trim())) {
            while (!cur.chars[cur.chars.length - 1].c.trim()) cur.chars.pop()
            while (!cur.chars[0].c.trim()) cur.chars.shift()
            const tally = {}, cs = cur.chars
            cs.forEach(c => { const k = c.f + '|' + c.s.toFixed(2) + '|' + c.col; (tally[k] ||= { n: 0, c }).n++ })
            const top = Object.values(tally).sort((a, b) => b.n - a.n)[0].c
            const xs = cs.flatMap(c => [c.b[0], c.b[2]]), ys = cs.flatMap(c => [c.b[1], c.b[3]])
            const x = Math.min(...xs), y = Math.min(...ys)
            lines.push({ ...(annot != null ? { annot } : {}), text: cs.map(c => c.c).join(''), block, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, ox: cs[0].o[0], oy: cs[0].o[1], dir: cur.dir, len: Math.hypot(cs[cs.length - 1].e[0] - cs[0].o[0], cs[cs.length - 1].e[1] - cs[0].o[1]), size: top.s, color: top.col, font: top.f, ...styleOf(top.f), chars: cs.map(c => [c.c, ...c.b]) })
          }
          cur = null
        }
        const reader = {
          beginTextBlock() { block++ }, beginLine(b, wm, dir) { cur = { dir: [dir[0], dir[1]], chars: [] } }, endLine: flush,
          onChar(c, o, f, s, q, col) {
            if (!cur) return
            const xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]]
            const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(v => +v.toFixed(2))
            const [ux, uy] = cur.dir, adv = Math.abs((q[2] - q[0]) * ux + (q[3] - q[1]) * uy)
            const last = cur.chars[cur.chars.length - 1]
            // Un grand vide sépare deux cellules : on en fait deux textes distincts.
            if (last) { let k = cur.chars.length - 1; while (k > 0 && !cur.chars[k].c.trim()) k--; const g = cur.chars[k]; if (c.trim() && Math.abs((o[0] - g.e[0]) * ux + (o[1] - g.e[1]) * uy) > s * 1.6) { const dir = cur.dir; flush(); cur = { dir, chars: [] } } }
            const hex = '#' + (col.length === 1 ? [col[0], col[0], col[0]] : col.length === 4 ? [0, 1, 2].map(z => (1 - col[z]) * (1 - col[3])) : col).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')
            cur.chars.push({ c, o: [o[0], o[1]], e: [o[0] + adv * ux, o[1] + adv * uy], f: f.getName(), s, col: hex, b })
          }
        }
        walkText(page.toStructuredText('preserve-whitespace'), reader)
        page.getAnnotations().forEach((a, n) => {
          const type = a.getType(), tag = a.getObject().get('RetoucheK'), k = tag.isNumber() ? tag.asNumber() : n
          if (type === 'Popup' || a.getFlags() & 2) return // Annotation cachée.
          let text = ''; try { text = a.getContents() } catch { /* sans texte */ }
          annots.push({ k, type, text, ...annotBox(a) })
          if (type === 'FreeText') { annot = k; const l = a.toDisplayList(); walkText(l.toStructuredText('preserve-whitespace'), reader); kill(l) }
        })
      })
      return { lines, annots }
    },
    /** Cases vides et lignes à remplir, repérées sur l'image de la page. */
    shapes({ src, rem }) {
      const [d, i] = edited(src, rem), { w, h } = sizeOf(d, i), k = Math.min(4, Math.sqrt(12e6 / (w * h))), letters = []
      const px = paint(d, i, [k, 0, 0, k, 0, 0], w * k, h * k), W = px.getWidth(), H = px.getHeight(), a = px.getPixels(), st = a.length / (W * H), g = new Uint8Array(W * H)
      for (let p = 0, q = 0; p < g.length; p++, q += st) g[p] = (a[q] * 77 + a[q + 1] * 151 + a[q + 2] * 28) >> 8
      kill(px)
      // Une vraie lettre carrée (口, ロ…) n'est pas une case. Les polices de symboles, elles, en contiennent.
      withPage(d, i, p => walkText(p.toStructuredText('preserve-whitespace'), { onChar(c, o, f, s, q) { if (/[\p{L}\p{N}]/u.test(c) && !/dings|symbol|webd|marlett|icon|check/i.test(f.getName())) letters.push([Math.min(q[0], q[4]), Math.min(q[1], q[3]), Math.max(q[2], q[6]), Math.max(q[5], q[7])]) } }))
      const r = detect(g, W, H, k); r.boxes = r.boxes.filter(b => { const x = b.x + b.w / 2, y = b.y + b.h / 2; return !letters.some(l => x > l[0] && x < l[2] && y > l[1] && y < l[3] && b.w < (l[2] - l[0]) * 1.3) }); return r
    },
    widgets({ from = 0 }) {
      const all = {}
      for (let i = from; i < doc.countPages(); i++) withPage(doc, i, p => {
        const ws = p.getWidgets().map((w, k) => {
          const r = w.getBounds(), as = w.getObject().get('AS'), type = w.getFieldType()
          let size = 0; try { size = w.getDefaultAppearance().size } catch { /* sans apparence par défaut */ }
          return { key: `${i}:${k}`, name: w.getName(), type, x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1], value: type === 'text' || type === 'combobox' || type === 'listbox' ? w.getValue() || '' : null, on: as.isName() && as.asName() !== 'Off', options: type === 'combobox' || type === 'listbox' ? w.getOptions() : null, multiline: w.isMultiline(), maxLen: w.getMaxLen?.() || 0, readonly: w.isReadOnly(), size }
        })
        if (ws.length) all[i] = ws
      })
      return all
    },
    /** Première passe d'export : formulaire, retraits, ordre, rotation, cadrage. */
    prepare({ pages, form, flatten }) {
      const d = new PDFDocument(bytesOf(doc, 'garbage'))
      try {
        const used = new Set(pages.map(p => p.src)), done = new Set(), N = d.countPages()
        if (Object.keys(form).length) for (let i = 0; i < N; i++) withPage(d, i, p => p.getWidgets().forEach((w, k) => {
          const name = w.getName(), key = `${i}:${k}`, type = w.getFieldType(), as = w.getObject().get('AS')
          if (type === 'text' || type === 'combobox' || type === 'listbox') { if (name in form && !done.has(name)) { type === 'text' ? w.setTextValue(form[name]) : w.setChoiceValue(form[name]); w.update(); done.add(name) } } else if (type === 'checkbox') { if (key in form && (as.isName() && as.asName() !== 'Off') !== form[key]) { w.toggle(); w.update() } } else if (type === 'radiobutton' && form[name] === key && !(as.isName() && as.asName() !== 'Off')) { w.toggle(); w.update() }
        }))
        const hidden = new Set(); for (const p of pages) if (p.rem.length) { hiddenIn(d, p.src, p.rem).forEach(w => hidden.add(w)); applyRemovals(d, p.src, p.rem) }
        if (flatten) d.bake(true, true)
        const matrices = []
        for (const p of pages) withPage(d, p.src, pg => {
          const user = inv(pg.getTransform()), obj = pg.getObject()
          matrices.push(mul(inv(s2d(p)), user))
          if (p.crop) { const r = rectT(user, cropOf(p)), b = [r.x, r.y, r.x + r.w, r.y + r.h]; for (const k of ['CropBox', 'TrimBox', 'BleedBox', 'ArtBox']) if (k === 'CropBox' || !obj.get(k).isNull()) obj.put(k, b) }
          if (p.rot) { const cur = obj.getInheritable('Rotate'); obj.put('Rotate', (((cur.isNumber() ? cur.asNumber() : 0) + p.rot) % 360 + 360) % 360) }
        })
        d.rearrangePages(pages.map(p => p.src))
        return { bytes: bytesOf(d, used.size < N ? 'garbage=compact,compress' : 'garbage,compress'), matrices, hidden: [...hidden] }
      } finally { kill(d) }
    },
    /** Dernière passe : images allégées, métadonnées, chiffrement. */
    finish({ bytes, compress, password, meta, hidden = [] }) {
      const d = new PDFDocument(bytes)
      try {
        if (compress) shrink(d, compress)
        if (meta) for (const [k, v] of Object.entries({ Title: meta.title, Author: meta.author, Subject: meta.subject, Keywords: meta.keywords })) { try { if (v || d.getMetaData('info:' + k)) d.setMetaData('info:' + k, v || '') } catch { /* champ absent */ } }
        if (hidden.length) scrub(d, hidden)
        if (compress) try { d.subsetFonts() } catch { /* police non réductible */ }
        const opt = { garbage: compress ? 'deduplicate' : 'compact', compress: 'yes', 'compress-fonts': 'yes', 'compress-images': 'yes' }
        if (compress) opt.objstms = 'yes'
        if (password) Object.assign(opt, { encrypt: 'aes-256', 'user-password': password, 'owner-password': password, permissions: -1 })
        return bytesOf(d, opt)
      } finally { kill(d) }
    },
    /** Images des pages d'un PDF déjà exporté. */
    raster({ bytes, dpi, format, index }) {
      const d = new PDFDocument(bytes)
      try {
        const { w, h } = sizeOf(d, index), s = Math.min(dpi / 72, Math.sqrt(40e6 / (w * h)))
        const px = paint(d, 0 + index, [s, 0, 0, s, 0, 0], w * s, h * s, true)
        try {
          if (format === 'png') return px.asPNG().slice()
          const flat = new Pixmap(ColorSpace.DeviceRGB, [0, 0, px.getWidth(), px.getHeight()], false), a = px.getPixels(), b = flat.getPixels()
          for (let i = 0, j = 0; i < a.length; i += 4) { b[j++] = a[i]; b[j++] = a[i + 1]; b[j++] = a[i + 2] }
          const out = flat.asJPEG(90, false).slice(); kill(flat); return out
        } finally { kill(px) }
      } finally { kill(d) }
    },
    plain({ bytes }) { const d = new PDFDocument(bytes), out = []; for (let i = 0; i < d.countPages(); i++) out.push(withPage(d, i, p => p.toStructuredText('').asText())); kill(d); return out }
  }

  function shrink(d, level) {
    const max = { light: 2200, medium: 1500, strong: 1000 }[level], q = { light: 82, medium: 70, strong: 52 }[level]
    const N = d.countObjects(), masks = new Set()
    const each = f => { for (let i = 1; i < N; i++) { try { const o = d.newIndirect(i); if (o.isStream() && o.get('Subtype').isName() && o.get('Subtype').asName() === 'Image') f(o, i) } catch { /* objet illisible : laissé tel quel */ } } }
    each(o => { for (const k of ['SMask', 'Mask']) { const s = o.get(k); if (s.isIndirect()) masks.add(s.asIndirect()) } })
    each((o, i) => {
      if (masks.has(i) || (o.get('ImageMask').isBoolean() && o.get('ImageMask').asBoolean()) || o.get('Mask').isArray()) return
      const im = d.loadImage(o), w = im.getWidth(), h = im.getHeight()
      if (w * h < 20000) return kill(im)
      const s = Math.min(1, max / Math.max(w, h)), W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s))
      const px = new Pixmap(ColorSpace.DeviceRGB, [0, 0, W, H], false); px.clear(255)
      const dev = new DrawDevice(Matrix.identity, px)
      const plain = o.get('SMask').isNull() ? im : (() => { const p = im.toPixmap(), r = new Image(p); kill(p); return r })()
      dev.fillImage(plain, [W, 0, 0, H, 0, 0], 1); dev.close()
      const jpg = px.asJPEG(q, false), old = o.readRawStream(), oldLen = old.getLength(); kill(old)
      if (jpg.length < oldLen * .92) {
        o.writeRawStream(jpg)
        o.put('Filter', d.newName('DCTDecode')); o.put('ColorSpace', d.newName('DeviceRGB')); o.put('Width', W); o.put('Height', H); o.put('BitsPerComponent', 8)
        for (const k of ['DecodeParms', 'Decode', 'Intent']) o.delete(k)
      }
      kill(dev); kill(px); if (plain !== im) kill(plain); kill(im)
    })
  }
  return api
}
