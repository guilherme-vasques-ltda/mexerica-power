// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Everyday mouse and keyboard, by the app's own session, guard, driver, executor and steps, on real
// apps of a disposable Mac. No model runs here. How to run it: README.md in this folder.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'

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
  PASTA,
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
    ...driver.reading,
    written: driver.written,
    focus: driver.focus,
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
const DOCS = process.env.HOME + '/Documents'
const resumo = (s) =>
  s && {
    app: s.app,
    titulo: s.title,
    n: s.controls.length,
    papeis: [...new Set(s.controls.map((c) => c.role))].join(),
    itens: s.controls.filter((c) => /TextField|TextArea|PopUp|MenuItem$|Sheet|Image|Button$/.test(c.role) && c.label).map((c) => c.role.slice(2) + ':' + c.label).slice(0, 45).join(' ; '),
  }
/** One call for each step, in one request, as a model does it. */
async function conta(nome, antes, chamadas, valeu, palavra) {
  olho('esc')
  await wait(700)
  await antes()
  const grant = await session('act')
  const turn = 'conta-' + ++turno
  let n = 0
  for (const feita of chamadas) {
    trail = []
    const passos = typeof feita === 'function' ? feita() : feita
    const id = turn + '-' + ++n
    const lido = readWorkSteps(passos)
    const comeu = lido && steps.start(controller.grant() ?? grant, turn, id, lido)
    const r = comeu && (await steps.wait(id, 45000))
    console.log('CONTA', nome, n, JSON.stringify(passos).slice(0, 220), '=>', r?.status ?? (lido ? 'não começou' : 'passo inválido'), (r?.steps ?? []).map((s) => [s.status, s.reason, s.ms, s.askedName && 'askedName', s.saved && 'saved'].filter(Boolean).join(':')).join(', '), '|', trail.slice(-5).join(' ; ').slice(0, 500))
    console.log('TELA', nome, n, JSON.stringify(resumo(r?.screen)))
    if (palavra) console.log(sh('/tmp/lab/painel', palavra))
    writeFileSync(OUT + '/pede-conta-' + nome.replaceAll(' ', '_') + '-' + n, '')
    await wait(900)
  }
  console.log(((await valeu()) ? 'ok    ' : 'FALHA ') + 'conta ' + nome)
}
const nomeia = (texto) => ({ action: 'type', role: 'AXTextField', text: texto })
const temos = (f) => until(() => readdirSync(PASTA).some((x) => x.normalize('NFC') === f))
const MESA = process.env.HOME + '/Desktop'
const limpa = () => { for (const f of readdirSync(MESA)) rmSync(MESA + '/' + f, { recursive: true, force: true }) }
const mesa = (abre) => async () => {
  limpa()
  writeFileSync(MESA + '/rascunho 1.txt', 'um')
  writeFileSync(MESA + '/rascunho 2.txt', 'dois')
  mkdirSync(MESA + '/Pagas', { recursive: true })
  sh('/usr/bin/killall', 'Finder')
  await wait(3000)
  sh('/usr/bin/open', '-a', 'Finder')
  await wait(1500)
  if (abre) { sh('/usr/bin/open', MESA); await wait(1500) }
}
const nos = async () => {
  const g = controller.grant(), s = driver.surface()
  const v = g && s && (await driver.snapshot({ grant: g, target: s }, AbortSignal.timeout(8000)).catch((e) => String(e)))
  console.log('JANELA', JSON.stringify(s && { t: s.windowTitle, id: s.windowId, f: v?.windowFrame }))
  console.log('NOS', JSON.stringify(v?.nodes?.filter((n) => /rascunho|Pagas/.test([n.label, n.title, n.description].join())).map((n) => [n.index, n.parent_index, n.role, n.frame])))
  console.log(sh('/tmp/lab/mira', 'rascunho 2.txt'))
}
const na = (f) => until(() => readdirSync(MESA).some((x) => x.normalize('NFC') === f))
const clica = [{ action: 'click', role: 'AXImage', label: 'rascunho 2.txt' }]
for (const [nome, abre] of [['janela da Mesa', true], ['so a Mesa', false]]) {
  const caso = 'renomear ' + nome
  await conta(caso, mesa(abre), [
    abre ? [{ action: 'keys', keys: 'cmd+shift+d' }] : [{ action: 'open_app', app: 'Finder' }],
    clica,
    [{ action: 'keys', keys: 'return' }],
    [{ action: 'type', role: 'AXTextField', text: 'contrato.txt' }],
    [{ action: 'keys', keys: 'return' }],
  ], () => na('contrato.txt'), 'rascunho')
  await nos()
  await conta('mover ' + nome, mesa(abre), [
    abre ? [{ action: 'keys', keys: 'cmd+shift+d' }] : [{ action: 'open_app', app: 'Finder' }],
    [{ action: 'drag', role: 'AXImage', label: 'rascunho 2.txt', to_role: 'AXImage', to_label: 'Pagas' }],
  ], () => until(() => existsSync(MESA + '/Pagas/rascunho 2.txt'), 6000), 'rascunho')
  await nos()
}
await controller.shutdown()
runtime.dispose()
overlay.dispose()
process.exit(0)
const recado = async () => {
  rmSync(PASTA, { recursive: true, force: true })
  writeFileSync(DOCS + '/recado.txt', 'Reunião às 9h')
  sh('/usr/bin/pkill', '-x', 'TextEdit')
  await wait(800)
  await frente(EDITOR)
  await wait(1500)
}
const aberto = () => until(() => ver(EDITOR).some((n) => n.role === 'AXWindow' && String(n.title).includes('recado')))
const abre = [{ action: 'keys', keys: 'cmd+o' }]
for (const modo of ['1', '2', '3']) {
  const pronto = async () => {
    for (const chave of ['NSNavPanelFileListModeForOpenMode2', 'NSNavPanelFileLastListModeForOpenModeKey', 'NSNavPanelFileListModeForOpenMode']) {
      sh('/usr/bin/defaults', 'write', 'com.apple.TextEdit', chave, '-int', modo)
      sh('/usr/bin/defaults', 'write', '-g', chave, '-int', modo)
    }
    await recado()
    writeFileSync(DOCS + '/outro.txt', 'outro')
  }
  const alvo = (action = 'click') => {
    const s = ver(EDITOR)
    return [{ action, role: s.some((n) => n.role === 'AXTextField' && [n.value, n.title, n.desc].includes('recado.txt')) ? 'AXTextField' : 'AXImage', label: 'recado.txt' }]
  }
  await conta('abrir dois cliques modo ' + modo, pronto, [abre, () => alvo('double_click')], aberto, 'recado')
  await conta('abrir clique e botão modo ' + modo, pronto, [abre, () => alvo(), [{ action: 'click', role: 'AXButton', label: 'Abrir' }]], aberto, 'recado')
  await conta('abrir clique e return modo ' + modo, pronto, [abre, () => alvo(), [{ action: 'keys', keys: 'return' }]], aberto, 'recado')
}
const novo = 'compras' + Date.now()
await conta('menu Onde', async () => { await recado(); olho('esc') }, [
  [{ action: 'keys', keys: 'cmd+n' }],
  [{ action: 'type', role: 'AXTextArea', text: 'leite e pão' }],
  [{ action: 'keys', keys: 'cmd+s' }],
  [{ action: 'type', role: 'AXTextField', label: 'Salvar Como:', text: novo }],
  [{ action: 'click', role: 'AXPopUpButton', label: 'Onde:' }],
  [{ action: 'click', role: 'AXMenuItem', label: 'Mesa' }],
  [],
  [{ action: 'click', role: 'AXButton', label: 'Salvar', what: 'file', to: novo }],
], () => until(() => readdirSync(process.env.HOME + '/Desktop').some((f) => f.startsWith(novo))), 'Mesa')
await controller.shutdown()
runtime.dispose()
overlay.dispose()
process.exit(0)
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
