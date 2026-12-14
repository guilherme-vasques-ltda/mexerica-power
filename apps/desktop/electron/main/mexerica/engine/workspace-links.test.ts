import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { workspaceLinks } from './workspace-links.ts'

import type { TestContext } from 'node:test'

const target = {
  teamId: 'team',
  sessionId: 'bot',
  runtimeId: 'local_owner_device_mexerica-engine_engine-11111111-1111-1111-1111-111111111111',
}
const local = { owner: 'owner', device: 'device', server: 'https://example.invalid' }
const instance = target.runtimeId.split('_').at(-1) ?? ''
const linux = { skip: process.platform !== 'linux' }

async function setup(t: TestContext) {
  const base = await mkdtemp(path.join(tmpdir(), 'folder-selection-'))
  const app = path.join(base, 'app')
  const project = path.join(base, 'project')

  await mkdir(app)
  await mkdir(project)
  t.after(() => rm(base, { recursive: true, force: true }))
  let identity = local
  const links = workspaceLinks(app, () => identity)

  return {
    base,
    app,
    project,
    links,
    switchAccount: () => {
      identity = { ...local, owner: 'other' }
    },
  }
}

test('screen selection cannot smuggle a directory and revocation invalidates pending approval', async (t) => {
  const { links, project, switchAccount } = await setup(t)

  await assert.rejects(links.prepare(target, project, 5))
  const pending = await links.prepare(target, '', 5)

  links.clear(target)
  assert.throws(() => pending.commit({ folder: pending.folder, version: 5 }))
  const approved = await links.prepare(target, '', 5)

  approved.commit({ folder: approved.folder, version: 5 })
  assert.deepEqual(links.resolve(instance, 'team', 'bot'), {
    root: '',
    folder: approved.folder,
    version: 5,
  })
  assert.equal(links.resolve(instance, 'team', 'other'), undefined)
  switchAccount()
  assert.equal(links.resolve(instance, 'team', 'bot'), undefined)
})

test(
  'a native selection binds only its opaque ID to one owner, runtime, team and conversation',
  linux,
  async (t) => {
    const { links, project, switchAccount } = await setup(t)
    const selected = await links.prepare(target, project, 2)

    assert.equal(links.resolve(instance, 'team', 'bot'), undefined)
    assert.match(selected.folder, /^[a-f0-9-]{36}$/u)
    assert.equal(JSON.stringify(selected).includes(project), false)
    assert.throws(() => selected.commit({ folder: 'wrong', version: 2 }))
    const fresh = await links.prepare(target, project, 2)

    fresh.commit({ folder: fresh.folder, version: 2 })
    assert.equal(links.resolve(instance, 'team', 'bot')?.root, project)
    for (const [id, team, chat] of [
      ['other', 'team', 'bot'],
      [instance, 'different', 'bot'],
      [instance, 'team', 'other'],
    ] as const)
      assert.equal(links.resolve(id, team, chat), undefined)
    switchAccount()
    assert.equal(links.resolve(instance, 'team', 'bot'), undefined)
  },
)

test(
  'a replaced folder, revoked selection and delayed acceptance cannot grant access',
  linux,
  async (t) => {
    const { links, project } = await setup(t)
    const first = await links.prepare(target, project, 1)

    links.clear(target)
    assert.throws(() => first.commit({ folder: first.folder, version: 1 }))
    const second = await links.prepare(target, project, 1)

    second.commit({ folder: second.folder, version: 1 })
    await rename(project, project + '-before')
    await mkdir(project)
    assert.equal(links.resolve(instance, 'team', 'bot'), undefined)
  },
)

test(
  'the app directory, its parent, private folders and aliases cannot be selected',
  linux,
  async (t) => {
    const { links, project, base, app } = await setup(t)

    await symlink(project, path.join(base, 'alias'))
    await mkdir(path.join(project, '.ssh'))
    for (const root of [app, base, path.join(base, 'alias'), path.join(project, '.ssh')])
      await assert.rejects(links.prepare(target, root, 1))
    await assert.rejects(links.prepare({ ...target, runtimeId: 'local_other' }, project, 2))
  },
)
