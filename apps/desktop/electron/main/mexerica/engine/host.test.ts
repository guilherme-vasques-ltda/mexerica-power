import './test-enabled.ts'

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import {
  parseInstance,
  readInstances,
  writeInstances,
} from '../../local-runtime/agent-instances.ts'
import { LOCAL_AGENT_PROVIDERS } from '../../local-runtime/providers.ts'

import { enginePackage, engineProvider, engineVersion } from './inventory.ts'
import { config, fixture, setup } from './test-host.ts'

const { probeAgentCli } = await import('../../local-runtime/agent-cli.ts')
const { deleteAgentCredentials } = await import('../../local-runtime/agent-credentials.ts')
const { prepareIsolatedAgentHome } = await import('../../local-runtime/agent-home.ts')

test('the previous catalog retains only external instances', (t) => {
  const { root, ref } = setup(t)
  const legacy = { instanceId: randomUUID(), provider: 'pi' as const, label: 'External' }
  const dir = path.join(root, 'users', 'owner')

  writeInstances(dir, [legacy])
  assert.ok(!LOCAL_AGENT_PROVIDERS.some((name) => String(name) === ref.provider))
  assert.throws(() => parseInstance({ ...legacy, provider: ref.provider }))
  for (const provider of ['pi', 'opencode']) {
    assert.throws(() => parseInstance({ ...ref, provider, label: 'External' }))
  }
  writeInstances(dir, readInstances(dir))
  assert.deepEqual(readInstances(dir), [legacy])
})

test('login, models, usage, restart and removal resolve a single local identity', async (t) => {
  const { root, host, identity, id, profile, store } = setup(t)
  const second = host.create().instanceId

  await assert.rejects(host.probe(id), /Connect/)
  await assert.rejects(host.connect(id, config, ''), /Connect/)
  await host.connect(id, config, 'demo')
  await host.connect(second, { ...config, model: 'other' }, 'other')
  assert.deepEqual(await host.restart(id), {
    provider: engineProvider,
    origin: 'embedded',
    version: engineVersion,
    models: ['demo'],
    tokens: 0,
  })
  for (const field of ['owner', 'device', 'server'] as const) {
    const original = identity[field]

    identity[field] = 'other'
    await assert.rejects(host.probe(id), /profile/)
    await assert.rejects(host.signOut(id), /profile/)
    identity[field] = original
  }
  assert.equal(store.size, 2)
  await host.signOut(id)
  await assert.rejects(host.restart(id), /Connect/)
  await host.remove(id)
  assert.equal(existsSync(profile.folder), false)
  assert.deepEqual((await host.probe(second)).models, ['other'])
  assert.deepEqual(readdirSync(root).sort(), [enginePackage.file, 'engine-profiles'].sort())
})

test('no operation repairs an unavailable local instance or uses another connection', async (t) => {
  const { host, id, file, profile, store } = setup(t)

  await host.connect(id, config, 'demo')
  const record = path.join(profile.folder, 'origin.json')
  const initial = readFileSync(record)
  const before = Array.from(store)

  async function unavailable() {
    for (const action of [
      () => host.probe(id),
      () => host.restart(id),
      () => host.remove(id),
      () => host.connect(id, config, 'other'),
      () => host.turn(id, { conversation: 'one', prompt: 'hello', text: () => assert.fail() }),
    ])
      await assert.rejects(action(), /profile|verified/)
    assert.deepEqual(Array.from(store), before)
  }

  rmSync(file)
  await unavailable()
  writeFileSync(file, 'wrong')
  await unavailable()
  writeFileSync(file, fixture)
  rmSync(record)
  await assert.rejects(host.signOut(id), /profile/)
  await unavailable()
  assert.equal(existsSync(record), false)
  writeFileSync(record, initial.toString().replace('embedded', 'external'))
  await assert.rejects(host.signOut(id), /profile/)
  await unavailable()
})

for (const damage of ['missing', 'changed']) {
  test(`sign-out only revokes the selected connection when the module is ${damage}`, async (t) => {
    const { host, id, file, profile, store } = setup(t)
    const other = host.create().instanceId
    const record = path.join(profile.folder, 'origin.json')
    const original = readFileSync(record)

    await host.connect(id, config, 'demo')
    await host.connect(other, { ...config, model: 'second' }, 'other')
    if (damage === 'missing') rmSync(file)
    else writeFileSync(file, 'changed')

    await host.signOut(id)
    assert.equal(store.size, 1)
    assert.equal(store.has(profile.account), false)
    assert.deepEqual(readFileSync(record), original)
    assert.equal(existsSync(file), damage !== 'missing')
    await assert.rejects(host.remove(id), /verified/)
    writeFileSync(file, fixture)
    await assert.rejects(host.probe(id), /Connect/)
    assert.deepEqual((await host.probe(other)).models, ['second'])
  })
}

test(
  'personal, external and embedded profiles remain separate',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { root, host, profile, id } = setup(t)
    const personal = path.join(root, 'personal')
    const external = prepareIsolatedAgentHome('pi', path.join(root, 'external'), '')

    assert.ok(external)
    const log = path.join(root, 'probes')
    const binary = path.join(root, 'pi')

    for (const [folder, marker] of [
      [personal, 'personal'],
      [external, 'external'],
      [profile.home, 'embedded'],
    ]) {
      const agent = path.join(folder, '.pi', 'agent')

      mkdirSync(agent, { recursive: true })
      writeFileSync(path.join(agent, 'auth.json'), marker)
      writeFileSync(path.join(folder, 'marker'), marker)
    }
    writeFileSync(binary, `#!/bin/sh\necho "$0|$HOME|$USERPROFILE|$1" >> "${log}"\necho 1.9.0\n`, {
      mode: 0o700,
    })
    const probe = () =>
      probeAgentCli('pi', { HOME: personal, USERPROFILE: personal, PATH: root }, external)
    const [outside, inside] = await Promise.all([
      probe(),
      host.connect(id, config, 'demo').then(() => host.probe(id)),
    ])

    assert.ok(outside.installed && outside.loggedIn)
    assert.equal(outside.path, binary)
    assert.equal(outside.version, '1.9.0')
    assert.equal(inside.version, engineVersion)
    assert.equal(inside.origin, 'embedded')
    await host.signOut(id)
    assert.ok((await probe()).installed)
    deleteAgentCredentials('pi', external)
    assert.equal(readFileSync(path.join(personal, '.pi', 'agent', 'auth.json'), 'utf8'), 'personal')
    assert.equal(
      readFileSync(path.join(profile.home, '.pi', 'agent', 'auth.json'), 'utf8'),
      'embedded',
    )
    assert.equal(existsSync(path.join(external, '.pi', 'agent', 'auth.json')), false)
    const launches = readFileSync(log, 'utf8').trim().split('\n')

    assert.equal(launches.length, 2)
    for (const launch of launches) {
      const [executable, home, userProfile, arg] = launch.split('|')

      assert.equal(executable, binary)
      assert.ok(home && home !== external && home !== personal && home !== profile.home)
      assert.equal(userProfile, home)
      assert.equal(arg, '--version')
      assert.equal(existsSync(home), false)
    }
    renameSync(profile.home, `${profile.home}-saved`)
    symlinkSync(personal, profile.home, 'dir')
    await assert.rejects(host.remove(id), /profile/)
    assert.equal(readFileSync(path.join(personal, 'marker'), 'utf8'), 'personal')
    rmSync(profile.home)
    renameSync(`${profile.home}-saved`, profile.home)
    await host.remove(id)
    assert.equal(readFileSync(path.join(external, 'marker'), 'utf8'), 'external')
  },
)
