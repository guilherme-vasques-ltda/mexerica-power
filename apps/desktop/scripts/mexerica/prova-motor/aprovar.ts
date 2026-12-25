// Throwaway proof: real window, page, gate, session and native guard. Only the app being acted on is made up.
import { execFile, spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, globalShortcut, ipcMain, protocol, session as sessions } from 'electron'
import { createSkybergaHudWindow, HUD_URL } from '../../../electron/main/mexerica/skyberga/hud-window.ts'
import { registerSkybergaIpc } from '../../../electron/main/mexerica/skyberga/ipc.ts'
import { HOST_IPC, AVAILABILITY_IPC } from '../../../electron/main/mexerica/skyberga/host-wire.ts'
import { SETTINGS_IPC } from '../../../electron/main/mexerica/skyberga/settings-wire.ts'
import { createBarHost } from '../../../electron/main/mexerica/skyberga/bar-host.ts'
import { InputGuard, startSkybergaInputGuard } from '../../../electron/main/mexerica/skyberga/input-guard.ts'
import { createSkybergaRuntime } from '../../../electron/main/mexerica/skyberga/runtime.ts'
import { CuaInputCleanup } from '../../../electron/main/local-runtime/cua-input-cleanup.ts'
import { DEFAULT_SETTINGS } from '../../../src/mexerica/skyberga/memory-settings.ts'

const { DIST, BIN, SAIDA } = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'cfg.json'), 'utf8'))
const mac = process.platform === 'darwin'
const T: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp' }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const file = path.join(SAIDA, 'aprovar.txt'); writeFileSync(file, '')
const say = (t: string) => { appendFileSync(file, t + '\n'); console.log(t) }
let falhas = 0, fichas = 0
const check = (n: string, ok: boolean, e: string) => { if (!ok) falhas++; say(`${ok ? 'OK    ' : 'FALHA '} ${n} -> ${e}`) }
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
process.on('unhandledRejection', (e) => { say('ERRO ' + String((e as Error)?.stack ?? e).slice(0, 900)); app.exit(1) })
app.on('window-all-closed', () => {})

const owner = { userId: 'u', deviceId: 'd', conversationId: 'demo' }
const bounds = { x: 5, y: 5, width: 20, height: 20 }
const surface = { bundleId: 'com.apple.calculator', appName: 'Calculator', windowTitle: 'Calculator', windowId: 1, appPid: 123, identity: 'calc', focused: true, category: 'ordinary' as const }

void app.whenReady().then(async () => {
  let runtime: any, hud: any, feitas = 0, respostas: string[] = [], eventos: string[] = [], pipe: any, n = 0
  sessions.fromPartition('skyberga-hud').protocol.handle('app', (req) => {
    const f = path.join(DIST, 'dist', decodeURIComponent(new URL(req.url).pathname))
    try { return new Response(readFileSync(f) as any, { headers: { 'content-type': T[f.split('.').pop()!] ?? 'application/octet-stream' } }) } catch { return new Response('no', { status: 404 }) }
  })
  const barra = createBarHost(path.join(path.dirname(fileURLToPath(import.meta.url)), 'barra'), { get hud() { return hud } } as any)
  const subs = new Set<any>()
  const controller = {
    snapshot: (o: any) => runtime.controller.snapshot(o), owns: (o: any) => runtime.controller.owns(o),
    subscribe: (f: any) => { subs.add(f); return () => subs.delete(f) },
    command: async (o: any, c: any) => { const r = await runtime.controller.command(o, c); if (c.type === 'respondApproval') respostas.push(c.decision + (r.ok ? ' aceito' : ' ' + r.error)); return r },
  } as any
  registerSkybergaIpc(ipcMain, controller, (s: any) => hud && s === hud.win.webContents ? { url: HUD_URL, owner: () => owner, approvalFocused: (id: string) => hud.approvalFocused(id),
    personPressed: async (id: string) => { const t0 = Date.now(); const ok = await runtime.guard.press.take(id); say(`  app ${t0}..${Date.now()} ${ok}`); if (!ok) respostas.push('approve recusado'); return ok } } as any : undefined)
  ipcMain.handle(HOST_IPC, (_e, r: any) => (r?.type === 'context' ? 'demo' : null))
  ipcMain.handle(AVAILABILITY_IPC, () => 'ready')
  ipcMain.handle(SETTINGS_IPC.load, () => ({ ...DEFAULT_SETTINGS, decision: { source: 'byok', consent: false, availability: 'missing_key' } }))
  ipcMain.handle(SETTINGS_IPC.engine, () => null)
  ipcMain.handle(SETTINGS_IPC.resize, (_e, size: any) => { hud.resizeContent(size); hud.setClickThrough(false) })
  const js = (c: string) => hud.win.webContents.executeJavaScript(c)
  const snap = () => runtime.controller.snapshot(owner)
  if (mac) say('atalho registrado: ' + String(globalShortcut.register('Control+Shift+Space', () => {
    const t = snap()?.approval?.ticketId; if (!t) { eventos.push('atalho sem cartao'); return }
    eventos.push('atalho'); hud.setFocus('approval', t); hud.win.webContents.mainFrame.send(SETTINGS_IPC.focus, 'approval') })))

  function launch(options: any, guarda: string) {
    const o = { ...options, onEvent: (e: any, r: any) => { eventos.push('guarda:' + e.type + (r ? '/' + r : '')); options.onEvent(e, r) }, onPointing: (g: any, s: any) => { eventos.push('apontar:' + g); options.onPointing(g, s) } }
    if (mac) return startSkybergaInputGuard(path.join(BIN, guarda), '/usr/bin/true', o)
    pipe = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
    const push = (v: unknown) => pipe.stdout.write(JSON.stringify(v) + '\n')
    pipe.push = push
    pipe.stdin.on('data', (d: any) => { for (const l of String(d).split('\n').filter(Boolean)) { const c = JSON.parse(l); if (c.id !== undefined) queueMicrotask(() => push({ kind: 'ack', id: c.id, ok: true })) } })
    queueMicrotask(() => push({ kind: 'health', tapActive: true, secureInput: false, human: false }))
    return new InputGuard(pipe, o)
  }
  const pedir = () => { void runtime.submit({ requestId: 'r' + ++n, grant: runtime.controller.grant(), browser: null, action: 'click', args: { button: 'left' },
    target: { appName: 'Calculator', redactedWindowTitle: null, displayId: 'display', windowId: 1, appPid: 123, scale: 2, bounds, snapshotId: 'ax' + n, semantic: { role: 'AXButton', redactedLabel: 'Enviar', hierarchy: [], relativeBounds: bounds } } }, 'turn').then((r: any) => eventos.push('acao:' + r.status + (r.error ? '/' + r.error : ''))) }
  async function abrir(guarda = 'guarda') {
    if (hud) hud.win.destroy(); runtime?.dispose(); await wait(200)
    feitas = 0; respostas = []; eventos = []
    runtime = createSkybergaRuntime({ enabled: () => true, connected: () => true, grantAllowed: () => true, surface: () => surface, browserAllowed: () => false, hadSurfaceRead: () => false, consumeExecApproval: () => false,
      releaseInputOnInterrupt: () => {}, inputCleanup: new CuaInputCleanup(), launchGuard: (o: any) => launch(o, guarda),
      observe: async (intent: any) => ({ intent: { ...intent, target: { ...intent.target, snapshotId: intent.target.snapshotId + '-novo' } }, identity: 'calc', geometryExpiresAt: performance.now() + 1000, elementToken: 't' + ++fichas, redactedSummary: 'Clicar em Enviar' }),
      prepareDispatch: async () => { feitas++; return null }, capturePointing: async () => null, confirmCrop: () => {} } as any)
    runtime.controller.subscribe((s: any) => { for (const f of subs) f(s) })
    hud = createSkybergaHudWindow(BrowserWindow as any, { bar: barra.options, document: HUD_URL, partition: 'skyberga-hud', preload: path.join(DIST, 'dist-electron/preload.cjs'), onInputScope: (s) => runtime.guard?.setHud(s) })
    hud.win.webContents.on('console-message', (e: any) => { if (e.level === 'error') say('  pagina: ' + String(e.message).slice(0, 200)) })
    await wait(600)
    const st = await runtime.controller.command(owner, { type: 'start', conversationId: 'demo' })
    if (!st.ok) say('  start ' + JSON.stringify(st))
    if (snap()?.mode !== 'act') await runtime.controller.command(owner, { type: 'setMode', sessionId: snap().sessionId, generation: snap().generation, mode: 'act' })
    await hud.ready; await js("localStorage.setItem('nuphos.locale', 'pt-BR')"); hud.win.webContents.reload()
    await new Promise((r) => hud.win.webContents.once('did-finish-load', r)); hud.show()
    if (mac) { spawnSync('open', ['-a', 'TextEdit']) }
    { const g = runtime.guard?.press, v = g?.seen; if (g) g.seen = () => { say('  visto ' + Date.now()); v() } }
    await wait(1200); pedir(); await wait(1500)
    if (snap()?.state !== 'awaiting_approval') say('  estado ' + JSON.stringify(snap()) + ' ' + eventos.join(','))
  }
  async function botao(nome: string) {
    const r = await js(`(() => { const b = [...document.querySelectorAll('[role="group"][data-focused] button')].find((b) => b.textContent.includes(${JSON.stringify(nome)})); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    if (!r) return null
    const b = hud.win.getBounds(); return { x: b.x + r.x, y: b.y + r.y, dx: r.x, dy: r.y }
  }
  const aviso = () => js("document.body.innerText").then((t: string) => ({ certo: /A sua resposta não foi aceita/.test(t), errado: /app é protegido/.test(t) }))
  const foto = async (nome: string) => writeFileSync(path.join(SAIDA, nome + '.png'), (await hud.win.webContents.capturePage()).toPNG())
  const resumo = async () => `respostas=${JSON.stringify(respostas)} executou=${feitas} estado=${snap()?.state}/${snap()?.pauseReason ?? '-'} eventos=${eventos.join(',') || '-'} aviso=${JSON.stringify(await aviso())}`

  if (mac) {
    const mao = spawn(path.join(BIN, 'mao'), ['mao']), fila: any[] = []
    mao.stdout.on('data', (d) => { for (const l of String(d).trim().split('\n')) fila.shift()?.(l) })
    await new Promise((r) => fila.push(r))
    const pede = (c: string) => new Promise((r) => { fila.push(r); mao.stdin.write(c + '\n') })
    const clica = async (nome: string) => { const b = await botao(nome); if (!b) { say('  sem botao ' + nome); return }; await pede(`clique ${b.x} ${b.y}`); await wait(700) }
    const simula = async (modo: string) => { const b = await botao('Aprovar'); if (!b) return; await new Promise<void>((r) => execFile(path.join(BIN, 'mao'), [modo, String(b.x), String(b.y), String(process.pid)], { timeout: 15000 }, (e, o, s) => { if (e || o || s) say('  ' + modo + ': ' + String(o || s || e).trim().slice(0, 200)); r() })); await wait(900) }
    const M = 'mouse como o da pessoa'

    for (const g of ['guarda-ver', 'guarda-ver', 'guarda-ver', 'guarda-ver', 'guarda-ver']) { await abrir(g); say('VER hud=' + JSON.stringify(hud.win.getBounds()) + ' botao=' + JSON.stringify(await botao('Aprovar'))); await clica('Aprovar'); say('VER ' + await resumo()) }
    for (let i = 1; i <= 5; i++) { await abrir(); await clica('Aprovar'); check(`1.${i} ${M}, sem atalho, aprova`, feitas === 1 && respostas.join() === 'approve aceito', await resumo()) }
    await abrir(); await clica('Recusar'); check(`1.6 ${M}, Recusar`, feitas === 0 && respostas.join() === 'deny aceito', await resumo())

    await abrir(); const b = await botao('Aprovar')
    await runtime.controller.command(owner, { type: 'respondApproval', sessionId: snap().sessionId, generation: snap().generation, ticketId: snap().approval.ticketId, decision: 'deny' }); await wait(500)
    if (snap().state === 'paused_human') { await runtime.controller.command(owner, { type: 'resume', sessionId: snap().sessionId, generation: snap().generation }); await wait(600) }
    respostas = []; await pede(`ir ${b!.x} ${b!.y}`); pedir(); await wait(80); await pede(`clique ${b!.x} ${b!.y}`); await wait(150)
    check('1.7 clique antes de 500 ms nao aprova', feitas === 0 && respostas.length === 0, await resumo())
    await wait(700); await clica('Aprovar'); check('1.8 e depois de 500 ms aprova', feitas === 1, await resumo())

    for (const modo of ['ax', 'processo', 'comum', 'hid', 'campo', 'sessao']) {
      await abrir(); await simula(modo); await foto('simulado-' + modo)
      const visto = await aviso()
      check(`2 simulado por programa (${modo}) nao aprova`, feitas === 0 && !respostas.includes('approve aceito') && !visto.errado, await resumo())
      if (snap()?.state === 'awaiting_approval') {
        await clica(modo === 'ax' ? 'Recusar' : 'Aprovar')
        check(`2 depois da recusa (${modo}) o cartao responde`, modo === 'ax' ? respostas.at(-1) === 'deny aceito' : feitas === 1, await resumo())
      }
    }
    await abrir(); { const p = await botao('Aprovar'), b = hud.win.getBounds()
      await pede(`clique ${b.x + 20} ${b.y + b.height + 40}`)
      for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) hud.win.webContents.sendInputEvent({ type, x: Math.round(p!.dx), y: Math.round(p!.dy), button: 'left', clickCount: 1 })
      await wait(900); check('2 pessoa clica fora do painel e um programa clica em Aprovar', feitas === 0 && !respostas.includes('approve aceito'), await resumo()) }
    await abrir(); await simula('atalho'); check('2 atalho e clique simulados nao aprovam', feitas === 0, await resumo())

    await abrir('guarda-antes'); await pede('atalho 20'); await wait(700); say('ANTES  atalho com o guarda da main -> ' + await resumo())
    for (const espera of [20, 300]) {
      await abrir(); await pede('atalho ' + espera); await wait(700); const foco = hud.win.isFocused()
      await pede('enter'); await wait(700); check(`3 atalho (${espera} ms entre as teclas) e Enter aprovam`, feitas === 1, `foco=${foco} ` + await resumo())
    }
    await abrir(); await pede('atalho 20'); await wait(700); await clica('Aprovar'); check('3 atalho e clique aprovam', feitas === 1, await resumo())
    mao.kill()
  } else {
    const clica = async (nome: string) => { const p = await botao(nome); if (!p) { say('  sem botao ' + nome); return }; for (const type of ['mouseMove', 'mouseDown', 'mouseUp'] as const) hud.win.webContents.sendInputEvent({ type, x: Math.round(p.dx), y: Math.round(p.dy), button: 'left', clickCount: 1 }); await wait(900) }
    await abrir(); await clica('Aprovar'); let v = await aviso(); await foto('recusado')
    check('1 clique simulado nao aprova e o aviso e o certo', feitas === 0 && v.certo && !v.errado, await resumo())
    await clica('Recusar'); check('2 Recusar responde depois', respostas.at(-1) === 'deny aceito', await resumo())
    await abrir(); await clica('Aprovar'); pipe.push({ kind: 'press', sessionId: snap().sessionId, generation: snap().generation }); await clica('Aprovar')
    check('3 Aprovar responde depois, com o sinal do guarda', feitas === 1, await resumo())
  }
  say(`FIM falhas=${falhas}`); app.exit(falhas ? 1 : 0)
})
