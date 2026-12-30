// Dessine les objets ajoutés par l'utilisateur dans le PDF (pdf-lib).
import { PDFDocument, StandardFonts, rgb, BlendMode, LineCapStyle, PDFString, PDFHexString, PDFName, pushGraphicsState, popGraphicsState, concatTransformationMatrix, setCharacterSpacing, setTextRenderingMode, setCharacterSqueeze, TextRenderingMode } from '@cantoo/pdf-lib'
import fontkit from '@cantoo/fontkit'
import { dispSize, rotV, center, mul, rectT, s2d, pt } from './geom.js'
import { paths, textLines } from './shapes.js'

const col = h => { const v = parseInt(h.slice(1), 16); return rgb((v >> 16) / 255, (v >> 8 & 255) / 255, (v & 255) / 255) }

export async function draw({ bytes, pages, matrices, assets, loadFont }) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false }); pdf.registerFontkit(fontkit)
  const fonts = {}, images = {}
  const font = f => fonts[f] ||= loadFont(f).then(b => pdf.embedFont(b, { subset: true, features: { liga: false, clig: false, kern: false } }))
  const image = id => images[id] ||= assets[id].mime === 'image/jpeg' ? pdf.embedJpg(assets[id].bytes) : pdf.embedPng(assets[id].bytes)
  let helv; const fieldNames = new Set(), form = pages.some(p => p.objs.some(o => o.type === 'field')) ? pdf.getForm() : null
  form?.getFields().forEach(f => fieldNames.add(f.getName()))
  const svg = (pg, list, h) => list.forEach(p => pg.drawSvgPath(p.d, {
    x: 0, y: h, ...(p.fill ? { color: col(p.fill), opacity: p.opacity } : {}),
    ...(p.stroke && p.width ? { borderColor: col(p.stroke), borderWidth: p.width, borderOpacity: p.opacity, borderLineCap: p.cap === 'butt' ? LineCapStyle.Butt : LineCapStyle.Round, ...(p.dash ? { borderDashArray: p.dash } : {}) } : {}),
    ...(p.blend ? { blendMode: BlendMode.Multiply } : {})
  }))
  for (let i = 0; i < pages.length; i++) {
    const P = pages[i], pg = pdf.getPage(i), { h: H } = dispSize(P), D = matrices[i]
    if (!P.objs.length && !P.ocr?.length) continue
    // Repère de travail : page telle qu'affichée, origine en bas à gauche, y vers le haut.
    pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(...mul([1, 0, 0, -1, 0, H], D)))
    if (P.ocr?.length) {
      const f = await font('LiberationSans-Regular'), S = s2d(P)
      for (const l of P.ocr.flatMap(l => l.words)) {
        const [x, y] = pt(S, l.x, l.y + l.h * .8), size = Math.max(2, l.h * .8), t = l.text.replace(/[^\u0020-\u024f\u2010-\u20ac]/g, ' ')
        const w = f.widthOfTextAtSize(t, size); if (!w) continue
        const [ux, uy] = rotV(1, 0, P.rot)
        pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(ux, -uy, uy, ux, x, H - y), setTextRenderingMode(TextRenderingMode.Invisible), setCharacterSqueeze(l.w / w * 100))
        pg.drawText(t, { x: 0, y: 0, size, font: f }); pg.pushOperators(popGraphicsState())
      }
    }
    for (const o of P.objs) {
      const [cx, cy] = center(o)
      if (o.type === 'note' || o.type === 'link' || o.type === 'field') {
        const r = rectT(D, o), rect = [r.x, r.y, r.x + r.w, r.y + r.h]
        if (o.type === 'note') pg.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: rect, Contents: PDFHexString.fromText(o.text || ''), Name: 'Comment', C: [1, .8, .2], F: 4, M: PDFString.fromDate(new Date()) })))
        else if (o.type === 'link') {
          const base = { Type: 'Annot', Subtype: 'Link', Rect: rect, Border: [0, 0, 0] }
          const n = /^\d+$/.test((o.url || '').trim()) ? +o.url : 0
          if (n) { if (n <= pages.length) pg.node.addAnnot(pdf.context.register(pdf.context.obj({ ...base, Dest: [pdf.getPage(n - 1).ref, PDFName.of('Fit')] }))) } else if (o.url?.trim()) {
            const u = o.url.trim(), full = /^[a-z][a-z\d+.-]*:/i.test(u) ? u : u.includes('@') ? 'mailto:' + u : 'https://' + u
            pg.node.addAnnot(pdf.context.register(pdf.context.obj({ ...base, A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(decodeURI(full)).replace(/[()\\]/g, c => '\\' + c)) } })))
          }
        } else {
          let name = (o.name || 'champ').replace(/\./g, '_'), k = 2; while (fieldNames.has(name)) name = `${(o.name || 'champ').replace(/\./g, '_')} ${k++}`
          fieldNames.add(name); helv ||= await pdf.embedFont(StandardFonts.Helvetica)
          const box = { x: r.x, y: r.y, width: r.w, height: r.h, borderWidth: .8, borderColor: rgb(.55, .58, .64), backgroundColor: rgb(1, 1, 1) }
          if (o.kind === 'check') form.createCheckBox(name).addToPage(pg, box)
          else { const t = form.createTextField(name); if (r.h > 36) t.enableMultiline(); t.addToPage(pg, { ...box, font: helv }); t.setFontSize(Math.max(8, Math.min(12, r.h * .55))) }
        }
        continue
      }
      const [ux, uy] = rotV(1, 0, o.rot || 0), [bx, by] = rotV(-o.w / 2, o.h / 2, o.rot || 0)
      pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(ux, -uy, uy, ux, cx + bx, H - (cy + by)))
      svg(pg, paths(o), o.h)
      if (o.type === 'image') pg.drawImage(await image(o.asset), { x: 0, y: 0, width: o.w, height: o.h, opacity: o.opacity ?? 1 })
      if (o.type === 'text') {
        const f = await font(o.file)
        if (o.spacing) pg.pushOperators(setCharacterSpacing(o.spacing))
        for (const l of o.layout.lines) if (l.t) pg.drawText(l.t, { x: l.x, y: o.h - l.y, size: o.size, font: f, color: col(o.color), opacity: o.opacity ?? 1 })
        svg(pg, textLines(o, o.layout), o.h)
      }
      pg.pushOperators(popGraphicsState())
    }
    pg.pushOperators(popGraphicsState())
  }
  return pdf.save({ updateFieldAppearances: false, addDefaultPage: false })
}
export async function coverage(bytes, text) { const f = fontkit.create(bytes); return [...text].filter(c => c >= ' ' && !f.hasGlyphForCodePoint(c.codePointAt(0))) }
