// Worker : charge MuPDF (compressé, avec progression) puis répond aux appels de l'interface.
import { createEngine } from './engine.js'
// Le moteur lit des fichiers inconnus : on lui retire tout moyen de communiquer, sauf lire les fichiers du site.
const read = self.fetch.bind(self), home = self.location.origin
self.fetch = u => { const t = new URL(u, self.location.href); if (t.origin !== home) throw { code: 'reseau' }; return read(t, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer' }) }
for (const k of ['XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'BroadcastChannel', 'indexedDB', 'caches']) try { Object.defineProperty(self, k, { value: undefined, configurable: false }) } catch { /* déjà absent */ }
let ready
const base = new URL(/* @vite-ignore */ '../', self.location.href)
const boot = () => ready ||= (async () => {
  const r = await fetch(new URL('moteur/mupdf.bin', base)); if (!r.ok) throw { code: 'engine' }
  const total = +r.headers.get('content-length') || 0; let got = 0
  const meter = new TransformStream({ transform(c, k) { got += c.length; if (total) self.postMessage({ progress: Math.min(1, got / total) }); k.enqueue(c) } })
  const wasmBinary = await new Response(r.body.pipeThrough(meter).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  globalThis.$libmupdf_wasm_Module = { wasmBinary }
  const m = await import('mupdf'); m.setLog?.({ error() {}, warning() {} })
  return createEngine(m)
})().catch(e => { ready = null; throw e })
const fontCache = {}
const loadFont = f => fontCache[f] ||= fetch(new URL(`fonts/${f}.ttf`, base)).then(r => { if (!r.ok) throw { code: 'font' }; return r.arrayBuffer() }).then(b => new Uint8Array(b))
const extra = {
  async boot() { return true },
  async draw(a) { const { draw } = await import('./draw.js'); return draw({ ...a, loadFont }) },
  async coverage({ file, text }) { const { coverage } = await import('./draw.js'); return coverage(await loadFont(file), text) }
}
self.onmessage = async ({ data: { id, name, args } }) => {
  try {
    const api = await boot(), out = await (extra[name] || api[name])(args || {})
    const tr = out instanceof Uint8Array ? [out.buffer] : out?.data instanceof ArrayBuffer ? [out.data] : out?.bytes instanceof Uint8Array ? [out.bytes.buffer] : []
    self.postMessage({ id, out }, tr)
  } catch (e) { self.postMessage({ id, err: { code: e?.code || 'internal', message: String(e?.message || e) } }) }
}
