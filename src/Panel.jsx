import { useState, useEffect } from 'preact/hooks'
import { S, set, commit, objOf, patchObjs, removeObjs, restyleText, zOrder, endMerge, targets, setPage, copySel, pasteClip, toast } from './store.js'
import { FONTS } from './text.js'
import { cropOf } from './geom.js'
import * as A from './actions.js'
import { Bold, Italic, Underline, Strikethrough, AlignLeft, AlignCenter, AlignRight, Trash2, Copy, BringToFront, SendToBack, Square, Circle, Minus, MoveUpRight, Check, X, Highlighter, ChevronDown, ChevronUp, FilePlus2, ImagePlus, FileOutput, Scissors, Droplets, Hash, PanelTop, Minimize2, Lock, Info, ScanText, Images, FileText, Layers, Crop, Search, RotateCcw, TextCursorInput } from 'lucide-preact'

export const Btn = ({ icon: I, on, children, class: c = '', label, ...p }) => <button type="button" class={`${c} ${on ? 'on' : ''}`} aria-pressed={on == null ? undefined : on} aria-label={label} title={label} {...p}>{I && <I size={18} strokeWidth={1.8} aria-hidden="true" />}{children && <span>{children}</span>}</button>
const Field = ({ label, children, hint }) => <label class="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
const Group = ({ label, children }) => <div class="field" role="group" aria-label={label}><span>{label}</span>{children}</div>
const INKS = ['#1b1d22', '#1f4bd8', '#d92d20', '#0b7a4b', '#e07a00', '#7a3fc4', '#ffffff'], HL = ['#ffe14d', '#a8f0a0', '#9adcff', '#ffb8d9', '#ffc58a']
const NAMES = { '#1b1d22': 'Noir', '#000000': 'Noir', '#1f4bd8': 'Bleu', '#d92d20': 'Rouge', '#0b7a4b': 'Vert', '#e07a00': 'Orange', '#7a3fc4': 'Violet', '#ffffff': 'Blanc', '#ffe14d': 'Jaune', '#a8f0a0': 'Vert clair', '#9adcff': 'Bleu clair', '#ffb8d9': 'Rose', '#ffc58a': 'Pêche' }
export const Swatches = ({ label, value, onChange, list = INKS, none }) => <Group label={label}><div class="swatches">
  {none && <button type="button" class={'sw none' + (!value ? ' on' : '')} aria-label={none} aria-pressed={!value} title={none} onClick={() => onChange(null)} />}
  {list.map(c => <button key={c} type="button" class={'sw' + (value === c ? ' on' : '')} style={{ background: c }} aria-label={NAMES[c]} aria-pressed={value === c} title={NAMES[c]} onClick={() => onChange(c)} />)}
  <label class={'sw pick' + (value && !list.includes(value) ? ' on' : '')} title="Autre couleur" style={value && !list.includes(value) ? { background: value } : null}><input type="color" value={value || '#1b1d22'} aria-label={`${label} : autre couleur`} onInput={e => onChange(e.target.value)} onChange={endMerge} /></label></div></Group>
const Range = ({ label, value, min, max, step = 1, unit = '', onChange, show }) => <label class="field range"><span>{label}<output>{show ? show(value) : A.nf.format(value)}{unit}</output></span><input type="range" min={min} max={max} step={step} value={value} onInput={e => onChange(+e.target.value)} onChange={endMerge} /></label>
const Seg = ({ label, value, options, onChange }) => <Group label={label}><div class="seg">{options.map(([v, l, I]) => <button key={v} type="button" class={value === v ? 'on' : ''} aria-pressed={value === v} aria-label={l} title={l} onClick={() => onChange(v)}>{I ? <I size={18} strokeWidth={1.8} aria-hidden="true" /> : l}</button>)}</div></Group>
function Size({ value, onChange }) {
  const [t, setT] = useState(null), v = t ?? String(+value.toFixed(1)).replace('.', ','), go = x => onChange(Math.max(4, Math.min(300, x)))
  return <Field label="Taille"><div class="step"><button type="button" aria-label="Réduire la taille" onClick={() => go(Math.ceil(value) - 1)}><Minus size={16} aria-hidden="true" /></button><input inputmode="decimal" aria-label="Taille du texte" value={v} onFocus={e => e.target.select()} onInput={e => setT(e.target.value)} onBlur={() => { const n = parseFloat((t ?? '').replace(',', '.')); if (n > 0) go(n); setT(null) }} onKeyDown={e => e.key === 'Enter' && e.target.blur()} /><button type="button" aria-label="Augmenter la taille" onClick={() => go(Math.floor(value) + 1)}>+</button></div></Field>
}
const op = { min: .1, max: 1, step: .05, show: v => Math.round(v * 100) + ' %' }

function TextProps({ o, put }) {
  return <><Field label="Police"><select value={o.font} onChange={e => put({ font: e.target.value })}>{Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}</select></Field>
    <Size value={o.size} onChange={v => put({ size: v })} />
    <Group label="Style"><div class="seg">{[['bold', 'Gras', Bold], ['italic', 'Italique', Italic], ['underline', 'Souligné', Underline], ['strike', 'Barré', Strikethrough]].map(([k, l, I]) => <button key={k} type="button" class={o[k] ? 'on' : ''} aria-pressed={!!o[k]} aria-label={l} title={l} onClick={() => put({ [k]: !o[k] })}><I size={18} strokeWidth={1.8} aria-hidden="true" /></button>)}</div></Group>
    <Seg label="Alignement" value={o.align} onChange={v => put({ align: v })} options={[['left', 'À gauche', AlignLeft], ['center', 'Centré', AlignCenter], ['right', 'À droite', AlignRight]]} />
    <Swatches label="Couleur" value={o.color} onChange={v => put({ color: v }, 'color')} />
    <Swatches label="Fond" value={o.bg} none="Aucun fond" list={['#ffffff', '#ffe14d', '#e8ecf5']} onChange={v => put({ bg: v }, 'bg')} />
    <Range label="Interligne" value={o.lh} min={.9} max={2.5} step={.05} onChange={v => put({ lh: v }, 'lh')} />
    <Range label="Opacité" value={o.opacity ?? 1} {...op} onChange={v => put({ opacity: v }, 'op')} /></>
}
const KINDS = [['rect', 'Rectangle', Square], ['ellipse', 'Ellipse', Circle], ['line', 'Ligne', Minus], ['arrow', 'Flèche', MoveUpRight], ['check', 'Coche', Check], ['cross', 'Croix', X]]
function ShapeProps({ o, type, put }) {
  const lin = ['line', 'arrow', 'check', 'cross', 'ink'].includes(type)
  return <><Swatches label={lin ? 'Couleur' : 'Contour'} value={o.color} onChange={v => put({ color: v }, 'color')} />
    {!lin && <Swatches label="Remplissage" value={o.fill} none="Aucun" onChange={v => put({ fill: v }, 'fill')} />}
    <Range label="Épaisseur" value={o.width} min={lin ? .5 : 0} max={type === 'ink' ? 30 : 16} step={.5} unit=" pt" onChange={v => put({ width: v }, 'width')} />
    <Range label="Opacité" value={o.opacity ?? 1} {...op} onChange={v => put({ opacity: v }, 'op')} />
    {['rect', 'ellipse', 'line'].includes(type) && <label class="check"><input type="checkbox" checked={!!o.dash} onChange={e => put({ dash: e.target.checked })} />Trait en pointillés</label>}</>
}
const MARKS = [['high', 'Surligner', Highlighter], ['under', 'Souligner', Underline], ['strike', 'Barrer', Strikethrough]]
const MarkProps = ({ o, put }) => <><Seg label="Style" value={o.kind} options={MARKS} onChange={v => put({ kind: v, color: v === 'high' ? HL[0] : '#d92d20' })} /><Swatches label="Couleur" list={o.kind === 'high' ? HL : INKS.slice(0, 6)} value={o.color} onChange={v => put({ color: v }, 'color')} /></>
const RedactProps = ({ o, put }) => <Swatches label="Couleur du cache" list={['#000000', '#ffffff', '#8a919e']} value={o.color} onChange={v => put({ color: v }, 'color')} />
const FieldKind = ({ o, put }) => <Seg label="Type de champ" value={o.kind} options={[['text', 'Texte'], ['check', 'Case à cocher']]} onChange={v => put({ kind: v })} />

const TITLES = { text: 'Texte', image: 'Image', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Ligne', arrow: 'Flèche', check: 'Coche', cross: 'Croix', ink: 'Dessin', mark: 'Annotation', redact: 'Zone masquée', note: 'Commentaire', link: 'Lien', field: 'Champ de formulaire' }
const Head = ({ title, close, children }) => <header class="phead"><h2>{title}</h2>{children}{close && <button type="button" class="icon" aria-label="Fermer ce panneau" title="Fermer" onClick={close}><X size={18} aria-hidden="true" /></button>}</header>

function Selection() {
  const os = S.sel.map(objOf).filter(Boolean), o = os[0], ids = S.sel; if (!o) return null
  const put = (p, k) => o.type === 'text' ? restyleText(ids, p, k && k + ids.join()) : patchObjs(ids, p, k && k + ids.join()), same = os.every(x => x.type === o.type)
  return <><Head title={os.length > 1 ? `${os.length} éléments` : TITLES[o.type]} close={() => set({ sel: [], editing: null })} />
    <div class="pbody">
      {same && o.type === 'text' && <TextProps o={o} put={put} />}
      {same && ['rect', 'ellipse', 'line', 'arrow', 'check', 'cross', 'ink'].includes(o.type) && <ShapeProps o={o} type={o.type} put={put} />}
      {same && o.type === 'image' && <Range label="Opacité" value={o.opacity ?? 1} {...op} onChange={v => put({ opacity: v }, 'op')} />}
      {same && o.type === 'mark' && <MarkProps o={o} put={put} />}
      {same && o.type === 'redact' && <><RedactProps o={o} put={put} /><p class="help">Le contenu placé sous ce cache est supprimé du fichier téléchargé. Personne ne pourra le retrouver.</p></>}
      {os.length === 1 && o.type === 'note' && <Field label="Commentaire" hint="Il apparaît en cliquant sur l’icône dans un lecteur PDF."><textarea rows="5" value={o.text} autofocus onInput={e => put({ text: e.target.value }, 'note')} onBlur={endMerge} /></Field>}
      {os.length === 1 && o.type === 'link' && <Field label="Adresse du lien" hint="Une adresse web, un e-mail, ou un numéro de page."><input type="text" value={o.url} placeholder="www.exemple.fr" onInput={e => put({ url: e.target.value }, 'url')} onBlur={endMerge} /></Field>}
      {os.length === 1 && o.type === 'field' && <><FieldKind o={o} put={put} /><Field label="Nom du champ"><input type="text" value={o.name} onInput={e => put({ name: e.target.value }, 'name')} onBlur={endMerge} /></Field></>}
      <div class="rowbtns">
        <Btn icon={Copy} onClick={() => { copySel(); pasteClip() }}>Dupliquer</Btn>
        {os.length === 1 && <><Btn icon={BringToFront} onClick={() => zOrder(o.id, 1)}>Premier plan</Btn><Btn icon={SendToBack} onClick={() => zOrder(o.id, -1)}>Arrière-plan</Btn></>}
        <Btn icon={Trash2} class="danger" onClick={() => removeObjs(ids)}>Supprimer</Btn>
      </div></div></>
}
const KNOWN = { FreeText: 'Texte ajouté', Text: 'Commentaire', Highlight: 'Surlignage', Underline: 'Soulignement', StrikeOut: 'Texte barré', Ink: 'Dessin', Stamp: 'Dessin ou signature' }
/** Annotation déjà présente dans le PDF, ajoutée par un autre logiciel. */
function Existing() {
  const a = S.annot, page = S.doc.pages.find(p => p.id === a.pid)
  const edit = async () => { const all = await A.linesOf(page), l = all.find(x => x.annot === a.k); if (l) A.editLine(page, l, all) }
  return <><Head title={KNOWN[a.type] || 'Annotation'} close={() => set({ annot: null })} /><div class="pbody">
    {a.text.trim() && <p class="quote">{a.text}</p>}<p class="help">Cet élément était déjà dans votre PDF.</p>
    <div class="rowbtns">{a.type === 'FreeText' && a.text.trim() && <Btn icon={TextCursorInput} onClick={edit}>Modifier</Btn>}<Btn icon={Trash2} class="danger" onClick={() => A.removeAnnot(a)}>Supprimer</Btn></div></div></>
}
const HELP = {
  edit: 'Survolez la page puis cliquez sur un texte pour le réécrire à sa place. Videz-le pour le supprimer.', text: 'Cliquez à l’endroit où écrire. Sur une ligne à remplir, la touche Tab passe à la suivante.', ink: 'Dessinez directement sur la page. Maintenez Maj pour un trait droit.', mark: 'Glissez sur du texte pour le marquer. Sur un scan, délimitez une zone à surligner.', shape: 'Glissez pour dessiner la forme, ou cliquez pour la poser. Maintenez Maj pour un carré ou un trait droit. Pour cocher une case imprimée, cliquez dessus avec l’outil Sélection.',
  redact: 'Délimitez la zone à cacher. Au téléchargement, le texte et les images qu’elle couvre sont supprimés du PDF.', erase: 'Délimitez une zone : le texte et les images qui s’y trouvent disparaissent de la page.', note: 'Cliquez à l’endroit où poser le commentaire.', link: 'Délimitez la zone cliquable, puis indiquez son adresse.', field: 'Délimitez le champ. Il pourra être rempli dans n’importe quel lecteur PDF.', crop: 'Délimitez la partie de la page à conserver.'
}
const TT = { edit: 'Modifier le texte', text: 'Ajouter du texte', ink: 'Dessiner', mark: 'Surligner', shape: 'Formes', redact: 'Masquer', erase: 'Effacer', note: 'Commentaire', link: 'Lien', field: 'Champ de formulaire', crop: 'Recadrer la page' }
function ToolPanel() {
  const t = S.tool, st = S.style[t], put = p => set({ style: { ...S.style, [t]: { ...st, ...p } } }), page = S.doc.pages[S.cur]
  return <><Head title={TT[t]} close={() => set({ tool: 'select' })} /><div class="pbody"><p class="help">{HELP[t]}</p>
    {t === 'edit' && <Seg label="Modifier" value={st.scope} options={[['line', 'La ligne'], ['para', 'Le paragraphe']]} onChange={v => put({ scope: v })} />}
    {t === 'text' && <><label class="check"><input type="checkbox" checked={st.auto} onChange={e => put({ auto: e.target.checked })} />S’aligner sur le texte de la page</label><TextProps o={st} put={p => put('size' in p ? { ...p, auto: false } : p)} /></>}
    {t === 'shape' && <><Seg label="Forme" value={st.kind} options={KINDS} onChange={v => put({ kind: v })} /><ShapeProps o={st} type={st.kind} put={put} /></>}
    {t === 'ink' && <ShapeProps o={st} type="ink" put={put} />}
    {t === 'mark' && <MarkProps o={st} put={put} />}
    {t === 'redact' && <RedactProps o={st} put={put} />}
    {t === 'field' && <FieldKind o={st} put={put} />}
    {t === 'erase' && page?.removals.length > 0 && <Btn icon={RotateCcw} class="wide" onClick={() => { commit(d => ({ ...d, pages: d.pages.map(p => p.id === page.id ? { ...p, removals: [] } : p), objs: { ...d.objs, [page.id]: (d.objs[page.id] || []).filter(o => !o.src) } })) }}>Rétablir la page d’origine</Btn>}
  </div></>
}

// ---------- Panneau Document
const Section = ({ id, icon: I, title, note, children }) => { const on = S.panel === id; return <div class={'sec' + (on ? ' open' : '')}><button type="button" class="sechead" aria-expanded={on} onClick={() => set({ panel: on ? null : id })}><I size={19} strokeWidth={1.7} aria-hidden="true" /><span>{title}</span>{note && <em>{note}</em>}<ChevronDown class="chev" size={17} aria-hidden="true" /></button>{on && <div class="secbody">{children}</div>}</div> }
const Act = ({ icon: I, children, ...p }) => <button type="button" class="act" {...p}><I size={19} strokeWidth={1.7} aria-hidden="true" /><span>{children}</span></button>
const deco = (k, v, key) => commit(d => ({ ...d, deco: { ...d.deco, [k]: v } }), key && 'deco' + k + key)
const Bar = ({ k }) => { const v = S.doc.deco[k] || { text: '', align: 'center' }; return <><Field label={k === 'header' ? 'En-tête' : 'Pied de page'}><input type="text" value={v.text} placeholder={k === 'header' ? 'Ex. : Dossier 2026' : 'Ex. : Édité le {date}'} onInput={e => deco(k, { ...v, text: e.target.value }, 't')} onBlur={endMerge} /></Field>{v.text && <Seg label="Position" value={v.align} options={[['left', 'À gauche', AlignLeft], ['center', 'Centré', AlignCenter], ['right', 'À droite', AlignRight]]} onChange={a => deco(k, { ...v, align: a })} />}</> }

function Doc() {
  const d = S.doc, n = d.pages.length, wm = d.deco.watermark, nb = d.deco.numbers, [img, setImg] = useState({ f: 'jpg', dpi: 150 }), [level, setLevel] = useState('medium'), [pw, setPw] = useState(['', '']), [lang, setLang] = useState('fra'), m = d.meta
  const meta = (k, v) => commit(x => ({ ...x, meta: { ...x.meta, [k]: v } }), 'meta' + k), hasOcr = d.pages.some(p => p.ocr), sel = targets(), crop = d.pages[S.cur]?.crop
  return <><Head title="Document" close={S.drawer === 'panel' ? () => set({ drawer: false }) : null} /><div class="pbody flush">
    <h3>Ajouter et séparer</h3>
    <Act icon={FilePlus2} onClick={async () => A.appendFiles(await A.pick(A.ACCEPT, true))}>Ajouter un PDF ou des images</Act>
    <Act icon={FileOutput} onClick={() => A.download({ ids: sel }, sel.length > 1 ? '-extrait' : `-page-${d.pages.findIndex(p => p.id === sel[0]) + 1}`)}>{sel.length > 1 ? `Extraire les ${sel.length} pages choisies` : `Extraire la page ${d.pages.findIndex(p => p.id === sel[0]) + 1}`}</Act>
    <Act icon={Scissors} disabled={n < 2} onClick={A.splitAll}>Séparer en un fichier par page</Act>
    <h3>Mettre en page</h3>
    <Section id="wm" icon={Droplets} title="Filigrane" note={wm?.text ? 'Actif' : ''}>
      <Field label="Texte"><input type="text" value={wm?.text || ''} placeholder="Ex. : Confidentiel" onInput={e => deco('watermark', { size: 64, color: '#d92d20', opacity: .2, angle: 315, ...wm, text: e.target.value }, 't')} onBlur={endMerge} /></Field>
      {wm?.text && <><Range label="Taille" value={wm.size} min={16} max={160} unit=" pt" onChange={v => deco('watermark', { ...wm, size: v }, 's')} /><Range label="Opacité" value={wm.opacity} {...op} min={.05} onChange={v => deco('watermark', { ...wm, opacity: v }, 'o')} /><Seg label="Sens" value={wm.angle} options={[[315, 'En biais'], [0, 'Horizontal']]} onChange={v => deco('watermark', { ...wm, angle: v })} /><Swatches label="Couleur" value={wm.color} list={INKS.slice(0, 6)} onChange={v => deco('watermark', { ...wm, color: v }, 'c')} /><Btn icon={Trash2} class="wide" onClick={() => deco('watermark', null)}>Retirer le filigrane</Btn></>}
    </Section>
    <Section id="num" icon={Hash} title="Numéros de page" note={nb ? 'Actif' : ''}>
      <label class="check"><input type="checkbox" checked={!!nb} onChange={e => deco('numbers', e.target.checked ? { format: '{page} / {total}', pos: 'bottom-center', size: 10, start: 1, skipFirst: false } : null)} />Numéroter les pages</label>
      {nb && <><Field label="Format"><select value={nb.format} onChange={e => deco('numbers', { ...nb, format: e.target.value })}><option value="{page}">1</option><option value="{page} / {total}">1 / {n}</option><option value="Page {page}">Page 1</option><option value="Page {page} sur {total}">Page 1 sur {n}</option></select></Field>
        <Field label="Position"><select value={nb.pos} onChange={e => deco('numbers', { ...nb, pos: e.target.value })}>{[['bottom-left', 'En bas à gauche'], ['bottom-center', 'En bas au centre'], ['bottom-right', 'En bas à droite'], ['top-left', 'En haut à gauche'], ['top-center', 'En haut au centre'], ['top-right', 'En haut à droite']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Commencer à"><input type="number" min="0" value={nb.start} onInput={e => deco('numbers', { ...nb, start: Math.max(0, parseInt(e.target.value) || 0) }, 'n')} /></Field>
        <Range label="Taille" value={nb.size} min={7} max={24} unit=" pt" onChange={v => deco('numbers', { ...nb, size: v }, 's')} />
        <label class="check"><input type="checkbox" checked={nb.skipFirst} onChange={e => deco('numbers', { ...nb, skipFirst: e.target.checked })} />Ne pas numéroter la première page</label></>}
    </Section>
    <Section id="bars" icon={PanelTop} title="En-tête et pied de page" note={d.deco.header?.text || d.deco.footer?.text ? 'Actif' : ''}><Bar k="header" /><Bar k="footer" /><p class="help">Écrivez {'{date}'}, {'{page}'} ou {'{total}'} pour insérer ces valeurs.</p></Section>
    <Act icon={Crop} onClick={() => set({ tool: 'crop', sel: [], drawer: false })}>Recadrer la page {S.cur + 1}</Act>
    {crop && <Act icon={RotateCcw} onClick={() => setPage(d.pages[S.cur].id, p => ({ ...p, crop: null }))}>Annuler le recadrage de la page {S.cur + 1}</Act>}
    <h3>Optimiser et protéger</h3>
    <Section id="zip" icon={Minimize2} title="Compresser"><p class="help">Réduit les photos et les scans à 2 200 pixels (léger), 1 500 (moyen) ou 1 000 (fort). Le texte reste net.</p><Seg label="Niveau" value={level} options={[['light', 'Léger'], ['medium', 'Moyen'], ['strong', 'Fort']]} onChange={setLevel} /><Btn class="primary wide" onClick={() => A.download({ compress: level }, '-compresse')}>Compresser et télécharger</Btn></Section>
    <Section id="lock" icon={Lock} title="Mot de passe"><form onSubmit={e => { e.preventDefault(); if (!pw[0]) return; if (pw[0] !== pw[1]) return toast('Les deux mots de passe ne sont pas identiques.', 'error'); A.download({ password: pw[0] }, '-protege'); setPw(['', '']) }}><Field label="Mot de passe"><input type="password" autocomplete="new-password" value={pw[0]} onInput={e => setPw([e.target.value, pw[1]])} /></Field><Field label="Confirmation"><input type="password" autocomplete="new-password" value={pw[1]} onInput={e => setPw([pw[0], e.target.value])} /></Field><button type="submit" class="primary wide" disabled={!pw[0] || !pw[1]}><span>Protéger et télécharger</span></button></form></Section>
    <Section id="ocr" icon={ScanText} title="Reconnaître le texte (scan)" note={hasOcr ? 'Fait' : ''}><p class="help">Lit un scan en français ou en anglais. Vous pourrez ensuite chercher dans le texte, le copier ou le modifier.</p><Seg label="Langue" value={lang} options={[['fra', 'Français'], ['eng', 'Anglais']]} onChange={setLang} /><Btn class="primary wide" onClick={() => A.ocr(lang)}>Lancer la reconnaissance</Btn></Section>
    <Act icon={Layers} onClick={() => A.download({ flatten: true }, '-aplati')}>Figer formulaires et annotations</Act>
    <Section id="meta" icon={Info} title="Propriétés du fichier">{[['title', 'Titre'], ['author', 'Auteur'], ['subject', 'Sujet'], ['keywords', 'Mots-clés']].map(([k, l]) => <Field key={k} label={l}><input type="text" value={m[k] || ''} onInput={e => meta(k, e.target.value)} onBlur={endMerge} /></Field>)}</Section>
    <h3>Convertir</h3>
    <Section id="img" icon={Images} title="Convertir en images"><Seg label="Format" value={img.f} options={[['jpg', 'JPG'], ['png', 'PNG']]} onChange={f => setImg({ ...img, f })} /><Seg label="Qualité" value={img.dpi} options={[[96, 'Écran'], [150, 'Standard'], [300, 'Impression']]} onChange={dpi => setImg({ ...img, dpi })} /><Btn class="primary wide" onClick={() => A.exportImages(img.f, img.dpi)}>Convertir et télécharger</Btn></Section>
    <Act icon={FileText} onClick={A.exportText}>Extraire le texte (.txt)</Act>
  </div></>
}
function Find() {
  const [q, setQ] = useState(S.hits?.q || ''), [r, setR] = useState(''), h = S.hits, go = k => h?.list.length && A.showHit((h.at + k + h.list.length) % h.list.length)
  useEffect(() => { const t = setTimeout(() => A.search(q), 250); return () => clearTimeout(t) }, [q, S.doc.pages, S.doc.objs])
  return <><Head title="Rechercher" close={() => set({ panel: null, hits: null })} /><div class="pbody">
    <Field label="Texte à trouver"><input type="search" autofocus value={q} onInput={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1) } }} /></Field>
    {q && h && <div class="found"><p role="status">{h.list.length ? `Résultat ${h.at + 1} sur ${h.list.length}` : 'Aucun résultat. Si ce PDF est un scan, lancez d’abord la reconnaissance de texte.'}</p>{h.list.length > 0 && <div class="seg"><button type="button" aria-label="Résultat précédent" onClick={() => go(-1)}><ChevronUp size={18} aria-hidden="true" /></button><button type="button" aria-label="Résultat suivant" onClick={() => go(1)}><ChevronDown size={18} aria-hidden="true" /></button></div>}</div>}
    <Field label="Remplacer par"><input type="text" value={r} onInput={e => setR(e.target.value)} /></Field>
    <Btn class="primary wide" disabled={!h?.list.length} onClick={() => A.replaceAll(q, r)}>Tout remplacer</Btn></div></>
}
export function Panel() {
  const sel = S.sel.length && S.sel.some(objOf) || S.annot
  return <aside class={'panel' + (S.drawer === 'panel' ? ' show' : '') + (sel || S.tool !== 'select' || S.panel === 'find' ? ' ctx' : '')} aria-label="Options">{S.panel === 'find' ? <Find /> : S.annot ? <Existing /> : sel ? <Selection /> : S.tool !== 'select' ? <ToolPanel /> : <Doc />}</aside>
}
