// Disposable proof, never merged: the one conversation of a shared project with three people, each
// in their own app with their own computer, Claude Code, key and simulated AI, on a server and a
// database on this machine.
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { bench, desktop, reporter, until, wait } from './bancada.mjs'
import { asked, model } from './modelo.mjs'

const { values } = parseArgs({
  options: { saida: { type: 'string' }, rodadas: { type: 'string' } },
})
const out = resolve(values.saida)
const say = reporter(out)
const WORDS = ['tangerina', 'bergamota']
const PROJECT = 'Loja Aurora'
const results = []
let failures = 0
const check = (name, ok, extra = '') => {
  if (!ok) failures++
  results.push({ name, ok, extra })
  say(ok ? 'PASSOU' : 'FALHOU', name, extra)
  writeFileSync(join(out, 'resultado.json'), JSON.stringify(results, null, 1))
}

const dictionary = (locale) =>
  JSON.parse(readFileSync(join(desktop, `src/i18n/locales/${locale}.json`), 'utf8'))
let texts = {}
const L = (key, values = {}) =>
  (texts[key] ?? key).replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all)

const person = (name, port, agent) => ({
  name,
  key: name.toLowerCase(),
  email: `${name.toLowerCase()}@example.com`,
  port,
  agent,
  apiKey: `chave-falsa-de-${name.toLowerCase()}-000`,
  cited: false,
})
const ana = person('Ana', 31992, 'Clara')
const bia = person('Bia', 31993, 'Otto')
const caio = person('Caio', 31994)
const everyone = [ana, bia, caio]

let b
let team
let projectId
const talkPath = () => `/teams/${team}/mexerica-projects/${projectId}/talk`
const readTalk = (p) => p.api('GET', talkPath())

const shot = async (p, name) => {
  await p.page.bringToFront()
  await p.page
    .screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
    .catch((e) => say('sem imagem', name, String(e).slice(0, 100)))
}
const seen = (p, text, ms = 25_000) =>
  p.page
    .bringToFront()
    .then(() => p.page.getByText(text).first().waitFor({ timeout: ms }))
    .then(
      () => true,
      () => false,
    )
const button = (p, name) => p.page.getByRole('button', { name, exact: true }).last()
const dismiss = async (p) => {
  for (const name of ['Explorar sem conectar IA', 'Não usar', 'Agora não', 'Dispensar']) {
    const it = p.page.getByRole('button', { name, exact: true }).first()
    if (await it.isVisible().catch(() => false)) {
      await it.click()
      await wait(2000)
    }
  }
}
const box = (p) => p.page.locator('textarea.project-talk-input')
const openTalk = async (p, reload = false) => {
  await p.page.bringToFront()
  if (reload) {
    await p.page.reload()
    await wait(6000)
  }
  await dismiss(p)
  for (let i = 0; i < 6; i++) {
    if (
      await box(p)
        .isVisible()
        .catch(() => false)
    )
      return
    // From the sidebar when it is open; otherwise back through where the app has been.
    const named = await p.page
      .getByText(PROJECT, { exact: true })
      .first()
      .click({ timeout: 2000 })
      .then(
        () => true,
        () => false,
      )
    await wait(1500)
    if (
      await box(p)
        .isVisible()
        .catch(() => false)
    )
      return
    if (!named || i)
      await p.page
        .getByRole('button', { name: L('Back'), exact: true })
        .first()
        .click({ timeout: 3000 })
        .catch(() => {})
    await wait(1500)
  }
  await box(p).waitFor()
}

const setupAi = async (p) => {
  const call = (f, ...args) =>
    p.page.evaluate(
      ([f, args]) =>
        window.api[f](...args)
          .then((y) => (typeof y === 'string' ? y.slice(0, 300) : 'ok'))
          .catch((e) => 'E ' + e.message),
      [f, args],
    )
  await call('localRuntimeAdopt', 'claude-code')
  const set = await call('localRuntimeSetCustomProvider', 'claude-code', {
    baseUrl: p.fake,
    models: ['modelo-de-teste'],
    apiKey: p.apiKey,
  })
  let adopted
  for (let i = 0; i < 8 && (adopted = await call('localRuntimeAdopt', 'claude-code')) !== 'ok'; i++)
    await wait(4000)
  say(p.name, 'Claude Code:', adopted, '| IA propria:', set)
  p.runtime = await until(
    `computador de ${p.name} ligado`,
    async () =>
      (await p.api('GET', `/teams/${team}/agent-runtimes`)).runtimes.find(
        (r) =>
          r.provider === 'claude-code' &&
          r.local?.online &&
          r.local.signedIn !== false &&
          !r.local.shared,
      ),
    180_000,
  )
}

const cite = async (p, typed) => {
  await p.page.keyboard.type('@' + typed)
  await wait(900)
  await p.page.keyboard.press('Enter')
  await wait(400)
}
const write = async (p, cites, text) => {
  await openTalk(p)
  await box(p).click()
  await p.page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await p.page.keyboard.press('Backspace')
  for (const c of cites) await cite(p, c === 'P' ? 'Agente' : p.agent)
  await p.page.keyboard.type(text)
  await wait(500)
}

const names = (list) => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(list)
const questions = new Map()

/** Sends through the app, then waits until every run of it is over. */
async function send(p, n, cites) {
  const id = String(n).padStart(2, '0')
  await write(p, cites, `${cites.length ? '' : ''}pergunta-${id} de ${p.name}: como vai a loja?`)
  const shown = cites.length
    ? cites.map((c) => (c === 'P' ? L('Bot of the project') : p.agent))
    : [L('Bot of the project')]
  const who = L('Who answers: {name}', { name: L('{names}, on your AI', { names: names(shown) }) })
  const line = (await p.page.locator('.project-talk-composer').innerText()).replace(/\s+/g, ' ')
  const first = cites.includes('M') && !p.cited
  await button(p, L('Send')).click()
  await wait(700)
  const dialog = await button(p, L('Got it, send'))
    .isVisible()
    .catch(() => false)
  if (dialog) {
    if (first) await shot(p, `aviso-primeira-citacao-${p.key}`)
    await button(p, L('Got it, send')).click()
  }
  if (cites.includes('M')) p.cited = true
  const agents = cites.length ? cites.map((c) => (c === 'P' ? 'projeto' : p.agent)) : ['projeto']
  questions.set(id, { p, agents })
  const message = await until(
    `mensagem ${id} na conversa`,
    async () =>
      (await readTalk(p)).messages.find((m) => m.text.includes(`pergunta-${id} `) && !m.agentId),
    30_000,
  )
  await until(
    `respostas ${id}`,
    async () => {
      const runs = (await readTalk(p)).runs.filter((r) => r.messageId === message.id)
      return runs.length === agents.length && runs.every((r) => r.state !== 'running')
    },
    180_000,
  ).catch((e) => say(String(e.message).slice(0, 200)))
  return { id, line, who, first, dialog, message }
}

/** The intended Agents answered, each once, on the sender's AI and nowhere else. */
async function verify(id, extra = {}) {
  const { p, agents } = questions.get(id)
  const talk = await readTalk(p)
  const message = talk.messages.find((m) => m.text.includes(`pergunta-${id} `) && !m.agentId)
  const replies = talk.messages.filter((m) => m.agentId && m.text.includes(`resposta-${id} `))
  const calls = asked.filter(
    (a) => a.n === id && a.talk && a.method === 'POST' && !a.path.endsWith('count_tokens'),
  )
  const foreign = asked.filter((a) => a.n === id && (a.person !== p.name || a.key !== p.apiKey))
  const states = talk.runs.filter((r) => r.messageId === message?.id).map((r) => r.state)
  const want = [...agents].sort().join()
  const problems = [
    calls
      .map((c) => c.agent)
      .sort()
      .join() !== want && `chamados ${calls.map((c) => `${c.agent}@${c.person}`).join()}`,
    replies
      .map((r) => /de (\S+) na IA/.exec(r.text)?.[1])
      .sort()
      .join() !== want && `respostas ${JSON.stringify(replies.map((r) => r.text))}`,
    replies.some((r) => !r.text.includes(`na IA de ${p.name}.`)) && 'resposta de outra IA',
    foreign.length && `pedidos em outra conta: ${JSON.stringify(foreign)}`,
    calls.some((c) => c.tools) && 'pedido com ferramentas',
    extra.word &&
      replies.some((r) => !r.text.includes(extra.word)) &&
      `sem a palavra ${extra.word}`,
    states.some((s) => s !== 'done') && `estados ${states}`,
  ].filter(Boolean)
  check(
    `mensagem ${id} de ${p.name} [${agents.join(' e ')}]`,
    !problems.length,
    problems.join(' | ') || `1 pedido por Agente na IA de ${p.name}, 0 nas outras`,
  )
}

const turn = async (...group) => {
  const sent = await Promise.all(group.map(([p, n, cites]) => send(p, n, cites)))
  for (const s of sent) {
    await verify(s.id, { word: WORDS[0] })
    check(
      `mensagem ${s.id}: linha Quem responde`,
      s.line.includes(s.who),
      s.line.includes(s.who) ? '' : `${s.line} | esperado ${s.who}`,
    )
    if (s.first || s.dialog)
      check(
        `mensagem ${s.id}: aviso da primeira citacao ${s.first ? 'aparece' : 'nao repete'}`,
        s.first === s.dialog,
      )
  }
}

/** The same screen in light, dark and Urdu, and back. */
async function gallery(p, label) {
  for (const [variant, locale, theme] of [
    ['claro', 'pt-BR', 'light'],
    ['escuro', 'pt-BR', 'dark'],
    ['urdu', 'ur', 'light'],
  ]) {
    await p.page.evaluate(
      ([l, t]) => {
        localStorage.setItem('nuphos.locale', l)
        localStorage.setItem('atlas.theme', t)
      },
      [locale, theme],
    )
    try {
      await openTalk(p, true)
      await wait(2000)
      await shot(p, `${label}-${variant}`)
      const state = await p.page.evaluate(() => ({
        dir: document.documentElement.dir,
        over: document.documentElement.scrollWidth - window.innerWidth,
      }))
      check(
        `tela ${label} ${variant}`,
        state.dir === (locale === 'ur' ? 'rtl' : 'ltr') && state.over <= 0,
        JSON.stringify(state),
      )
    } catch (e) {
      check(`tela ${label} ${variant}`, false, String(e).slice(0, 300))
    }
  }
  await p.page.evaluate(() => {
    localStorage.setItem('nuphos.locale', 'pt-BR')
    localStorage.setItem('atlas.theme', 'light')
  })
  await openTalk(p, true)
}

const openSettings = async (p) => {
  await openTalk(p)
  await button(p, L('Project settings')).click()
  await p.page.getByText(L('Who sees it'), { exact: true }).first().waitFor()
  await wait(1500)
}
const project = async () =>
  (await ana.api('GET', `/teams/${team}/mexerica-projects`)).projects.find(
    (x) => x.id === projectId,
  )
const noneAsked = (id) => !asked.some((a) => a.n === id)

try {
  const log = join(out, 'pedidos.jsonl')
  for (const p of everyone) p.fake = await model({ person: p.name, words: WORDS, log })
  b = await bench(out, say)
  await b.startServer('ligado', { talk: true })
  // Read only now: the workflow checks out little of the repository until the bench completes it.
  texts = dictionary('pt-BR')

  for (const p of everyone) {
    Object.assign(p, await b.signIn(p.email))
    await p
      .api('PATCH', '/auth/me', { name: p.name, username: p.key, avatarURL: '' })
      .catch((e) => say('sem nome', String(e.message).slice(0, 200)))
    p.id = (await p.api('GET', '/auth/me')).id
  }
  team = (await ana.api('POST', '/teams', { name: 'Loja Piloto' })).team.id
  for (const p of [bia, caio]) {
    await ana.api('POST', `/teams/${team}/invitations`, { inviteeEmail: p.email })
    const invitation = (await p.api('GET', '/invitations')).invitations[0]
    await p.api('POST', `/invitations/${invitation.id}/accept`)
  }
  say('equipe com tres pessoas')
  for (const p of everyone) Object.assign(p, await b.openApp(p))
  for (const p of everyone) await dismiss(p)
  for (const p of [ana, bia]) await setupAi(p)
  for (const p of [ana, bia])
    p.bot = (
      await p.api('POST', `/agent/bots?teamId=${team}`, { title: p.agent, runtimeId: p.runtime.id })
    ).sessionId
  const made = await ana.api('POST', `/teams/${team}/mexerica-projects`, {
    name: PROJECT,
    repos: [],
    instructions: `Termine toda resposta com a palavra ${WORDS[0]}.`,
    visibility: 'members',
    memberIds: [bia.id],
  })
  projectId = (made.project ?? made).id
  for (const p of [ana, bia]) await openTalk(p, true)
  await shot(ana, 'conversa-vazia')

  await turn([ana, 1, []])
  await turn([bia, 2, ['M']])
  await turn([ana, 3, ['P', 'M']])

  // Adding a person: confirmed on the settings page, then a line in the conversation.
  await openSettings(ana)
  await ana.page.locator('label', { hasText: 'Caio' }).getByRole('checkbox').click()
  await button(ana, L('Save')).click()
  const asks = await seen(ana, L('Add {name}?', { name: 'Caio' }), 5000)
  await shot(ana, 'aviso-adicionar-pessoa')
  check(
    'adicionar pessoa: pede confirmacao e nada muda antes',
    asks && !(await project()).memberIds.includes(caio.id),
  )
  await button(ana, L('Add')).click()
  await until('Caio no projeto', async () => (await project()).memberIds.includes(caio.id))
  await openTalk(caio, true)
  check(
    'adicionar pessoa: linha de entrada e conversa anterior',
    (await seen(caio, L('{name} joined and can read the whole conversation.', { name: 'Caio' }))) &&
      (await seen(caio, 'pergunta-01')),
  )
  await gallery(caio, 'entrou')

  // Caio has no AI on his computer yet.
  await write(caio, [], 'pergunta-90 de Caio: sem IA')
  await button(caio, L('Send')).click()
  const noAi = await seen(caio, L('Choose an AI on your computer for Agents to answer.'))
  const noAiRuns = (await readTalk(caio)).runs.map((r) => r.state)
  check(
    'sem IA: aviso, nenhum pedido a IA alguma',
    noAi && noAiRuns.join() === 'no_ai' && noneAsked('90'),
    noAiRuns.join(),
  )
  await gallery(caio, 'sem-ia')
  await button(caio, L('Choose AI')).click()
  await wait(3000)
  await shot(caio, 'sem-ia-escolher-ia')
  check(
    'sem IA: Escolher IA abre as configuracoes',
    !(await box(caio)
      .isVisible()
      .catch(() => false)),
  )
  await setupAi(caio)
  await openTalk(caio, true)

  await turn([caio, 4, []])
  await turn([caio, 5, ['P']])
  await turn([ana, 6, ['M']])
  await turn([bia, 7, []])
  await turn([ana, 8, []], [bia, 9, ['M']])
  await turn([bia, 10, ['P', 'M']])
  await turn([caio, 11, []])
  await turn([ana, 12, ['P', 'M']], [caio, 13, ['P']])
  await turn([bia, 14, []])
  await turn([ana, 15, ['M']])
  await turn([caio, 16, []])
  await turn([bia, 17, ['M']], [caio, 18, ['P']])
  await turn([ana, 19, ['P']])
  await turn([bia, 20, ['P', 'M']])

  for (const p of everyone) await openTalk(p, true)
  const theirs = await seen(caio, L('on {name}’s AI', { name: 'Ana' }))
  const mine = await seen(ana, L('on your AI'))
  check('conversa: cada resposta diz em que IA rodou', theirs && mine)
  await write(ana, [], '@')
  await wait(1000)
  await shot(ana, 'menu-citar')
  const offered = await ana.page.getByRole('option').allInnerTexts()
  check(
    'so os proprios Agentes aparecem para citar',
    offered.some((t) => t.includes('Clara')) && !offered.some((t) => t.includes('Otto')),
    offered.join(', '),
  )
  await gallery(ana, 'conversa')

  // Bia's computer off: her message is sent from another signed-in session of hers.
  await bia.close()
  await until(
    'computador de Bia desligado',
    async () =>
      !(await bia.api('GET', `/teams/${team}/agent-runtimes`)).runtimes.some(
        (r) => r.id === bia.runtime.id && r.local?.online,
      ),
    120_000,
  )
  const messageId = randomUUID()
  await bia.api('POST', talkPath(), {
    messageId,
    text: '@Otto pergunta-91 de Bia: desligado',
    agentIds: [bia.bot],
  })
  questions.set('91', { p: bia, agents: ['Otto'] })
  const state = () =>
    readTalk(bia).then((t) => t.runs.find((r) => r.messageId === messageId)?.state)
  await until('execucao sem computador', async () => (await state()) !== 'running', 60_000)
  check(
    'computador desligado: ninguem responde e nenhum pedido sai',
    (await state()) === 'no_computer' && noneAsked('91'),
    await state(),
  )
  Object.assign(bia, await b.openApp(bia))
  await setupAi(bia)
  await openTalk(bia, true)
  check(
    'computador desligado: aviso com Pedir de novo',
    (await seen(bia, L('Nobody answered: your computer is off.'))) &&
      (await button(bia, L('Ask again')).isVisible()),
  )
  await gallery(bia, 'desligado')
  await button(bia, L('Ask again')).click()
  await until('resposta ao pedir de novo', async () => (await state()) === 'done', 180_000).catch(
    (e) => say(String(e.message).slice(0, 200)),
  )
  await verify('91', { word: WORDS[0] })

  // Instructions changed: the others are told, and the next answer follows the new ones.
  await openSettings(ana)
  await ana.page
    .locator('textarea')
    .filter({ hasText: WORDS[0] })
    .fill(`Termine toda resposta com a palavra ${WORDS[1]}.`)
  await button(ana, L('Save')).click()
  await until('Instrucoes salvas', async () => (await project()).instructions.includes(WORDS[1]))
  await openTalk(bia, true)
  const told = await seen(
    bia,
    new RegExp(
      L('{name} changed the project’s Instructions today at {time}.', {
        name: 'Ana',
        time: '\\d\\d:\\d\\d',
      }).replace(/\./g, '\\.'),
    ),
  )
  check('Instrucoes mudadas: aviso com quem e quando', told)
  await gallery(bia, 'instrucoes')
  const changed = await send(bia, 92, [])
  await verify(changed.id, { word: WORDS[1] })

  // Removing a person: they stop reading and sending.
  await write(bia, [], 'pergunta-93 de Bia: depois de sair')
  await openSettings(ana)
  await ana.page.locator('label', { hasText: 'Bia' }).getByRole('checkbox').click()
  await button(ana, L('Save')).click()
  await until('Bia fora do projeto', async () => !(await project()).memberIds.includes(bia.id))
  await bia.page.bringToFront()
  await button(bia, L('Send'))
    .click({ timeout: 5000 })
    .catch(() => say('o botao de enviar ja saiu da tela de Bia'))
  await wait(3000)
  await shot(bia, 'removida')
  const read = await bia.ask('GET', talkPath())
  const sent = await bia.ask('POST', talkPath(), {
    messageId: randomUUID(),
    text: 'pergunta-93 de Bia: outra sessao',
    agentIds: ['project'],
  })
  const kept = (await readTalk(ana)).messages.some((m) => m.text.includes('pergunta-93'))
  check(
    'pessoa removida: nao le nem envia',
    read.status === 404 && sent.status === 404 && !kept && noneAsked('93'),
    `ler ${read.status}, enviar ${sent.status}`,
  )
  await openTalk(bia, true).catch(() => {})
  await shot(bia, 'removida-depois')
  check(
    'pessoa removida: o projeto sai do app dela',
    !(await bia.page
      .getByText(PROJECT, { exact: true })
      .first()
      .isVisible()
      .catch(() => false)),
  )

  // Opening to the whole team is confirmed too, and leaves a line.
  await openTalk(ana, true)
  await openSettings(ana)
  await ana.page.getByLabel(L('Who sees it'), { exact: true }).first().click()
  await ana.page.getByRole('option', { name: L('Everyone in the team'), exact: true }).click()
  await button(ana, L('Save')).click()
  const warned = await seen(ana, L('Open to the whole team?'), 5000)
  await shot(ana, 'aviso-abrir-para-a-equipe')
  check(
    'abrir para a equipe: pede confirmacao e nada muda antes',
    warned && (await project()).visibility === 'members',
  )
  await button(ana, L('Open to the team')).click()
  await until('aberto para a equipe', async () => (await project()).visibility === 'team')
  await openTalk(ana, true)
  check(
    'abrir para a equipe: linha na conversa',
    await seen(ana, L('The whole team can now read the whole conversation.')),
  )
  await gallery(ana, 'aberto')

  // At the end, over everything that reached every simulated AI.
  const posts = asked.filter(
    (a) => a.method === 'POST' && !a.path.endsWith('count_tokens') && a.talk,
  )
  const expected = [...questions.values()].reduce((sum, q) => sum + q.agents.length, 0)
  const wrong = asked.filter(
    (a) =>
      a.n && (a.person !== questions.get(a.n)?.p.name || a.key !== questions.get(a.n)?.p.apiKey),
  )
  const wrongKey = asked.filter(
    (a) => a.method === 'POST' && a.key !== everyone.find((p) => p.name === a.person).apiKey,
  )
  check(
    'total: um pedido por Agente citado, nenhum em conta alheia',
    posts.length === expected && !wrong.length && !wrongKey.length,
    `${posts.length} de ${expected} pedidos; ${wrong.length} em conta alheia; ${wrongKey.length} com chave alheia`,
  )
} catch (e) {
  check('roteiro ate o fim', false, String(e?.stack ?? e).slice(0, 1500))
  for (const p of everyone)
    if (p.page) {
      await shot(p, `falha-${p.key}`)
      writeFileSync(
        join(out, `falha-${p.key}.txt`),
        await p.page
          .locator('body')
          .innerText()
          .catch(() => ''),
      )
    }
}
// With the switch off, and against the production server, the app is as it was before.
const PRODUCTION = '5ca6ca51623015dbbde0e2fd0244327200ea954e'
const talkTraces = async (p) =>
  (await p.page
    .locator('.project-talk, .project-talk-notice, textarea.project-talk-input')
    .count()) +
  (await p.page.getByRole('button', { name: L('Back to the conversation'), exact: true }).count())

/** Reaches a project from wherever the app is, until `ready` shows. */
const goTo = async (p, name, ready) => {
  await p.page.bringToFront()
  await p.page.reload()
  await wait(6000)
  await dismiss(p)
  for (let i = 0; i < 6; i++) {
    const named = await p.page
      .getByText(name, { exact: true })
      .first()
      .click({ timeout: 2000 })
      .then(
        () => true,
        () => false,
      )
    await wait(2500)
    if (await ready.isVisible().catch(() => false)) return
    if (!named || i)
      await p.page
        .getByRole('button', { name: L('Back'), exact: true })
        .first()
        .click({ timeout: 3000 })
        .catch(() => {})
    await wait(1500)
  }
  await ready.waitFor()
}

async function off(label, from, port) {
  const who = (name, at, agent) => ({
    ...person(name, at, agent),
    key: `${name.toLowerCase()}-${label}`,
  })
  const owner = who('Ana', port)
  const other = who('Bia', port + 1)
  owner.email = `ana-${label}@example.com`
  other.email = `bia-${label}@example.com`
  owner.fake = ana.fake
  owner.apiKey = ana.apiKey
  try {
    await b.startServer(label, from ? { from } : {})
    for (const p of [owner, other]) {
      Object.assign(p, await b.signIn(p.email))
      await p
        .api('PATCH', '/auth/me', { name: p.name, username: p.name.toLowerCase(), avatarURL: '' })
        .catch(() => say('sem nome'))
      p.id = (await p.api('GET', '/auth/me')).id
    }
    team = (await owner.api('POST', '/teams', { name: 'Loja Piloto' })).team.id
    await owner.api('POST', `/teams/${team}/invitations`, { inviteeEmail: other.email })
    await other.api(
      'POST',
      `/invitations/${(await other.api('GET', '/invitations')).invitations[0].id}/accept`,
    )
    Object.assign(owner, await b.openApp(owner))
    await dismiss(owner)
    await setupAi(owner)
    const base = `/teams/${team}/mexerica-projects`
    const create = async (name, visibility) => {
      const made = await owner.api('POST', base, {
        name,
        repos: [],
        instructions: '',
        visibility,
        memberIds: [],
      })
      return (made.project ?? made).id
    }
    const shared = await create(PROJECT, 'members')
    const saved = async () => (await owner.api('GET', base)).projects.find((x) => x.id === shared)
    const groups = owner.page.locator('.projects-head h1', { hasText: PROJECT })
    const dialog = () => owner.page.getByRole('alertdialog').count()

    await goTo(owner, PROJECT, groups)
    await shot(owner, `${label}-projeto-compartilhado`)
    check(`${label}: projeto compartilhado abre como antes`, (await talkTraces(owner)) === 0)
    const talk = await owner.ask('GET', `${base}/${shared}/talk`)
    check(
      `${label}: a conversa de equipe nao existe no servidor`,
      talk.status === 404,
      String(talk.status),
    )

    // Without the conversation there is no button for it here: the app opens its own address.
    const settings = async () => {
      await goTo(owner, PROJECT, groups)
      await owner.page.evaluate(
        (href) => window.dispatchEvent(new CustomEvent('nuphos:open-in-app', { detail: href })),
        `/teams/${team}/projects/settings/${shared}`,
      )
      await owner.page.getByText(L('Who sees it'), { exact: true }).first().waitFor()
      await wait(1500)
    }
    await settings()
    await owner.page.locator('label', { hasText: 'Bia' }).getByRole('checkbox').click()
    await button(owner, L('Save')).click()
    await wait(1500)
    const askedAdd = await dialog()
    await shot(owner, `${label}-adicionar-pessoa`)
    await until(
      'Bia no projeto',
      async () => (await saved()).memberIds.includes(other.id),
      20_000,
    ).catch(() => {})
    check(
      `${label}: adicionar pessoa salva sem dialogo novo`,
      !askedAdd && (await saved()).memberIds.includes(other.id),
    )

    await settings()
    await owner.page.getByLabel(L('Who sees it'), { exact: true }).first().click()
    await owner.page.getByRole('option', { name: L('Everyone in the team'), exact: true }).click()
    await button(owner, L('Save')).click()
    await wait(1500)
    const askedOpen = await dialog()
    await shot(owner, `${label}-abrir-para-a-equipe`)
    await until(
      'aberto para a equipe',
      async () => (await saved()).visibility === 'team',
      20_000,
    ).catch(() => {})
    check(
      `${label}: abrir para a equipe salva sem dialogo novo`,
      !askedOpen && (await saved()).visibility === 'team',
    )
    await goTo(owner, PROJECT, groups)
    check(`${label}: nada da tela nova depois de salvar`, (await talkTraces(owner)) === 0)

    const own = await create('Caderno da Ana', 'private')
    const bot = (await owner.api('POST', `${base}/${own}/bot`, {})).sessionId
    await owner.api('POST', `/agent/conversations/${bot}/runtime?teamId=${team}`, {
      teamId: team,
      runtimeId: owner.runtime.id,
    })
    const input = owner.page.getByRole('textbox').last()
    await goTo(owner, 'Caderno da Ana', input)
    const n = label === 'producao' ? '96' : '95'
    await input.click()
    await owner.page.keyboard.type(`pergunta-${n} de Ana: conversa particular`)
    await button(owner, L('Send')).click()
    const answered = await seen(owner, `resposta-${n} na conversa particular de Ana.`, 120_000)
    // A turn that goes on after its answer would still be there now.
    await wait(10_000)
    const idle = (await owner.page.getByText('Respondendo').count()) === 0
    await shot(owner, `${label}-projeto-particular`)
    check(
      `${label}: a conversa do projeto particular funciona`,
      answered && idle && (await talkTraces(owner)) === 0,
      `respondeu ${answered}, parado ${idle}`,
    )
  } catch (e) {
    check(`${label}: roteiro ate o fim`, false, String(e?.stack ?? e).slice(0, 1500))
    if (owner.page) {
      await shot(owner, `falha-${owner.key}`)
      writeFileSync(
        join(out, `falha-${owner.key}.txt`),
        await owner.page
          .locator('body')
          .innerText()
          .catch(() => ''),
      )
    }
  } finally {
    await owner.close?.()
  }
}

if (b) {
  for (const p of everyone) await p.close?.()
  await off('desligado', undefined, 31995)
  try {
    await off('producao', await b.checkout(PRODUCTION), 31997)
  } catch (e) {
    check('producao: servidor do commit de producao', false, String(e?.stack ?? e).slice(0, 800))
  }
}

const numbered = results.filter((r) => /^mensagem (0\d|1\d|20) de /.test(r.name))
say(
  `MENSAGENS ${numbered.filter((r) => r.ok).length} de 20 | conferencias ${results.filter((r) => r.ok).length} de ${results.length}`,
)
await b?.stop()
process.exit(failures ? 1 : 0)
