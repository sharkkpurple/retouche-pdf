// Test aléatoire : enchaîne des actions au hasard et vérifie qu'aucune erreur n'apparaît et que l'export reste lisible.
// Usage : node tests/singe.cjs [graine] [durée en secondes]
const { chromium } = require('playwright'), { execFileSync: x } = require('child_process'), path = require('path'), os = require('os')
let seed = +process.argv[2] || 1; const end = Date.now() + 1000 * (+process.argv[3] || 40), R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(R() * a.length)]
;(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1400, height: 900 } }), log = [], errs = []; p.setDefaultTimeout(3000); let n = 0, dls = 0
  p.on('console', e => e.type() === 'error' && errs.push(e.text())); p.on('pageerror', e => errs.push(e.stack)); p.on('dialog', d => d.accept())
  await p.goto('http://127.0.0.1:4173/'); await p.getByText('Essayer avec un exemple').click(); await p.waitForSelector('.sheet canvas:not(.wait)', { timeout: 15000 })
  const stage = { x: 200, y: 130, w: 930, h: 760 }, pt = () => [stage.x + R() * stage.w, stage.y + R() * stage.h]
  const T = ['Sélection', 'Modifier le texte', 'Ajouter du texte', 'Surligner', 'Dessiner', 'Formes', 'Commenter', 'Masquer', 'Effacer', 'Lien', 'Champ']
  const acts = {
    outil: () => p.locator('.tools').getByRole('button', { name: pick(T), exact: true }).click(), glisser: async () => { const a = pt(), c = pt(); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...c, { steps: 4 }); await p.mouse.up() }, glisser2: () => acts.glisser(), clic: () => p.mouse.click(...pt()), double: () => p.mouse.dblclick(...pt()),
    ecrire: () => p.keyboard.type(pick(['Été', 'abc 123', '\n', 'œuvre €'])), touche: () => p.keyboard.press(pick(['Escape', 'Delete', 'ArrowUp', 'Control+z', 'Control+z', 'Control+y', 'Control+a', 'Control+d', 'Control+c', 'Control+v', 'Enter', 'Control+=', 'Control+-', 'Control+0'])),
    pages: () => p.locator('.pact').getByRole('button', { name: pick(['Pivoter à gauche', 'Pivoter à droite', 'Monter', 'Descendre', 'Dupliquer', 'Supprimer']) }).click(), vignette: async () => { const l = p.locator('.pages li button'); await l.nth(Math.floor(R() * await l.count())).click({ modifiers: pick([[], [], ['Control'], ['Shift']]) }) },
    panneau: async () => { const l = p.locator('.panel .pbody button:visible:not(:has-text("télécharger")):not(:has-text("Extraire")):not(:has-text("Séparer")):not(:has-text("Figer")):not(:has-text("Ajouter un PDF")):not(:has-text("reconnaissance"))'), k = await l.count(); if (k) await l.nth(Math.floor(R() * k)).click() }, tampon: async () => { await p.locator('.tools').getByRole('button', { name: 'Tampon' }).click(); await p.getByRole('menuitem').nth(Math.floor(R() * 8)).click() },
    defiler: () => p.mouse.wheel(0, (R() - .5) * 1500), export: async () => { if (R() > .25) return; const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.locator('.dl').click()]); const f = path.join(os.tmpdir(), `singe-${process.pid}.pdf`); await d.saveAs(f); x('pdftotext', [f, '-']); const c = +x('pdfinfo', [f]).toString().match(/Pages:\s+(\d+)/)[1], v = await p.locator('.pages li').count(); if (c !== v) throw Error(`pages ${v} ≠ ${c}`); dls++ }
  }
  const keys = Object.keys(acts); let bad = null
  while (Date.now() < end && !bad) { const k = pick(keys); log.push(k); n++; try { await acts[k]() } catch (e) { if (!/Timeout/.test(e.message)) bad = e.message; else log.push('(délai ' + e.message.split('\n').slice(0, 4).join(' ').slice(0, 260) + ')') } if (errs.length) bad = errs[0] }
  await p.screenshot({ path: path.join(process.env.OUT || os.tmpdir(), `singe-${process.argv[2] || 1}.png`) }); const lag = log.filter(l => l[0] === '(')
  console.log(bad ? '✗' : '✓', 'graine', process.argv[2] || 1, '·', n, 'actions,', dls, 'exports,', lag.length, 'délais', lag[0] || ''); if (bad) console.log(String(bad).slice(0, 900), '\n  suite :', log.slice(-12).join(' > ')); await b.close(); process.exit(bad ? 1 : 0)
})()
