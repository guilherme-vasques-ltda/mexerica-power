// `node --experimental-strip-types scripts/e2e/run-skyberga-live.ts <Mexerica.app>` on a Mac made
// ready by skyberga-live-mac.sh: the packaged app, one click on Live, a voice in the microphone and
// an answer in the panel, with no question on the way. Then the app opens again and Live is still
// allowed. The provider is gemini-live-stub.ts; nothing is billed.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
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
    MEXERICA_API_URL: rede.url,
    NUPHOS_API_URL: rede.url,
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
  w.mexericaSkyberga.session.onSnapshot((s) => w.__s.push([new Date().toISOString().slice(11, 23), s.state, s.pauseReason ?? s.error ?? null, s.mode, s.canResume ?? null, s.activity]))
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
const ticks = () => cpus().reduce(({idle,total}, {times})=>({idle:idle+times.idle,total:total+Object.values(times).reduce((s,v)=>s+v,0)}),{idle:0,total:0})
let previous=ticks()
const samples: {at:string,load:number,idle:number}[]=[]
setInterval(()=>{
  const next=ticks()
  const idle=Math.round(100*(next.idle-previous.idle)/(next.total-previous.total))
  samples.push({at:new Date().toISOString().slice(11,23),load:+loadavg()[0].toFixed(2),idle})
  previous=next
},500).unref()
const idleNow=()=>samples.length>20 && samples.at(-1)!.load<6 && samples.slice(-20).reduce((s,v)=>s+v.idle,0)/20>=70 && samples.slice(-4).every(v=>v.idle>=60)
async function calma() {
  const t = Date.now()
  for(let i=0;i<120&&!idleNow();i++) {
    if(i%12===0) say('quiet check '+JSON.stringify({now:samples.at(-1),cores:cpus().length}))
    await dorme(5000)
  }
  say('carga ' + carga() + ' depois de ' + String(Date.now() - t) + ' ms, idle='+idleNow())
  say('load '+spawnSync('bash',['-c',`ps -A -o %cpu=,comm= | sort -rn | head -10 | while read n c; do echo "$n \${c##*/}"; done`]).stdout.toString().trim().split('\n').join(' '))
  if(!idleNow()) throw new Error('INCONCLUSIVE: did not reach 70% idle over 10 s')
  const build=spawnSync('pgrep',['-x','vite|electron-builder|tsc|swiftc|clang|xcodebuild|esbuild|pnpm|make']).status
  say('build process absent '+String(build===1))
  if(build!==1) throw new Error('INCONCLUSIVE: build process present')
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
type Relato = { status: string; steps: { index: number; status: string }[]; left: unknown[]; screen: { app: string; controls: { role: string; label: string }[] } | null }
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
  nota(nome, fim >= 0 && confere() && dono !== outro && (!ferramenta || (relato(chamadas[0])?.status === 'done' && relato(chamadas[0])!.left.length === 0)), { aoAgenteMs: inicio, efeitoMs: app, respostaMs: fim, painel: (await resposta(panel)).slice(0, 160), outraConversa: dono !== outro, status: relato(chamadas[0])?.status })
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
  const antes = await page.evaluate(() => document.body.innerText)
  await vigia(page)
  await openSkyberga(page)
  let panel = await openPanel(cdp)
  await dorme(1500)
  await abre(panel)
  nota('primeira vez ja em Agir', /act:true/.test(await modo(panel)), await modo(panel))
  nota('nenhum pedido de liberar', !/Aprovar|Permitir/.test(await textOf(panel)), await textOf(panel))
  shot('aberto')
  await parte('abre app pelo painel', async () => {
    await pede(panel, 'abre a Calculadora pra mim')
    const ms = await espera(30000, () => vivo('Calculator') && naFrente().includes('Calculator'))
    nota('Calculadora na frente', ms >= 0, { ms })
    shot('calculadora')
  })
  await parte('o que tem nesta tela', () => comando(stack, panel, 'o que tem nesta tela', 'E2E_DELIVERY:tela', 'o que tem nesta tela? E2E_CALL skyberga_steps {"steps":[]} E2E_DELIVERY:tela', true))
  await parte('queda com nova lista', async () => {
    const digit = (label:string) => ({action:'click',role:'AXButton',label})
    const delivery = 'E2E_DELIVERY:replay'
    shot('before-first')
    await calma()
    say('before first click '+JSON.stringify(samples.slice(-10)))
    const old=agente(stack).length
    await comando(stack, panel, 'primeiro numero', 'E2E_DELIVERY:primeiro', 'soma isso E2E_IDLE E2E_CALL skyberga_steps '+JSON.stringify({steps:[digit('1')]})+' E2E_DELIVERY:primeiro', true)
    const result = agente(stack).slice(old).find(l=>l.event==='called')
    const safeSummary = (l:Linha|undefined) => ({status:relato(l)?.status,steps:relato(l)?.steps,error:!relato(l)&&JSON.stringify(l?.result)?.match(/policy_denied|unreachable|comm_error|invalid_command|live_paused|target_changed|cancelled/g)})
    say('first result '+JSON.stringify(safeSummary(result)))
    if(!result) throw new Error('INCONCLUSIVE: no idle window for first call')
    if(await pausado(panel)) {
      say('paused before network test; manual Continue for the next independent request')
      await espera(15000,()=>clica(panel,'resume'))
      await dorme(1800)
      if(await pausado(panel)) throw new Error('still paused')
    }
    shot('before-drop')
    await calma()
    say('before new request '+JSON.stringify(samples.slice(-10)))
    const since = (await estados(page)).length
    const from = agente(stack).length
    const fresh = async () => (await estados(page)).slice(since) as unknown[][]
    const presses = (list:unknown[][]) => list.filter(row => row[5] === 'dispatching').length
    await pede(panel, 'soma isso E2E_IDLE E2E_REPLAY E2E_CALL skyberga_steps '+JSON.stringify({steps:[digit('2')]})+' '+delivery)
    const fired = await espera(60000, async () => presses(await fresh()) > 0)
    if (fired >= 0) {
      await dorme(120)
      await derruba(false,3000)
      shot('after-drop')
    }
    const end = await espera(90000,async () => (await resposta(panel)).startsWith('done|ACK '+delivery))
    const events = await fresh()
    const calls = agente(stack).slice(from).filter(l => l.event === 'called')
    const [first,read,retry] = calls.map(relato)
    const cut = events.findIndex(e => e[2] === 'disconnected')
    const resume = events.findIndex((e,i) => i>cut && e[1]==='idle')
    const count = presses(events)
    const confirmed = first?.status === 'uncertain' && first.steps?.[0]?.reason === 'cancelled' &&
      read?.status==='done' && read.screen?.app==='Calculator' && retry?.status==='uncertain' &&
      retry.steps?.[0]?.reason==='already_handled' && first.work && retry.work && first.work!==retry.work
    const summary = calls.map(l => { const r=relato(l); return {status:r?.status,step:r?.steps?.[0],app:r?.screen?.app,total:r?.total,error: !r && JSON.stringify(l.result)?.match(/policy_denied|invalid_command|unreachable|comm_error|live_paused|target_changed|cancelled|not_allowed/g)} })
    nota('queda durante o clique e nova lista sem repeticao', !!confirmed && end>=0 && cut>0 && resume>cut && count===1 && calls.length===3 && presses(events.slice(0,cut))===1, {fired,end,cut,resume,count,summary,otherWork:first?.work!==retry?.work,events})
    shot('replay')
  })
  const cards = (await estados(page) as unknown[][]).filter(e=>e[1]==='awaiting_approval')
  say('idle at tool '+JSON.stringify(agente(stack).filter(l=>l.event==='just-before').map(({idle,load,ok})=>({idle,load,ok}))))
  for (const [at] of (await estados(page) as unknown[][]).filter(e=>e[5]==='dispatching')) {
    const i = samples.findIndex(s=>s.at>=String(at))
    if(i>=0) say('cpu at click '+JSON.stringify({at,cores:cpus().length,previous10sIdle:samples.slice(i-20,i).reduce((s,v)=>s+v.idle,0)/20,around:samples.slice(i-3,i+3)}))
  }
  nota('nenhum cartao durante os pedidos', !cards.length && !/Aprovar|Permitir/.test(await textOf(panel)), {cards:cards.length})
  const depois = await page.evaluate(() => document.body.innerText)
  nota('nada do painel na conversa do Bot', !/Calculadora pra mim|nesta tela|E2E_REPLAY|E2E_CALL|soma isso|E2E_DELIVERY:(tela|dois-apps|queda-a|queda-b)/.test(depois), depois.replace(antes, '(igual) ').slice(-500))
  const mensagens = await fetch(stack.apiUrl + '/health/ready').then((r) => r.status)
  say('estados ' + JSON.stringify(await estados(page)).slice(0, 6000) + ' carga ' + carga())
  nota('servidor responde', mensagens===200, { servidor: mensagens })
  writeFileSync(join(artifacts, 'panel.html'), await panel.evaluate<string>('document.body.innerHTML'))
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
