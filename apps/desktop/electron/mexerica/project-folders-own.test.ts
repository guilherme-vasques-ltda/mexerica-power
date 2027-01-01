import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { keepFile, OwnFolders } from './project-folders-own.ts'
import { RepoFinds } from './project-repos/finds-store.ts'

import type { TestContext } from 'node:test'
import type { PickedFolders } from './project-folders-core.ts'

const reader = new URL('../../local-runtime/mexerica/linked-repos.mjs', import.meta.url)
const { mexericaLinkedFolders } = (await import(reader.href)) as {
  mexericaLinkedFolders: (cwd: string, file: string, owner: string) => Promise<string[]>
}

const key = { owner: 'o', teamId: 't', projectId: 'p' }
const pick = { ...key, path: '/work/loja', identity: '1:2' }
const link = (name: string) => ({
  ...key,
  fullName: `aurora/${name}`,
  path: `/code/${name}`,
  identity: '3:4',
  root: '/work/loja',
  name,
})
const vault = {
  seal: (value: string) => Buffer.from(`sealed ${value}`),
  open: (bytes: Buffer) => {
    const value = bytes.toString()

    if (!value.startsWith('sealed ')) throw new Error('not sealed here')

    return value.slice('sealed '.length)
  },
}

function setup(t: TestContext) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'mexerica-own-folders-'))
  const file = path.join(home, 'folders.json')
  const open = (sealed: typeof vault | undefined = vault) => new OwnFolders(file, () => sealed)
  const saved = () => JSON.parse(readFileSync(file, 'utf8')) as PickedFolders & { mark?: string }

  t.after(() => rmSync(home, { recursive: true, force: true }))

  return { home, file, open, saved }
}

const fill = (folders: OwnFolders) => {
  folders.update((data) => {
    data.folders.push(pick)
    data.repos = [link('site')]
  })
}

test('what the app wrote is there when it opens again', (t) => {
  const { open } = setup(t)

  fill(open())
  assert.deepEqual(open().read(), { folders: [pick], repos: [link('site')] })
})

test('a folder another program writes in the list counts neither now nor after the app opens again', (t) => {
  const { file, open, saved } = setup(t)
  const app = open()

  fill(app)
  const forged = { ...saved(), repos: [link('site'), link('secrets')] }

  writeFileSync(file, JSON.stringify(forged))
  assert.deepEqual(app.read().repos, [link('site')])
  app.restore()
  assert.deepEqual(saved().repos, [link('site')])

  // Written while the app was closed: the links go, and the project's folder is to be picked again.
  writeFileSync(file, JSON.stringify(forged))
  const next = open()

  assert.deepEqual(next.read(), { folders: [{ ...pick, identity: '' }] })
  next.restore()
  assert.equal(saved().repos, undefined)
})

test('the list is put back whatever took its place, and an untouched one is left as it is', (t) => {
  const { home, file, open, saved } = setup(t)
  const app = open()

  app.restore()
  assert.throws(saved, { code: 'ENOENT' })
  fill(app)
  const left = readFileSync(file, 'utf8')

  app.restore()
  assert.equal(readFileSync(file, 'utf8'), left)
  for (const take of [
    () => writeFileSync(file, 'broken'),
    () => undefined,
    () => mkdirSync(file),
    () => symlinkSync(path.join(home, 'elsewhere'), file),
  ]) {
    rmSync(file, { recursive: true, force: true })
    take()
    app.restore()
    assert.deepEqual(saved().repos, [link('site')])
  }
})

test('folders picked before the list was marked stand, links do not', (t) => {
  const { file, open, saved } = setup(t)

  writeFileSync(file, JSON.stringify({ folders: [pick], repos: [link('site')] }))
  const app = open()

  assert.deepEqual(app.read(), { folders: [pick] })
  app.restore()
  assert.ok(saved().mark)
  assert.deepEqual(open().read(), { folders: [pick] })
})

test('with no password vault, links last while the app is open', (t) => {
  const { file, saved } = setup(t)
  const open = () => new OwnFolders(file, () => undefined)
  const app = open()

  fill(app)
  app.restore()
  assert.deepEqual(saved().repos, [link('site')])
  assert.deepEqual(open().read(), { folders: [pick] })
})

test('a vault that fails to seal never holds a message back', (t) => {
  const { file, open, saved } = setup(t)
  const refuses = () => {
    throw new Error('locked')
  }
  const app = new OwnFolders(file, () => ({ ...vault, seal: refuses }))

  fill(app)
  writeFileSync(file, 'broken')
  app.restore()
  assert.deepEqual(saved(), { folders: [pick], repos: [link('site')] })
  assert.deepEqual(open().read(), { folders: [pick] })
})

test('the Agent’s program gets a linked folder from the list, and not one another program added', async (t) => {
  const { home } = setup(t)
  const at = (name: string) => {
    const folder = path.join(home, name)

    mkdirSync(folder, { recursive: true })

    return folder
  }
  const root = at('work/loja')
  const real = (name: string) => {
    const repo = { ...link(name), path: at(`code/${name}`), root }

    symlinkSync(repo.path, path.join(root, name), 'junction')

    return repo
  }
  const [site, secrets] = [real('site'), real('secrets')]
  const listed = path.join(at('data'), 'folders.json')
  const given = () => mexericaLinkedFolders(root, listed, key.owner)
  const own = new OwnFolders(listed, () => vault)

  own.update((data) => {
    data.repos = [site]
  })
  writeFileSync(listed, JSON.stringify({ folders: [], repos: [site, secrets] }))
  assert.deepEqual(await given(), [site.path, secrets.path])
  own.restore()
  assert.deepEqual(await given(), [site.path])
})

test('what each project’s Agent was given is put back too, and gone when there is nothing', (t) => {
  const { file } = setup(t)

  keepFile(file, undefined)
  keepFile(file, 'given')
  writeFileSync(file, 'forged')
  keepFile(file, 'given')
  assert.equal(readFileSync(file, 'utf8'), 'given')
  writeFileSync(file, 'forged')
  keepFile(file, undefined)
  assert.throws(() => readFileSync(file), { code: 'ENOENT' })
})

test('a link held for a message is out of the file, and back with the next one that may use it', (t) => {
  const { open, saved } = setup(t)
  const app = open()

  fill(app)
  app.update((data) => {
    data.repos = [link('site'), { ...link('notas'), auto: true }]
  })
  app.restore((item) => !item.auto)
  assert.deepEqual(saved().repos, [link('site')])
  assert.equal(app.read().repos?.length, 2)
  app.restore()
  assert.equal(saved().repos?.length, 2)
  assert.equal(open().read().repos?.[1]?.auto, true)
})

test('the list keeps, under its own mark, that a file of finds was left', (t) => {
  const { file, open, saved } = setup(t)

  open().noteFinds()
  assert.equal(open().read().finds, true)
  const { finds, ...without } = saved()

  assert.equal(finds, true)
  writeFileSync(file, JSON.stringify({ ...without, folders: [pick] }))
  assert.equal(open().read().finds, undefined)
  assert.equal(open().read().folders[0]?.identity, '')
})

test('finds from the version before, read as a message goes out, put no held link back', (t) => {
  const { home, open, saved } = setup(t)
  const finds = path.join(home, 'finds.json')

  open().update((data) => {
    data.repos = [{ ...link('app'), auto: true }]
  })
  new RepoFinds(finds, () => vault, { left: () => false, note: () => undefined }).decline({
    ...key,
    fullName: 'aurora/notas',
  })
  const own = open()

  own.restore(() => false)
  new RepoFinds(finds, () => vault, {
    left: () => own.read().finds === true,
    note: () => own.noteFinds(),
  }).restore()
  assert.deepEqual(saved().repos, [])
  assert.equal(saved().finds, true)
  assert.equal(own.read().repos?.length, 1)
  own.restore()
  assert.equal(saved().repos?.length, 1)
})
