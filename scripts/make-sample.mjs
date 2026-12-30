// Génère public/exemple.pdf : document fictif servant de démo et de base aux tests.
import { PDFDocument, rgb, degrees } from '@cantoo/pdf-lib'
import fontkit from '@cantoo/fontkit'
import fs from 'node:fs'
const d = await PDFDocument.create(); d.registerFontkit(fontkit)
const F = async n => d.embedFont(fs.readFileSync(`public/fonts/${n}.ttf`), { subset: true, features: { liga: false } })
const reg = await F('LiberationSans-Regular'), bold = await F('LiberationSans-Bold'), ser = await F('LiberationSerif-Regular')
const ink = rgb(.12, .13, .16), mute = rgb(.42, .44, .48), acc = rgb(.11, .31, .85)
d.setTitle('Exemple de contrat'); d.setAuthor('Retouche PDF')
const lines = (p, arr, x, y, size, font, color = ink, lh = 1.5) => { for (const l of arr) { p.drawText(l, { x, y, size, font, color }); y -= size * lh } return y }
// Page 1
let p = d.addPage([595.28, 841.89])
p.drawRectangle({ x: 0, y: 760, width: 595.28, height: 82, color: rgb(.93, .95, 1) })
p.drawText('Atelier Exemple', { x: 56, y: 795, size: 20, font: bold, color: acc })
p.drawText('Document fictif, fourni pour essayer l’éditeur', { x: 56, y: 776, size: 10, font: reg, color: mute })
p.drawText('Contrat de prestation', { x: 56, y: 700, size: 24, font: bold, color: ink })
p.drawText('Référence 2026-014', { x: 56, y: 678, size: 11, font: reg, color: mute })
let y = lines(p, ['Le présent contrat fixe les conditions dans lesquelles le prestataire réalise', 'la mission décrite ci-dessous pour le compte du client. Il prend effet à la', 'date de signature et court pendant une durée de six mois.'], 56, 640, 11, reg)
p.drawText('1. Objet de la mission', { x: 56, y: y - 18, size: 14, font: bold, color: ink })
y = lines(p, ['Le prestataire conçoit la nouvelle brochure du client : rédaction, mise en page', 'et suivi d’impression. Trois allers-retours de correction sont inclus.'], 56, y - 40, 11, reg)
p.drawText('2. Prix', { x: 56, y: y - 18, size: 14, font: bold, color: ink })
y -= 44
for (const [a, b] of [['Rédaction', '1 200 €'], ['Mise en page', '1 850 €'], ['Suivi d’impression', '450 €'], ['Total hors taxes', '3 500 €']]) {
  const f = a[0] === 'T' ? bold : reg
  p.drawText(a, { x: 64, y, size: 11, font: f, color: ink }); p.drawText(b, { x: 531 - f.widthOfTextAtSize(b, 11), y, size: 11, font: f, color: ink })
  p.drawLine({ start: { x: 56, y: y - 8 }, end: { x: 539, y: y - 8 }, thickness: .6, color: rgb(.82, .84, .88) }); y -= 25
}
lines(p, ['Le montant est payable à trente jours. Tout retard entraîne des pénalités', 'calculées selon le taux légal en vigueur.'], 56, y - 12, 11, ser)
// Page 2 : formulaire
p = d.addPage([595.28, 841.89]); const form = d.getForm()
p.drawText('Fiche à compléter', { x: 56, y: 760, size: 24, font: bold, color: ink })
lines(p, ['Cliquez dans les champs pour les remplir.'], 56, 735, 11, reg, mute)
const field = (label, name, yy, h = 24) => { p.drawText(label, { x: 56, y: yy + h + 6, size: 10, font: reg, color: mute }); const t = form.createTextField(name); if (h > 30) t.enableMultiline(); t.addToPage(p, { x: 56, y: yy, width: 330, height: h, borderWidth: .8, borderColor: rgb(.7, .73, .78), backgroundColor: rgb(1, 1, 1), font: reg }); t.setFontSize(11) }
field('Nom et prénom', 'nom', 660); field('Adresse', 'adresse', 606); field('Commentaire', 'commentaire', 500, 72)
p.drawText('Formule', { x: 56, y: 470, size: 10, font: reg, color: mute })
const dd = form.createDropdown('formule'); dd.addOptions(['Essentielle', 'Complète', 'Sur mesure']); dd.select('Essentielle'); dd.addToPage(p, { x: 56, y: 440, width: 200, height: 24, borderWidth: .8, borderColor: rgb(.7, .73, .78), font: reg }); dd.setFontSize(11)
const cb = form.createCheckBox('accord'); cb.addToPage(p, { x: 56, y: 400, width: 14, height: 14, borderWidth: .8, borderColor: rgb(.5, .53, .58) }); p.drawText('J’accepte les conditions', { x: 78, y: 403, size: 11, font: reg, color: ink })
const rg = form.createRadioGroup('contact'); [['Par e-mail', 'email', 56], ['Par téléphone', 'tel', 176]].forEach(([l, v, x]) => { rg.addOptionToPage(v, p, { x, y: 365, width: 14, height: 14, borderWidth: .8, borderColor: rgb(.5, .53, .58) }); p.drawText(l, { x: x + 22, y: 368, size: 11, font: reg, color: ink }) })
form.updateFieldAppearances(reg)
p.drawText('Signature du client', { x: 56, y: 250, size: 10, font: reg, color: mute })
p.drawLine({ start: { x: 56, y: 170 }, end: { x: 300, y: 170 }, thickness: .8, color: ink })
// Page 3 : paysage
p = d.addPage([841.89, 595.28])
p.drawText('Calendrier prévisionnel', { x: 56, y: 520, size: 24, font: bold, color: ink })
;[['Cadrage', 0, 1], ['Rédaction', 1, 2], ['Mise en page', 2.5, 2], ['Impression', 4.5, 1.5]].forEach(([l, s, w], i) => { const yy = 420 - i * 60; p.drawText(l, { x: 56, y: yy + 8, size: 11, font: reg, color: ink }); p.drawRectangle({ x: 170 + s * 100, y: yy, width: w * 100, height: 26, color: acc, opacity: .25 + i * .2 }) })
;['Janv.', 'Févr.', 'Mars', 'Avril', 'Mai', 'Juin'].forEach((m, i) => p.drawText(m, { x: 170 + i * 100, y: 470, size: 10, font: reg, color: mute }))
fs.writeFileSync('public/exemple.pdf', await d.save({ updateFieldAppearances: false }))
