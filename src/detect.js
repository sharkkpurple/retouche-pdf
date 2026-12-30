// Repère sur l'image d'une page les cases à cocher vides et les lignes à remplir.
// Travailler sur l'image rend la détection indépendante du logiciel d'origine : case tapée, dessinée ou scannée.

/** g : gris (Uint8Array), w × h pixels, k pixels par point. Renvoie des boîtes en points. */
export function detect(g, w, h, k) {
  // Fond local : le plus clair des pavés voisins. Un pixel est « encre » s'il est nettement plus sombre.
  const T = 16, tw = Math.ceil(w / T), th = Math.ceil(h / T), hi = new Uint8Array(tw * th), bg = new Uint8Array(tw * th)
  for (let y = 0; y < h; y++) for (let x = 0, t = (y / T | 0) * tw, i = y * w; x < w; x++, i++) { const q = t + (x / T | 0); if (g[i] > hi[q]) hi[q] = g[i] }
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { let v = 0; for (let a = Math.max(0, y - 1); a <= Math.min(th - 1, y + 1); a++) for (let b = Math.max(0, x - 1); b <= Math.min(tw - 1, x + 1); b++) v = Math.max(v, hi[a * tw + b]); bg[y * tw + x] = v }
  const ink = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0, t = (y / T | 0) * tw, i = y * w; x < w; x++, i++) if (bg[t + (x / T | 0)] - g[i] > 45) ink[i] = 1

  // Composantes connexes, segment par segment.
  const par = [], box = [], find = a => { while (par[a] !== a) a = par[a] = par[par[a]]; return a }
  const rules = [], minRule = 28 * k, gap = Math.round(3.2 * k); let prev = []
  for (let y = 0; y < h; y++) {
    const cur = [], o = y * w; let x = 0, p = 0
    while (x < w) {
      if (!ink[o + x]) { x++; continue }
      const s = x; while (x < w && ink[o + x]) x++
      const id = par.length; par.push(id); box.push([s, y, x - 1, y]); cur.push([s, x - 1, id])
      while (p < prev.length && prev[p][1] < s - 1) p++
      for (let q = p; q < prev.length && prev[q][0] <= x; q++) { const a = find(prev[q][2]), b = find(id); if (a !== b) { par[a] = b; const A = box[a], B = box[b]; B[0] = Math.min(A[0], B[0]); B[1] = Math.min(A[1], B[1]); B[2] = Math.max(A[2], B[2]); B[3] = Math.max(A[3], B[3]) } }
    }
    // Traits horizontaux, pointillés compris.
    // Trait plein, ou motif régulier de points ou de tirets (une rangée de lettres est irrégulière).
    let a = -1, b = -1, n = 0, c = 0, lo1 = 0, hi1 = 0; const end = () => { if (a >= 0 && b - a >= minRule && (n > (b - a) * .95 || (c > 7 && hi1 <= lo1 * 1.6 + 1 && hi1 < 7 * k))) rules.push([a, y, b, y]) }
    for (const [s, e] of cur) { const z = e - s + 1; if (a >= 0 && s - b <= gap) { b = e; n += z; c++; lo1 = Math.min(lo1, z); hi1 = Math.max(hi1, z) } else { end(); a = s; b = e; n = lo1 = hi1 = z; c = 1 } } end()
    prev = cur
  }

  const lo = 4.5 * k, up = 26 * k, boxes = []
  for (let i = 0; i < par.length; i++) {
    if (par[i] !== i) continue
    const [x0, y0, x1, y1] = box[i], W = x1 - x0 + 1, H = y1 - y0 + 1
    if (W < lo || H < lo || W > up || H > up || W / H > 1.3 || H / W > 1.3) continue
    // Bord présent près des quatre côtés : élimine les ronds et les lettres.
    const S = Math.max(W, H), band = Math.max(1, Math.round(S * .09)); let miss = 0, all = 0
    for (let t = .12; t <= .881; t += .04) {
      const X = Math.round(x0 + t * (W - 1)), Y = Math.round(y0 + t * (H - 1)); let a = 0, b = 0, c = 0, d = 0
      for (let q = 0; q <= band; q++) { a |= ink[(y0 + q) * w + X]; b |= ink[(y1 - q) * w + X]; c |= ink[Y * w + x0 + q]; d |= ink[Y * w + x1 - q] }
      miss += 4 - a - b - c - d; all += 4
    }
    if (miss > all * .06) continue
    // Coins présents (un léger arrondi est admis) : écarte les « o » et les ronds.
    const c0 = Math.max(1, Math.floor(S * .1)), corner = (X, Y, sx, sy) => { for (let q = 0; q <= c0; q++) if (ink[(Y + sy * q) * w + X + sx * q]) return true; return false }
    if (!corner(x0, y0, 1, 1) || !corner(x1, y0, -1, 1) || !corner(x0, y1, 1, -1) || !corner(x1, y1, -1, -1)) continue
    // Intérieur vide : une case déjà cochée n'est pas proposée.
    const mx = Math.ceil(W * .27), my = Math.ceil(H * .27); let full = 0, area = 0
    for (let y = y0 + my; y <= y1 - my; y++) for (let x = x0 + mx; x <= x1 - mx; x++) { area++; full += ink[y * w + x] }
    if (area && full > area * .04) continue
    boxes.push({ x: x0 / k, y: y0 / k, w: W / k, h: H / k })
  }
  // Trois cases collées ou plus forment un champ à une lettre par case : on y écrit, on ne coche pas.
  const comb = b => { let n = 1; for (const s of [-1, 1]) { let c = b; for (;;) { const d = boxes.find(o => o !== c && Math.abs(o.y - c.y) < 1.5 && Math.abs(o.w - c.w) < 1.5 && (s > 0 ? o.x > c.x && o.x - c.x - c.w < c.w * .3 : o.x < c.x && c.x - o.x - o.w < c.w * .3)); if (!d) break; n++; c = d } } return n > 2 }

  // Un trait à remplir est fin et a de la place libre au-dessus.
  // Un scan penché donne un trait oblique, parfois en morceaux : on recolle les composantes fines alignées.
  const thin = []; for (let i = 0; i < par.length; i++) if (par[i] === i) { const [x0, y0, x1, y1] = box[i], W = x1 - x0; if (W > 6 * k && y1 - y0 < Math.min(4 * k, W * .03 + 1.6 * k)) thin.push([x0, y0, x1, y1]) }
  thin.sort((a, b) => a[0] - b[0]); const lines = []
  for (const t of thin) { const l = lines.find(q => t[0] - q[2] < 12 * k && t[0] > q[2] - 2 * k && t[1] < q[3] + 1.5 * k && t[3] > q[1] - 1.5 * k && Math.max(q[3], t[3]) - Math.min(q[1], t[1]) < 5 * k); if (l) { l[1] = Math.min(l[1], t[1]); l[3] = Math.max(l[3], t[3]); l[2] = Math.max(l[2], t[2]) } else lines.push([...t]) }
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i][2] - lines[i][0] < minRule) lines.splice(i, 1)
  const solid = lines.length
  for (const r of rules) {
    if (lines.slice(0, solid).some(q => r[1] >= q[1] - 2 * k && r[1] <= q[3] + 2 * k && r[0] < q[2] && r[2] > q[0])) continue
    const l = lines.slice(solid).findLast(q => r[1] - q[3] <= 2 && Math.min(q[2], r[2]) - Math.max(q[0], r[0]) > .8 * Math.max(q[2] - q[0], r[2] - r[0])); l ? (l[3] = r[1], l[0] = Math.min(l[0], r[0]), l[2] = Math.max(l[2], r[2])) : lines.push([...r])
  }
  const free = ([x0, y0, x1]) => { const y1 = y0 - Math.round(1.2 * k), t = Math.max(0, y1 - Math.round(7 * k)); let n = 0, a = 0; for (let y = t; y < y1; y += 2) for (let x = x0; x <= x1; x += 2) { a++; n += ink[y * w + x] } return a > 0 && n < a * .02 }
  const under = ([x0, , x1, y1]) => { const t = y1 + 2; let n = 0, a = 0; for (let y = t; y < Math.min(h, t + Math.round(1.6 * k)); y++) for (let x = x0; x <= x1; x += 2) { a++; n += ink[y * w + x] } return n <= a * .03 }
  return {
    boxes: boxes.filter(b => !comb(b)).sort((a, b) => a.y - b.y || a.x - b.x).slice(0, 400),
    rules: lines.filter((l, i) => (i < solid || l[3] - l[1] <= 2 * k) && free(l) && under(l)).map(([x0, y0, x1, y1]) => ({ x: x0 / k, y: (y0 + y1) / 2 / k, w: (x1 - x0 + 1) / k, h: 0 })).slice(0, 400)
  }
}
