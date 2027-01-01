import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { LocalRuntimeController } from '../local-runtime/controller.ts'
import { writeOwnAgents } from '../local-runtime/own-agents.ts'

import type { RunningRuntime } from '../local-runtime/controller-types.ts'

const DATA = mkdtempSync(path.join(os.tmpdir(), 'mexerica-runtime-overlap-'))

process.on('exit', () => rmSync(DATA, { recursive: true, force: true }))

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

type Start = { up: (runtime: RunningRuntime) => void; fail: (error: Error) => void }

/** Two starts of one agent at once: the app opens it and, before it is up, checks it again. */
async function twoStarts() {
  const starts: Start[] = []
  const stopped: number[] = []

  writeOwnAgents(path.join(DATA, 'users', 'alice'), ['claude-code'])
  const controller = new LocalRuntimeController(
    {
      backendUrl: 'https://api.example.com',
      bundle: () => ({
        root: '/b',
        openab: '/b/openab',
        adapters: { 'claude-code': { entry: '/b/c.js', bridge: '/b/b.mjs', version: 'claude@1' } },
      }),
      dataDir: () => DATA,
      nodeExecPath: process.execPath,
      userEnv: async () => ({}),
      probeCli: async () => ({ installed: true, path: process.execPath, loggedIn: true }),
      readUsage: async () => {},
      readCliCache: () => ({}),
      writeCliCache: () => {},
      prepareAgentHome: () => path.join(DATA, 'home'),
      registerDevice: async () => {},
      probeModels: () => Promise.reject(new Error('not in tests')),
      createProcess: () => {
        let index = 0
        const start = new Promise<RunningRuntime>((up, fail) => {
          index = starts.push({ up, fail })
        })

        return {
          start: () => start,
          stop: async () => {
            stopped.push(index)
          },
          onExit: () => () => {},
        }
      },
      createTunnel: () => ({
        start: () => {},
        stop: () => {},
        sendStatus: () => {},
        reconnectNow: () => {},
      }),
    },
    ['claude-code'],
  )
  const opened = controller.setUser('alice')

  while (starts.length < 1) await tick()
  const again = controller.refresh(true)

  while (starts.length < 2) await tick()

  return { controller, starts, stopped, done: () => Promise.all([opened, again]) }
}

const runtime = (port: number): RunningRuntime => ({ port, authKey: 'k', controlKey: 'c' })

test('the newer start stays in use when the older one is up after it', async () => {
  const { controller, starts, stopped, done } = await twoStarts()

  starts[1]!.up(runtime(2))
  await tick()
  starts[0]!.up(runtime(1))
  await done()

  assert.equal(controller.runtime('claude-code')?.port, 2)
  assert.ok(stopped.includes(1) && !stopped.includes(2))
})

test('the newer start stays in use when the older one fails after it', async () => {
  const { controller, starts, done } = await twoStarts()

  starts[1]!.up(runtime(2))
  await tick()
  starts[0]!.fail(new Error('openab exited during startup'))
  await done()

  assert.equal(controller.runtime('claude-code')?.port, 2)
})
