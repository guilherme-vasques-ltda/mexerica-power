import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { folderIdentity } from '../project-workspaces/paths.ts'

import {
  defaultProjectFolder,
  deviceRef,
  findPicked,
  isPickedFolders,
  ownerRef,
  reportedRepos,
  setPicked,
  settleLinks,
  thisComputer,
  tooBroad,
} from './project-folders-core.ts'

import type { PickedFolders } from './project-folders-core.ts'

const device = { ref: deviceRef('device-1'), label: 'Notebook' }
const repos = ['acme/site', 'acme/api', '../evil', 'not a repo']

function sandbox() {
  const home = mkdtempSync(path.join(os.tmpdir(), 'mexerica-folders-'))

  return { home, done: () => rmSync(home, { recursive: true, force: true }) }
}

test('the default folder sits under the home; anything else is refused', () => {
  assert.equal(
    defaultProjectFolder('Mexerica/loja', '/home/ana'),
    path.join('/home/ana', 'Mexerica', 'loja'),
  )
  for (const bad of ['../x', '/etc', 'Mexerica/../x', 'Mexerica/Loja', 7])
    assert.throws(() => defaultProjectFolder(bad, '/home/ana'))
})

test('the reference the server hears is opaque and stable', () => {
  assert.match(device.ref, /^[a-f0-9]{32}$/u)
  assert.equal(deviceRef('device-1'), device.ref)
  assert.notEqual(deviceRef('device-2'), device.ref)
  assert.equal(device.ref.includes('device'), false)
})

test('the home itself or a root is too broad for one project', () => {
  assert.equal(tooBroad('/home/ana', '/home/ana'), true)
  assert.equal(tooBroad('/', '/home/ana'), true)
  assert.equal(tooBroad('/home/ana/code/loja', '/home/ana'), false)
})

test('without a chosen folder, the default one; a repository is ready once cloned there', async () => {
  const { home, done } = sandbox()

  try {
    mkdirSync(path.join(home, 'Mexerica', 'loja', 'site', '.git'), { recursive: true })
    const state = await thisComputer(undefined, 'Mexerica/loja', repos, device, home)

    assert.deepEqual(state, {
      device: device.ref,
      label: 'Notebook',
      folder: 'default',
      path: path.join(home, 'Mexerica', 'loja'),
      repos: [
        { fullName: 'acme/site', state: 'ready' },
        { fullName: 'acme/api', state: 'missing' },
      ],
    })
  } finally {
    done()
  }
})

test('a chosen folder holds while it is the same one, and reads as moved once replaced or gone', async () => {
  const { home, done } = sandbox()

  try {
    const chosen = path.join(home, 'code', 'loja')

    mkdirSync(path.join(chosen, 'api'), { recursive: true })
    writeFileSync(path.join(chosen, 'api', '.git'), 'gitdir: elsewhere')
    const picked = { owner: 'o', teamId: 't', projectId: 'p', ...(await folderIdentity(chosen)) }
    const same = await thisComputer(picked, 'Mexerica/loja', repos, device, home)

    assert.equal(same.folder, 'chosen')
    assert.equal(same.path, picked.path)
    assert.deepEqual(
      same.repos.map((repo) => repo.state),
      ['missing', 'ready'],
    )
    renameSync(chosen, `${chosen}-old`)
    mkdirSync(chosen)
    const replaced = await thisComputer(picked, 'Mexerica/loja', repos, device, home)

    assert.deepEqual([replaced.folder, replaced.path], ['moved', null])
    assert.deepEqual(
      replaced.repos.map((repo) => repo.state),
      ['missing', 'missing'],
    )
    rmSync(chosen, { recursive: true })
    assert.equal((await thisComputer(picked, 'Mexerica/loja', repos, device, home)).folder, 'moved')
  } finally {
    done()
  }
})

test('the local file is read only when every entry is well formed', () => {
  assert.equal(isPickedFolders({ folders: [] }), true)
  assert.equal(
    isPickedFolders({
      folders: [{ owner: 'o', teamId: 't', projectId: 'p', path: '/x', identity: 'i' }],
    }),
    true,
  )
  const unowned = { folders: [{ teamId: 't', projectId: 'p', path: '/x', identity: 'i' }] }

  for (const bad of [null, {}, { folders: [{ teamId: 't' }] }, { folders: 'x' }, unowned])
    assert.equal(isPickedFolders(bad), false)
})

test('a folder one account picks is never another account’s, on this or another server', () => {
  const ana = ownerRef('https://a.example', 'user-ana')
  const bruno = ownerRef('https://a.example', 'user-bruno')
  const anaElsewhere = ownerRef('https://b.example', 'user-ana')
  const data: PickedFolders = { folders: [] }
  const key = (owner: string) => ({ owner, teamId: 't', projectId: 'p' })

  assert.equal(new Set([ana, bruno, anaElsewhere]).size, 3)
  assert.match(ana, /^[a-f0-9]{32}$/u)
  setPicked(data, key(ana), { path: '/ana/loja', identity: 'i' })
  assert.equal(findPicked(data, key(ana))?.path, '/ana/loja')
  assert.equal(findPicked(data, key(bruno)), undefined)
  assert.equal(findPicked(data, key(anaElsewhere)), undefined)
  setPicked(data, key(bruno), { path: '/bruno/loja', identity: 'j' })
  setPicked(data, key(ana))
  assert.equal(findPicked(data, key(ana)), undefined)
  assert.equal(findPicked(data, key(bruno))?.path, '/bruno/loja')
})

test('a linked repository is ready where it is, and the server hears no path of it', async () => {
  const { home: temp, done } = sandbox()
  const home = realpathSync(temp)

  try {
    const root = path.join(home, 'Mexerica', 'loja')
    const folder = path.join(home, 'code', 'meu-site')

    mkdirSync(path.join(folder, '.git'), { recursive: true })
    mkdirSync(path.join(root, 'site', '.git'), { recursive: true })
    const item = {
      owner: 'o',
      teamId: 't',
      projectId: 'p',
      fullName: 'acme/site',
      ...(await folderIdentity(folder)),
      root: path.join(home, 'before'),
      name: 'site',
    }
    const see = async (linked: (typeof item)[]) =>
      (await thisComputer(undefined, 'Mexerica/loja', repos, device, home, linked)).repos
    const settled = await settleLinks(root, [item])
    const here = await see(settled)

    // A copy has the repository's own name there, so the link took another one.
    assert.deepEqual(here[0], {
      fullName: 'acme/site',
      state: 'ready',
      linked: { path: folder, name: 'site-2', moved: false },
    })
    assert.equal(realpathSync(path.join(root, 'site-2')), folder)
    assert.deepEqual(reportedRepos(here, true), [
      { fullName: 'acme/site', state: 'ready', name: 'site-2' },
      { fullName: 'acme/api', state: 'missing' },
    ])
    assert.equal(JSON.stringify(reportedRepos(here, false)).includes('site-2'), false)
    renameSync(folder, `${folder}-old`)
    const gone = await see(await settleLinks(root, settled))

    // What is left is the copy in the project's folder, which the link had not touched.
    assert.deepEqual([gone[0]?.state, gone[0]?.linked?.moved], ['ready', true])
    assert.equal(existsSync(path.join(root, 'site-2')), false)
    assert.deepEqual(reportedRepos(gone, true)[0], { fullName: 'acme/site', state: 'ready' })
  } finally {
    done()
  }
})
