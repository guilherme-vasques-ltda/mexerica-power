// The page half of the proof, with the code the Desktop runs: Skyberga finds, judges and acts on
// a control through the driver's `browser_cdp`, and binds its isolated browser by itself.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('../../../../../', import.meta.url))
const SKYBERGA = 'apps/desktop/electron/main/mexerica/skyberga'
const codigo = (arquivo) => import(new URL(`../../../${arquivo}`, import.meta.url).href)

/** The workflow checks out only the scripts; the code under proof comes from the same commit. */
export function trazerCodigo() {
  if (existsSync(path.join(RAIZ, SKYBERGA, 'browser-cdp.ts'))) return
  execFileSync('git', ['sparse-checkout', 'disable'], { cwd: RAIZ, stdio: 'inherit' })
}

const PAPEIS = {
  textbox: 'AXTextField',
  button: 'AXButton',
  checkbox: 'AXCheckBox',
  link: 'AXLink',
}

/** The page of one bound tab, acted on the way Skyberga does. */
export async function paginaDe(web, aba) {
  const { actOnPage } = await codigo('electron/main/mexerica/skyberga/browser-cdp.ts')
  const { controlIdentityOf } = await codigo('electron/main/mexerica/skyberga/control-identity.ts')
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
    recusa: (acao, papel, rotulo, args) =>
      agir(acao, papel, rotulo, args).then(
        () => false,
        () => true,
      ),
    texto: () => avaliar('document.body.innerText'),
    avaliar,
  }
}

/** Skyberga's own isolated browser: launch, exact binding, first address, read, and the end. */
export async function navegadorDoSkyberga(programa, janelas) {
  const { createBrowserHost } = await codigo('electron/main/mexerica/skyberga/browser-host.ts')
  const { CuaHost } = await codigo('electron/main/local-runtime/cua-host.ts')
  const { controlIdentityOf } = await codigo('electron/main/mexerica/skyberga/control-identity.ts')
  const origin = 'https://example.com'
  const grant = {
    ...{ userId: 'prova', deviceId: 'prova', conversationId: 'prova', sessionId: 'prova' },
    ...{ generation: 1, mode: 'act' },
  }
  const signal = new AbortController().signal
  let janela
  let raiz
  const dito = []
  const vistas = new Set((await janelas()).map((uma) => uma.window_id))
  const janelaAberta = async () => {
    for (let vez = 0; !janela && vez < 40; vez++) {
      janela = (await janelas()).find(
        (uma) => !vistas.has(uma.window_id) && uma.app_name === 'Google Chrome' && uma.is_on_screen,
      )
      if (!janela) await new Promise((resolve) => setTimeout(resolve, 250))
    }
    // Chrome answers which tab is in front only once it has painted.
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  const host = createBrowserHost({
    current: () => true,
    surface: () =>
      janela && {
        ...{ appPid: janela.pid, windowId: janela.window_id, identity: 'prova' },
        ...{ bundleId: 'com.google.Chrome', appName: 'Google Chrome', category: 'ordinary' },
        ...{ windowTitle: '', focused: true },
      },
    launch: (root) => {
      raiz = root

      const motor = new CuaHost(
        'prova-navegador',
        {
          command: programa,
          args: ['mcp', '--direct', '--embedded'],
          env: {
            CUA_DRIVER_EMBEDDED: '1',
            CUA_DRIVER_RS_TELEMETRY_ENABLED: '0',
            CUA_DRIVER_RS_UPDATE_CHECK: '0',
            CUA_DRIVER_BROWSER_PROFILE_ROOT: root,
          },
        },
        () => {},
      )
      const run = motor.run.bind(motor)

      // The Desktop knows the windows on screen at any moment; here they are listed when it opens.
      motor.run = async (pedido, ...resto) => {
        const resposta = await run(pedido, ...resto)

        dito.push([pedido.tool, JSON.stringify(resposta).slice(0, 600)])
        if (pedido.tool === 'browser_prepare') await janelaAberta()

        return resposta
      }

      return motor
    },
  })
  const passos = {}

  try {
    const preso = await host.prepareBrowser(grant, origin, signal)

    passos.preso = preso?.browser.url
    if (!preso) return { ...passos, dito }
    const semantic = { role: 'AXWindow', redactedLabel: '' }
    const target = { appPid: janela.pid, windowId: janela.window_id, semantic }
    const fazer = async (browser, action, args, alvo = target, rotulo) => {
      const inicio = performance.now()
      const pronto = host.prepare(
        { grant, requestId: action, target: alvo, browser, action, args },
        signal,
        performance.now() + 1000,
        rotulo && controlIdentityOf({ label: rotulo }),
      )
      const recibo = await pronto?.write(() => true)

      return [await pronto?.verify(recibo, signal), Math.round(performance.now() - inicio)]
    }

    passos.primeiro = await fazer(preso.browser, 'browser_navigate', { url: `${origin}/` })
    const pagina = { ...preso.browser, url: `${origin}/` }

    passos.leitura = await fazer(pagina, 'get_browser_state', {})
    passos.ausente = await fazer(
      pagina,
      'browser_click',
      {},
      { ...target, semantic: { role: 'AXButton', redactedLabel: 'Nada' } },
      'Nada',
    )
  } finally {
    passos.fechado = await host.browser.interrupt()
    passos.perfilApagado = !raiz || !existsSync(raiz)
  }

  return passos
}

export const skybergaPassou = (passos) =>
  passos.preso === 'about:blank' &&
  passos.primeiro?.[0] === 'verified' &&
  passos.leitura?.[0] === 'verified' &&
  passos.ausente?.[0] === 'not_dispatched' &&
  passos.fechado === true &&
  passos.perfilApagado
