// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { withComputerAccessTunnel } from '../../mexerica/computer-access/tunnel.ts'

import { createDockTerminalStream } from '../../agent/dock-terminal.ts'
import {
  announceStopMarks,
  computerAccessAllows,
  computerStopMarks,
  humanTookScreen,
  markComputerStop,
  onComputerAccessRevoked,
  readComputerAccess,
  stopAllComputerAccess,
  writeComputerAccess,
} from './computer-access.ts'
import { LocalCuaStream } from './cua-stream.ts'
import { LocalExecStream } from './exec-stream.ts'

import type { CuaHost, CuaToolResult } from './cua-host.ts'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
const text = (value: string): CuaToolResult => ({ content: [{ type: 'text', text: value }] })
const STOPPED = /person stopped computer use after this call was sent/

function computer() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'stop-mark-'))

  return {
    dir,
    deps: {
      gate: (kind: 'screen' | 'apps', chat = false) =>
        computerAccessAllows(readComputerAccess(dir), kind, false, chat),
      onRevoked: (listener: Parameters<typeof onComputerAccessRevoked>[1]) =>
        onComputerAccessRevoked(dir, listener),
      stopMark: (kind: 'screen' | 'apps') => computerStopMarks(dir)[kind],
      driver: () => ({ command: process.execPath, args: [], env: {} }),
      policy: async () => ({ allow: true }) as const,
    },
  }
}

let sessions = 0

/** Opens a stream, sends one call and returns its result; the host decides when the call runs. */
async function send(
  deps: ReturnType<typeof computer>['deps'],
  call: Record<string, unknown>,
  run: (allowed: () => boolean, signal: AbortSignal) => Promise<CuaToolResult>,
  arrived?: () => void,
): Promise<string> {
  let first = true
  const stream = new LocalCuaStream({
    ...deps,
    stopMark: (kind) => {
      if (first) arrived?.()
      first = false

      return deps.stopMark(kind)
    },
    host: () =>
      ({
        run: (_call: unknown, signal: AbortSignal, _elicit: unknown, allowed: () => boolean) =>
          run(allowed, signal),
      }) as unknown as CuaHost,
  })
  const result = new Promise<string>((resolve) => {
    stream.addEventListener('message', (event) => resolve(String(event.data)))
  })

  await tick()
  stream.send(
    JSON.stringify({
      t: 'call',
      session: `stop-${++sessions}`,
      turn: 't',
      tool: 'screenshot',
      computerAccess: 'screen',
      ...call,
    }),
  )

  return await result
}

test('a person’s stop gives every kind a new mark, and turning access on never does', () => {
  const { dir } = computer()
  const first = computerStopMarks(dir)

  assert.deepEqual(first, { screen: 'none', apps: 'none', terminal: 'none' })
  writeComputerAccess(dir, { screen: true, apps: true })
  assert.deepEqual(computerStopMarks(dir), first)
  writeComputerAccess(dir, { screen: false })
  const screenOff = computerStopMarks(dir)

  assert.notEqual(screenOff.screen, first.screen)
  assert.equal(screenOff.apps, first.apps)
  writeComputerAccess(dir, { screen: false })
  assert.notEqual(computerStopMarks(dir).screen, screenOff.screen, 'a repeated stop still cuts')
  const beforeHold = computerStopMarks(dir)

  markComputerStop(dir)
  const held = computerStopMarks(dir)

  for (const kind of ['screen', 'apps', 'terminal'] as const)
    assert.notEqual(held[kind], beforeHold[kind])
  assert.deepEqual(readComputerAccess(dir), { screen: false, apps: true, terminal: false })
  stopAllComputerAccess(dir)
  for (const kind of ['screen', 'apps', 'terminal'] as const)
    assert.notEqual(computerStopMarks(dir)[kind], held[kind])
  const stored = readFileSync(path.join(dir, 'computer-access.json'), 'utf8')

  for (const mark of Object.values(computerStopMarks(dir)))
    assert.equal(stored.includes(mark), false, 'only a digest of the token leaves the file')
})

test('a call stamped before a stop never runs, even approved in chat and after access is back', async () => {
  const { dir, deps } = computer()

  writeComputerAccess(dir, { screen: true })
  const stamp = computerStopMarks(dir).screen
  const ran = () => Promise.resolve(text('ran'))

  assert.match(await send(deps, { stopMark: stamp }, ran), /ran/)
  stopAllComputerAccess(dir)
  writeComputerAccess(dir, { screen: true })
  assert.match(await send(deps, { stopMark: stamp }, ran), STOPPED)
  assert.match(await send(deps, { stopMark: stamp, approvedInChat: true }, ran), STOPPED)
  assert.match(
    await send(deps, { stopMark: computerStopMarks(dir).screen, approvedInChat: true }, ran),
    /ran/,
    'a call sent after the stop runs',
  )
})

test('without a stamp from an older server, the mark is taken when the call arrives', async () => {
  const { dir, deps } = computer()

  writeComputerAccess(dir, { screen: true })
  assert.match(await send(deps, {}, () => Promise.resolve(text('ran'))), /ran/)
  const waiting = send(deps, {}, async (allowed) => {
    await tick()
    await tick()

    return allowed() ? text('ran') : text('cancelled')
  })

  await tick()
  markComputerStop(dir)
  assert.doesNotMatch(await waiting, /ran/)
})

test('a stop cuts a queued call and wakes a long wait at once, not at its timeout', async () => {
  const { dir, deps } = computer()

  writeComputerAccess(dir, { screen: true })
  const started = Date.now()
  const waiting = send(
    deps,
    { stopMark: computerStopMarks(dir).screen },
    (allowed, signal) =>
      new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(text(allowed() ? 'ran' : 'cancelled')), 30_000)

        signal.addEventListener('abort', () => {
          clearTimeout(timeout)
          resolve(text('cancelled'))
        })
      }),
  )

  await tick()
  await tick()
  markComputerStop(dir)
  assert.doesNotMatch(await waiting, /ran/)
  assert.ok(Date.now() - started < 2_000)
})

test('property: no call runs once a stop happened after its stamp; a call stamped after runs', async () => {
  let seed = 7
  const random = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648

    return seed / 2_147_483_648
  }

  for (let round = 0; round < 40; round++) {
    const { dir, deps } = computer()

    writeComputerAccess(dir, { screen: true, apps: true })
    let stops = 0
    const calls: Promise<{ stamped: number; ran: boolean; at: number }>[] = []

    for (let step = 0; step < 8; step++) {
      if (random() < 0.3) {
        if (random() < 0.5) markComputerStop(dir)
        else {
          writeComputerAccess(dir, { screen: false })
          writeComputerAccess(dir, { screen: true })
        }
        stops++
        continue
      }
      const unstamped = random() < 0.2
      let stamped = stops
      const lag = Math.floor(random() * 4)
      const stamp = computerStopMarks(dir).screen
      let at = -1

      calls.push(
        send(
          deps,
          unstamped ? {} : { stopMark: stamp },
          async (allowed) => {
            for (let i = 0; i < lag; i++) await tick()
            at = stops

            return text(allowed() ? 'ran' : 'cancelled')
          },
          () => {
            if (unstamped) stamped = stops
          },
        ).then((result) => ({ stamped, ran: result.includes('"ran"'), at })),
      )
      if (random() < 0.5) await tick()
    }
    for (const call of await Promise.all(calls)) {
      if (call.ran) assert.equal(call.at, call.stamped, `round ${round}: ran after a stop`)
      else if (call.at === call.stamped && call.at !== -1)
        assert.fail(`round ${round}: a call with no stop after its stamp did not run`)
    }
  }
})

test('the status carries the cut marks and is announced again once a stop wrote new ones', async () => {
  const { dir } = computer()
  const statuses: unknown[] = []
  const tunnel = withComputerAccessTunnel({ status: () => ({ agents: {} }) }, dir, () => {})

  announceStopMarks(dir, () => statuses.push(tunnel.status().stopMarks))
  const before = tunnel.status().stopMarks

  assert.deepEqual(before, computerStopMarks(dir))
  stopAllComputerAccess(dir)
  await tick()
  await tick()
  assert.ok(statuses.length > 0)
  assert.notDeepEqual(statuses.at(-1), before)
  assert.deepEqual(statuses.at(-1), computerStopMarks(dir))
})

test('the phone taking the screen cuts a call in flight and every call sent before it', async () => {
  const { dir, deps } = computer()

  writeComputerAccess(dir, { screen: true, apps: true })
  const stamp = computerStopMarks(dir).screen
  const waiting = send(
    deps,
    { stopMark: stamp },
    (allowed, signal) =>
      new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve(text(allowed() ? 'ran' : 'cancelled')))
      }),
  )

  await tick()
  await tick()
  humanTookScreen(dir)
  assert.doesNotMatch(await waiting, /"ran"/)
  assert.deepEqual(readComputerAccess(dir), { screen: true, apps: true, terminal: false })
  assert.match(await send(deps, { stopMark: stamp }, () => Promise.resolve(text('ran'))), STOPPED)
})

/** One terminal dispatch through the exec stream; resolves with what the computer answered. */
async function dispatch(
  dir: string,
  request: Record<string, unknown>,
  ran: string[],
): Promise<string> {
  const stream = new LocalExecStream({
    terminalGate: (chat) => computerAccessAllows(readComputerAccess(dir), 'terminal', false, chat),
    stopMark: () => computerStopMarks(dir).terminal,
    runLocalCommand: async (command) => {
      ran.push(command)

      return { stdout: 'ok', stderr: '', exitCode: 0 }
    },
    abortClientTools: () => {},
  })
  const answer = new Promise<string>((resolve) => {
    stream.addEventListener('message', (event) => resolve(String(event.data)))
  })

  await tick()
  stream.send(JSON.stringify({ action: 'list', sessionId: 's', ...request }))

  return await answer
}

test('a terminal request stamped before a stop never runs, even approved in chat', async () => {
  const { dir } = computer()
  const ran: string[] = []
  const stamp = computerStopMarks(dir).terminal

  assert.match(await dispatch(dir, { approvedInChat: true, stopMark: stamp }, ran), /"ok"/)
  writeComputerAccess(dir, { terminal: false })
  const after = await dispatch(dir, { approvedInChat: true, stopMark: stamp }, ran)

  assert.match(after, /person stopped computer use/)
  assert.equal(ran.length, 1)
  assert.match(
    await dispatch(dir, { approvedInChat: true, stopMark: computerStopMarks(dir).terminal }, ran),
    /"ok"/,
  )
  assert.match(await dispatch(dir, { approvedInChat: true }, ran), /"ok"/, 'an older server')
  assert.equal(ran.length, 3)
})

test('the dock terminal stream checks the same cut mark', async () => {
  const { dir } = computer()
  const stream = createDockTerminalStream(
    () => true,
    () => computerStopMarks(dir).terminal,
  )
  const answer = new Promise<string>((resolve) => {
    stream.addEventListener('message', (event) => resolve(String(event.data)))
  })

  await tick()
  stream.send(JSON.stringify({ action: 'list', sessionId: 's', stopMark: 'stale' }))
  assert.match(await answer, /person stopped computer use/)
})
