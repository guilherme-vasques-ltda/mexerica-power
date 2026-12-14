import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'

import { expect, test } from 'bun:test'

import { appProofChannel, exclusiveAppSession, nativeSession } from './app-proof'

import type { ProofContext } from './app-proof'

const context: ProofContext = {
  productOrigin: 'https://app.example.com',
  userId: 'owner',
  teamId: 'team',
  appSessionId: randomUUID(),
  installationId: randomUUID(),
  deviceId: randomUUID(),
  botId: 'bot',
  sessionId: 'bot',
  requestId: 'card',
  executionId: 'run',
  grantId: randomUUID(),
  serverId: 'server',
  revision: 'one',
  resource: 'https://example.com/mcp',
  issuer: 'https://example.com',
  scopes: ['catalog:read'],
  profile: 'page-v1',
  fingerprint: 'a'.repeat(64),
  actionHash: 'b'.repeat(64),
  replicaId: 'first',
}

async function app() {
  const path = fileURLToPath(
    new URL('../../../fixtures/mexerica/mcp-login/app-child.mjs', import.meta.url),
  )
  const child = fork(path, [], {
    execPath: 'node',
    execArgv: ['--experimental-strip-types'],
    serialization: 'json',
    silent: true,
    env: { PATH: process.env.PATH },
  })
  const output: Buffer[] = []

  child.stdout?.on('data', (data: Buffer) => output.push(data))
  child.stderr?.on('data', (data: Buffer) => output.push(data))
  const read = async () => {
    const [response] = await once(child, 'message')

    return response as { key?: string; proof?: string; pid: number }
  }
  const ask = (input: Record<string, unknown>) => {
    const reply = read()

    child.send(input)

    return reply
  }
  const started = await read()

  expect(started.pid).not.toBe(process.pid)

  return { key: Buffer.from(started.key ?? '', 'base64'), ask, close: () => child.kill(), output }
}

test('a separate app process answers once, only for its own account, session, key and approved body', async () => {
  const desktop = await app()
  const other = await app()
  const pipe = appProofChannel('first')
  const signal = new AbortController()
  const issue = () => pipe.issue(context, desktop.key, signal.signal)

  try {
    const packet = await issue()
    const reply = await desktop.ask({ context, packet, confirm: true })

    expect(Boolean(reply.proof)).toBe(true)
    expect(pipe.take(context, packet.id, reply.proof)).toBe(true)
    expect(pipe.take(context, packet.id, reply.proof)).toBe(false)
    const swapped = await issue()

    expect(Boolean((await other.ask({ context, packet: swapped, confirm: true })).proof)).toBe(
      false,
    )
    expect(Boolean((await desktop.ask({ context, packet: swapped, confirm: false })).proof)).toBe(
      false,
    )
    for (const change of [
      { userId: 'other' },
      { teamId: 'other' },
      { appSessionId: 'other' },
      { installationId: 'other' },
      { deviceId: 'other' },
      { botId: 'other' },
      { requestId: 'other' },
      { grantId: 'other' },
      { serverId: 'other' },
      { revision: 'other' },
      { resource: 'https://example.com/other' },
      { issuer: 'https://other.example.com' },
      { scopes: ['blog:read'] },
      { fingerprint: 'd'.repeat(64) },
      { profile: 'other-v1' },
      { sessionId: 'other' },
      { executionId: 'other' },
      { actionHash: 'd'.repeat(64) },
      { productOrigin: 'https://other.example.com' },
    ]) {
      const next = await issue()
      const wrong = { ...context, ...change }

      expect(
        Boolean((await desktop.ask({ context: wrong, packet: next, confirm: true })).proof),
      ).toBe(false)
      const fresh = await issue()
      const correct = await desktop.ask({ context, packet: fresh, confirm: true })

      expect(Boolean(correct.proof)).toBe(true)
      expect(pipe.take(wrong, fresh.id, correct.proof)).toBe(false)
      expect(pipe.take(context, fresh.id, correct.proof)).toBe(false)
    }
    expect(Buffer.concat(desktop.output).includes(reply.proof ?? 'missing')).toBe(false)
  } finally {
    pipe.close()
    desktop.close()
    other.close()
  }
})

test('app-only session drops pending requests across replicas and refuses runtime or stale credentials', async () => {
  const desktop = await app()
  const lifetime = new AbortController()
  let actor = 'app'
  let replica = 'first'
  let connected = true
  const authority = () => ({
    ...context,
    kind: actor,
    replicaId: replica,
    confirmedKey: desktop.key,
    live: connected,
    signal: lifetime.signal,
  })
  const session = exclusiveAppSession(authority)

  try {
    for (const platform of ['darwin', 'win32', 'linux', 'ios', 'android', 'cli', 'other']) {
      expect(nativeSession(platform, authority)).toBeNull()
    }
    actor = 'runtime'
    await expect(session.start(context)).rejects.toThrow()
    actor = 'app'
    const packet = await session.start(context)
    const { proof } = await desktop.ask({ context, packet, confirm: true })

    replica = 'second'
    expect(session.finish(context, packet.id, proof)).toBe(false)
    replica = 'first'
    expect(session.finish(context, packet.id, proof)).toBe(false)
    const again = await session.start(context)
    const reply = await desktop.ask({ context, packet: again, confirm: true })

    connected = false
    expect(session.finish(context, again.id, reply.proof)).toBe(false)
    connected = true
    expect(session.finish(context, again.id, reply.proof)).toBe(false)
    const last = await session.start(context)
    const accepted = await desktop.ask({ context, packet: last, confirm: true })

    expect(session.finish(context, last.id, accepted.proof)).toBe(true)
    expect(session.finish(context, last.id, accepted.proof)).toBe(false)
    lifetime.abort()
    await expect(session.start(context)).rejects.toThrow()
  } finally {
    session.close()
    desktop.close()
  }
})

test('replica change, lock, sign-out and expiry cancel the pending proof', async () => {
  const desktop = await app()
  let now = Date.now()
  const first = appProofChannel('first', () => now)
  const second = appProofChannel('second', () => now)

  try {
    for (const cause of ['lock', 'sign-out', 'deadline', 'replica']) {
      const exit = new AbortController()
      const packet = await first.issue(context, desktop.key, exit.signal)
      const { proof } = await desktop.ask({ context, packet, confirm: true })

      expect(Boolean(proof)).toBe(true)
      if (cause === 'replica') {
        first.close()
        expect(second.take({ ...context, replicaId: 'second' }, packet.id, proof)).toBe(false)
        await expect(first.issue(context, desktop.key, exit.signal)).rejects.toThrow()
      } else if (cause === 'deadline') now += 30_001
      else exit.abort()
      expect(first.take(context, packet.id, proof)).toBe(false)
      now = Date.now()
    }
  } finally {
    first.close()
    second.close()
    desktop.close()
  }
})
