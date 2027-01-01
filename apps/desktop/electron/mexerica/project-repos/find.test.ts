/* eslint-disable sonarjs/no-os-command-from-path */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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

import { folderIdentity } from '../../project-workspaces/paths.ts'
import { OwnFolders } from '../project-folders-own.ts'

import { chooseFound, findFolders, standingLinks } from './find.ts'
import { RepoFinds } from './finds-store.ts'
import { runRepoLink } from './operations.ts'

import type { FindDeps, FindProject } from './find.ts'
import type { LinkedRepo } from './linked.ts'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const C = '00000000-0000-4000-8000-00000000000c'
const fullName = 'aurora/notas'
const vault = {
  seal: (value: string) => Buffer.from(`sealed ${value}`),
  open: (bytes: Buffer) => bytes.toString().slice('sealed '.length),
}
const project = (id: string, name: string, over: Partial<FindProject> = {}): FindProject => ({
  id,
  name,
  folder: `Mexerica/${name}`,
  visibility: 'private',
  createdBy: 'ana',
  repos: [{ fullName }],
  ...over,
})

function setup(t: { after: (done: () => void) => void }) {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-find-')))
  const root = path.join(home, 'Mexerica', 'loja')
  const file = path.join(home, 'app', 'finds.json')
  const state = {
    links: [] as LinkedRepo[],
    projects: [project(A, 'loja'), project(B, 'feira'), project(C, 'bosque')],
    apart: [] as string[],
    cloning: [] as string[],
  }

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const links = {
    read: () => state.links,
    write: (next: LinkedRepo[]) => {
      state.links = next
    },
  }
  const list = new OwnFolders(path.join(home, 'app', 'folders.json'), () => vault)
  const beside = {
    left: () => list.read().finds === true,
    note: () => {
      list.update((data) => {
        data.finds = true
      })
    },
  }
  const deps: FindDeps = {
    userId: 'ana',
    owner: 'o',
    appData: path.join(home, 'app'),
    projects: async () => state.projects,
    localFolder: async () => root,
    roots: (all) => all.map((item) => path.join(home, item.folder)),
    apart: async () => state.apart,
    cloning: () => state.cloning,
    links,
    finds: new RepoFinds(file, () => vault, beside),
  }
  const git = (folder: string, ...args: string[]) =>
    execFileSync('git', ['-C', folder, ...args], { stdio: 'pipe' })
  const checkout = (name: string, repo = fullName) => {
    const folder = path.join(home, name)

    mkdirSync(folder, { recursive: true })
    execFileSync('git', ['init', '-q', folder])
    git(folder, 'remote', 'add', 'origin', `https://github.com/${repo}.git`)

    return folder
  }
  /** As the person located it for another project. */
  const located = async (folder: string, over: Partial<LinkedRepo> = {}) => {
    state.links.push({
      owner: 'o',
      teamId: 't',
      projectId: B,
      fullName,
      root: path.join(home, 'Mexerica', 'feira'),
      name: 'notas',
      ...(await folderIdentity(folder)),
      ...over,
    })

    return folder
  }
  const find = () => findFolders('t', A, deps)
  const mine = () => state.links.filter((item) => item.projectId === A)
  const nothing = async (why: string) => {
    assert.deepEqual(await find(), { linked: [], choices: [] }, why)
    assert.deepEqual(mine(), [], why)
    assert.equal(existsSync(path.join(root, 'notas')), false, why)
  }
  const unlink = () =>
    runRepoLink(
      't',
      { kind: 'unlinkRepo', projectId: A, fullName },
      {
        ...deps,
        project: async () => state.projects[0],
        look: async () => 0,
        pick: async () => null,
      },
    )

  return {
    home,
    root,
    file,
    beside,
    state,
    deps,
    git,
    checkout,
    located,
    find,
    mine,
    nothing,
    unlink,
  }
}

test('the folder located for another project of the person is linked and says where else it is used', async (t) => {
  const { checkout, located, find, mine, root } = setup(t)
  const folder = await located(checkout('Documentos/notas'))

  assert.deepEqual(await find(), {
    linked: [{ fullName, path: folder, also: 'feira' }],
    choices: [],
  })
  assert.equal(realpathSync(path.join(root, 'notas')), folder)
  assert.equal(mine()[0]?.auto, true)
  assert.deepEqual(await find(), { linked: [], choices: [] })
})

test('a clone the app finished is found, and the same folder written down twice counts once', async (t) => {
  const { checkout, located, find, deps } = setup(t)
  const folder = await located(checkout('Mexerica/bosque/notas'))

  deps.finds.cloned({ owner: 'o', teamId: 't', fullName, ...(await folderIdentity(folder)) })
  assert.equal((await find()).linked.length, 1)
})

test('a folder the app never wrote down is not found, wherever it is', async (t) => {
  const { checkout, nothing } = setup(t)

  checkout('Documentos/notas')
  checkout('Mexerica/feira/notas')
  await nothing('not recorded')
})

test('the address decides, not the name: another repository, a second address or a changed one', async (t) => {
  const { checkout, located, nothing, git, state } = setup(t)
  const other = checkout('um/notas', 'outra/notas')

  await located(other, { fullName: 'outra/notas' })
  git(other, 'remote', 'add', 'mais', `https://github.com/${fullName}.git`)
  await nothing('a second remote')
  git(other, 'remote', 'set-url', 'origin', `https://github.com/${fullName}.git`)
  await nothing('origin changed to pass as it')
  state.links = []
  const gone = await located(checkout('dois/notas'))

  git(gone, 'remote', 'set-url', '--add', 'origin', 'https://github.com/outra/notas.git')
  await nothing('two addresses in origin')
  git(gone, 'remote', 'set-url', '--delete', 'origin', 'aurora/notas')
  await nothing('origin is another repository now')
  git(gone, 'remote', 'remove', 'origin')
  const settings = path.join(gone, 'extra')

  writeFileSync(settings, `[remote "origin"]\n\turl = https://github.com/${fullName}.git\n`)
  git(gone, 'config', 'include.path', settings)
  await nothing('an address from another file')
})

test('of two folders the person chooses, or says none and is not asked again', async (t) => {
  const { checkout, located, find, deps, mine, nothing, root } = setup(t)
  const first = await located(checkout('um/notas'))
  const second = await located(checkout('dois/notas'), { projectId: C })

  assert.deepEqual(await find(), { linked: [], choices: [{ fullName, folders: [first, second] }] })
  assert.equal(
    await chooseFound('t', { projectId: A, fullName, path: path.join(root, 'x') }, deps),
    false,
  )
  assert.deepEqual(mine(), [])
  assert.equal(await chooseFound('t', { projectId: A, fullName, path: second }, deps), true)
  assert.equal(realpathSync(path.join(root, 'notas')), second)
  rmSync(path.join(root, 'notas'))
  deps.links.write(deps.links.read().filter((item) => item.projectId !== A))
  deps.finds.decline({ owner: 'o', teamId: 't', projectId: A, fullName })
  await nothing('said none')
})

test('a folder that is gone, or another in its place, is left alone', async (t) => {
  const { checkout, located, nothing } = setup(t)
  const folder = await located(checkout('Documentos/notas'))

  renameSync(folder, `${folder}-x`)
  await nothing('gone')
  checkout('Documentos/notas')
  await nothing('replaced')
})

test('only in a project that is the person’s alone, for a repository Agents may use', async (t) => {
  const { checkout, located, nothing, state } = setup(t)

  await located(checkout('Documentos/notas'))
  for (const over of [
    { visibility: 'team' },
    { visibility: 'members' },
    { createdBy: 'bia' },
    { repos: [] },
    { repos: [{ fullName, useWithBots: false }] },
  ]) {
    state.projects[0] = project(A, 'loja', over)
    await nothing(JSON.stringify(over))
  }
})

test('another account or team, a clone on its way, or the project’s own copy', async (t) => {
  const { checkout, located, find, mine, nothing, state } = setup(t)
  const folder = checkout('Documentos/notas')

  await located(folder, { owner: 'bia' })
  await located(folder, { teamId: 'outra' })
  await nothing('not theirs')
  state.links = []
  await located(folder)
  state.cloning = [fullName]
  await nothing('cloning')
  state.cloning = []
  checkout('Mexerica/loja/notas')
  assert.deepEqual(await find(), { linked: [], choices: [] })
  assert.deepEqual(mine(), [])
})

test('a folder that holds another project or one written down, or touches a reserved Agent’s', async (t) => {
  const { checkout, located, nothing, state, home, deps } = setup(t)
  const folder = await located(checkout('tudo'))
  const roots = deps.roots

  deps.roots = (all) => [...roots(all), path.join(folder, 'projeto')]
  await nothing('holds a project')
  deps.roots = roots
  await located(checkout('tudo/dentro', 'aurora/dentro'), { fullName: 'aurora/dentro', name: 'd' })
  await nothing('holds another folder')
  state.links.pop()
  for (const apart of [folder, path.join(folder, 'sub'), home]) {
    state.apart = [apart]
    await nothing(`reserved ${apart}`)
  }
})

test('undo takes only that link, keeps one made meanwhile, and lasts after the app opens again', async (t) => {
  const { checkout, located, find, state, file, deps, beside, unlink, root, nothing } = setup(t)
  const folder = await located(checkout('Documentos/notas'))

  await find()
  await located(checkout('Documentos/app', 'aurora/app'), {
    projectId: A,
    fullName: 'aurora/app',
    name: 'app',
    root,
  })
  await unlink()
  assert.deepEqual(
    state.links.map((item) => [item.projectId, item.fullName]),
    [
      [B, fullName],
      [A, 'aurora/app'],
    ],
  )
  assert.equal(existsSync(path.join(folder, '.git')), true)
  state.links.pop()
  deps.finds = new RepoFinds(file, () => vault, beside)
  await nothing('said no before')
  await runRepoLink(
    't',
    { kind: 'locateRepo', projectId: A, fullName },
    {
      ...deps,
      project: async () => state.projects[0],
      look: async () => 0,
      pick: async () => folder,
    },
  )
  const own = state.links.find((item) => item.projectId === A)

  assert.equal(own?.path, folder)
  assert.equal(own.auto, undefined)
})

test('a file of finds another program wrote finds nothing, now or later', async (t) => {
  const { checkout, file, beside, deps, nothing, state } = setup(t)
  const identity = await folderIdentity(checkout('Documentos/notas'))
  const clone = { owner: 'o', teamId: 't', fullName, ...identity }
  const forged = JSON.stringify({ clones: [clone], declined: [], mark: 'c2VhbGVkIHg=' })

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, forged)
  for (const once of [1, 2]) {
    deps.finds = new RepoFinds(file, () => vault, beside)
    await nothing(`forged ${String(once)}`)
    deps.finds.cloned(clone)
    state.links = []
  }
  deps.finds = new RepoFinds(file, () => undefined, beside)
  await nothing('no password vault')
})

test('the app puts its own finds back when they were changed while it is open', async (t) => {
  const { checkout, file, beside, deps, find } = setup(t)

  deps.finds.cloned({
    owner: 'o',
    teamId: 't',
    fullName,
    ...(await folderIdentity(checkout('Documentos/notas'))),
  })
  writeFileSync(file, '{}')
  deps.finds.restore()
  deps.finds = new RepoFinds(file, () => vault, beside)
  assert.equal((await find()).linked.length, 1)
})

test('a link the app made goes when the project is shared; one the person made stays', async (t) => {
  const { checkout, located, find, state, deps, root, mine } = setup(t)

  await located(checkout('Documentos/notas'))
  await find()
  await located(checkout('Documentos/app', 'aurora/app'), {
    projectId: A,
    fullName: 'aurora/app',
    name: 'app',
    root,
  })
  assert.equal((await standingLinks(state.projects, deps))(mine()[0]), true)
  state.projects[0] = project(A, 'loja', { visibility: 'members' })
  await standingLinks(state.projects, deps)
  assert.deepEqual(
    mine().map((item) => item.fullName),
    ['aurora/app'],
  )
  assert.equal(existsSync(path.join(root, 'notas')), false)
})

test('a no outlives its file: taken away while the app is closed, nothing is linked by itself', async (t) => {
  const { checkout, located, file, beside, deps, nothing } = setup(t)

  await located(checkout('Documentos/notas'))
  deps.finds.decline({ owner: 'o', teamId: 't', projectId: A, fullName })
  for (const once of [1, 2]) {
    rmSync(file, { force: true })
    deps.finds = new RepoFinds(file, () => vault, beside)
    await nothing(`file taken away ${String(once)}`)
  }
})
