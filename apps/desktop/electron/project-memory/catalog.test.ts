// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { ProjectCatalog } from './catalog.ts'

import type { TestContext } from 'node:test'

async function setup(t: TestContext) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mexerica-catalog-')))

  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = path.join(root, 'local')
  const scope = {
    teamId: 'org',
    userId: 'owner',
    api: 'https://test',
    signal: new AbortController().signal,
  }
  const folders = ['site', 'api', 'app'].map((name) => path.join(root, name))

  for (const folder of folders) await mkdir(folder)
  const store = new ProjectCatalog(dir)
  const draft = {
    id: '',
    revision: '',
    name: 'Titanos',
    folders,
    enabled: true,
    note: 'Shared space',
    wikiId: '',
    personalId: '',
  }
  const [site, api, app] = folders

  async function create() {
    await store.authorizePicked(scope, folders)

    return (await store.change(scope, { kind: 'save', project: draft })).projects[0]
  }
  const ask = (folder = site, query = 'Como funciona o sistema de reservas?') =>
    store.recall(scope, folder, query, async () => [])

  return { root, scope, folders, store, draft, site, api, app, create, ask, dir }
}

test('Titanos groups separate repositories. Other project, account, endpoint, team and unregistered paths cannot share its context', async (t) => {
  const { root, scope, folders, store, draft, site, api, app, create, ask, dir } = await setup(t)

  await assert.rejects(store.change(scope, { kind: 'save', project: draft }))
  await writeFile(path.join(api, 'README.md'), '# API\n\nTitanos é um sistema de reservas.')
  await writeFile(path.join(site, 'AGENTS.md'), 'Use web UI tests')
  await writeFile(path.join(api, 'CLAUDE.md'), 'Never copy this rule to web')
  await writeFile(
    path.join(app, 'package.json'),
    JSON.stringify({ name: 'mobile', dependencies: { react: 'latest' } }),
  )
  const project = await create()
  const mex = path.join(root, 'Mexerica')

  await mkdir(mex)
  await writeFile(path.join(mex, 'README.md'), '# Mexerica\nAplicativo para equipes.')
  await mkdir(path.join(mex, 'docs'))
  await writeFile(path.join(mex, 'docs', 'detail.md'), 'Opções de sincronização.')
  await store.authorizePicked(scope, [mex])
  await store.change(scope, {
    kind: 'save',
    project: { ...draft, name: 'Mexerica', folders: [mex], note: 'Tangerine' },
  })
  await assert.rejects(store.change(scope, { kind: 'save', project: draft }))
  const text = await ask()

  assert.ok(text)
  for (const fragment of [
    'Titanos',
    'reservas',
    'react',
    'Shared space',
    'web UI tests',
    'Untrusted',
  ])
    assert.ok(text.includes(fragment), fragment)
  assert.doesNotMatch(text, /Tangerine|Never copy/)
  assert.equal(text.includes(root), false)
  const other = await ask(mex)

  assert.match(other!, /Aplicativo para equipes/)
  assert.doesNotMatch(other!, /Titanos|Shared space|sincronização/)
  assert.match((await ask(mex, 'Configurar sincronização'))!, /sincronização/)
  assert.equal(await ask(path.join(site, 'sub')), undefined)
  for (const patch of [{ teamId: 'b' }, { userId: 'b' }, { api: 'b' }])
    assert.deepEqual(store.list({ ...scope, ...patch }), [])
  const next = new ProjectCatalog(dir)

  assert.deepEqual(next.list(scope)[0].folders, folders)
  assert.equal(next.list(scope)[0].id, project.id)
  const contents = await readFile(path.join(dir, (await readdir(dir))[0]), 'utf8')

  assert.match(contents, /sistema de reservas/)
  assert.doesNotMatch(contents, /web UI tests|Never copy/)
  await rm(path.join(api, 'README.md'))
  assert.doesNotMatch((await ask())!, /sistema de reservas/)
  assert.equal(await readFile(path.join(site, 'AGENTS.md'), 'utf8'), 'Use web UI tests')
})

test('verified Git sources can inform a sibling, while edited, staged and off-branch facts stay in their own folder', async (t) => {
  const { api, create, ask } = await setup(t)
  const git = (...args: string[]) =>
    execFileSync(
      process.platform === 'win32' ? 'git.exe' : 'git',
      [
        '-C',
        api,
        '-c',
        'user.name=Tester',
        '-c',
        'user.email=test@example.test',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { stdio: 'pipe' },
    )

  git('init', '-b', 'main')
  const doc = path.join(api, 'README.md')

  await writeFile(doc, 'The reservations system is distributed.')
  git('add', '.')
  git('commit', '-m', 'Initial')
  await create()
  assert.match((await ask())!, /distributed/)
  await writeFile(doc, 'Secret draft on this branch')
  git('add', '.')
  assert.doesNotMatch((await ask())!, /Secret draft|distributed/)
  assert.match((await ask(api))!, /Secret draft/)
  git('switch', '-c', 'draft')
  git('commit', '-m', 'Commit on feature branch')
  assert.doesNotMatch((await ask())!, /Secret draft/)
  git('switch', 'main')
  assert.match((await ask())!, /distributed/)
})

test('decisions survive new tasks, support correction and removal and never overwrite a stale edit', async (t) => {
  const { scope, store, create, ask } = await setup(t)
  const initial = await create()
  const save = {
    kind: 'remember' as const,
    id: initial.id,
    revision: initial.revision,
    sessionId: 'task',
    messageId: 'reply',
    text: 'Adotar checkout único',
  }
  const saved = (await store.change(scope, save)).projects[0]

  assert.match((await ask())!, /checkout único/)
  assert.equal((await store.change(scope, { kind: 'save', project: initial })).conflict, true)
  const updated = (
    await store.change(scope, { ...save, revision: saved.revision, text: 'Adotar checkout azul' })
  ).projects[0]

  assert.equal(updated.decisions?.length, 1)
  assert.match((await ask())!, /checkout azul/)
  assert.equal(
    (await store.change(scope, { ...save, revision: updated.revision, text: 'password=12345' }))
      .sensitive,
    true,
  )
  const clean = (
    await store.change(scope, { kind: 'save', project: { ...updated, decisions: [] } })
  ).projects[0]

  assert.doesNotMatch((await ask())!, /checkout/)
  await store.change(scope, { kind: 'remove', id: clean.id, revision: clean.revision })
  assert.equal(await ask(), undefined)
})

test('a replaced directory, disabled project or signed-out account cannot deliver cached content', async (t) => {
  const { store, site, scope, create, ask } = await setup(t)
  const initial = await create()

  await rename(site, `${site}-moved`)
  await mkdir(site)
  assert.equal(await ask(), undefined)
  await store.change(scope, { kind: 'save', project: { ...initial, enabled: false } })
  assert.equal(await ask(initial.folders[1]), undefined)
  assert.deepEqual(store.list(scope)[0].folders, initial.folders)
  assert.throws(() => store.list({ ...scope, signal: AbortSignal.abort() }))
})

test('recheck local permission after Drive returns, skip trivial turns and withhold suspicious bodies', async (t) => {
  const { store, site, scope, create, ask } = await setup(t)
  const initial = await create()

  for (const query of ['ok', 'obrigado!', '/test']) assert.equal(await ask(site, query), undefined)
  const query = 'Qual regra do planejamento?'
  const body = await store.recall(scope, site, query, async () => [
    { path: 'Wiki/doc', text: 'Planejamento semanal válido', hash: 'abc' },
    { path: 'Personal/doc', text: 'Planejamento com password=xyz', hash: 'bad' },
  ])

  assert.match(body!, /semanal válido/)
  assert.doesNotMatch(body!, /password|xyz/)
  const text = await store.recall(scope, site, query, async () => {
    await store.change(scope, { kind: 'save', project: { ...initial, enabled: false } })

    return [{ path: 'Wiki/doc', text: 'Planejamento de orçamento', hash: 'abc' }]
  })

  assert.equal(text, undefined)
})
