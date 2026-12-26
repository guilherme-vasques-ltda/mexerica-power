// Throwaway proof: the real steps, session, locks, driver, guard, overlay and executor, on real windows.
import { execFileSync, spawnSync, spawn } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus,loadavg } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { createActionRunner } from '../../../electron/main/mexerica/skyberga/action-runner.ts'
import { createAxResolver } from '../../../electron/main/mexerica/skyberga/ax-resolver.ts'
import { ordinaryPage } from '../../../electron/main/mexerica/skyberga/browser-page.ts'
import { desktopDriver } from '../../../electron/main/mexerica/skyberga/driver.ts'
import { createHold } from '../../../electron/main/mexerica/skyberga/hold.ts'
import { InputGuard } from '../../../electron/main/mexerica/skyberga/input-guard.ts'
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

const cpu=()=>cpus().reduce(({total,idle},{times})=>({total:total+Object.values(times).reduce((s,v)=>s+v,0),idle:idle+times.idle}),{total:0,idle:0})
const free=(before:any,after=cpu())=>Math.round(100*(after.idle-before.idle)/(after.total-before.total))
const trace:any[]=[]
let armAt=0,reads:any[]=[],losses:any[]=[],maxLag=0
let prev=performance.now()
setInterval(()=>{ const now=performance.now();maxLag=Math.max(maxLag,Math.round(now-prev));prev=now },50).unref()
void app.whenReady().then(async () => {
  const owner = { userId: 'u', deviceId: 'd', conversationId: 'demo' }
  const config = cuaDriverConfig(BIN, true)!
  let live: any = null
  let exclusions: readonly number[] = []
  const current = (g: any) => live !== null && g.sessionId === live.sessionId && g.generation === live.generation
  const overlay = createOverlayHost({ executable: path.join(BIN, 'skyberga-overlay'), exclusions: (ids: any) => { exclusions = ids } } as any)
  const driver = desktopDriver(path.join(BIN, 'skyberga-guard'), config, current, () => live, path.join(BIN, 'skyberga-executor'))
  const surfaces = desktopSurfaces(driver, () => true, () => live?.mode !== 'show', (id) => exclusions.includes(id))
  const sync=surfaces.surface
  surfaces.surface=(target?:any)=>{const start=performance.now();const x=sync(target);const end=performance.now();if(armAt)reads.push([Math.round(start-armAt),Math.round(end-start)]);return x}
  let runtime: any
  const runner = createActionRunner({
    current, admit: (i: any) => runtime.checkAction(i), review: (i: any, s: any) => runtime.reviewAction(i, s), snapshot: driver.snapshot, front: surfaces.sightSurface,
    resolver: createAxResolver(async () => ({ error: 'consent_required' }) as any), browser: driver.browser, prepareBrowserAction: driver.prepareBrowserAction, prepare: driver.prepare, highlight: overlay.preclick,
  } as any)
  runtime = createSkybergaRuntime({
    enabled: () => true, connected: () => true, grantAllowed: current, generationChanged: (g: any) => { live = g },
    launchGuard: (o:any)=>{
      const child=spawn(path.join(BIN,'skyberga-guard'),[path.join(BIN,'cua-permission')],{stdio:'pipe'})
      child.stderr.on('data',data=>{const line=String(data).trim();if(line.startsWith('TICK'))losses.push(line.slice(0,90))})
      const guard=new InputGuard(child,{...o,onEvent:(e:any,r:any)=>{if(e.type==='tapLost')losses.push(e.source);o.onEvent(e,r)}})
      const arm=guard.arm.bind(guard),disarm=guard.disarm.bind(guard)
      guard.arm=async (...args:any[])=>{const r=await arm(...args);if(r){armAt=performance.now();trace.push(['arm',Date.now()])}return r}
      guard.disarm=async (...args:any[])=>{trace.push(['disarm',Math.round(performance.now()-armAt)]);armAt=0;return disarm(...args)}
      return guard
    },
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
  controller.subscribe((s: any, ...mais: any[]) => { if(armAt)trace.push([s.activity,s.pauseReason,Math.round(performance.now()-armAt)]); estados.add(s.state + (s.pauseReason ? '/' + s.pauseReason : '')); if (s.state === 'error') erros.push(s.error); (overlay.render as any)(s, ...mais) })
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
  execFileSync('open',['-a','Calculator'])
  await wait(3000)
  for(let i=0;i<36;i++) {const t=cpu();await wait(4000);if(free(t)>=65 && loadavg()[0]<6)break}
  const procs:any[]=[]
  try {
    for (let i=1;i<=5;i++) {
      if(i===3)for(let k=0;k<cpus().length+2;k++)procs.push(spawn('/usr/bin/yes',[],{stdio:'ignore',timeout:60000}))
      const t=cpu();await wait(2500);const idle=free(t)
      trace.length=0;armAt=0;reads=[];losses=[];maxLag=0
      const start=cpu()
      const r=await pede('number',[{action:'click',role:'AXButton',label:String(i)}])
      const busyFree=free(start)
      await wait(300)
      say('SAMPLE '+JSON.stringify({i,loaded:i>=3,idle,busyFree,load:Math.round(loadavg()[0]*10)/10,trace,reads,maxLag,losses,status:r?.r?.status,steps:r?.r?.steps,states:[...estados]}))
      spawnSync('screencapture',['-x',path.join(SAIDA,'n'+i+'.png')])
      if(work.paused()) {await wait(1500);say('RESUME '+await work.resume())}
    }
  }finally{for(const p of procs)p.kill()}
  app.exit(0)
})
