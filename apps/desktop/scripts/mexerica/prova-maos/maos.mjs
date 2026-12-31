// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Everyday mouse and keyboard, by the app's own session, guard, driver, executor and steps, on real
// apps of a disposable Mac. No model runs here. How to run it: README.md in this folder.
import { writeFileSync } from 'node:fs'

import {
  AJUSTES,
  CHROME,
  EDITOR,
  FINDER,
  finderSel,
  vista,
  frente,
  nota,
  NOTAS,
  olho,
  pasta,
  sh,
  site,
  until,
  ver,
  visto,
  wait,
} from './apps.mjs'
import { casos, pedidos } from './casos.mjs'

const D = process.env.LAB_SRC + '/apps/desktop/electron/main/'
const { createDesktopSession } = await import(D + 'mexerica/skyberga/desktop-session.ts')
const { liveDirectFor } = await import(D + 'mexerica/skyberga/live-actions.ts')
const { createStepHands } = await import(D + 'mexerica/skyberga/step-hands.ts')
const { createStepWork } = await import(D + 'mexerica/skyberga/step-work.ts')
const { readWorkSteps } = await import(D + 'mexerica/skyberga/work-step.ts')
const { registerBrowserAccess } = await import(
  process.env.LAB_SRC + '/apps/desktop/electron/mexerica/cua-policy.ts'
)
registerBrowserAccess(() => true)
const OUT = process.env.LAB_OUT,
  NOME = process.env.LAB_NOME,
  RODADAS = Number(process.env.LAB_RODADAS || 2)

const owner = { userId: 'u', deviceId: 'd', conversationId: 'chat' }
const win = {
  isDestroyed: () => false,
  webContents: {
    getURL: () => 'app://./index.html',
    send() {},
    mainFrame: { url: 'app://./index.html' },
  },
}
const core = createDesktopSession({
  closed: false,
  source: win,
  binding: { ...owner, teamId: 'team' },
  measured: true,
})
const { controller, runtime, overlay, driver, work, hold } = core
hold.subscribe((h) => {
  if (h) setTimeout(() => hold.shown(h.id, h.check), 20)
})
let trail = []
const deps = controller.deps
const resolve0 = deps.resolve,
  dispatch0 = deps.dispatch
deps.resolve = async (i, s) => {
  const o = await resolve0(i, s)
  if (!o || !('intent' in o)) trail.push('achar:' + JSON.stringify(o))
  else trail.push('achou')
  return o
}
deps.dispatch = async (...a) => {
  const r = await dispatch0(...a)
  trail.push('executor:' + JSON.stringify(r))
  return r
}
controller.subscribe((s, e, p) => {
  overlay.render(s, e, p)
  if (s.pauseReason || s.error) trail.push('sessao:' + (s.pauseReason ?? s.error))
})
runtime.ensureGuard()
overlay.restart()
await until(() => runtime.guard?.health().tapActive, 10000)
async function session(mode) {
  if (!controller.grant()) {
    await controller.command(owner, { type: 'start', conversationId: 'chat' })
    await wait(500)
  }
  const g = controller.grant()
  if (g && g.mode !== mode) {
    const r = await controller.command(owner, {
      type: 'setMode',
      sessionId: g.sessionId,
      generation: g.generation,
      mode,
    })
    if (!r.ok) console.log('setMode', JSON.stringify(r))
  }
  return controller.grant()
}
const direct = liveDirectFor(core)
const steps = createStepWork({
  work,
  hold,
  sessions: controller,
  ...createStepHands({
    allowAct: () => core.values().allowAct,
    appsAllowed: core.appsAllowed,
    checkCapture: runtime.checkCapture,
    checkDraft: driver.checkDraft,
    knownWindow: driver.surface,
    metadata: driver.metadata,
    snapshot: driver.snapshot,
    direct,
    submit: (i, t, only) => runtime.submit(i, t, only),
    finishTurn: (g, t) => runtime.finishTurn(g, t),
    signalFor: controller.signalFor.bind(controller),
  }),
})

const linhas = []
const DEFAULT = [
  'clicar em botão',
  'escrever com acento',
  'rolar a página',
  'Tab',
  'nova nota e escrever',
  'clicar em arquivo',
  'clicar em outro arquivo',
  'clicar em outro arquivo na lista',
  'clicar em outro arquivo nas colunas',
  'lateral não vira escolha',
  'botão direito',
  'clicar em link',
  'rolar uma lista',
  'copiar e colar',
  'clique duplo',
  'arrastar',
  'menu do programa',
  'selecionar tudo e trocar',
]
let turno = 0
async function roda(caso, modo, rodada) {
  visto.eventos = []
  trail = []
  let status = '',
    partes = '',
    achou = false
  try {
    olho('esc')
    await wait(700)
    await caso.antes?.()
    const grant = await session(modo === 'act' || modo === 'modelo' ? 'act' : 'background')
    if (modo === 'atras' || modo === 'volta') await frente(EDITOR)
    const vai = [
      {
        action: 'switch_app',
        app: { Chrome: 'Google Chrome', Notas: 'Notas', Finder: 'Finder' }[caso.app],
      },
    ]
    const said = modo === 'volta' ? [...vai, ...caso.passos()] : caso.passos()
    const read = readWorkSteps(said)
    if (!read) status = 'sem essa ação'
    else if (!grant) status = 'sem sessão'
    else {
      const turn = 'turno-' + ++turno,
        id = 'trabalho-' + turno
      let r = steps.start(grant, turn, id, read)
      if (!r) status = 'não começou'
      else {
        r = await steps.wait(id, 45000)
        status = r?.status ?? 'sem resposta'
        partes = (r?.steps ?? [])
          .map((s) => s.status + (s.reason ? ':' + s.reason : '') + ' ' + s.ms)
          .join(', ')
        if (rodada === 1 && r?.screen && !(await caso.valeu()))
          writeFileSync(
            OUT +
              '/' +
              NOME +
              '-' +
              caso.app +
              '-' +
              caso.nome.replaceAll(' ', '_') +
              '-' +
              modo +
              '.json',
            JSON.stringify(r.screen, null, 1),
          )
      }
    }
    achou = !!(await caso.valeu()) && !/^(failed|cancelled|sem|não|uncertain)/.test(status)
  } catch (e) {
    status = 'erro ' + String(e.stack).slice(0, 300)
  }
  if (!achou && rodada === 1) {
    writeFileSync(
      OUT + '/pede-' + NOME + '-' + caso.app + '-' + caso.nome.replaceAll(' ', '_') + '-' + modo,
      '',
    )
    await wait(500)
  }
  if (caso.app === 'Finder') console.log('SELECAO', modo, caso.nome, JSON.stringify(finderSel()), 'frente', olho('frente'))
  const linha = {
    v: NOME,
    modo,
    app: caso.app,
    nome: caso.nome,
    rodada,
    ok: achou,
    status,
    partes,
    trilha: trail.slice(-6),
    ev: achou
      ? undefined
      : visto.eventos
          .filter((e) => e[0] === visto.pagina)
          .slice(-6)
          .map((e) => e.slice(1).join('=')),
  }
  linhas.push(linha)
  console.log(
    (achou ? 'ok   ' : 'FALHA') +
      ' ' +
      modo.padEnd(6) +
      caso.app +
      ' · ' +
      caso.nome +
      ' | ' +
      status +
      ' | ' +
      partes +
      (achou
        ? ''
        : ' | ' + trail.slice(-6).join(' ; ').slice(0, 500) + ' | ' + JSON.stringify(linha.ev)),
  )
}
async function calibra(app, id) {
  await frente(id)
  writeFileSync(OUT + '/' + NOME + '-ax-' + app + '.json', JSON.stringify(ver(id)))
}
sh('/usr/bin/open', '-b', CHROME, '--args', '--no-first-run', '--no-default-browser-check')
await wait(6000)
await frente(NOTAS)
await wait(4000)
olho('aperta', NOTAS, 'Continuar')
await wait(3000)
olho('aperta', NOTAS, 'Agora Não')
await wait(1500)
await nota()
await pasta()
await calibra('Finder', FINDER)
await calibra('Notas', NOTAS)
await calibra('Ajustes', AJUSTES)
await site()
await calibra('Chrome', CHROME)
const so = process.env.LAB_SO
for (const v of ['icnv', 'Nlsv', 'clmv']) {
  await vista(v)
  await pasta()
}
await vista('icnv')
for (let r = 1; r <= RODADAS; r++)
  for (const caso of casos) {
    if (so && !so.split(',').some((s) => (caso.app + ' ' + caso.nome).includes(s))) continue
    await roda(caso, 'act', r)
  }
for (const caso of pedidos) await roda(caso, 'modelo', 1)
const POUCOS = [
  'Chrome clicar em botão',
  'Chrome escrever com acento',
  'Notas nova nota e escrever',
  'Finder clicar em arquivo',
]
for (const modo of ['segundo', 'atras', 'volta'])
  for (const caso of casos)
    if (
      modo === 'atras' || modo === 'volta'
        ? POUCOS.includes(caso.app + ' ' + caso.nome)
        : DEFAULT.includes(caso.nome) && caso.app !== 'Ajustes'
    )
      await roda(caso, modo, 1)
writeFileSync(OUT + '/' + NOME + '.json', JSON.stringify(linhas, null, 1))
for (const modo of ['act', 'segundo', 'atras', 'volta', 'modelo']) {
  const l = linhas.filter((x) => x.modo === modo)
  console.log('TAXA ' + NOME + ' ' + modo + ' ' + l.filter((x) => x.ok).length + ' de ' + l.length)
}
await controller.shutdown()
runtime.dispose()
overlay.dispose()
process.exit(0)
