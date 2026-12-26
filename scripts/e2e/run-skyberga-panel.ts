// `node --experimental-strip-types scripts/e2e/run-skyberga-live.ts <Mexerica.app>` on a Mac made
// ready by skyberga-live-mac.sh: the packaged app, one click on Live, a voice in the microphone and
// an answer in the panel, with no question on the way. Then the app opens again and Live is still
// allowed. The provider is gemini-live-stub.ts; nothing is billed.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright-core'

import { credentialServices } from '../../brand/credential-services.ts'
import { signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'
import { proxyTo } from './tcp-proxy.ts'

import type { Page } from 'playwright-core'
import type { Stack } from './stack.ts'

const app = resolve(process.argv[2] ?? '')
const { LIVE_STUB_LOG: stubLog = '', LIVE_STUB_CA: ca = '', LIVE_VOICE: voice = '' } = process.env
const executable = join(app, 'Contents/MacOS/Mexerica')
const CONFIG = {
  provider: 'gemini_live',
  credentialSource: 'byok',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
}
const root = mkdtempSync(join(tmpdir(), 'mexerica-smoke-'))
const say = (line: string) => console.log(`[live] ${line}`)
const shot = (name: string) =>
  spawnSync('screencapture', ['-x', join(artifacts, `${name}.png`)], { stdio: 'ignore' })

type Settings = { enabled: boolean; liveConsent?: boolean; liveConfig?: { provider: string } | null }
type Panel = {
  evaluate: <T>(expression: string) => Promise<T>
  close: () => void
}

for (const directory of ['home', 'app-data/Mexerica', 'session-data'])
  mkdirSync(join(root, directory), { recursive: true, mode: 0o700 })

/** Opened as the Finder does, so macOS asks the app itself, not this script, for the microphone. */
async function openApp(stack: Stack) {
  const [port] = await freePorts(1)
  const env = {
    NUPHOS_E2E: '1',
    MEXERICA_SMOKE_HOME: root,
    NUPHOS_API_URL: rede.url,
    NUPHOS_CLI_CONFIG: join(root, 'cli.yaml'),
    NODE_EXTRA_CA_CERTS: ca,
    ELECTRON_ENABLE_LOGGING: '1',
  }

  execFileSync('open', [
    ...['-n', '-a', app, '--stdout', join(artifacts, 'app.log')],
    ...['--stderr', join(artifacts, 'app-errors.log')],
    ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
    ...['--args', '--remote-debugging-address=127.0.0.1', `--remote-debugging-port=${port}`],
    `--user-data-dir=${join(root, 'app-data/Mexerica')}`,
  ])
  const cdp = `http://127.0.0.1:${String(port)}`

  await until('the app', async () => (await fetch(`${cdp}/json/version`)).ok, 90_000)
  const browser = await chromium.connectOverCDP(cdp)
  let page: Page | undefined

  await until('the app window', async () => {
    page = browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().startsWith('app://./index.html'))

    return page
  })
  page!.setDefaultTimeout(45_000)

  return { page: page!, cdp, browser }
}

async function quitApp() {
  spawnSync('pkill', ['-TERM', '-f', executable])
  await until('the app to quit', async () => spawnSync('pgrep', ['-f', executable]).status !== 0)
}

/** The key as the key window leaves it: written by the app's own program, so macOS trusts it. */
async function saveKey(stack: Stack) {
  const headers = { authorization: `Bearer ${stack.token}` }
  const me = (await (await fetch(`${stack.apiUrl}/auth/me`, { headers })).json()) as {
    user?: { id: string }
    id?: string
  }
  const account = createHash('sha256')
    .update(`${stack.apiUrl}#${me.user?.id ?? me.id ?? ''}`)
    .digest('hex')

  execFileSync(
    executable,
    [
      '-e',
      'const [, module, service, account] = process.argv; new (require(module).Entry)(service, account).setPassword("e2e-live-key")',
      join(app, 'Contents/Resources/app.asar/node_modules/@napi-rs/keyring'),
      credentialServices.provider,
      `SKYBERGA_GEMINI_LIVE_API_KEY:${account}`,
    ],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 30_000 },
  )
}

/** The panel has a partition of its own, which Playwright does not list. */
async function openPanel(cdp: string): Promise<Panel> {
  let address = ''

  await until('the Skyberga panel', async () => {
    const targets = (await (await fetch(`${cdp}/json/list`)).json()) as {
      url: string
      webSocketDebuggerUrl: string
    }[]

    address =
      targets.find(({ url }) => url.includes('skyberga-hud.html'))?.webSocketDebuggerUrl ?? ''

    return address
  })
  const socket = new WebSocket(address)
  const waiting = new Map<number, (value: unknown) => void>()
  let last = 0

  await new Promise((done, fail) => {
    socket.onopen = done
    socket.onerror = fail
  })
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(String(data)) as { id?: number; result?: { result?: { value?: unknown } } }

    if (reply.id) waiting.get(reply.id)?.(reply.result?.result?.value)
  }

  return {
    evaluate: <T>(expression: string) =>
      new Promise<T>((done) => {
        const id = ++last

        waiting.set(id, (value) => done(value as T))
        socket.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
          }),
        )
      }),
    close: () => socket.close(),
  }
}

const settingsOf = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { mexericaSkyberga: { settings: { load: () => Promise<unknown> } } }
    ).mexericaSkyberga.settings.load(),
  ) as Promise<Settings>

const events = () =>
  (existsSync(stubLog) ? readFileSync(stubLog, 'utf8') : '')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { event: string })
const reached = (name: string) => events().some(({ event }) => event === name)

async function startLive(cdp: string): Promise<Panel> {
  const panel = await openPanel(cdp)

  await until('the Live button', () =>
    panel.evaluate(`!!document.querySelector('[data-live-entry="off"]:not([disabled])')`),
  )
  await panel.evaluate(`document.querySelector('[data-live-entry]').click()`)
  say('clicked Live once')

  return panel
}

const textOf = (panel: Panel) => panel.evaluate<string>('document.body.innerText')

/** The server offers Skyberga once it has seen this Mac, which follows the sign-in by a moment. */
async function openSkyberga(page: Page) {
  let last = ''

  await until(
    'Skyberga to open',
    async () => {
      await page.locator('[data-skyberga-entry]').click()
      await page.waitForTimeout(4_000)
      const now = await page.evaluate(async () => {
        const { session, host } = (
          window as unknown as {
            mexericaSkyberga: {
              session: { getSnapshot: () => Promise<{ state: string } | null> }
              host: { availability: () => Promise<string> }
            }
          }
        ).mexericaSkyberga
        const snapshot = await session.getSnapshot()

        return snapshot && snapshot.state !== 'stopped' ? 'open' : host.availability()
      })

      if (now !== last) say(`Skyberga: ${now}`)
      last = now

      return now === 'open'
    },
    120_000,
  )
}

/** A Bot is made with the computers the server has seen by then, so this Mac has to be one. */
async function macSeen(stack: Stack) {
  await until('the server to see this Mac', async () => {
    const response = await fetch(`${stack.apiUrl}/agent/devices`, {
      headers: { authorization: `Bearer ${stack.token}` },
    })
    const answer = await response.text()

    writeFileSync(join(artifacts, 'devices.json'), answer)
    const { devices } = JSON.parse(answer) as {
      devices: { deviceId: string; online?: boolean }[]
    }

    return devices.some(
      ({ deviceId, online }) => online && !stack.agentDeviceIds().includes(deviceId),
    )
  })
}

async function createBot(page: Page) {
  await page.getByRole('button', { name: /^Criar do zero/ }).click()
  await page.getByRole('textbox', { name: 'Nome do Bot' }).fill('Bot fictício')
  await page.getByRole('button', { name: 'Criar', exact: true }).click()
  await page.locator('[contenteditable=true]:visible').first().waitFor()
}

let failed = false
let rede: Awaited<ReturnType<typeof proxyTo>>

// Throwaway proof (MEP-2193): the panel, by text, with the Bot busy elsewhere.
let falhas = 0
const nota = (nome: string, ok: boolean, detalhe: unknown) => {
  if (!ok) falhas++
  say((ok ? 'OK     ' : 'FALHA  ') + nome + ' -> ' + (typeof detalhe === 'string' ? detalhe : JSON.stringify(detalhe)).slice(0, 1800))
}
const parte = async (nome: string, faz: () => Promise<void>) => {
  try { await faz() } catch (error) { nota(nome, false, String((error as Error)?.stack ?? error)); shot('falha-' + nome.replace(/\W+/g, '-')) }
}
type Linha = { sessionId?: string; event: string; marker?: string; name?: string; result?: unknown }
const agente = (stack: Stack) => readFileSync(stack.acpLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Linha)
const naFrente = () => spawnSync('lsappinfo', ['info', '-only', 'name', String(spawnSync('lsappinfo', ['front']).stdout).trim()]).stdout.toString()
const vivo = (nome: string) => spawnSync('pgrep', ['-x', nome]).status === 0
const guarda = String(spawnSync('find', [app, '-name', 'skyberga-guard', '-type', 'f']).stdout).trim().split('\n')[0] ?? ''
const janela = () => spawnSync(guarda, ['--surface', '--pages', 'Google Chrome|Safari'], { timeout: 3000 }).stdout?.toString().trim().slice(0, 500)
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function espera(ms: number, ok: () => unknown) { const t = Date.now(); while (Date.now() - t < ms) { if (await ok()) return Date.now() - t; await dorme(50) } return -1 }
const estados = (page: Page) => page.evaluate(() => (window as unknown as { __s?: unknown[] }).__s ?? []).catch(() => [])
const vigia = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __s: unknown[]; mexericaSkyberga: { session: { onSnapshot: (f: (s: Record<string, unknown>) => void) => void } } }
  w.__s = []
  w.mexericaSkyberga.session.onSnapshot((s) => w.__s.push([new Date().toISOString().slice(11, 23), s.state, s.pauseReason ?? s.error ?? null, s.mode, s.canResume ?? null]))
})
const carga = () => spawnSync('sysctl', ['-n', 'vm.loadavg']).stdout.toString().trim()
const pausado = (panel: Panel) => panel.evaluate<boolean>("!!document.querySelector('[data-bar-action=resume]')")
const clica = (panel: Panel, acao: string) => panel.evaluate<boolean>("(() => { const b = document.querySelector('[data-bar-action=" + acao + "]:not([disabled])'); if (b) b.click(); return !!b })()")
/** `umLado`: only the computer hears the reset, and the server goes on waiting on a dead connection. */
async function derruba(umLado: boolean, ms: number) {
  const solta = rede.holdNewConnections()
  if (umLado) rede.resetOpenConnections()
  else rede.cutOpenConnections()
  await dorme(ms)
  solta()
}
async function abre(panel: Panel) {
  if (await pausado(panel)) {
    const ms = await espera(40_000, async () => !(await pausado(panel)))
    nota('pausa sem clique da pessoa voltou sozinha', ms >= 0, { ms })
    if (ms < 0) { await clica(panel, 'resume'); await dorme(1500) }
  }
  await panel.evaluate("(() => { document.querySelector('[data-skyberga-bar] [aria-expanded=false]')?.click(); return true })()")
  await dorme(500)
}
async function calma() {
  const t = Date.now()
  await espera(180_000, async () => { await dorme(3000); return Number(carga().split(' ')[1]) < 5 })
  say('carga ' + carga() + ' depois de ' + String(Date.now() - t) + ' ms')
}
async function pede(panel: Panel, texto: string) {
  await abre(panel)
  await until('the box', () => panel.evaluate("!!document.querySelector('input[type=text]')"), 30_000)
  const t = Date.now()
  await panel.evaluate("(() => { const i = document.querySelector('input[type=text]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, " + JSON.stringify(texto) + "); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()")
  await dorme(80)
  await panel.evaluate("(() => { document.querySelector('input[type=text]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true })()")
  return t
}
const resposta = (panel: Panel) => panel.evaluate<string>("(() => { const r = document.querySelector('[data-skyberga-reply]'); return r ? r.getAttribute('data-skyberga-reply') + '|' + r.innerText : '' })()")
const modo = (panel: Panel) => panel.evaluate<string>("[...document.querySelectorAll('[data-mode]')].map(b => b.getAttribute('data-mode') + ':' + (b.getAttribute('aria-checked') ?? b.getAttribute('aria-pressed') ?? b.getAttribute('data-state'))).join(' ')")
const OCUPADA = 'E2E_DELIVERY:bot-ocupada'
/** The answer of the tool itself: a step that is done says nothing about the request. */
type Relato = { status: string; steps: { status: string }[]; left: unknown[]; screen: { app: string; controls: { role: string; label: string }[] } | null }
const relato = (linha: Linha | undefined) => {
  try { return JSON.parse((linha?.result as { content: { text: string }[] }).content[0]!.text) as Relato } catch { return null }
}
async function comando(stack: Stack, panel: Panel, nome: string, marca: string, texto: string, ferramenta: boolean, confere: () => boolean = () => true) {
  const t = await pede(panel, texto)
  let inicio = 0, resultado = 0, app = 0
  const fim = await espera(90_000, async () => {
    const log = agente(stack).filter((l) => l.marker === marca || l.event === 'called')
    if (!inicio && log.some((l) => l.event === 'start' && l.marker === marca)) inicio = Date.now() - t
    if (!app && confere()) app = Date.now() - t
    if (!resultado && agente(stack).some((l) => l.event === 'finish' && l.marker === marca)) resultado = Date.now() - t
    return (await resposta(panel)).startsWith('done|ACK ' + marca)
  })
  const log = agente(stack)
  const dono = log.find((l) => l.event === 'start' && l.marker === marca)?.sessionId
  const chamadas = log.filter((l) => l.event === 'called' && l.sessionId === dono).slice(-1)
  const texto2 = JSON.stringify(chamadas)
  const outro = log.find((l) => l.event === 'start' && l.marker === OCUPADA)?.sessionId
  nota(nome, fim >= 0 && confere() && dono !== outro && (!ferramenta || (relato(chamadas[0])?.status === 'done' && relato(chamadas[0])!.left.length === 0)), { aoAgenteMs: inicio, efeitoMs: app, respostaMs: fim, painel: (await resposta(panel)).slice(0, 160), outraConversa: dono !== outro, chamada: texto2.slice(0, 1200) })
  shot(nome.replace(/\W+/g, '-'))
}

try {
  if (!existsSync(executable)) throw new Error('Give the path of the packaged app')
  const stack = await startStack()
  rede = await proxyTo(Number(new URL(stack.apiUrl).port))
  let { page, cdp, browser } = await openApp(stack)
  await signIn(page, stack)
  await macSeen(stack)
  await createBot(page)
  await page.evaluate(() => (window as unknown as { mexericaSkyberga: { settings: { update: (p: object) => Promise<unknown> } } }).mexericaSkyberga.settings.update({ enabled: true }))
  const caixa = page.locator('[contenteditable=true]:visible').first()
  await caixa.focus()
  await page.keyboard.type('Continue trabalhando E2E_HOLD ' + OCUPADA)
  await page.keyboard.press('Enter')
  await until('the Bot to be busy', async () => agente(stack).some((l) => l.event === 'start' && l.marker === OCUPADA), 90_000)
  say('Bot ocupado')
  const antes = await page.evaluate(() => document.body.innerText)
  await calma()
  await vigia(page)
  await openSkyberga(page)
  let panel = await openPanel(cdp)
  await dorme(1500)
  await abre(panel)
  nota('primeira vez ja em Agir', /act:true/.test(await modo(panel)), await modo(panel))
  nota('nenhum pedido de liberar', !/Aprovar|Permitir/.test(await textOf(panel)), await textOf(panel))
  shot('aberto')
  await parte('abre o Chrome pra mim', async () => {
    const t = await pede(panel, 'abre o Chrome pra mim')
    const ms = await espera(30_000, () => naFrente().includes('Google Chrome'))
    nota('abre o Chrome pra mim', ms >= 0, { chromeNaFrenteMs: ms < 0 ? -1 : Date.now() - t, frente: naFrente(), painel: (await textOf(panel)).slice(0, 400), semIA: agente(stack).filter((l) => l.event === 'start').length })
    shot('chrome')
  })
  await calma()
  spawnSync('open', ['-a', 'TextEdit']); await dorme(2500)
  await parte('o que tem nesta tela', () => comando(stack, panel, 'o que tem nesta tela', 'E2E_DELIVERY:tela', 'o que tem nesta tela? E2E_CALL skyberga_steps {"steps":[]} E2E_DELIVERY:tela', true))
  spawnSync('pkill', ['-x', 'TextEdit']); await dorme(1500)
  await calma()
  say('janela antes dos passos ' + String(janela()))
  await parte('tres passos em dois apps', () => comando(stack, panel, 'tres passos em dois apps', 'E2E_DELIVERY:dois-apps', 'faz a conta e abre o editor E2E_CALL skyberga_steps {"steps":[{"action":"open_app","app":"Calculator"},{"action":"click","role":"AXButton","label":"7"},{"action":"open_app","app":"TextEdit"}]} E2E_DELIVERY:dois-apps', true, () => vivo('Calculator') && vivo('TextEdit')))
  await parte('queda parada', async () => {
    await calma()
    const de = (await estados(page)).length
    const t = Date.now()
    await derruba(false, 3000)
    const caiu = await espera(20_000, async () => (await estados(page)).slice(de).some((s) => (s as unknown[])[2] === 'disconnected'))
    const voltou = await espera(60_000, async () => ((await estados(page)).at(-1) as unknown[])?.[1] === 'idle')
    nota('queda sem pedido volta sozinha', caiu >= 0 && voltou >= 0, { ms: Date.now() - t, estados: (await estados(page)).slice(de) })
  })
  for (const umLado of [false, true])
    await parte('queda no meio ' + String(umLado), async () => {
      spawnSync('pkill', ['-x', 'Calculator']); spawnSync('pkill', ['-x', 'TextEdit']); await dorme(2000)
      await calma()
      const nome = umLado ? 'queda no meio, so o Mac percebe' : 'queda no meio do pedido'
      const marca = 'E2E_DELIVERY:queda-' + (umLado ? 'b' : 'a')
      const passos = [{ action: 'open_app', app: 'TextEdit' }, { action: 'open_app', app: 'Calculator' }, ...['All Clear', '1', '2', '3', '4', '5', '6'].map((label) => ({ action: 'click', role: 'AXButton', label }))]
      const de = (await estados(page)).length
      const correndo = comando(stack, panel, nome, marca, 'soma isso E2E_CALL skyberga_steps ' + JSON.stringify({ steps: passos }) + ' ' + marca, true, () => vivo('Calculator'))
      const abriu = await espera(60_000, () => vivo('Calculator'))
      // Once before the first click, once after the second number.
      const cliques = async () => ((await estados(page)).slice(de) as unknown[][]).filter((e, i, t) => e[1] === 'idle' && t[i - 1]?.[1] === 'acting').length
      if (umLado) await espera(60_000, async () => (await cliques()) >= 3)
      else await dorme(1500)
      const antesDaQueda = await cliques()
      const acabou = agente(stack).some((l) => l.event === 'finish' && l.marker === marca)
      await derruba(umLado, 3000)
      await correndo
      const vistos = (await estados(page)).slice(de) as unknown[][]
      const fim = relato(agente(stack).filter((l) => l.event === 'called').at(-1))
      nota(nome + ': pedido inteiro, seis numeros, cada passo uma vez', fim?.status === 'done' && fim.steps.length === 9 && fim.steps.every(({ status }) => status === 'done') && fim.left.length === 0, { antesDaQueda, status: fim?.status, passos: fim?.steps, falta: fim?.left.length, textos: fim?.screen?.controls.filter(({ role }) => role !== 'AXButton') })
      nota(nome + ': caiu com o pedido em curso', abriu >= 0 && !acabou && vistos.some((s) => s[2] === 'disconnected'), { acabou, estados: vistos.slice(0, 60) })
      nota(nome + ': voltou sem clique', vistos.at(-1)?.[1] !== 'paused_human', vistos.at(-1) ?? null)
      shot('queda-calculadora-' + String(umLado))
    })
  await parte('pausa da pessoa com queda', async () => {
    await abre(panel)
    await clica(panel, 'pause')
    await dorme(2000)
    const antesDaQueda = await pausado(panel)
    await derruba(false, 3000)
    await dorme(15_000)
    const segue = await pausado(panel)
    nota('pausa da pessoa continua pausada depois da queda', antesDaQueda && segue, { antesDaQueda, segue, estados: (await estados(page)).slice(-6) })
    const clicou = await espera(20_000, () => clica(panel, 'resume'))
    nota('Continuar da pessoa volta', clicou >= 0 && (await espera(10_000, async () => !(await pausado(panel)))) >= 0, {})
  })
  const depois = await page.evaluate(() => document.body.innerText)
  nota('nada do painel na conversa do Bot', !/Chrome pra mim|nesta tela|abre o editor|soma isso|E2E_DELIVERY:(tela|dois-apps|queda-a|queda-b)/.test(depois), depois.replace(antes, '(igual) ').slice(-500))
  const mensagens = await fetch(stack.apiUrl + '/health/ready').then((r) => r.status)
  say('estados ' + JSON.stringify(await estados(page)).slice(0, 6000) + ' carga ' + carga())
  nota('Bot segue ocupado', !agente(stack).some((l) => l.marker === OCUPADA && l.event !== 'start'), { servidor: mensagens })
  writeFileSync(join(artifacts, 'panel.html'), await panel.evaluate<string>('document.body.innerHTML'))
  panel.close()
  await browser.close().catch(() => {})
  await quitApp()
  spawnSync('pkill', ['-x', 'Calculator']); spawnSync('pkill', ['-x', 'TextEdit'])
  ;({ page, cdp, browser } = await openApp(stack))
  await page.locator('[data-skyberga-entry]').waitFor()
  await calma()
  await vigia(page)
  await openSkyberga(page)
  panel = await openPanel(cdp)
  await dorme(1500)
  await abre(panel)
  nota('reaberto ja em Agir', /act:true/.test(await modo(panel)), await modo(panel))
  await parte('reaberto e agindo', async () => {
    await pede(panel, 'abre a Calculadora pra mim')
    const ms = await espera(30_000, () => vivo('Calculator'))
    nota('reaberto e agindo', ms >= 0, { ms, janela: janela(), painel: (await textOf(panel)).slice(0, 400) })
  })
  await parte('diagnostico navegador sem pagina comum', async () => {
    spawnSync('open', ['-a', 'Google Chrome', 'chrome://settings']); await dorme(4000)
    spawnSync('pkill', ['-x', 'Calculator']); await dorme(800)
    say('DIAG antes ' + String(janela()))
    await pede(panel, 'abre a Calculadora pra mim')
    const ms = await espera(8_000, () => vivo('Calculator'))
    say('DIAG com configuracoes do Chrome na frente: ' + JSON.stringify({ ms, painel: (await textOf(panel)).slice(-160) }))
    spawnSync('pkill', ['-x', 'Google Chrome']); await dorme(1000)
  })
  for (const escolha of ['background', 'show', 'act']) {
    await parte('modo lembrado ' + escolha, async () => {
      await abre(panel)
      await panel.evaluate("(() => { document.querySelector('[data-mode=" + escolha + "]').click(); return true })()")
      const trocou = await espera(10_000, async () => (await modo(panel)).includes(escolha + ':true'))
      const escolhido = await modo(panel)
      await dorme(1000)
      panel.close()
      await browser.close().catch(() => {})
      await quitApp()
      ;({ page, cdp, browser } = await openApp(stack))
      await page.locator('[data-skyberga-entry]').waitFor()
      await calma()
      await vigia(page)
      await openSkyberga(page)
      panel = await openPanel(cdp)
      await dorme(1500)
      await abre(panel)
      const voltou = await espera(10_000, async () => (await modo(panel)).includes(escolha + ':true'))
      nota('modo lembrado ' + escolha, trocou >= 0 && voltou >= 0, { escolhido, reaberto: await modo(panel) })
      shot('modo-' + escolha)
    })
  }
  say('estados ' + JSON.stringify(await estados(page)).slice(0, 2000) + ' carga ' + carga())
  shot('fim')
  panel.close()
} catch (error) {
  console.error(error)
  shot('failure')
  failed = true
} finally {
  spawnSync('pkill', ['-KILL', '-f', executable])
  await stopAll()
}
say(failed ? 'INTERROMPIDO' : falhas ? falhas + ' FALHAS' : 'SEM FALHA')
process.exit(failed || falhas ? 1 : 0)
