// Tracés vectoriels partagés par l'aperçu SVG et l'export PDF : ce qu'on voit est ce qu'on obtient.
const n = v => +v.toFixed(2)
const rectPath = (x, y, w, h) => `M${n(x)} ${n(y)}L${n(x + w)} ${n(y)}L${n(x + w)} ${n(y + h)}L${n(x)} ${n(y + h)}Z`
const ellipse = (w, h) => {
  const k = .5523, rx = w / 2, ry = h / 2, a = rx * k, b = ry * k
  return `M0 ${n(ry)}C0 ${n(ry - b)} ${n(rx - a)} 0 ${n(rx)} 0C${n(rx + a)} 0 ${n(w)} ${n(ry - b)} ${n(w)} ${n(ry)}C${n(w)} ${n(ry + b)} ${n(rx + a)} ${n(h)} ${n(rx)} ${n(h)}C${n(rx - a)} ${n(h)} 0 ${n(ry + b)} 0 ${n(ry)}Z`
}
const smooth = p => {
  if (p.length === 1) return `M${n(p[0][0])} ${n(p[0][1])}L${n(p[0][0] + .1)} ${n(p[0][1])}`
  let d = `M${n(p[0][0])} ${n(p[0][1])}`, cur = p[0]
  for (let i = 1; i < p.length - 1; i++) {
    const m = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2], q = p[i]
    d += `C${n(cur[0] + 2 / 3 * (q[0] - cur[0]))} ${n(cur[1] + 2 / 3 * (q[1] - cur[1]))} ${n(m[0] + 2 / 3 * (q[0] - m[0]))} ${n(m[1] + 2 / 3 * (q[1] - m[1]))} ${n(m[0])} ${n(m[1])}`
    cur = m
  }
  const e = p[p.length - 1]
  return d + `L${n(e[0])} ${n(e[1])}`
}
export function paths(o) {
  const { w, h } = o, st = { stroke: o.color, width: o.width, opacity: o.opacity ?? 1, cap: 'round', dash: o.dash ? [o.width * 3, o.width * 2.5] : null }
  const P = (o.pts || []).map(([a, b]) => [a * w, b * h])
  switch (o.type) {
    case 'rect': return [{ d: rectPath(0, 0, w, h), ...st, fill: o.fill, cap: o.dash ? 'butt' : 'round' }]
    case 'ellipse': return [{ d: ellipse(w, h), ...st, fill: o.fill, cap: o.dash ? 'butt' : 'round' }]
    case 'line': return [{ d: `M${n(P[0][0])} ${n(P[0][1])}L${n(P[1][0])} ${n(P[1][1])}`, ...st, cap: o.dash ? 'butt' : 'round' }]
    case 'arrow': {
      const [a, b] = P, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
      const s = Math.min(6 + o.width * 3, L), k = s * .42, m = [b[0] - u[0] * s, b[1] - u[1] * s]
      return [{ d: `M${n(a[0])} ${n(a[1])}L${n(m[0] + u[0])} ${n(m[1] + u[1])}`, ...st, cap: 'butt' },
        { d: `M${n(b[0])} ${n(b[1])}L${n(m[0] - u[1] * k)} ${n(m[1] + u[0] * k)}L${n(m[0] + u[1] * k)} ${n(m[1] - u[0] * k)}Z`, fill: o.color, opacity: st.opacity }]
    }
    case 'check': return [{ d: `M${n(w * .08)} ${n(h * .55)}L${n(w * .38)} ${n(h * .86)}L${n(w * .92)} ${n(h * .14)}`, ...st }]
    case 'cross': return [{ d: `M${n(w * .12)} ${n(h * .12)}L${n(w * .88)} ${n(h * .88)}M${n(w * .88)} ${n(h * .12)}L${n(w * .12)} ${n(h * .88)}`, ...st }]
    case 'ink': return [{ d: smooth(P), ...st, dash: null }]
    case 'redact': return [{ d: rectPath(0, 0, w, h), fill: o.color, opacity: 1 }]
    case 'mark': return o.rects.map(([a, b, c, e]) => {
      const x = a * w, y = b * h, rw = c * w, rh = e * h
      if (o.kind === 'under') return { d: rectPath(x, y + rh * .9, rw, Math.max(.7, rh * .055)), fill: o.color, opacity: 1 }
      if (o.kind === 'strike') return { d: rectPath(x, y + rh * .54, rw, Math.max(.7, rh * .055)), fill: o.color, opacity: 1 }
      return { d: rectPath(x, y, rw, rh), fill: o.color, opacity: o.opacity ?? 1, blend: 'multiply' }
    })
    case 'text': {
      const out = []
      if (o.bg || o.border) out.push({ d: rectPath(0, 0, w, h), fill: o.bg || null, stroke: o.border ? o.color : null, width: o.border || 0, opacity: o.opacity ?? 1, cap: 'round' })
      return out
    }
  }
  return []
}
/** Soulignement et texte barré d'un bloc de texte déjà mis en lignes. */
export const textLines = (o, L) => {
  const out = []
  L.lines.forEach(l => {
    if (o.underline) out.push({ d: rectPath(l.x, l.y + o.size * .1, l.w, Math.max(.5, o.size * .06)), fill: o.color, opacity: o.opacity ?? 1 })
    if (o.strike) out.push({ d: rectPath(l.x, l.y - o.size * .3, l.w, Math.max(.5, o.size * .06)), fill: o.color, opacity: o.opacity ?? 1 })
  })
  return out
}
