// Throwaway proof: the real steps, session, locks, driver, guard, overlay and executor, on real windows.
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { createActionRunner } from '../../../electron/main/mexerica/skyberga/action-runner.ts'
import { createAxResolver } from '../../../electron/main/mexerica/skyberga/ax-resolver.ts'
import { ordinaryPage } from '../../../electron/main/mexerica/skyberga/browser-page.ts'
import { desktopDriver } from '../../../electron/main/mexerica/skyberga/driver.ts'
import { createHold } from '../../../electron/main/mexerica/skyberga/hold.ts'
import { startSkybergaInputGuard } from '../../../electron/main/mexerica/skyberga/input-guard.ts'
import { liveDirectFor } from '../../../electron/main/mexerica/skyberga/live-actions.ts'
import { createOverlayHost } from '../../../electron/main/mexerica/skyberga/overlay-host.ts'
import { createSkybergaRuntime } from '../../../electron/main/mexerica/skyberga/runtime.ts'
import { createStepHands } from '../../../electron/main/mexerica/skyberga/step-hands.ts'
import { createStepWork } from '../../../electron/main/mexerica/skyberga/step-work.ts'
import { desktopSurfaces } from '../../../electron/main/mexerica/skyberga/surface-look.ts'
import { createWork } from '../../../electron/main/mexerica/skyberga/work.ts'
import { readWorkSteps } from '../../../electron/main/mexerica/skyberga/work-step.ts'
import { CuaInputCleanup } from '../../../electron/main/local-runtime/cua-input-cleanup.ts'
import { cuaDriverConfig } from '../../../electron/main/local-runtime/cua-stream-config.ts'

const { BIN, SAIDA } = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'cfg.json'), 'utf8'))
const file = path.join(SAIDA, 'passos.txt')
writeFileSync(file, '')
const say = (t: string) => { appendFileSync(file, t + '\n'); console.log(t) }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
let falhas = 0
const check = (nome: string, ok: boolean, e: string) => { if (!ok) falhas++; say((ok ? 'OK     ' : 'FALHA  ') + nome + ' -> ' + e) }
process.on('unhandledRejection', (e) => say('ERRO ' + String((e as Error)?.stack ?? e).slice(0, 900)))
app.on('window-all-closed', () => {})

const recebidos: string[] = []
const pagina = (titulo: string, corpo: string) => '<!doctype html><meta charset=utf-8><title>' + titulo + '</title><h1>' + titulo + '</h1>' + corpo
const servidor = createServer((req, res) => {
  const rota = new URL(req.url!, 'http://x').pathname
  recebidos.push(rota)
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  if (rota === '/um') res.end(pagina('Primeira etapa', '<button onclick="location.href=\'/dois\'">Avancar</button>'))
  else if (rota === '/dois') res.end(pagina('Segunda etapa', '<div id=a>Carregando</div><script>setTimeout(()=>{a.innerHTML=\'<button onclick="location.href=&quot;/tres&quot;">Abrir resumo</button>\'},1500)</script>'))
  else res.end(pagina('Resumo pronto', '<p>fim</p>'))
})

void app.whenReady().then(async () => {
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', () => r()))
  const base = 'http://127.0.0.1:' + (servidor.address() as { port: number }).port
  const owner = { userId: 'u', deviceId: 'd', conversationId: 'demo' }
  const config = cuaDriverConfig(BIN, true)!
  let live: any = null
  let exclusions: readonly number[] = []
  const current = (g: any) => live !== null && g.sessionId === live.sessionId && g.generation === live.generation
  const overlay = createOverlayHost({ executable: path.join(BIN, 'skyberga-overlay'), exclusions: (ids: any) => { exclusions = ids } } as any)
  const driver = desktopDriver(path.join(BIN, 'skyberga-guard'), config, current, () => live, path.join(BIN, 'skyberga-executor'))
  const surfaces = desktopSurfaces(driver, () => true, () => live?.mode !== 'show', (id) => exclusions.includes(id))
  let runtime: any
  const runner = createActionRunner({
    current, admit: (i: any) => runtime.checkAction(i), review: (i: any, s: any) => runtime.reviewAction(i, s), snapshot: driver.snapshot, front: surfaces.sightSurface,
    resolver: createAxResolver(async () => ({ error: 'consent_required' }) as any), browser: driver.browser, prepareBrowserAction: driver.prepareBrowserAction, prepare: driver.prepare, highlight: overlay.preclick,
  } as any)
  runtime = createSkybergaRuntime({
    enabled: () => true, connected: () => true, grantAllowed: current, generationChanged: (g: any) => { live = g }, deferGuard: true,
    launchGuard: (o: any) => startSkybergaInputGuard(path.join(BIN, 'skyberga-guard'), path.join(BIN, 'cua-permission'), o),
    releaseInputOnInterrupt: config.releaseInputOnInterrupt, inputCleanup: new CuaInputCleanup(), interruptBrowser: driver.browser.interrupt,
    prepareQuickInput: (i: any, t: any, s: any) => driver.prepareQuickInput(i, t, s), ...runner, show: overlay.show, ...surfaces,
    browserAllowed: () => false, browserPage: (s: any) => ordinaryPage(s.pages), userForbiddenApps: () => [], hadSurfaceRead: () => true, consumeExecApproval: () => false,
    capturePointing: async () => null, confirmCrop: () => {}, startMode: () => 'act', atLock: async () => 'left',
  } as any)
  const { controller } = runtime
  const work = createWork(controller)
  const hold = createHold(controller, work)
  const core = { driver, current, runtime, controller, values: () => ({ userApps: [] }) } as any
  const steps = createStepWork({ work, hold, sessions: controller, ...createStepHands({
    allowAct: () => true, appsAllowed: () => true, checkCapture: runtime.checkCapture, checkDraft: driver.checkDraft, knownWindow: driver.surface, metadata: driver.metadata, snapshot: driver.snapshot,
    direct: liveDirectFor(core), submit: (i: any, t: any, o: any) => runtime.submit(i, t, o), finishTurn: (g: any, t: any) => runtime.finishTurn(g, t), signalFor: controller.signalFor.bind(controller),
  } as any) } as any)
  let erros: string[] = [], estados = new Set<string>()
  controller.subscribe((s: any, ...mais: any[]) => { estados.add(s.state + (s.pauseReason ? '/' + s.pauseReason : '')); if (s.state === 'error') erros.push(s.error); (overlay.render as any)(s, ...mais) })
  const st = await controller.command(owner, { type: 'start', conversationId: 'demo' })
  say('sessao ' + st.ok + ' modo ' + live?.mode)
  await wait(1500)
  say('guarda ' + JSON.stringify(runtime.guard?.health?.() ?? null))
  let n = 0
  async function pede(nome: string, passos: object[]) {
    erros = []; estados = new Set(); recebidos.length = 0
    const lidos = readWorkSteps(passos)
    if (!lidos) return check(nome, false, 'passos invalidos')
    const t = Date.now(); let primeira = 0
    const off = steps.subscribe((r: any) => { if (!primeira && r.steps.length) primeira = Date.now() - t })
    const id = 'w' + ++n
    steps.start(live, 'turn' + n, id, lidos)
    const r: any = await steps.wait(id, 90000)
    off?.()
    return { r, resumo: JSON.stringify({ status: r?.status, passos: r?.steps.map((s: any) => [s.status, s.reason ?? null, s.ms]), primeira, total: Date.now() - t, errosNoPainel: erros, estados: [...estados], pedidosAoSite: recebidos, janela: r?.screen?.title }) }
  }
  for (let i = 1; i <= 3; i++) {
    const a = await pede('pagina', [
      { action: 'open_url', url: base + '/um' },
      { action: 'click', role: 'AXButton', label: 'Avancar' },
      { action: 'click', role: 'AXButton', label: 'Abrir resumo' },
    ])
    if (a) check('troca de pagina ' + i, a.r?.status === 'done' && recebidos.filter((x) => x === '/tres').length === 1 && recebidos.filter((x) => x === '/dois').length === 1 && erros.length === 0, a.resumo)
    if (a?.r?.status !== 'done') say('  tela ' + JSON.stringify(a?.r?.screen).slice(0, 900))
    spawnSync('osascript', ['-e', 'quit app "TextEdit"']); await wait(800)
    const b = await pede('app', [{ action: 'open_app', app: 'Calculator' }, { action: 'click', role: 'AXButton', label: '7' }, { action: 'open_app', app: 'TextEdit' }])
    if (b) check('abre app ' + i, b.r?.status === 'done' && erros.length === 0, b.resumo)
    if (b?.r?.status !== 'done') say('  tela ' + JSON.stringify(b?.r?.screen).slice(0, 900))
  }
  try { execFileSync('screencapture', ['-x', path.join(SAIDA, 'fim.png')]) } catch {}
  say(falhas ? falhas + ' FALHAS' : 'TUDO OK')
  app.exit(falhas ? 1 : 0)
})
