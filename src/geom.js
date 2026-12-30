// Géométrie partagée entre l'affichage et l'export.
// Matrices [a,b,c,d,e,f] : x' = a·x + c·y + e, y' = b·x + d·y + f.
export const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
export const inv = m => {
  const d = m[0] * m[3] - m[1] * m[2]
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d,
    (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]
}
export const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
export const rectT = (m, r) => {
  const p = [pt(m, r.x, r.y), pt(m, r.x + r.w, r.y), pt(m, r.x, r.y + r.h), pt(m, r.x + r.w, r.y + r.h)]
  const xs = p.map(q => q[0]), ys = p.map(q => q[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
export const cropOf = p => p.crop || { x: 0, y: 0, w: p.w, h: p.h }
/** Taille affichée de la page (points), recadrage et rotation compris. */
export const dispSize = p => { const c = cropOf(p); return p.rot % 180 ? { w: c.h, h: c.w } : { w: c.w, h: c.h } }
/** Page source (origine haut-gauche) vers page affichée. */
export const s2d = p => {
  const c = cropOf(p), t = [1, 0, 0, 1, -c.x, -c.y]
  const r = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, c.h, 0], 180: [-1, 0, 0, -1, c.w, c.h], 270: [0, -1, 1, 0, 0, c.w] }[p.rot]
  return mul(t, r)
}
export const normRect = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) })
export const rotV = (x, y, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [x * c - y * s, x * s + y * c] }
export const center = o => [o.x + o.w / 2, o.y + o.h / 2]
/** Change la taille d'un objet sans déplacer son coin haut-gauche, même s'il est pivoté. */
export const resizeKeepTL = (o, w, h) => {
  const [cx, cy] = center(o), r = o.rot || 0
  const tl = rotV(-o.w / 2, -o.h / 2, r), n = rotV(w / 2, h / 2, r)
  const nx = cx + tl[0] + n[0], ny = cy + tl[1] + n[1]
  return { ...o, x: nx - w / 2, y: ny - h / 2, w, h }
}
/** Reporte les objets quand la page change de rotation ou de cadrage. */
export const remap = (oldP, newP, objs) => {
  const m = mul(inv(s2d(oldP)), s2d(newP)), dr = newP.rot - oldP.rot
  return objs.map(o => { const [cx, cy] = center(o), [nx, ny] = pt(m, cx, cy); return { ...o, x: nx - o.w / 2, y: ny - o.h / 2, rot: (((o.rot || 0) + dr) % 360 + 360) % 360 } })
}

/** Zone un peu rétrécie : ce qui est seulement effleuré n'est pas concerné. */
export const inset = r => { const m = Math.min(1.5, r.w * .15, r.h * .15); return { x: r.x + m, y: r.y + m, w: r.w - 2 * m, h: r.h - 2 * m } }
/** Vrai si une zone de retrait recouvre, même en partie, la boîte b. */
export const covered = (rem, b) => rem.some(z => { if (z.mode !== 'area') return false; const r = inset(z); return r.x < b.x + b.w && r.x + r.w > b.x && r.y < b.y + b.h && r.y + r.h > b.y })
