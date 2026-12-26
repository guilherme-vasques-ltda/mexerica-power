// Throwaway: points in the packaged app with a simulated keyboard and mouse. Run by point-mac.sh.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'

import { chromium } from 'playwright-core'

import { credentialServices } from '../../brand/credential-services.ts'
import { signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll, until } from './processes.ts'
import { startStack } from './stack.ts'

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
const say = (line: string) => console.log(`[apontar] ${line}`)
const shot = (name: string) =>
  spawnSync('screencapture', ['-x', join(artifacts, `${name}.png`)], { stdio: 'inherit', timeout: 20_000 })

type Settings = { enabled: boolean; liveConsent?: boolean; liveConfig?: { provider: string } | null }
type Panel = {
  evaluate: <T>(expression: string) => Promise<T>
  close: () => void
  imagem: () => Promise<string>
}

for (const directory of ['home', 'app-data/Mexerica', 'session-data'])
  mkdirSync(join(root, directory), { recursive: true, mode: 0o700 })

/** Opened as the Finder does, so macOS asks the app itself, not this script, for the microphone. */
async function openApp(stack: Stack) {
  const [port] = await freePorts(1)
  const env = {
    NUPHOS_E2E: '1',
    MEXERICA_SMOKE_HOME: root,
    NUPHOS_API_URL: stack.apiUrl,
    NUPHOS_CLI_CONFIG: join(root, 'cli.yaml'),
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
    const reply = JSON.parse(String(data)) as { id?: number; result?: { data?: string; result?: { value?: unknown } } }

    if (reply.id) waiting.get(reply.id)?.(reply.result?.data ?? reply.result?.result?.value)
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
    imagem: () =>
      new Promise<string>((done) => {
        const id = ++last

        waiting.set(id, (value) => done(String(value ?? '')))
        setTimeout(() => done(''), 5_000)
        socket.send(JSON.stringify({ id, method: 'Page.captureScreenshot', params: { format: 'png' } }))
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
  const zero = page.getByRole('button', { name: /^Criar do zero/ })
  const novo = page.getByRole('button', { name: 'Novo Bot', exact: true }).last()
  await zero.or(novo).first().waitFor()
  if (!(await zero.isVisible())) await novo.click()
  await zero.click()
  await page.getByRole('textbox', { name: 'Nome do Bot' }).fill('Bot fictício')
  await page.getByRole('button', { name: 'Criar', exact: true }).click()
  await page.locator('[contenteditable=true]:visible').first().waitFor()
}


type Foto = { state: string; mode: string; pauseReason: string | null; selection: { appName?: string; bounds?: unknown } | null } | null
type Janela = { app: string; layer: number; bounds: { X: number; Y: number; Width: number; Height: number } }
const ENTRADA = process.env.ENTRADA ?? ''
const TCC = '/Library/Application Support/com.apple.TCC/TCC.db'
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms))
let falhas = 0, n = 0
const nota = (nome: string, ok: boolean, detalhe: unknown) => {
  if (!ok) falhas++
  say(`${ok ? 'OK    ' : 'FALHA '} ${nome} -> ${JSON.stringify(detalhe).slice(0, 1500)}`)
}
let aberto: Panel | null = null
const foto = async (nome: string) => {
  const arquivo = `${String(++n).padStart(2, '0')}-${nome.replace(/\W+/g, '-')}`
  shot(arquivo)
  const png = await aberto?.imagem().catch(() => '')
  if (png) writeFileSync(join(artifacts, `${arquivo}-painel.png`), Buffer.from(png, 'base64'))
}
async function parte(nome: string, faz: () => Promise<void>) {
  try { await faz() } catch (error) { nota(nome, false, String((error as Error).stack ?? error)); await foto(`falha-${nome}`) }
}
async function espera(ms: number, ok: () => unknown) {
  const t = Date.now()
  while (Date.now() - t < ms) { if (await ok()) return Date.now() - t; await dorme(40) }
  return -1
}
const ouvidas: string[] = []
const ouvinte = spawn(ENTRADA, ['ouvir'], { stdio: ['ignore', 'pipe', 'inherit'] })
createInterface({ input: ouvinte.stdout }).on('line', (l) => (l.startsWith('ouvido tipo') ? ouvidas.push(l) : say(l)))
const mao = spawn(ENTRADA, ['cg'], { stdio: ['pipe', 'pipe', 'inherit'] })
const fila: (() => void)[] = []
createInterface({ input: mao.stdout }).on('line', (l) => (l.startsWith('feito') ? fila.shift()?.() : say(l)))
const faz = (l: string) => new Promise<void>((r) => { fila.push(r); mao.stdin.write(l + '\n') })
const cliques = () => ouvidas.filter((l) => /tipo=(1|2|6) /.test(l)).length
const janelas = () => JSON.parse(execFileSync(ENTRADA, ['janelas'], { encoding: 'utf8' })) as Janela[]
const dentro = ({ bounds: b }: Janela, x: number, y: number) => x >= b.X && y >= b.Y && x < b.X + b.Width && y < b.Y + b.Height
const estado = (page: Page) =>
  page.evaluate(() => (window as unknown as { mexericaSkyberga: { session: { getSnapshot: () => Promise<unknown> } } }).mexericaSkyberga.session.getSnapshot()) as Promise<Foto>
const ajuda = (panel: Panel) =>
  panel.evaluate<{ tipo: string; texto: string } | null>("(() => { const e = document.querySelector('[data-point-help]'); return e && { tipo: e.dataset.pointHelp, texto: e.innerText } })()")

/** A point of the app's window with nothing else over it, at least 130 x 90 from its edges. */
function alvo(app: string) {
  const todas = janelas().filter(({ app, layer }) => layer >= 0 && app !== 'Dock' && app !== 'Window Server')
  const w = todas.find((j) => j.app === app && j.layer === 0)
  if (!w) throw new Error(`${app} has no window: ${JSON.stringify(todas).slice(0, 600)}`)
  for (let y = w.bounds.Y + 90; y < w.bounds.Y + w.bounds.Height - 100; y += 20)
    for (let x = w.bounds.X + 30; x < w.bounds.X + w.bounds.Width - 140; x += 20)
      if ([[x, y], [x + 120, y + 80]].every(([a, b]) => todas.find((j) => dentro(j, a, b)) === w)) return { x, y }
  throw new Error(`${app} is covered: ${JSON.stringify(todas).slice(0, 900)}`)
}
/** Puts the pointer over the bar as a person does, which brings it back to full size. */
async function sobreABarra(panel: Panel) {
  const p = await panel.evaluate<{ x: number; y: number }>("(() => { const r = document.querySelector('[data-skyberga-bar]').getBoundingClientRect(); return { x: screenX + r.x + r.width / 2, y: screenY + r.y + 14 } })()")
  await faz(`mover ${p.x - 3} ${p.y}`); await dorme(150); await faz(`mover ${p.x} ${p.y}`)
  return espera(5_000, () => ajuda(panel))
}
async function clicaNaAjuda(panel: Panel, qual: 'last' | 'first') {
  const p = await panel.evaluate<{ x: number; y: number; texto: string }>(`(() => { const b = [...document.querySelectorAll('[data-point-help] button')].at(${qual === 'last' ? -1 : 0}); const r = b.getBoundingClientRect(); return { x: screenX + r.x + r.width / 2, y: screenY + r.y + r.height / 2, texto: b.innerText } })()`)
  await faz(`mover ${p.x} ${p.y}`); await dorme(200); await faz('clicar')
  return p.texto
}
const noCartao = (panel: Panel, texto: string) =>
  panel.evaluate<boolean>(`(() => { const b = [...document.querySelectorAll('section button')].find((b) => /${texto}/.test(b.innerText) && !b.disabled); b?.click(); return !!b })()`)

/** macOS asks about screen capture by itself, in a window of its own: a person allows it once. */
async function permiteOMac() {
  const w = janelas().find(({ app }) => app === 'UserNotificationCenter')
  if (!w) return false
  say(`o macOS perguntou: ${JSON.stringify(w.bounds)}`)
  await faz(`mover ${w.bounds.X + w.bounds.Width / 2} ${w.bounds.Y + w.bounds.Height - 63}`); await dorme(200)
  await faz('clicar'); await dorme(1_500)
  return true
}
async function gesto(page: Page, panel: Panel, nome: string, jeito: 'clique' | 'arraste' | 'botao' | 'esc', fim: 'descarta' | 'envia' = 'descarta', stack?: Stack) {
  await permiteOMac()
  execFileSync('open', ['-a', 'TextEdit']); await dorme(1_500)
  const antes = await estado(page)
  if (antes?.state !== 'idle') say(`antes: ${antes?.state} ${antes?.pauseReason}`)
  const { x, y } = alvo('TextEdit')
  if (jeito === 'botao' || jeito === 'esc') {
    const cheia = await sobreABarra(panel)
    const texto = await clicaNaAjuda(panel, 'last')
    const ligou = await espera(5_000, async () => (await estado(page))?.state === 'pointing')
    if (cheia < 0 || ligou < 0) { nota(nome, false, { cheia, ligou, texto, estado: await estado(page), ajuda: await ajuda(panel) }); await foto(nome); return }
    await foto(`${nome}-ligado`)
    await dorme(300)
  }
  await faz(`mover ${x} ${y}`); await dorme(200)
  ouvidas.length = 0
  if (jeito === 'esc') {
    await faz('esc')
    const saiu = await espera(5_000, async () => (await estado(page))?.state !== 'pointing')
    const depois = await estado(page)
    await foto(nome)
    nota(nome, saiu >= 0 && !depois?.selection && depois?.mode === antes?.mode, { saiuMs: saiu, antes: antes?.state, depois: depois?.state, modo: depois?.mode })
    return
  }
  const t = Date.now()
  if (jeito !== 'botao') { await faz('segurar'); await dorme(400) }
  await faz(jeito === 'arraste' ? `arrastar ${x + 120} ${y + 80}` : 'clicar')
  if (jeito !== 'botao') { await dorme(150); await faz('soltar') }
  const ms = await espera(10_000, async () => (await estado(page))?.state === 'confirming_crop')
  const s = await estado(page)
  const vazou = cliques()
  const pronto = await espera(8_000, () => panel.evaluate("[...document.querySelectorAll('section button')].some((b) => /Enviar com o recorte|Send with the crop/.test(b.innerText) && !b.disabled)"))
  await foto(nome)
  if (pronto < 0 && (await ajuda(panel))?.tipo === 'failed') {
    const depois = await estado(page)
    nota(nome + ' interrompido, sem recorte', depois?.mode === antes?.mode && depois?.state === antes?.state && !depois?.selection && vazou === 0, { modo: depois?.mode, estado: depois?.state, vazou })
    await permiteOMac()
    return
  }
  nota(nome, ms >= 0 && vazou === 0 && Boolean(s?.selection) && pronto >= 0, { estadoMs: ms, cartaoMs: ms < 0 ? -1 : Date.now() - t, estado: s?.state, app: s?.selection?.appName, area: s?.selection?.bounds, cliquesNoAppDeBaixo: vazou, recorteVisivel: pronto >= 0, ajuda: await ajuda(panel) })
  if (ms < 0) return
  if (await permiteOMac()) { execFileSync('open', ['-a', 'TextEdit']); await dorme(800) }
  if (fim === 'envia') {
    await panel.evaluate("(() => { const i = document.querySelector('section input'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'para que serve isto? E2E_DELIVERY:recorte'); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()")
    await dorme(300)
  }
  const apertou = await noCartao(panel, fim === 'envia' ? 'Enviar com o recorte|Send with the crop' : 'Descartar|Discard')
  const voltou = await espera(15_000, async () => { const d = await estado(page); return !d?.selection && d?.state === antes?.state })
  const depois = await estado(page)
  nota(`${nome}, volta sozinha depois de ${fim === 'envia' ? 'enviar' : 'descartar'}`, apertou && voltou >= 0 && depois?.mode === antes?.mode, { apertou, voltouMs: voltou, antes: [antes?.state, antes?.mode], depois: [depois?.state, depois?.mode, depois?.pauseReason] })
  if (fim === 'envia' && stack) {
    const chegou = await espera(60_000, () => readFileSync(stack.acpLog, 'utf8').includes('E2E_DELIVERY:recorte'))
    await dorme(4_000)
    await foto('enviado')
    nota('a pergunta com o recorte chegou a quem responde', chegou >= 0, { chegou, painel: (await textOf(panel)).slice(0, 500), log: readFileSync(stack.acpLog, 'utf8').split('\n').filter((l) => l.includes('recorte')).slice(0, 2).map((l) => l.slice(0, 400)) })
  }
}
function permissao(servico: string, liga: boolean) {
  const sql = liga
    ? `INSERT OR REPLACE INTO access (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags) VALUES ('${servico}', 'computer.mexerica.desktop', 0, 2, 4, 1, 'UNUSED', 0);`
    : `UPDATE access SET auth_value=0 WHERE service='${servico}' AND client='computer.mexerica.desktop';`
  execFileSync('sudo', ['sqlite3', TCC, sql]); spawnSync('sudo', ['killall', 'tccd'])
}

let failed = false
try {
  if (!existsSync(executable)) throw new Error('Give the path of the packaged app')
  const nota1 = join(root, 'nota.txt')
  writeFileSync(nota1, 'Uma nota de teste\nsegunda linha\nterceira linha\n')
  const stack = await startStack()
  let { page, cdp, browser } = await openApp(stack)
  const reabre = async () => {
    await browser.close().catch(() => {})
    await quitApp()
    ;({ page, cdp, browser } = await openApp(stack))
    await page.locator('[data-skyberga-entry]').waitFor()
    await openSkyberga(page)
    return (aberto = await openPanel(cdp))
  }
  await signIn(page, stack)
  await macSeen(stack)
  await createBot(page)
  await page.evaluate(() => (window as unknown as { mexericaSkyberga: { settings: { update: (p: object) => Promise<unknown> } } }).mexericaSkyberga.settings.update({ enabled: true }))
  await openSkyberga(page)
  let panel = await openPanel(cdp)
  aberto = panel
  say(`idiomas: app ${await page.evaluate(() => document.documentElement.lang)}, painel ${await panel.evaluate<string>('document.documentElement.lang')}`)
  const longa = join(root, 'longa.txt')
  writeFileSync(longa, Array.from({ length: 6000 }, (_, i) => `linha ${i + 1} da nota de teste`).join('\n'))
  execFileSync('open', ['-a', 'TextEdit', longa]); await dorme(4_000)
  const rolagens = () => ouvidas.filter((l) => /tipo=22 /.test(l)).length
  const barra = () => panel.evaluate<string>("document.querySelector('[data-skyberga-bar]')?.innerText ?? ''")
  const temCampo = () => panel.evaluate<boolean>("!!document.querySelector('input[aria-label=\"Mensagem para o Skyberga\"],input[aria-label=\"Message to Skyberga\"]')")
  const escreve = async (texto: string) => {
    const c = "[...document.querySelectorAll('input')].find((i) => /Mensagem para o Skyberga|Message to Skyberga/.test(i.ariaLabel ?? i.getAttribute('aria-label') ?? ''))"
    if (!(await panel.evaluate<boolean>(`!!${c}`))) {
      await sobreABarra(panel); await dorme(400)
      await panel.evaluate("(() => { const b = document.querySelector('[data-skyberga-bar] button[aria-expanded=false]'); b?.click(); return !!b })()")
      await dorme(1_000)
    }
    const achou = await panel.evaluate<boolean>(`(() => { const i = ${c}; if (!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(texto)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
    await dorme(120)
    const foi = await panel.evaluate<boolean>("(() => { const b = [...document.querySelectorAll('button')].find((b) => /^(Enviar|Send)$/.test(b.getAttribute('aria-label') ?? '') && !b.disabled); b?.click(); return !!b })()")
    if (texto && (!achou || !foi)) say(`escrever: campo ${achou}, enviar ${foi}, painel ${(await textOf(panel)).slice(0, 400)}`)
  }
  const ritmo = async (ms: number) => { const antes = rolagens(); await dorme(ms); return rolagens() - antes }
  await permiteOMac(); execFileSync('open', ['-a', 'TextEdit']); await dorme(1_500)
  { const { x, y } = alvo('TextEdit'); await faz(`mover ${x} ${y}`) }
  const calmo = await espera(240_000, async () => {
    const carga = Number(execFileSync('sysctl', ['-n', 'vm.loadavg'], { encoding: 'utf8' }).split(' ')[1])
    const s = await estado(page)
    if (s?.state === 'paused_human') await panel.evaluate("[...document.querySelectorAll('button')].find((b) => /Continuar|Resume/.test(b.innerText))?.click()")
    await dorme(3_000)
    return carga < 6 && s?.state === 'idle' && (await estado(page))?.state === 'idle'
  })
  say(`maquina calma em ${calmo} ms`)
  execFileSync('open', ['-a', 'TextEdit']); await dorme(1_000)
  say(`estado inicial ${JSON.stringify(await estado(page)).slice(0, 400)}`)
  await parte('primeiro clique', () => gesto(page, panel, 'primeiro clique', 'clique'))
  await parte('segundo clique', () => gesto(page, panel, 'segundo clique', 'clique'))
  const vistos: { quem: string; visivel: boolean; em: number }[] = []
  let clicou = 0
  const site = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (u.pathname === '/vivo') vistos.push({ quem: u.searchParams.get('q') ?? '', visivel: u.searchParams.get('v') === 'visible', em: Date.now() })
    if (u.pathname === '/clicado') clicou++
    const q = u.pathname.slice(1)
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(/^[ab]$/.test(q) ? `<title>Pagina ${q}</title><button style="position:fixed;inset:0;width:100%;height:100%;font-size:40px;background:#cde" onclick="fetch('/clicado')">Abrir ${q}</button><script>setInterval(() => fetch('/vivo?q=${q}&v=' + document.visibilityState), 300)</script>` : 'ok')
  })
  await new Promise<void>((ok) => site.listen(0, '127.0.0.1', ok))
  const porta = (site.address() as { port: number }).port
  const vivo = (quem: string) => vistos.some((v) => v.quem === quem && v.visivel && Date.now() - v.em < 1_500)
  const existe = (quem: string) => vistos.some((v) => v.quem === quem && Date.now() - v.em < 2_500)
  const passou = (quem: string) => vistos.some((v) => v.quem === quem)
  const naFrente = () => janelas().find(({ app, layer }) => layer === 0 && !/Mexerica/.test(app))?.app
  const avisos = async () => (await textOf(panel)).slice(-260)
  await parte('abrir', async () => {
    await escreve('abre o Safari')
    const ms = await espera(20_000, () => naFrente() === 'Safari')
    await dorme(2_000); await foto('abrir')
    nota('abrir: Safari na frente', ms >= 0, { ms, naFrente: naFrente(), painel: await avisos() })
  })
  for (const q of ['a', 'b']) { execFileSync('open', ['-a', 'Safari', `http://127.0.0.1:${porta}/${q}`]); await espera(20_000, () => vivo(q)); await dorme(1_500) }
  for (const vez of ['cedo', 'depois']) await parte('clicar aqui ' + vez, async () => {
    if (vez === 'depois') await dorme(10_000)
    await foto('duas-abas')
    if (!(await temCampo())) await escreve('')
    const { x, y } = alvo('Safari')
    await faz(`mover ${x + 100} ${y + 70}`); await dorme(1_200)
    const antes = clicou
    await escreve('clica nisso')
    const ms = await espera(8_000, () => clicou > antes)
    await dorme(1_500); await foto('clicar-' + vez)
    nota('clicar aqui (' + vez + '): uma vez, no que esta embaixo do mouse', ms >= 0 && clicou === antes + 1, { ms, cliques: clicou - antes, painel: await avisos(), estado: (await estado(page))?.state })
  })
  await parte('fechar aba', async () => {
    const antes = { a: passou('a'), b: vivo('b') }
    await escreve('fecha a aba')
    const ms = await espera(10_000, () => vivo('a') && !existe('b'))
    await foto('fechar-aba')
    nota('fechar aba: so a da frente', antes.a && antes.b && ms >= 0, { antes, ms, a: vivo('a'), b: existe('b'), painel: await avisos(), estado: (await estado(page))?.state })
  })
  spawnSync('pkill', ['-x', 'Safari'])
  execFileSync('open', ['-a', 'TextEdit']); await dorme(2_000)
  await foto('antes-de-rolar')
  const geometria = async () => {
    const hud = await panel.evaluate<number[]>('[screenX, screenY, innerWidth, innerHeight]')
    const janela = janelas().find(j => j.app === 'TextEdit' && j.layer === 0)?.bounds
    say(`geometria ${JSON.stringify({hud, janela})}`)
  }
  await geometria()
  await parte('rolagem comum', async () => {
    await escreve('rola pra baixo')
    const foi = await espera(5_000, () => rolagens() > 0)
    await foto('comum'); await geometria(); await dorme(2_000)
    const e = await estado(page)
    nota('rola uma vez', foi >= 0, { foi, estado: e?.state, motivo: e?.pauseReason })
    if (e?.state === 'paused_human') { await panel.evaluate("[...document.querySelectorAll('button')].find((b) => /Continuar|Resume/.test(b.innerText))?.click()"); await dorme(3_000) }
  })
  await parte('rolar ate falar pare', async () => {
    await escreve('continua rolando até eu falar pare')
    const antes = rolagens()
    const comecou = await espera(10_000, () => rolagens() > antes)
    const normal = await ritmo(8_000)
    await foto('rolando')
    nota('rola sozinho', comecou >= 0 && normal > 2, { comecou, em8s: normal, barra: await barra(), estado: (await estado(page))?.state })
    await escreve('mais rápido'); await escreve('mais rápido')
    await dorme(1_500)
    const rapido = await ritmo(8_000)
    nota('mais rapido', rapido > 0, { em8s: rapido, barra: await barra() })
    await escreve('pare')
    const t = Date.now(); let ultimo = rolagens(); let quando = 0
    while (Date.now() - t < 4_000) { await dorme(20); if (rolagens() !== ultimo) { ultimo = rolagens(); quando = Date.now() - t } }
    const depois = await ritmo(3_000)
    await foto('parado')
    const s = await estado(page)
    nota('pare encerra e nao deixa pausado', depois === 0 && s?.state === 'idle', { ultimaRolagemMs: quando, depois, estado: s?.state, modo: s?.mode, barra: await barra() })
  })
  await parte('fim da pagina', async () => {
    writeFileSync(longa.replace('longa', 'curta'), Array.from({ length: 90 }, (_, i) => `linha ${i + 1}`).join('\n'))
    execFileSync('open', ['-a', 'TextEdit', longa.replace('longa', 'curta')]); await dorme(3_000)
    await escreve('keep scrolling until I say stop')
    const comecou = await espera(10_000, async () => /Rolando|Scrolling/.test(await barra()))
    const acabou = await espera(60_000, async () => !/Rolando|Scrolling/.test(await barra()))
    await foto('fim-da-pagina')
    nota('para sozinho no fim da pagina', comecou >= 0 && acabou >= 0 && (await ritmo(3_000)) === 0, { comecou, acabou, estado: (await estado(page))?.state, barra: await barra() })
  })
  aberto = null; panel.close()
  await parte('legendas urdu', async () => {
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'ur'))
    panel = await reabre()
    await sobreABarra(panel)
    await panel.evaluate("document.querySelector('[data-skyberga-bar] button[aria-expanded=false]')?.click()")
    await espera(8_000, () => panel.evaluate("document.querySelectorAll('[data-live-caption]').length === 3"))
    await panel.evaluate("document.fonts.ready.then(() => true)")
    await dorme(600)
    const info = await panel.evaluate(`(() => ({
      lang: document.documentElement.lang,
      direction: getComputedStyle(document.body).direction,
      rows: [...document.querySelectorAll('[data-live-caption]')].map(p => {
        const range = document.createRange()
        range.selectNodeContents(p)
        const rect = p.getBoundingClientRect()
        return {y:rect.y, height:rect.height, text:p.textContent.slice(0,24), font:getComputedStyle(p).fontFamily, line:getComputedStyle(p).lineHeight,
          runs: [...range.getClientRects()].map(r => [r.x,r.y,r.width,r.height])}
      })
    }))()`)
    say('urdu ' + JSON.stringify(info))
    await foto('urdu-live')
    panel.close()
  })
  await parte('baixar a musica', async () => {
    const osa = (t: string) => execFileSync('osascript', ['-e', t], { encoding: 'utf8' }).trim()
    const vol = () => Number(osa('output volume of (get volume settings)'))
    await page.evaluate(() => localStorage.setItem('nuphos.locale', 'en'))
    panel = await reabre()
    execFileSync('open', ['-a', 'TextEdit']); await dorme(3_000)
    if (!(await temCampo())) await escreve('')
    const mic = "[...document.querySelectorAll('button')].find((b) => /^(Hold to talk|Segure para falar)$/.test(b.getAttribute('aria-label') ?? ''))"
    const tecla = (tipo: string) => panel.evaluate<string>(`(() => { const b = ${mic}; if (!b) return 'sem botao'; if ('${tipo}' === 'keydown') b.focus(); b.dispatchEvent(new KeyboardEvent('${tipo}', { key: ' ', bubbles: true })); return 'ok ' + b.getAttribute('aria-disabled') })()`)
    const gravando = () => panel.evaluate<boolean>(`${mic}?.getAttribute('aria-pressed') === 'true'`)
    osa('set volume output volume 60 without output muted'); await dorme(500)
    const antes = vol()
    const botao = await tecla('keydown')
    const baixou = await espera(12_000, () => vol() < antes)
    const baixo = vol(), ouvindo = await gravando()
    await foto('ouvindo')
    await tecla('keyup')
    const voltou = await espera(8_000, () => vol() === antes)
    nota('musica: baixa com o microfone e volta ao soltar', antes === 60 && baixou >= 0 && voltou >= 0, { antes, botao, ouvindo, baixou, baixo, voltou, fim: vol(), painel: await avisos() })
    await dorme(3_000)
    await tecla('keydown')
    const denovo = await espera(12_000, () => vol() < antes)
    spawnSync('pkill', ['-KILL', '-f', executable])
    const caiu = await espera(10_000, () => vol() === antes)
    nota('musica: volta se o app cair', denovo >= 0 && caiu >= 0, { denovo, caiu, fim: vol() })
  })
} catch (error) {
  console.error(error)
  shot('failure')
  failed = true
} finally {
  ouvinte.kill(); mao.kill()
  spawnSync('pkill', ['-KILL', '-f', executable])
  await stopAll()
}
say(failed ? 'INTERROMPIDO' : falhas ? `${falhas} FALHAS` : 'SEM FALHA')
process.exit(failed || falhas ? 1 : 0)
