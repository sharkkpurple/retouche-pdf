// Polices, mesure et mise en lignes du texte (mêmes calculs à l'écran et dans le PDF).
export const FONTS = {
  sans: { label: 'Arial', file: 'LiberationSans', a: 1854 / 2048, d: 434 / 2048 },
  serif: { label: 'Times', file: 'LiberationSerif', a: 1825 / 2048, d: 443 / 2048 },
  carlito: { label: 'Calibri', file: 'Carlito', a: 1950 / 2048, d: 550 / 2048 },
  mono: { label: 'Courier', file: 'LiberationMono', a: 1705 / 2048, d: 615 / 2048 }
}
export const fileOf = o => `${FONTS[o.font].file}-${o.bold ? o.italic ? 'BoldItalic' : 'Bold' : o.italic ? 'Italic' : 'Regular'}`
export const css = f => `"${f}"`
const loaded = {}
export function ensureFont(o) {
  const f = typeof o === 'string' ? o : fileOf(o)
  return loaded[f] ||= new FontFace(f, `url(${new URL(`fonts/${f}.ttf`, document.baseURI)})`).load().then(x => { document.fonts.add(x) }).catch(e => { delete loaded[f]; throw e })
}
let ctx
export function measure(o, s) {
  ctx ||= document.createElement('canvas').getContext('2d')
  ctx.font = `100px ${css(fileOf(o))}`; ctx.fontKerning = 'none'
  return ctx.measureText(s).width * o.size / 100 + (o.spacing || 0) * [...s].length
}
export const lhOf = o => o.size * (o.lh || 1.2)
export const baseline0 = o => { const f = FONTS[o.font]; return (lhOf(o) - (f.a + f.d) * o.size) / 2 + f.a * o.size }
export function layout(o) {
  const pad = o.pad || 0, out = []
  for (const para of o.text.split('\n')) {
    if (!o.wrap) { out.push(para); continue }
    const max = o.w - 2 * pad + .5; let cur = ''
    for (const tok of para.match(/\s+|[^\s]+/g) || ['']) {
      if (measure(o, (cur + tok).trimEnd()) <= max || !cur.trim() && measure(o, tok) <= max) { cur += tok; continue }
      if (cur.trim()) { out.push(cur.trimEnd()); cur = '' }
      if (!tok.trim()) continue
      let w = tok
      while (measure(o, w) > max && w.length > 1) { let k = w.length - 1; while (k > 1 && measure(o, w.slice(0, k)) > max) k--; out.push(w.slice(0, k)); w = w.slice(k) }
      cur = w
    }
    out.push(cur.trimEnd())
  }
  const ws = out.map(t => measure(o, t)), inner = o.wrap ? o.w - 2 * pad : Math.max(o.size * .3, ...ws), L = lhOf(o), b = baseline0(o)
  return {
    w: inner + 2 * pad, h: out.length * L + 2 * pad, lh: L,
    lines: out.map((t, i) => ({ t: t.replace(/\t/g, '    '), w: ws[i], y: pad + b + i * L, x: pad + (o.align === 'center' ? (inner - ws[i]) / 2 : o.align === 'right' ? inner - ws[i] : 0) }))
  }
}
