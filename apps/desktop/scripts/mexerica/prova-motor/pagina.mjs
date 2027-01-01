// Acting on the page the way the Desktop does: one DevTools command at a time, through the code of
// its isolated browser (electron/main/mexerica/skyberga/browser-cdp.ts).
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('../../../../../', import.meta.url))
const SKYBERGA = 'apps/desktop/electron/main/mexerica/skyberga'
const codigo = (arquivo) =>
  import(new URL(`../../../../../${SKYBERGA}/${arquivo}`, import.meta.url).href)
const PAPEIS = { textbox: 'AXTextField', button: 'AXButton', checkbox: 'AXCheckBox' }

export function trazerCodigo() {
  if (!existsSync(path.join(RAIZ, 'packages/skyberga/package.json')))
    execFileSync('git', ['sparse-checkout', 'disable'], { cwd: RAIZ, stdio: 'inherit' })
}

export async function paginaDe(web, aba) {
  const { actOnPage } = await codigo('browser-cdp.ts')
  const { controlIdentityOf } = await codigo('control-identity.ts')
  const cdp = async (method, params = {}, permitido = () => true) => {
    if (!permitido()) return null
    const r = await web.chamar('browser_cdp', { ...aba, method, params })

    return r.erro ? null : r.dados
  }
  const avaliar = async (expression) =>
    (await cdp('Runtime.evaluate', { expression, returnByValue: true }))?.result?.result?.value
  const sim = () => true
  let url = 'about:blank'
  const agir = async (action, papel, rotulo, args = {}) => {
    const feito = await actOnPage(
      cdp,
      { action, args, browser: { url }, target: { semantic: { role: PAPEIS[papel] } } },
      controlIdentityOf({ label: rotulo }),
      { read: sim, write: sim, after: sim },
    )

    if (!feito) throw new Error(`${action} ${rotulo}: not done`)

    return feito
  }

  return {
    ir: async (destino) => {
      await agir('browser_navigate', undefined, undefined, { url: destino })
      url = destino
    },
    escrever: (rotulo, text) => agir('browser_type', 'textbox', rotulo, { text }),
    clicar: (papel, rotulo) => agir('browser_click', papel, rotulo),
    escolher: (_rotulo, label) =>
      avaliar(`document.querySelector('select').value = ${JSON.stringify(label)}`),
    texto: async () => (await avaliar('document.body.innerText')) ?? '',
  }
}
