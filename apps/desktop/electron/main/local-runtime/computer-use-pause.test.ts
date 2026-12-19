// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  COMPUTER_USE_ACTIVE_MS,
  computerUseActive,
  noteComputerUse,
  onComputerUseChange,
} from '../../mexerica/computer-use-activity.ts'
import { withComputerAccessTunnel } from '../../mexerica/computer-access/tunnel.ts'

import {
  announceStopMarks,
  computerAccessAllows,
  computerStopMarks,
  computerUsePaused,
  onComputerAccessRevoked,
  pauseComputerUse,
  readComputerAccess,
  resumeComputerUse,
  withComputerAccessRequest,
  writeComputerAccess,
  writeComputerPreferences,
} from './computer-access.ts'
import { LocalCuaStream } from './cua-stream.ts'
import { COMPUTER_USE_PAUSED, LocalExecStream } from './exec-stream.ts'

import type { CuaHost, CuaToolResult } from './cua-host.ts'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
const PAUSED = /person paused computer use on this computer/

function computer() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pause-'))

  writeComputerAccess(dir, { screen: true, apps: true, terminal: true })

  return dir
}

function cuaStream(dir: string, run: (signal: AbortSignal) => Promise<CuaToolResult>) {
  return new LocalCuaStream({
    gate: (kind, chat = false) => computerAccessAllows(readComputerAccess(dir), kind, false, chat),
    onRevoked: (listener) => onComputerAccessRevoked(dir, listener),
    stopMark: (kind) => computerStopMarks(dir)[kind],
    paused: () => computerUsePaused(dir),
    driver: () => ({ command: process.execPath, args: [], env: {} }),
    policy: async () => ({ allow: true }),
    host: () =>
      ({
        run: (_call: unknown, signal: AbortSignal) => run(signal),
      }) as unknown as CuaHost,
  })
}

let sessions = 0

async function cua(dir: string, run: (signal: AbortSignal) => Promise<CuaToolResult>) {
  const stream = cuaStream(dir, run)
  const result = new Promise<string>((resolve) => {
    stream.addEventListener('message', (event) => resolve(String(event.data)))
  })

  await tick()
  stream.send(
    JSON.stringify({
      t: 'call',
      session: `pause-${++sessions}`,
      turn: 't',
      tool: 'screenshot',
      computerAccess: 'screen',
      approvedInChat: true,
    }),
  )

  return await result
}

const ran = () => Promise.resolve({ content: [{ type: 'text', text: 'ran' }] })

async function terminal(dir: string): Promise<string> {
  const stream = new LocalExecStream({
    terminalGate: (chat) => computerAccessAllows(readComputerAccess(dir), 'terminal', false, chat),
    stopMark: () => computerStopMarks(dir).terminal,
    paused: () => computerUsePaused(dir),
    runLocalCommand: async () => ({ stdout: 'ok', stderr: '', exitCode: 0 }),
    abortClientTools: () => {},
  })
  const answer = new Promise<string>((resolve) => {
    stream.addEventListener('message', (event) => resolve(String(event.data)))
  })

  await tick()
  stream.send(JSON.stringify({ action: 'list', sessionId: 's', approvedInChat: true }))

  return await answer
}

test('a pause keeps the switches, cuts every mark, and only resuming here lets calls run', async () => {
  const dir = computer()
  const before = computerStopMarks(dir)

  assert.match(await cua(dir, ran), /"ran"/)
  pauseComputerUse(dir)
  assert.equal(computerUsePaused(dir), true)
  assert.deepEqual(readComputerAccess(dir), { screen: true, apps: true, terminal: true })
  for (const kind of ['screen', 'apps', 'terminal'] as const)
    assert.notEqual(computerStopMarks(dir)[kind], before[kind])
  assert.match(await cua(dir, ran), PAUSED, 'even approved in chat')
  assert.match(await terminal(dir), PAUSED)
  writeComputerAccess(dir, { apps: false })
  assert.equal(computerUsePaused(dir), true, 'a switch change keeps the pause')
  resumeComputerUse(dir)
  assert.equal(computerUsePaused(dir), false)
  assert.match(await cua(dir, ran), /"ran"/)
  assert.match(await terminal(dir), /"ok"/)
  assert.equal(COMPUTER_USE_PAUSED.includes('nothing ran'), true)
})

test('a pause ends a call in flight at once', async () => {
  const dir = computer()
  const waiting = cua(
    dir,
    (signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () =>
          resolve({ content: [{ type: 'text', text: 'cancelled' }] }),
        )
      }),
  )

  await tick()
  await tick()
  pauseComputerUse(dir)
  assert.doesNotMatch(await waiting, /"ran"/)
})

test('with phone resume off, a phone may pause through the access request, never resume', async () => {
  const dir = computer()
  const request = withComputerAccessRequest(undefined, dir)

  writeComputerPreferences(dir, { phoneResume: false })
  await request({ method: 'computerAccess', paused: true })
  assert.equal(computerUsePaused(dir), true)
  await request({ method: 'computerAccess', paused: false, screen: true })
  assert.equal(computerUsePaused(dir), true)
  resumeComputerUse(dir)
  assert.equal(computerUsePaused(dir), false)
})

test("with phone resume on, the owner's phone resumes a pause (MEP-1241)", async () => {
  const dir = computer()
  const request = withComputerAccessRequest(undefined, dir)

  writeComputerPreferences(dir, { phoneResume: true })
  await request({ method: 'computerAccess', paused: true })
  assert.equal(computerUsePaused(dir), true)
  const answer = (await request({ method: 'computerAccess', paused: false })) as {
    computerPaused: boolean
  }

  assert.equal(answer.computerPaused, false)
  assert.equal(computerUsePaused(dir), false)
  assert.match(await cua(dir, ran), /"ran"/)
})

test('the status says the computer is paused and is announced again on pause and on resume', async () => {
  const dir = computer()
  const tunnel = withComputerAccessTunnel({ status: () => ({ agents: {} }) }, dir, () => {})
  const announced: unknown[] = []

  announceStopMarks(dir, () => announced.push(tunnel.status().computerPaused))
  assert.equal(tunnel.status().computerPaused, false)
  pauseComputerUse(dir)
  await tick()
  await tick()
  assert.equal(announced.at(-1), true)
  resumeComputerUse(dir)
  await tick()
  await tick()
  assert.equal(announced.at(-1), false)
})

test('a bot counts as using the computer for a while after its last call', () => {
  let changes = 0
  const off = onComputerUseChange(() => changes++)
  const now = Date.now() + 10 * COMPUTER_USE_ACTIVE_MS

  try {
    assert.equal(computerUseActive(now), false)
    noteComputerUse(now)
    assert.equal(computerUseActive(now), true)
    assert.equal(changes, 1)
    noteComputerUse(now + 1)
    assert.equal(changes, 1, 'only a change is announced')
    assert.equal(computerUseActive(now + COMPUTER_USE_ACTIVE_MS + 2), false)
  } finally {
    off()
  }
})
