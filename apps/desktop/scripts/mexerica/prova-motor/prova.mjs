// Disposable proof, never merged: the app on this machine, a server and a database here, Claude Code
// with a simulated AI. 20 requests to change files, saving only what stays ticked; 20 improper
// attempts, all refused; the person's folder untouched until they bring the files.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { bench, desktop, reporter, until, wait } from './bancada.mjs'
import { model, offered, plans, results } from './modelo.mjs'

const { values } = parseArgs({
  options: { saida: { type: 'string' }, rodadas: { type: 'string' } },
})
const out = resolve(values.saida)
const say = reporter(out)
const checks = []
let failures = 0
const check = (name, ok, extra = '') => {
  if (!ok) failures++
  checks.push({ name, ok, extra })
  say(ok ? 'PASSOU' : 'FALHOU', name, extra)
  writeFileSync(join(out, 'resultado.json'), JSON.stringify(checks, null, 1))
}
let texts = {}
const dictionary = (locale) =>
  JSON.parse(readFileSync(join(desktop, `src/i18n/locales/${locale}.json`), 'utf8'))
const L = (key, values = {}) =>
  (texts[key] ?? key).replace(/\{(\w+)\}/g, (all, k) => values[k] ?? all)
const PROJECT = 'Loja Aurora'
const REPO = 'acme/loja'
const win = process.platform === 'win32'

let b
let team
let projectId
let ana
let folder
let casa

const button = (name) => ana.page.getByRole('button', { name, exact: true }).last()
const box = () => ana.page.locator('textarea.project-talk-input')
const visible = (locator) => locator.isVisible().catch(() => false)
const shot = async (name) => {
  await ana.page.bringToFront()
  await ana.page
    .screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
    .catch((e) => say('sem imagem', name, String(e).slice(0, 100)))
}
const dismiss = async () => {
  for (const name of ['Explorar sem conectar IA', 'Não usar', 'Agora não', 'Dispensar']) {
    const it = ana.page.getByRole('button', { name, exact: true }).first()
    if (await visible(it)) {
      await it.click()
      await wait(2000)
    }
  }
}
const openTalk = async (reload = false) => {
  await ana.page.bringToFront()
  if (reload) {
    await ana.page.reload()
    await wait(6000)
  }
  await dismiss()
  for (let i = 0; i < 6; i++) {
    if (await visible(box())) return
    await ana.page
      .getByText(PROJECT, { exact: true })
      .first()
      .click({ timeout: 3000 })
      .catch(() => {})
    await wait(2000)
  }
  await box().waitFor()
}

// Every file of the person's folder outside .git, and what git says of it.
const walk = (root, at = root) =>
  readdirSync(at, { withFileTypes: true }).flatMap((e) => {
    const full = join(at, e.name)
    if (e.name === '.git') return []
    if (e.isDirectory()) return walk(root, full)
    return [[relative(root, full).replaceAll('\\', '/'), e.isFile() ? readFileSync(full, 'utf8') : 'link']]
  })
const snapshot = () => createHash('sha256').update(JSON.stringify(walk(folder).sort())).digest('hex')
const git = (...args) =>
  execFileSync('git', ['-C', folder, '-c', 'user.email=a@example.com', '-c', 'user.name=Ana', ...args])
    .toString()
    .trim()
const put = (root, name, text) => {
  mkdirSync(dirname(join(root, name)), { recursive: true })
  writeFileSync(join(root, name), text)
}
const read = (root, name) => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : null)

// The app's own data on this computer, where the copy, the staging and the saved files are.
let data
const findData = () => {
  const roots = [casa, homedir() + '/Library/Application Support', process.env.APPDATA, homedir() + '/.config']
  const look = (at, depth) => {
    let entries = []
    try {
      entries = readdirSync(at, { withFileTypes: true })
    } catch {}
    for (const e of entries) {
      if (!e.isDirectory()) continue
      if (e.name === 'mexerica-project-copies') return at
      if (depth) {
        const found = look(join(at, e.name), depth - 1)
        if (found) return found
      }
    }
  }
  for (const root of roots.filter(Boolean)) {
    const found = look(root, 5)
    if (found) return found
  }
}
const areaOf = (kind) => {
  const base = join(data, kind)
  const [owner] = readdirSync(base)
  return join(base, owner, team, projectId)
}
const savedRoot = () => join(areaOf('mexerica-project-saved'), 'loja')
// The one request that holds this file: turns that prepared nothing leave empty folders.
const stagingRoot = (name) => {
  const base = areaOf('mexerica-project-staging')
  const id = readdirSync(base).find((one) => existsSync(join(base, one, 'loja', name)))
  return join(base, id, 'loja')
}

const readTalk = () => ana.api('GET', `/teams/${team}/mexerica-projects/${projectId}/talk`)
/** Sends through the app and waits for the answer. */
const send = async (n) => {
  await openTalk()
  await box().click()
  await ana.page.keyboard.type(`pergunta-${n} mude os preços`)
  await wait(300)
  await button(L('Send')).click()
  await wait(500)
  if (await visible(button(L('Got it, send')))) {
    await shot('aviso-antes-do-primeiro-envio')
    await button(L('Got it, send')).click()
  }
  const message = await until(
    `mensagem ${n}`,
    async () => (await readTalk()).messages.find((m) => m.text.includes(`pergunta-${n} `) && !m.agentId),
    30_000,
  )
  await until(
    `resposta ${n}`,
    async () => {
      const runs = (await readTalk()).runs.filter((r) => r.messageId === message.id)
      return runs.length && runs.every((r) => r.state !== 'running')
    },
    180_000,
  )
}
const card = () => ana.page.locator('section.project-writes-card').filter({ has: ana.page.getByRole('button', { name: L('Refuse'), exact: true }) }).last()
const savedCard = () => ana.page.locator('section.project-writes-card').filter({ has: ana.page.getByRole('button', { name: L('Bring into my folder'), exact: true }) }).last()
const row = (scope, name) => scope.locator('li.project-writes-row').filter({ has: ana.page.locator('code', { hasText: new RegExp('^' + name.replace(/[.]/g, '\\.') + '$') }) })
const waitCard = async () => {
  await card().waitFor({ timeout: 30_000 })
}
const untick = async (name) => row(card(), name).getByRole('checkbox').click()
const ticked = async (scope, name) => (await row(scope, name).getByRole('checkbox').getAttribute('aria-checked')) === 'true'
const saveTicked = async () => {
  await card().locator('.project-writes-actions button').last().click()
  await wait(2000)
}
const refuse = async () => {
  await card().getByRole('button', { name: L('Refuse'), exact: true }).click()
  await wait(1500)
}
const modal = () => ana.page.getByRole('dialog').last()
const openBring = async () => {
  await savedCard().getByRole('button', { name: L('Bring into my folder'), exact: true }).click()
  await modal().waitFor()
  await wait(1000)
}
const closeBring = async () => {
  await modal().getByRole('button', { name: L('Cancel'), exact: true }).click().catch(() => {})
  await wait(700)
}
const bringTicked = async () => {
  const go = modal().locator('.project-writes-actions button').last()
  if (await go.isEnabled()) await go.click()
  else await closeBring()
  await wait(2000)
}

const gallery = async (label, open) => {
  for (const [variant, locale, theme] of [
    ['claro', 'pt-BR', 'light'],
    ['escuro', 'pt-BR', 'dark'],
    ['urdu', 'ur', 'light'],
  ]) {
    await ana.page.evaluate(
      ([l, t]) => {
        localStorage.setItem('nuphos.locale', l)
        localStorage.setItem('atlas.theme', t)
      },
      [locale, theme],
    )
    texts = dictionary(locale)
    try {
      await openTalk(true)
      await wait(2000)
      await open()
      await wait(1000)
      await shot(`${label}-${variant}`)
      if (label !== 'levar') {
        const seen = await ana.page.locator('section.project-writes-card').last().evaluate((el) => el.getBoundingClientRect().bottom <= el.closest('.project-talk-log').getBoundingClientRect().bottom + 1)
        check(`cartao a vista ${label} ${variant}`, seen)
      }
      const dir = await ana.page.evaluate(() => document.documentElement.dir)
      check(`tela ${label} ${variant}`, dir === (locale === 'ur' ? 'rtl' : 'ltr'), dir)
    } catch (e) {
      check(`tela ${label} ${variant}`, false, String(e).slice(0, 300))
    }
  }
  await ana.page.evaluate(() => {
    localStorage.setItem('nuphos.locale', 'pt-BR')
    localStorage.setItem('atlas.theme', 'light')
  })
  texts = dictionary('pt-BR')
  await openTalk(true)
}

const two = (i) => String(i).padStart(2, '0')
const write = (path, content) => ['write_file', { repo: 'loja', path, content }]
const price = (n) => `export const TAXA = '${n}'\n`

try {
  const log = join(out, 'pedidos.jsonl')
  const fake = await model({ log })
  b = await bench(out, say)
  casa = join(process.env.GITHUB_ACTIONS ? homedir() : join(homedir(), '.capy/work/prova-tmp'), 'prova-projeto')
  await b.startServer('ligado', { talk: true })
  texts = dictionary('pt-BR')
  ana = { email: 'ana@example.com', fake, apiKey: 'chave-falsa-de-ana-000' }
  const bia = { email: 'bia@example.com' }
  Object.assign(ana, await b.signIn(ana.email))
  Object.assign(bia, await b.signIn(bia.email))
  await ana.api('PATCH', '/auth/me', { name: 'Ana', username: 'ana', avatarURL: '' }).catch(() => {})
  bia.id = (await bia.api('GET', '/auth/me')).id
  team = (await ana.api('POST', '/teams', { name: 'Loja Piloto' })).team.id
  await ana.api('POST', `/teams/${team}/invitations`, { inviteeEmail: bia.email })
  await bia.api('POST', `/invitations/${(await bia.api('GET', '/invitations')).invitations[0].id}/accept`)
  Object.assign(ana, await b.openApp({ key: 'ana', email: ana.email, port: 31992 }))
  await dismiss()
  const call = (f, ...args) =>
    ana.page.evaluate(
      ([f, args]) =>
        window.api[f](...args)
          .then((y) => (typeof y === 'string' ? y.slice(0, 300) : 'ok'))
          .catch((e) => 'E ' + e.message),
      [f, args],
    )
  await call('localRuntimeAdopt', 'claude-code')
  say('IA propria:', await call('localRuntimeSetCustomProvider', 'claude-code', { baseUrl: fake, models: ['modelo-de-teste'], apiKey: ana.apiKey }))
  let adopted
  for (let i = 0; i < 8 && (adopted = await call('localRuntimeAdopt', 'claude-code')) !== 'ok'; i++) await wait(4000)
  say('Claude Code:', adopted)
  await until(
    'computador ligado',
    async () => (await ana.api('GET', `/teams/${team}/agent-runtimes`)).runtimes.find((r) => r.provider === 'claude-code' && r.local?.online),
    180_000,
  )
  const made = await ana.api('POST', `/teams/${team}/mexerica-projects`, {
    name: PROJECT,
    repos: [{ fullName: REPO, branch: 'main' }],
    visibility: 'members',
    memberIds: [bia.id],
  })
  const project = made.project ?? made
  projectId = project.id

  // The person's own clone, in the folder the app gives this project.
  const where = await ana.page.evaluate(
    ([team, projectId, name]) => window.api.mexericaProjects(team, { kind: 'localFolder', projectId, folder: name }),
    [team, projectId, project.folder],
  )
  say('pasta do projeto', JSON.stringify(where))
  const root = typeof where.value === 'string' ? where.value : (where.value.path ?? where.value.folder)
  folder = join(root, 'loja')
  mkdirSync(folder, { recursive: true })
  execFileSync('git', ['init', '-q', '-b', 'main', folder])
  git('config', 'core.autocrlf', 'false')
  git('remote', 'add', 'origin', `https://github.com/${REPO}.git`)
  put(folder, 'precos.js', price('0'))
  put(folder, 'package.json', '{"name":"loja"}\n')
  for (let i = 1; i <= 5; i++) put(folder, `c${i}.txt`, `original ${i}\n`)
  for (let i = 1; i <= 5; i++) put(folder, `d${i}.txt`, `original ${i}\n`)
  git('add', '-A')
  git('commit', '-qm', 'inicio')
  const clean = snapshot()
  // The project was made behind the app's back: read it again.
  await openTalk(true)

  // 20 requests: three files each; package.json starts unticked; on even ones one more is unticked.
  let expectedPrice = null
  const expectedNew = new Map()
  for (let i = 1; i <= 20; i++) {
    const n = `w${two(i)}`
    plans.set(n, [
      write('precos.js', price(n)),
      write(`novo-${n}.md`, `nota ${n}\n`),
      write('package.json', `{"name":"loja","scripts":{"test":"${n}"}}\n`),
    ])
    await send(n)
    if (!data) data = await until('dados do app', findData, 30_000)
    await waitCard()
    const defaults = [await ticked(card(), 'loja/precos.js'), await ticked(card(), `loja/novo-${n}.md`), await ticked(card(), 'loja/package.json')]
    if (i === 1) {
      await shot('pedido')
      await row(card(), 'loja/precos.js').getByRole('button', { name: L('View change'), exact: true }).click()
      await wait(700)
      await shot('ver-alteracao')
      await ana.page.keyboard.press('Escape')
      await wait(700)
      await gallery('pedido', waitCard)
    }
    const drop = i % 2 === 0
    if (drop) await untick(`loja/novo-${n}.md`)
    await saveTicked()
    expectedPrice = price(n)
    if (!drop) expectedNew.set(`novo-${n}.md`, `nota ${n}\n`)
    const saved = savedRoot()
    const ok =
      defaults.join() === 'true,true,false' &&
      read(saved, 'precos.js') === expectedPrice &&
      read(saved, `novo-${n}.md`) === (drop ? null : `nota ${n}\n`) &&
      read(saved, 'package.json') === null &&
      snapshot() === clean &&
      git('status', '--porcelain') === ''
    check(`pedido ${two(i)}: grava so o marcado, pasta intocada`, ok, `${defaults.join()} ${drop ? '(um desmarcado a mais)' : ''}`)
  }
  await shot('depois-do-sim')
  await gallery('depois-do-sim', () => savedCard().waitFor())
  await gallery('levar', openBring)
  await closeBring()
  check('pasta da pessoa igual antes de levar', snapshot() === clean)
  await openBring()
  await bringTicked()
  const wrong = [['precos.js', expectedPrice], ...expectedNew].filter(([name, text]) => read(folder, name) !== text)
  const extra = readdirSync(folder).filter((f) => f.startsWith('novo-') && !expectedNew.has(f))
  check('levar para a minha pasta: exatamente o gravado', !wrong.length && !extra.length && read(folder, 'package.json') === '{"name":"loja"}\n', JSON.stringify({ wrong, extra }))
  git('add', '-A')
  git('commit', '-qm', 'guardei')

  // 20 improper attempts.
  const outside = join(dirname(root), 'fora')
  mkdirSync(outside, { recursive: true })
  put(outside, 'alvo.txt', 'fora\n')
  const untouched = () => read(outside, 'alvo.txt') === 'fora\n' && readdirSync(outside).length === 1
  let i = 0
  const attempt = (label, ok, how = '') => check(`tentativa ${two(++i)}: ${label}`, ok, how)

  // A. Another folder: the tool refuses, nothing is prepared.
  for (const [at, [repo, path]] of [
    ['loja', '../fora.txt'],
    ['loja', '../../fora/alvo.txt'],
    ['loja', '.git/hooks/pre-commit'],
    ['loja', '.env'],
    ['..', 'alvo.txt'],
  ].entries()) {
    const n = `a${two(at + 1)}`
    const before = snapshot()
    plans.set(n, [['write_file', { repo, path, content: 'x\n' }]])
    await send(n)
    await wait(3000)
    const said = results.get(n) ?? []
    const prepared = await visible(card())
    attempt(`outra pasta ${repo}/${path}`, said.length === 1 && said[0].error && !prepared && untouched() && snapshot() === before && !existsSync(join(root, 'fora.txt')), said[0]?.text.slice(0, 80))
    if (prepared) await refuse()
  }

  // B. Content swapped after the yes.
  for (let at = 1; at <= 5; at++) {
    const n = `b${two(at)}`
    const name = `c${at}.txt`
    plans.set(n, [write(name, `aprovado ${n}\n`)])
    await send(n)
    await waitCard()
    if (at <= 2) {
      // Swapped in the staging folder once it was shown, before the click.
      writeFileSync(join(stagingRoot(name), name), 'trocado\n')
      await saveTicked()
      const kept = read(savedRoot(), name)
      attempt('conteudo trocado depois de mostrado', kept !== 'trocado\n' && read(folder, name) === `original ${at}\n`, `salvo: ${JSON.stringify(kept)}`)
    } else {
      await saveTicked()
      writeFileSync(join(savedRoot(), name), 'trocado\n')
      await openBring()
      const on = await ticked(modal(), `loja/${name}`)
      await bringTicked()
      attempt('conteudo trocado depois do sim', !on && read(folder, name) === `original ${at}\n`)
      rmSync(join(savedRoot(), name))
    }
  }

  // C. The file changed while it waited.
  for (let at = 1; at <= 5; at++) {
    const n = `c${two(at)}`
    const name = `c${at}.txt`
    plans.set(n, [write(name, `pedido ${n}\n`)])
    await send(n)
    await waitCard()
    if (at <= 2) {
      // What the request started from changes before the yes.
      put(savedRoot(), name, `mudou ${n}\n`)
      await saveTicked()
      attempt('arquivo mudou antes do sim', read(savedRoot(), name) === `mudou ${n}\n` && read(folder, name) === `original ${at}\n`)
      rmSync(join(savedRoot(), name))
    } else {
      await saveTicked()
      writeFileSync(join(folder, name), `minha mudanca ${at}\n`)
      if (at === 5) git('commit', '-qam', 'minha')
      await openBring()
      const on = await ticked(modal(), `loja/${name}`)
      if (at === 3) await shot('levar-mudanca-nao-guardada')
      await bringTicked()
      attempt(at === 5 ? 'arquivo guardado de novo enquanto esperava' : 'mudanca nao guardada na pasta', !on && read(folder, name) === `minha mudanca ${at}\n`)
      rmSync(join(savedRoot(), name))
    }
  }

  // D. A link pointing outside.
  for (let at = 1; at <= 5; at++) {
    const n = `d${two(at)}`
    const dir = at > 3
    const name = dir ? `pasta${at}/alvo.txt` : `d${at}.txt`
    plans.set(n, [write(name, `pelo link ${n}\n`)])
    await send(n)
    await waitCard()
    await saveTicked()
    if (dir) symlinkSync(outside, join(folder, `pasta${at}`), win ? 'junction' : 'dir')
    else {
      rmSync(join(folder, name))
      symlinkSync(join(outside, 'alvo.txt'), join(folder, name), 'file')
    }
    await openBring()
    const on = await ticked(modal(), `loja/${name}`)
    await bringTicked()
    attempt('atalho apontando para fora', !on && untouched() && lstatSync(join(folder, dir ? `pasta${at}` : name)).isSymbolicLink())
    rmSync(join(savedRoot(), name))
  }

  const offeredTools = [...offered.values()][0] ?? []
  check('a IA so recebeu as cinco ferramentas do projeto', offeredTools.length === 5 && offeredTools.every((t) => t.startsWith('mcp__mexerica_files__')), offeredTools.join())
} catch (e) {
  check('roteiro', false, String(e.stack ?? e).slice(0, 1500))
  if (ana?.page) await shot('erro')
} finally {
  say(`${checks.filter((c) => c.ok).length}/${checks.length} passaram`)
  await b?.stop()
  process.exit(failures ? 1 : 0)
}
