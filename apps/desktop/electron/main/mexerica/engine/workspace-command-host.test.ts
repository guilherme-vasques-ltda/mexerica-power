import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { workspaceCommands } from './workspace-command-host.ts'

import type { CommandHost } from './workspace-command-host.ts'
import type { TestContext } from 'node:test'

const directory = process.env.MEXERICA_TEST_TERMINAL_RESOURCES
const linux = {
  skip: !directory || process.platform !== 'linux' ? 'Requires prepared terminal worker' : false,
}
const signal = new AbortController().signal

async function setup(t: TestContext) {
  const base = await mkdtemp(path.join(tmpdir(), 'workspace-command-'))
  const appRoot = await mkdtemp(path.join(tmpdir(), 'command-profile-'))
  const turn = randomUUID()
  const scope = {
    owner: 'owner',
    actor: 'owner',
    team: 'team',
    chat: 'chat',
    turn,
    device: 'device',
    deviceOwner: 'owner',
    folder: randomUUID(),
    offerHash: 'a'.repeat(64),
    mode: 'automatic' as const,
    turnOrigin: 'owner' as const,
  }
  const events: string[] = []
  let external = false
  const host: CommandHost = {
    directory: directory ?? '',
    root: base,
    appRoot,
    authority: () => ({ scope, readExternal: external }),
    recheck: () => Promise.resolve(),
    approve: (card) => {
      assert.equal(card.root, base)
      assert.equal(card.device, 'device')
      assert.equal(card.git, true)
      events.push('ask')

      return Promise.resolve({ hash: card.hash, owner: 'owner' })
    },
    markExternal: () => {
      external = true
    },
    report: ({ state }) => {
      events.push(state)
    },
    safeOutput: (text) => text,
  }

  t.after(() =>
    Promise.all([base, appRoot].map((dir) => rm(dir, { recursive: true, force: true }))).then(
      () => {},
    ),
  )

  return { host, events, scope }
}

test('real Pi asks before local Git and a replay cannot run twice', linux, async (t) => {
  const { host, events } = await setup(t)
  const commands = workspaceCommands(host)

  const result = await commands.run('git --version', 10000, signal)

  assert.match(result.output, /^git version /u)
  assert.equal(result.exitCode, 0)
  assert.deepEqual(events, ['ask', 'running', 'completed'])
  await assert.rejects(workspaceCommands(host).run('git --version', 10000, signal))
  assert.deepEqual(events, ['ask', 'running', 'completed'])
})

test(
  'the script worker checks the exact immutable copy before showing the execution card',
  linux,
  async (t) => {
    const { host, events } = await setup(t)
    const commands = workspaceCommands(host)
    const source = '#!/bin/bash\ngit diff\n'
    const hash = createHash('sha256').update(source).digest('hex')

    await assert.rejects(commands.run('git diff', 10000, signal, { source: source + 'pwd', hash }))
    assert.deepEqual(events, [])
    assert.equal((await commands.run('git init -q .', 10000, signal)).exitCode, 0)
    const prior = host.approve

    host.approve = (card, stop) => {
      assert.equal(card.scriptHash, hash)

      return prior(card, stop)
    }
    assert.equal((await commands.run('git diff', 10000, signal, { source, hash })).exitCode, 0)
    assert.equal(events.filter((event) => event === 'ask').length, 2)
  },
)

test('local Git stages only the approved test file and shows its diff', linux, async (t) => {
  const { host, events } = await setup(t)
  const commands = workspaceCommands(host)

  await writeFile(path.join(host.root, 'example.txt'), 'hello\n')
  assert.equal((await commands.run('git init -q .', 10000, signal)).exitCode, 0)
  assert.equal((await commands.run('git add -- example.txt', 10000, signal)).exitCode, 0)
  const result = await commands.run('git diff --cached -- example.txt', 10000, signal)

  assert.equal(result.exitCode, 0)
  assert.match(result.output, /\+hello/u)
  assert.equal(events.filter((event) => event === 'ask').length, 3)
})

test(
  'full access on the owner device is direct only until the first external result',
  linux,
  async (t) => {
    const { host, scope, events } = await setup(t)
    const authority = host.authority

    host.authority = () => ({
      scope: { ...scope, mode: 'full-access' },
      readExternal: authority()?.readExternal ?? true,
    })
    const commands = workspaceCommands(host)

    assert.equal((await commands.run('printf test', 10000, signal)).output, 'test')
    assert.deepEqual(events, ['running', 'completed'])
    await commands.run('git --version', 10000, signal)
    assert.deepEqual(events, ['running', 'completed', 'ask', 'running', 'completed'])
  },
)

test(
  'no execution after denial, changed scope, expired signal or a mismatched approval',
  linux,
  async (t) => {
    for (const mode of ['cancel', 'deny', 'scope', 'hash', 'actor', 'revoke']) {
      const { host, events } = await setup(t)
      const controller = new AbortController()

      host.approve = ({ hash }) => {
        if (mode === 'cancel') controller.abort()
        if (mode === 'scope') host.authority = () => null
        if (mode === 'revoke') host.recheck = () => Promise.reject(new Error('revoked'))

        return Promise.resolve(
          mode === 'deny'
            ? null
            : {
                hash: mode === 'hash' ? 'different' : hash,
                owner: mode === 'actor' ? 'guest' : 'owner',
              },
        )
      }
      await assert.rejects(workspaceCommands(host).run('printf ignored', 5000, controller.signal))
      assert.deepEqual(events, [])
    }
  },
)
