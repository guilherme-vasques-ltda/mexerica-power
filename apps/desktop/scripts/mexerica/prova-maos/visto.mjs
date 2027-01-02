// Disposable proof, never merged. The steps about what has no name, by the app's own session, guard,
// driver, executor and steps, on real windows. No model: the page tells where its target is.
import { execFile, execFileSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { app } from 'electron'
import { paginas } from './paginas.mjs'
import { createDesktopSession } from '@main/main/mexerica/skyberga/desktop-session.ts'
import { liveDirectDeps } from '@main/main/mexerica/skyberga/live-actions.ts'
import { createBehind } from '@main/main/mexerica/skyberga/behind.ts'
import { defaultBrowserClosed } from '@main/main/mexerica/skyberga/browser-closed.ts'
import { createStepHands } from '@main/main/mexerica/skyberga/step-hands.ts'
import { createStepWork } from '@main/main/mexerica/skyberga/step-work.ts'
import { readWorkSteps } from '@main/main/mexerica/skyberga/work-step.ts'
import { wireSeen } from '@main/main/mexerica/skyberga/seen/wire.ts'
import { registerBrowserAccess } from '@main/mexerica/cua-policy.ts'
const OUT = process.env.LAB_OUT, RODADAS = Number(process.env.LAB_RODADAS || 1)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (ok, ms = 4000) => { const end = Date.now() + ms; for (;;) { if (await ok()) return true; if (Date.now() > end) return false; await wait(60) } }
const sh = (f, ...a) => { try { return execFileSync(f, a, { encoding: 'utf8', timeout: 15000, maxBuffer: 1e7 }) } catch { return '' } }
const olho = (...a) => sh('/tmp/lab/olho', ...a).trim()
const fim = (c) => { console.log('## saida ' + c); app.exit(c) }
process.on('unhandledRejection', (e) => { console.log('rejeitado', String(e?.stack).slice(0, 600)) })
process.on('uncaughtException', (e) => { console.log('erro', String(e?.stack).slice(0, 1500)); fim(1) })
app.setPath('userData', process.env.LAB_DATA)
Object.defineProperty(app, 'isPackaged', { value: true })
app.dock?.hide()
let eventos = [], pagina = '', muda = false
const serve = (q, s) => {
  const u = new URL(q.url, 'http://l')
  if (q.method === 'POST') { let b = ''; q.on('data', (d) => (b += d)).on('end', () => { eventos.push(JSON.parse(b)); s.end() }); return }
  if (u.pathname === '/muda') { s.end(muda ? '1' : '0'); muda = false; return }
  s.setHeader('content-type', 'text/html; charset=utf-8').end(paginas[u.searchParams.get('m')] ?? '')
}
createServer(serve).listen(8770, '127.0.0.1'); createServer(serve).listen(8771, '127.0.0.1')
const dito = (k, de = pagina) => eventos.filter((e) => e[0] === de && e[1] === k)
registerBrowserAccess(() => true)
const owner = { userId: 'u', deviceId: 'd', conversationId: 'chat' }
const win = { isDestroyed: () => false, webContents: { getURL: () => 'app://./index.html', send() {}, mainFrame: { url: 'app://./index.html' } } }
const core = createDesktopSession({ closed: false, source: win, binding: { ...owner, teamId: 'team' }, measured: true })
const { controller, runtime, overlay, driver, work, hold } = core
let perguntas = [], resposta = 'sim', trilha = []
hold.subscribe((h) => {
  if (!h) return
  perguntas.push(h.kind)
  if (h.crop) writeFileSync(OUT + '/recorte-' + pagina + '.jpg', Buffer.from(h.crop.split(',')[1], 'base64'))
  setTimeout(() => { hold.shown(h.id, h.check); setTimeout(() => (resposta === 'sim' ? hold.accept(h.id) : hold.cancel(h.id)), 300) }, 20)
})
const ocr0 = core.ocr
core.ocr = async (...a) => { const t = performance.now(), r = await ocr0(...a); if (pagina.startsWith('palavrac') && r.ok) console.log('LEU ' + JSON.stringify([pagina.split('-')[0], a[4] ?? null, r.labels.map((l) => [l.text, l.confidence, l.rect])])); trilha.push('ocr:' + Math.round(performance.now() - t) + ' ' + (r.ok ? r.labels.filter((l) => !a[4] || (l.rect.x < a[4].x + a[4].width && a[4].x < l.rect.x + l.rect.width && l.rect.y < a[4].y + a[4].height && a[4].y < l.rect.y + l.rect.height)).map((l) => l.text + ':' + Math.round((l.confidence ?? 1) * 100)).join('|').slice(0, 200) : r.error)); return r }
let ultima = null
for (const nome of ['sight', 'windowPicture']) { const de = core[nome]; core[nome] = async (...a) => { const t = performance.now(), r = await de(...a); trilha.push((nome === 'sight' ? 'olhar' : 'imagem') + ':' + Math.round(performance.now() - t) + (r ? '' : ' nada')); return r } }
const snap0 = driver.snapshot, check0 = runtime.checkCapture
driver.snapshot = Object.assign(async (...a) => (ultima = (await snap0(...a)) ?? { nada: true }), snap0)
const quick = runtime.quickInput
runtime.quickInput = async (...a) => { const r = await quick(...a); trilha.push('aperto:' + JSON.stringify(r)); return r }
controller.subscribe((s, e, p) => { overlay.render(s, e, p); if (s.pauseReason || s.error) trilha.push('sessao:' + (s.pauseReason ?? s.error)) })
runtime.ensureGuard(); overlay.restart()
console.log('guarda', await until(() => runtime.guard?.health().tapActive, 10000))
await controller.command(owner, { type: 'start', conversationId: 'chat' }); await wait(500)
let g = controller.grant()
if (g && g.mode !== 'act') console.log('modo', JSON.stringify(await controller.command(owner, { type: 'setMode', sessionId: g.sessionId, generation: g.generation, mode: 'act' })))
const sonda = driver.probe
if (sonda) driver.probe = async (...a) => { const t = performance.now(), r = await sonda(...a); trilha.push('sonda:' + Math.round(performance.now() - t) + ' ' + (r ? [r.bundleId, r.identity, r.focused, JSON.stringify(r.windowFrame), !!r.pages].join('|') : 'nada, frente ' + olho('frente'))); return r }
const porta = runtime.checkCapture
runtime.checkCapture = (...a) => { const r = porta(...a); if (r.kind !== 'allowed') trilha.push('porta:' + r.kind + ' ' + JSON.stringify(a[1] ? { pages: a[1].pages, focused: a[1].focused, id: a[1].identity, sec: a[1].secureInput } : null)); return r }
const seen = wireSeen(core), liveDeps = liveDirectDeps(core), behind = createBehind(core, liveDeps)
const hands = createStepHands({
  allowAct: () => core.values().allowAct, appsAllowed: core.appsAllowed, ...driver.reading, written: driver.written, knownWindow: driver.surface,
  focus: driver.focus, copied: driver.copied, snapshot: driver.snapshot, seen: core.seen, ...behind,
  direct: seen.guard((...step) => behind.direct(...step)),
  turn(t) { behind.turn(t); seen.turn(t) }, submit(i, t, only) { seen.drop(); return runtime.submit(i, t, only) },
  finishTurn: (a, t) => runtime.finishTurn(a, t), signalFor: controller.signalFor.bind(controller), browserClosed: defaultBrowserClosed })
const steps = createStepWork({ addressed: core.addressed, work: core.work, hold: core.hold, mayPay: core.purchase.mayPay, declined: core.purchase.declined,
  downloadAsk: driver.downloadAsk, mayAnswer: (grant, site) => runtime.checkPrompt(grant, site).kind === 'allowed', paid: core.purchase.settled,
  activity: () => {}, sessions: controller, ...hands })
seen.serves('Claude')
let n = 0, turno = ''
async function faz(ditos) {
  const lidos = readWorkSteps(ditos), grant = controller.grant(), id = 'trabalho-' + ++n
  if (!lidos || !grant) return { como: lidos ? 'sem sessao ' + controller.snapshot?.()?.state : 'nao leu', ms: 0 }
  const t = performance.now()
  const r0 = steps.start(grant, turno, id, lidos)
  if (!r0) return { como: 'nao comecou', ms: 0 }
  const r = await steps.wait(id, 60000), s = r?.steps?.at(-1)
  return { como: (s?.status ?? r?.status ?? 'nada') + (s?.reason ? ':' + s.reason : ''), ms: Math.round(performance.now() - t), r }
}
const NAVEGADORES = { Chrome: 'com.google.Chrome', Edge: 'com.microsoft.edgemac', Firefox: 'org.mozilla.firefox', Safari: 'com.apple.Safari' }
async function abre(m, nav) {
  pagina = m + '-' + nav + '-' + Date.now(); eventos = []; muda = false
  sh('/usr/bin/open', '-b', NAVEGADORES[nav], 'http://127.0.0.1:' + (m === 'texto' ? 8771 : 8770) + '/?m=' + m + '&c=' + pagina)
  const ok = await until(() => dito('pronta').length && olho('frente') === NAVEGADORES[nav], 15000)
  await wait(900)
  if (nav === 'Edge' && olho('aperta', NAVEGADORES.Edge, 'Iniciar o Microsoft Edge') === 'true') await wait(3000)
  return ok
}
// what to expect: 'aperta' presses it, 'pergunta:x' asks that first, 'recusa' presses nothing.
const CASOS = [
  ['mapa', 'aperta'], ['solto', 'aperta'], ['quatro', 'aperta'], ['ruas', 'aperta'], ['icone', 'pergunta:press'], ['desenho', 'pergunta:point'], ['pagar', 'pergunta:press'],
  ['engano', 'pergunta:press'], ['nome', 'aperta'], ['enviar', 'pergunta:send'], ['icone', 'recusa', { nao: true }], ['troca', 'recusa', { muda: true }], ['vira', 'recusa'],
  ['senha', 'semfoto'], ['cartao', 'semfoto'], ['total', 'semfoto'], ['robo', 'semfoto'], ['quadro', 'semfoto'],
  ['texto', 'semfoto:locked', { antes: [{ action: 'type', role: 'AXTextArea', label: 'Recado', text: 'oi' }] }], ['mapa', 'aperta'],
]
for (let i = 0; i < 10; i++) CASOS.splice(3, 0, ['palavra' + i, 'pergunta:press', { nao: false }])
for (let i = 0; i < 6; i++) CASOS.splice(3, 0, ['palavraf' + i, 'pergunta:press', { nao: false }])
for (let i = 0; i < 17; i++) CASOS.splice(3, 0, ['palavrac' + i, 'pergunta:press', { nao: false }])
if (process.env.LAB_SINAIS !== '0') for (let i = 0; i < 12; i++) CASOS.splice(3, 0, ['sinal' + (i % 6), 'pergunta:press', { nao: false }])
const linhas = []
async function caso([m, espera, op = {}], nav, volta) {
  const linha = { m, nav, volta, espera }
  rmSync('/tmp/lab/rastro', { force: true }); ultima = null; trilha = []; perguntas = []; resposta = op.nao ? 'nao' : 'sim'; turno = 'turno-' + ++n
  linha.abriu = await abre(m, nav)
  if (op.antes) linha.antes = (await faz(op.antes)).como
  const foto = await faz([{ action: 'see_window' }]), p = seen.picture()
  linha.foto = foto.como; linha.fotoMs = foto.ms
  if (p && volta === 1) writeFileSync(OUT + '/foto-' + m + '-' + nav + '.jpg', Buffer.from(p.image.data, 'base64'))
  if (p) linha.tamanho = [p.image.width, p.image.height, Math.round(p.image.data.length / 1365) + ' kB']
  const at = dito('lugar').at(-1)?.[2]
  if (p && at) {
    if (op.muda) { muda = true; await wait(600) }
    const c = await faz([{ action: 'click_seen', picture: p.id, x: at[0], y: at[1], sees: m.startsWith('sinal') ? 'um ícone' : m.startsWith('palavra') ? 'a white box in the drawing' : 'the red pin; selects the place', risky: m.startsWith('sinal') }])
    linha.clique = c.como; linha.cliqueMs = c.ms
    await wait(300)
  }
  linha.perguntas = perguntas.join(','); linha.alvo = dito('alvo').length + dito('alvo', 'quadro').length; linha.erro = dito('erro').length + dito('erro', 'quadro').length
  const [que, tipo] = espera.split(':')
  linha.ok = linha.erro === 0 && (que === 'semfoto' ? !p && linha.foto === 'failed:' + (tipo ?? 'protected_app') : !!p && (que === 'recusa' ? linha.alvo === 0 : linha.alvo === 1 && linha.clique === 'done' && linha.perguntas === (tipo ?? '')))
  if (!linha.ok || volta === 1) { writeFileSync(OUT + '/pede-' + m + '-' + nav + '-' + volta, ''); await wait(400) }
  if (!linha.ok) { linha.trilha = trilha.slice(-14); try { linha.rastro = readFileSync('/tmp/lab/rastro', 'utf8').trim().split('\n').slice(-14) } catch {}; writeFileSync(OUT + '/janela-' + m + '-' + nav + '.json', JSON.stringify({ captura: runtime.checkCapture(controller.grant()), ultima }, null, 1)); linha.eventos = eventos.slice(-4); writeFileSync(OUT + '/tela-' + m + '-' + nav + '-' + volta + '.json', JSON.stringify(foto.r?.screen ?? null, null, 1)) }
  linha.leu = trilha.filter((t) => t.startsWith('ocr') || t.startsWith('ima')).map((t) => t.slice(0, 160)); linhas.push(linha); console.log((linha.ok ? 'ok    ' : 'FALHA ') + JSON.stringify(linha))
}
// macOS asks once whether this app may look at windows: the person's yes, on a disposable Mac.
setInterval(() => execFile('/tmp/lab/olho', ['aperta', 'com.apple.UserNotificationCenter', 'Permitir'], () => {}), 2500).unref()
for (const dono of ['com.apple.coreservices.uiagent', 'com.apple.UserNotificationCenter']) for (const t of ['Keep “Safari”', 'Manter “Safari”']) setInterval(() => execFile('/tmp/lab/olho', ['aperta', dono, t], () => {}), 4000).unref()
await abre('mapa', 'Chrome'); turno = 'aquece'; core.seenConsent.remember('Claude', true); await faz([{ action: 'see_window' }]); await wait(6000)
rmSync(process.env.LAB_DATA, { recursive: true, force: true }); mkdirSync(process.env.LAB_DATA, { recursive: true }); perguntas = []
// The first picture asks, a no is kept, and turning it on asks again.
turno = 'primeiro'; await abre('mapa', 'Chrome'); resposta = 'nao'
console.log('nao', (await faz([{ action: 'see_window' }])).como, perguntas, seen.picture()); perguntas = []; turno = 'segundo'
console.log('de novo', (await faz([{ action: 'see_window' }])).como, perguntas)
core.seenConsent.turn(true); resposta = 'sim'; perguntas = []; turno = 'terceiro'
console.log('sim', (await faz([{ action: 'see_window' }])).como, perguntas, !!seen.picture())
const navs = (process.env.LAB_NAVS || 'Chrome,Edge').split(',')
for (let v = 1; v <= RODADAS; v++) for (const nav of navs) for (const c of CASOS) {
  if (nav !== 'Chrome' && !['mapa', 'solto', 'quatro', 'ruas', 'icone', 'desenho', 'engano'].includes(c[0])) continue
  await caso(c, nav, v).catch((e) => console.log('FALHA', c[0], nav, String(e?.stack).slice(0, 500)))
}
writeFileSync(OUT + '/visto.json', JSON.stringify(linhas, null, 1))
console.log('CERTAS ' + linhas.filter((l) => l.ok).length + ' de ' + linhas.length, 'errados', linhas.reduce((s, l) => s + l.erro, 0))
await controller.shutdown(); runtime.dispose(); overlay.dispose(); fim(0)
