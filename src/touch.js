// Gestes tactiles : pincer pour zoomer, et saisie toujours visible au-dessus du clavier.
export const pinch = { on: false }
/** zoom() renvoie le zoom courant ; setZoom(z, [x, y]) zoome autour d'un point de l'écran. */
export function gestures(el, zoom, setZoom) {
  let d0 = 0, z0 = 1, raf
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), mid = t => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2]
  const start = e => { if (e.touches.length === 2) { pinch.on = true; d0 = dist(e.touches); z0 = zoom() } }
  const move = e => { if (!pinch.on || e.touches.length < 2) return; e.preventDefault(); const z = z0 * dist(e.touches) / d0, m = mid(e.touches); cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setZoom(z, m)) }
  const end = e => { if (pinch.on && !e.touches.length) setTimeout(() => { pinch.on = false }, 60) }
  el.addEventListener('touchstart', start, { passive: true, capture: true }); el.addEventListener('touchmove', move, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end)
  // Clavier du téléphone : l'éditeur prend la hauteur restante et garde la saisie en vue.
  const vv = window.visualViewport, app = document.documentElement
  const fit = () => { if (vv.scale > 1.05) return; app.style.setProperty('--vh', vv.height + 'px'); requestAnimationFrame(() => document.querySelector('.textedit')?.scrollIntoView({ block: 'center', inline: 'nearest' })) }
  vv?.addEventListener('resize', fit)
  // Sans cela, iOS agrandit toute la page dès qu'on touche un petit champ.
  const meta = document.querySelector('meta[name=viewport]'), old = meta.content; meta.content = old + ',maximum-scale=1'
  return () => { el.removeEventListener('touchstart', start, { capture: true }); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); vv?.removeEventListener('resize', fit); app.style.removeProperty('--vh'); meta.content = old }
}
