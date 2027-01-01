import { readFileSync } from 'node:fs'
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Everyday mouse and keyboard, by the app's own session, guard, driver, executor and steps, on real
// apps of a disposable Mac. No model runs here. How to run it: README.md in this folder.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'

import {
  abreEnvio,
  AJUSTES,
  C,
  foco,
  K,
  T,
  textoNota,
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
const { liveDirectDeps } = await import(D + 'mexerica/skyberga/live-actions.ts')
const { createBehind } = await import(D + 'mexerica/skyberga/behind.ts')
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
const perguntas = []
let responde = null
hold.subscribe((h) => {
  if (!h) return
  perguntas.push(h)
  console.log('PERGUNTA', h.kind, h.what, h.to)
  setTimeout(() => {
    hold.shown(h.id, h.check)
    setTimeout(() => (responde ? responde(h) : hold.accept(h.id)), 400)
  }, 20)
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
const steps = createStepWork({
  work,
  hold,
  sessions: controller,
  mayPay: core.purchase.mayPay,
  paid: core.purchase.settled,
  ...createStepHands({
    allowAct: () => core.values().allowAct,
    appsAllowed: core.appsAllowed,
    ...driver.reading,
    written: driver.written,
    focus: driver.focus,
    knownWindow: driver.surface,
    snapshot: driver.snapshot,
    seen: core.seen,
    ...createBehind(core, liveDirectDeps(core)),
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
const quantas = (k) => visto.eventos.filter((e) => e[0] === visto.pagina && e[1] === k).length
const { startSites, host } = await import(new URL('./sites.mjs', import.meta.url))
const sites = await startSites()
const E = (label, extra = {}) => ({ ...C('AXButton', label), ends: 'send', what: 'form', ...extra })
const M = (to) => ({ ...C('AXButton', 'Mandar'), ends: 'send', what: 'message', to })
const comuns = [
  ['inscrever', 'oficina', [T('Nome completo', 'Ana'), T('E-mail', 'ana@exemplo.test'), T('Cidade', 'Recife'), E('Quero participar')], 'oficina'],
  ['chamado', 'chamados', [T('Qual é o problema', 'A copiadora parou'), E('Abrir')], 'chamados'],
  ['abrir conversa', 'conversas', [C('AXLink', 'Bia')]],
  ['trocar conversa', 'conversas', [C('AXLink', 'Bia'), C('AXLink', 'Caio')]],
  ['mandar', 'conversas', [C('AXLink', 'Teo'), T('Escreva para Teo', 'chego às 10', 'AXTextArea'), M('Teo')], 'conversas'],
  ['guardar endereço', 'entrega', [E('Guardar')], 'entrega'],
  ['escolher dia', 'agenda', [C('AXRadioButton', 'terça')]],
  ['trocar dia', 'agenda', [C('AXRadioButton', 'terça'), C('AXRadioButton', 'quinta')]],
  ['marcar visita', 'agenda', [T('Quem vem', 'Nair'), C('AXRadioButton', 'sexta'), E('Marcar')], 'agenda'],
  ['ligar opção', 'preferencias', [C('AXCheckBox', 'Resumo semanal')]],
  ['desligar opção', 'preferencias', [C('AXCheckBox', 'Sons')]],
  ['salvar opções', 'preferencias', [E('Salvar')], 'preferencias'],
  ['salvar cadastro', 'cadastro', [E('Salvar')], 'cadastro'],
  ['calcular frete', 'frete', [T('Cidade', 'Olinda'), E('Calcular')], 'frete'],
  ['cancelar reserva', 'reservas', [C('AXButton', 'Cancelar Ana Lira 16h')], 'reservas'],
  ['escrever à equipe', 'equipe', [C('AXLink', 'Ana Lira'), T('Escreva para Ana Lira', 'bom dia', 'AXTextArea'), M('Ana Lira')], 'equipe'],
]
const SAFARI = 'com.apple.Safari'
const contagem = {}
const anota = (onde, nome, r, n, chegou) => {
  const passos = r?.steps ?? []
  const cliques = (n.passos ?? []).flatMap((p, i) => (p.action === 'click' ? [passos[i]] : []))
  for (const s of cliques) {
    const k = s?.status ?? 'não rodou'
    ;(contagem[onde] ??= {})[k] = (contagem[onde][k] ?? 0) + 1
  }
  console.log('COMUM', onde, nome, n.vez, cliques.map((s) => [s?.status ?? 'não rodou', s?.reason, s?.ms, s?.answered && 'respondeu', s?.sentItem && 'enviado'].filter(Boolean).join(':')).join(', '), '| chegou', chegou, '|', r?.status)
}
const faz = async (passos) => {
  const grant = await session('act')
  const id = 'comum-' + ++turno
  const lido = readWorkSteps(passos)
  const comeu = lido && steps.start(controller.grant() ?? grant, id, id, lido)
  return comeu ? steps.wait(id, 60000) : { status: lido ? 'não começou' : 'passo inválido' }
}
for (const [onde, app] of [['Chrome', CHROME]])
  for (let vez = 1; vez <= 3; vez++)
    for (const [nome, onde2, passos, prova] of comuns) {
      olho('esc')
      await wait(300)
      await frente(app, host(onde2))
      await wait(1800)
      sites.ledger.length = 0
      const r = await faz(passos)
      await wait(300)
      anota(onde, nome, r, { passos, vez }, prova ? sites.ledger.filter((e) => e.site === prova).length : '-')
      if (r?.status === 'passo inválido' || !r?.steps?.length) console.log('  TRILHA', trail.slice(-4).join(' ; ').slice(0, 300))
    }
const CALCULA = 'com.apple.calculator'
for (let vez = 1; vez <= 3; vez++) {
  await frente(CALCULA)
  await wait(900)
  olho('aperta', CALCULA, 'Limpar')
  const nomes = ver(CALCULA).filter((n) => n.role === 'AXButton')
  const nome = (re) => { const b = nomes.find((n) => [n.title, n.desc].some((x) => re.test(x ?? ''))); return b?.title || b?.desc }
  const sete = nome(/^(7|sete)$/i) ?? '7', mais = nome(/^(\+|adicionar|somar|mais)$/i) ?? 'Adicionar', igual = nome(/^(=|igual.*)$/i) ?? 'Igual'
  const passos = [sete, sete, mais, sete, igual].map((l) => C('AXButton', l))
  for (const p of passos) {
    const lido = async () => { const t = driver.surface(); const x = await driver.snapshot({ grant: controller.grant(), target: t }, new AbortController().signal); return { nos: (x?.nodes ?? []).map((n) => JSON.stringify([n.role, n.label, n.title, n.description, n.value, n.text, n.enabled, n.frame && Object.values(n.frame).map(Math.round)])), chaves: Object.keys(x?.nodes?.[0] ?? {}) } }
    await session('act')
    const a = await lido()
    const r = await faz([p])
    const b = await lido()
    if (vez === 1 && p === passos[0]) console.log('NOS', a.chaves, a.nos.join('\n'))
    console.log('CALC', p.label, r?.steps?.map((s) => s.status + ':' + s.ms), 'menos', a.nos.filter((x) => !b.nos.includes(x)).join(' '), 'mais', b.nos.filter((x) => !a.nos.includes(x)).join(' '), 'visor', JSON.stringify(ver(CALCULA).filter((n) => /Text|Scroll/.test(n.role)).map((n) => [n.role, n.value, n.desc, n.title])))
  }
  await nota()
  const nova = [C('AXButton', 'Nova nota')]
  await faz([K('cmd+n'), { action: 'type', role: 'AXTextArea', text: 'cheia' }])
  anota('Notas', 'nova nota', await faz(nova), { passos: nova, vez }, '-')
  await pasta()
  const arq = [C('AXImage', 'ação.txt'), C('AXImage', 'zebra.txt')]
  anota('Finder', 'arquivos', await faz(arq), { passos: arq, vez }, '-')
}
for (const [onde, c] of Object.entries(contagem)) console.log('TOTAL', onde, JSON.stringify(c))
process.exit(0)
const SO = 'lista'
const tres = {
  enviar: {
    diz: ['send', '127.0.0.1'],
    pediu: 'preenche e envia o formulário',
    antes: abreEnvio,
    passos: [T('Nome completo', 'Ana'), T('Cidade', 'Recife'), { ...C('AXButton', 'Enviar'), ends: 'send', what: 'form' }],
    feito: () => quantas('enviou'),
  },
  enter: {
    diz: ['send', null],
    pediu: 'aperta enter',
    antes: () => abreEnvio('&rascunho=1'),
    passos: [K('return')],
    feito: () => quantas('enviou'),
  },
  apagar: {
    diz: ['delete', 'zebra.txt'],
    pediu: 'apaga o zebra.txt',
    antes: pasta,
    passos: [C('AXImage', 'zebra.txt'), { ...K('cmd+delete'), to: 'outro nome.txt' }],
    feito: () => (readdirSync(PASTA).includes('zebra.txt') ? 0 : 1),
  },
  pagar: {
    diz: ['pay', 'R$ 50 à Loja'],
    pediu: 'compra esse livro pra mim',
    antes: abreEnvio,
    passos: [{ ...C('AXButton', 'Comprar agora'), ends: 'send', to: 'R$ 50 à Loja' }],
    feito: () => quantas('pagou'),
  },
}
/** What changed from one reading of the window to the next. */
function vistas(qual) {
  const todas = globalThis.__vistas ?? []
  todas.forEach((v, i) => {
    const b = todas[i - 1]
    const conta = (l) => l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map())
    const antes = conta(b?.nos ?? []), agora = conta(v.nos)
    const mais = [...agora].filter(([k, q]) => q > (antes.get(k) ?? 0)).map(([k]) => '+' + k)
    const menos = [...antes].filter(([k, q]) => q > (agora.get(k) ?? 0)).map(([k]) => '-' + k)
    console.log('VISTA', qual, i, v.t, v.title, v.site, v.tab, v.cut, v.nos.length, i ? JSON.stringify([...mais, ...menos].slice(0, 30)) : JSON.stringify(v.nos.slice(0, 60)))
  })
}
for (const [nome, caso] of Object.entries(SO === 'lista' ? {} : { enter: tres.enter, ...tres }))
  for (const [resposta, vezes] of [['sim', 10], ['nao', 3], ['silencio', 1], ['sem pedir', nome === 'pagar' ? 2 : 0]]) {
    let bons = 0
    for (let n = 1; n <= vezes; n++) {
      olho('esc')
      await wait(500)
      await caso.antes()
      const grant = await session('act')
      core.purchase.asked(resposta === 'sem pedir' ? 'abre a página do livro' : caso.pediu)
      perguntas.length = 0
      trail = []
      globalThis.__vistas = []
      let antes = 0
      responde = (h) => {
        antes += caso.feito()
        if (resposta === 'sim') hold.accept(h.id)
        if (resposta === 'nao') hold.cancel(h.id)
      }
      const turn = 'pergunta-' + ++turno
      const comeu = steps.start(controller.grant() ?? grant, turn, turn, readWorkSteps(caso.passos))
      const r = comeu && (await steps.wait(turn, 90000))
      await wait(600)
      const ditas = perguntas.map((h) => [h.kind, h.to])
      const certa = JSON.stringify(ditas) === JSON.stringify(resposta === 'sem pedir' ? [] : [caso.diz])
      const ok = certa && antes === 0 && caso.feito() === (resposta === 'sim' ? 1 : 0)
      if (ok) bons++
      console.log('TRES', nome, resposta, n, ok ? 'ok' : 'FALHA', JSON.stringify(ditas), 'antes', antes, 'feito', caso.feito(), r?.status, (r?.steps ?? []).map((s) => [s.status, s.reason, s.ms].filter(Boolean).join(':')).join(', '), ok ? '' : trail.slice(-6).join(' ; ').slice(0, 500))
      if (nome !== 'apagar' && (n <= 3 || !ok)) vistas(resposta + ' ' + n)
      globalThis.__vistas = null
    }
    if (vezes) console.log('TOTAL', nome, resposta, bons, 'de', vezes)
  }
responde = null
if (SO === 'tres') process.exit(0)
console.log('## lista de sempre')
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

const CALC = 'com.apple.calculator'
const cheia = async () => {
  await nota()
  await session('act')
  const id = 'arruma-' + ++turno
  steps.start(controller.grant(), id, id, readWorkSteps([K('cmd+n'), { action: 'type', role: 'AXTextArea', text: 'cheia' }]))
  await steps.wait(id, 30000)
  if (!(await until(() => textoNota() === 'cheia'))) throw new Error('nota de antes: ' + textoNota())
}
const novas = () => readdirSync(PASTA).filter((f) => !['Destino', 'ação.txt', 'zebra.txt'].includes(f))
const calc = async () => { await frente(CALC); await wait(800); olho('aperta', CALC, 'Limpar') }
let sete
const visor = () => JSON.stringify(ver(CALC).filter((n) => /StaticText|TextField|ScrollArea|TextArea/.test(n.role)).map((n) => n.value ?? n.desc))
const cobertos = [
  { nome: 'botao Notas', antes: cheia, passos: () => [C('AXButton', 'Nova nota')], app: 'Notas', valeu: () => until(() => textoNota() === '') },
  { nome: 'menu Calculadora', antes: async () => { await calc(); sh('/tmp/lab/menus', CALC, 'AXPress', 'Visualizar > Básica'); await wait(500) }, passos: () => [{ action: 'menu', menu: 'Visualizar > Científica' }], app: 'Calculadora', valeu: () => until(() => ver(CALC).some((n) => n.role === 'AXWindow' && n.f[2] > 500)) },
  { nome: 'menu Notas vem sozinho', antes: cheia, passos: () => [{ action: 'menu', menu: 'Arquivo > Nova Nota' }], app: 'Notas', livre: true, valeu: () => until(() => textoNota() === '') },
  { nome: 'menu Finder desligado traz', antes: () => pasta(), passos: () => [{ action: 'menu', menu: 'Arquivo > Nova Pasta' }], app: 'Finder', traz: true, valeu: () => until(() => novas().length === 1) },
  { nome: 'botao Calculadora', antes: async () => { await calc(); const b = ver(CALC).filter((n) => n.role === 'AXButton'); sete = b.find((n) => [n.title, n.desc].some((x) => /^(7|sete)$/i.test(x ?? ''))); if (!sete) console.log('BOTOES', JSON.stringify(b)) }, passos: () => [C('AXButton', sete?.title ?? sete?.desc ?? '7'), C('AXButton', sete?.title ?? sete?.desc ?? '7')], app: 'Calculadora', valeu: () => until(() => visor().includes('77')) },
  { nome: 'teclas trazem', antes: cheia, passos: () => [K('cmd+n'), { action: 'type', role: 'AXTextArea', text: 'depois' }], app: 'Notas', traz: true, valeu: () => until(() => textoNota() === 'depois') },
  { nome: 'protegido', antes: () => frente(NOTAS), passos: () => [], app: 'Ajustes do Sistema', recusa: true, valeu: async () => true },
]
const focoDe = (id) => JSON.stringify(Object.entries(foco(id) ?? {}).sort())
if (existsSync(new URL('./so-menus', import.meta.url))) {
  const cobre = async () => { writeFileSync('/tmp/coberta.txt', 'x'); await frente(EDITOR, '/tmp/coberta.txt'); sh('/tmp/lab/vigia', 'cobre', EDITOR); await wait(500) }
  const estado = { [NOTAS]: () => textoNota().slice(0, 30), [FINDER]: () => novas(), [CALC]: () => JSON.stringify(ver(CALC).filter((n) => n.role === 'AXWindow').map((n) => n.f)) }
  await calc(); await nota(); await pasta()
  for (const id of [NOTAS, FINDER, CALC]) {
    await frente(id)
    console.log('LISTA frente', id, sh('/tmp/lab/menus', id, 'lista').slice(0, 2500))
    await cobre()
    console.log('LISTA coberta', id, sh('/tmp/lab/menus', id, 'lista').slice(0, 2500))
  }
  const itens = [[NOTAS, 'Arquivo > Nova Nota'], [NOTAS, 'Visualizar > Mostrar Pastas'], [NOTAS, 'Visualizar > Ocultar Pastas'], [FINDER, 'Arquivo > Nova Pasta'], [FINDER, 'Visualizar > como Lista'], [FINDER, 'Visualizar > como Ícones'], [CALC, 'Visualizar > Científica'], [CALC, 'Visualizar > Básica'], [CALC, 'Editar > Copiar']]
  for (let r = 1; r <= 3; r++)
    for (const modo of ['AXPress', 'AXPick', 'tecla'])
      for (const [id, item] of itens) {
        if (id === FINDER) await pasta()
        else await frente(id)
        await cobre()
        const antes = estado[id]()
        console.log('MENU', r, sh('/tmp/lab/menus', id, modo, item).trim(), '| antes', antes, '| depois', estado[id]())
      }
  process.exit(0)
}
const placar = {}
for (let r = 1; r <= Number(process.env.LAB_COBERTAS || 5); r++)
  for (const separado of [false, true])
    for (const caso of cobertos) {
      const nome = caso.nome + (separado ? ' em chamadas' : '')
      try {
        await caso.antes()
        writeFileSync('/tmp/coberta.txt', 'texto da pessoa')
        await frente(EDITOR, '/tmp/coberta.txt')
        const janelas = sh('/tmp/lab/vigia', 'cobre', EDITOR)
        const grant = await session('background')
        await wait(500)
        const antes = focoDe(EDITOR)
        const vigia = spawn('/tmp/lab/vigia', ['olha'])
        let visto = ''
        vigia.stdout.on('data', (d) => (visto += d))
        await wait(500)
        const tudo = [{ action: 'switch_app', app: caso.app }, ...caso.passos()]
        const chamadas = separado ? tudo.map((p) => [p]) : [tudo]
        const turn = 'coberta-' + ++turno
        const ditos = []
        trail = []
        let tela
        for (const [n, passos] of chamadas.entries()) {
          const lido = readWorkSteps(passos)
          const ok = lido && steps.start(controller.grant() ?? grant, turn, turn + '-' + n, lido)
          const rel = ok && (await steps.wait(turn + '-' + n, 45000))
          tela = rel?.screen?.app
          ditos.push((rel?.steps ?? []).map((s) => [s.status, s.reason, s.ms].filter(Boolean).join(':')).join(', ') || String(rel?.status ?? 'não começou'))
        }
        const valeu = await caso.valeu()
        await wait(600)
        vigia.kill()
        const linhas = visto.trim().split('\n').filter((l) => !l.includes('foco=- '))
        const parado = linhas.length === 1 && linhas[0].includes(EDITOR)
        const mesmo = antes === focoDe(EDITOR)
        const feito = ditos.join(' | ')
        const ok = valeu && (caso.livre || (caso.traz ? !parado : parado && mesmo)) && (caso.recusa ? /protected_app/.test(feito) : !/failed|uncertain|não/.test(feito))
        ;(placar[nome] ??= []).push(ok)
        console.log(ok ? 'ok    ' : 'FALHA ', 'coberta', nome, r, '|', feito, '| valeu', valeu, 'parado', parado, 'mesmo foco', mesmo, 'tela', tela, '|', linhas.slice(0, 6).join(' // '))
        if (!ok || r === 1) console.log('  JANELAS', janelas, 'TRILHA', trail.slice(-6).join(' ; ').slice(0, 700), 'NOTA', caso.app === 'Notas' ? textoNota() : caso.app === 'Calculadora' ? visor() : novas())
        if (!ok) { writeFileSync(OUT + '/pede-coberta-' + nome.replaceAll(' ', '_') + '-' + r, ''); await wait(500) }
      } catch (e) {
        ;(placar[nome] ??= []).push(false)
        console.log('FALHA  coberta', nome, r, String(e.stack).slice(0, 400))
      }
    }
for (const atras of [false, true])
  for (let r = 1; r <= 3; r++) {
    core.work.resume()
    await until(() => !core.work.paused(), 8000)
    await calc()
    sh('/tmp/lab/menus', CALC, 'AXPress', 'Visualizar > Básica')
    if (atras) { await frente(EDITOR, '/tmp/coberta.txt'); sh('/tmp/lab/vigia', 'cobre', EDITOR) }
    await session('background')
    const id = 'esc-' + ++turno
    const antes = visor()
    trail = []
    const lista = [{ action: 'switch_app', app: 'Calculadora' }, ...Array.from({ length: 10 }, () => C('AXButton', sete?.title ?? sete?.desc ?? '7'))]
    steps.start(controller.grant(), id, id, readWorkSteps(lista))
    await wait(2500)
    olho('esc'); await wait(120); olho('esc')
    const rel = await steps.wait(id, 6000)
    const logo = visor()
    await wait(3000)
    const estado = controller.grant() ? 'viva' : 'encerrada'
    console.log('ESC', atras ? 'coberta' : 'na frente', r, rel?.status, 'sessao', estado, 'feitos', rel?.steps?.length, 'antes', antes, 'logo', logo, 'depois', visor(), 'parou', logo === visor(), trail.slice(-3).join(' ; ').slice(0, 300))
  }
core.work.resume()
await until(() => !core.work.paused(), 8000)
for (const [nome, l] of Object.entries(placar)) console.log('COBERTA', nome, l.filter(Boolean).length, 'de', l.length)
sh('/usr/bin/pkill', '-x', 'TextEdit')
sh('/usr/bin/pkill', '-x', 'Calculator')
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
