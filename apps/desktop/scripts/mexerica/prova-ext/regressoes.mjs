import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const script = await readFile(new URL('compiled.js', import.meta.url), 'utf8')
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable',
  headless: true,
})
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: script })
  const result = await page.evaluate(() => {
    const cases = [
      ['rótulo', '<input type=submit id=b value=Salvar>', 'Salvar', b => { b.value = 'Pagar agora' }],
      ['destino', '<form id=f action="/antes"><input name="action"><button id=b>Salvar</button></form>', 'Salvar', () => document.querySelector('#f').setAttribute('action','/outro')],
      ['destino externo ao botão', '<form id=f action="/antes"></form><button form=f id=b>Salvar</button>', 'Salvar', () => document.querySelector('#f').setAttribute('action','/outro')],
      ['novo quadro', '<button id=b>Salvar</button><iframe></iframe>', 'Salvar', () => document.body.append(document.createElement('iframe'))],
      ['campo editado', '<input id=b aria-label="Nome" value="antes">', 'Nome', b => { b.value = 'pela pessoa' }, {kind:'type', value:'novo'}],
    ]
    const got = cases.map(([test, html, label, update, action = { kind: 'click' }]) => {
      document.body.innerHTML = html
      const b = document.getElementById('b')
      let fired = 0
      b.addEventListener('click', () => fired++)
      b.addEventListener('input', () => fired++)
      const sight = globalThis.readPageTarget(document, () => false)
      const ref = sight.controls.find(control => control.name === label)?.ref
      if (!ref) return { test, outcome: 'missing', fired }
      update(b)
      return { test, outcome: sight.attempt(ref, action, () => true), fired }
    })
    document.body.innerHTML = '<input autocomplete="one-time-code" style="opacity:0">'
    got.push({ test: 'código transparente', outcome: globalThis.readPageTarget(document, () => false) === null ? 'stale' : 'read', fired: 0 })
    const roots = new WeakMap()
    const dom = { openOrClosedShadowRoot: el => roots.get(el) ?? null }
    document.body.innerHTML = '<div id="host"></div><button>Salvar</button>'
    const host = document.getElementById('host')
    const closed = host.attachShadow({mode:'closed'})
    roots.set(host, closed)
    closed.innerHTML = '<input type="password">'
    got.push({ test: 'senha em sombra', outcome: globalThis.readPageTarget(document, () => false, dom) === null ? 'stale' : 'read', fired: 0 })
    document.body.innerHTML = '<form><input type=hidden><button>Enviar</button></form>'
    const omitted = globalThis.readPageTarget(document, () => false, dom)
    got.push({ test: 'leitura incompleta', outcome: omitted.cut && !omitted.controls.length ? 'stale' : 'read', fired: 0 })
    return got
  })
  console.log(result)
  assert.equal(result.length, 8)
  assert.ok(result.every(({ outcome, fired }) => outcome === 'stale' && fired === 0))
} finally {
  await browser.close()
}
