// Acting on the page the way the Desktop does with each driver: named page tools on 0.76.7, one
// DevTools command at a time (Skyberga's own code) from 0.85.0 on.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { NOVO } from './motor.mjs'

const RAIZ = fileURLToPath(new URL('../../../../../', import.meta.url))
const SKYBERGA = 'apps/desktop/electron/main/mexerica/skyberga'
const codigo = (arquivo) => import(new URL(`../../../../../${SKYBERGA}/${arquivo}`, import.meta.url).href)
const PAPEIS = { textbox: 'AXTextField', button: 'AXButton', checkbox: 'AXCheckBox' }

export function trazerCodigo() {
  if (!existsSync(path.join(RAIZ, 'packages/skyberga/package.json')))
    execFileSync('git', ['sparse-checkout', 'disable'], { cwd: RAIZ, stdio: 'inherit' })
}

function antiga(web, aba) {
  const ler = () =>
    web.chamar('get_browser_state', {
      ...aba,
      snapshot_format: 'semantic_v2',
      include_screenshot: false,
    })
  const no = async (papel, rotulo) => {
    const lido = await ler()
    const pilha = [lido.dados]

    while (pilha.length) {
      const um = pilha.pop()

      if (!um || typeof um !== 'object') continue
      if (
        um.ref &&
        um.actions?.length &&
        String(um.role).toLowerCase().includes(papel) &&
        String(um.name ?? '').includes(rotulo)
      )
        return um.ref
      pilha.push(...Object.values(um))
    }
    throw new Error(`no ${papel} ${rotulo}: ${lido.texto.slice(0, 200)}`)
  }

  return {
    ir: (url) => web.chamar('browser_navigate', { ...aba, url }),
    escrever: async (rotulo, text) =>
      await web.chamar('browser_type', { ...aba, ref: await no('textbox', rotulo), text }),
    clicar: async (papel, rotulo) =>
      await web.chamar('browser_click', {
        ...aba,
        ref: await no(papel, rotulo),
        input_route: 'dom_event',
      }),
    escolher: async (rotulo, label) =>
      await web.chamar('browser_select', { ...aba, ref: await no('combobox', rotulo), label }),
    texto: async () => JSON.stringify((await ler()).dados),
  }
}

async function nova(web, aba) {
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

export const paginaDe = (web, aba) => (NOVO ? nova(web, aba) : antiga(web, aba))
