import assert from 'node:assert/strict'
import test from 'node:test'

import { classifyEngineUpdateError } from './engine-update-error.ts'
import {
  ENGINE_UPDATE_EVERY_MS,
  ENGINE_UPDATE_RELAUNCH_MS,
  ENGINE_UPDATE_RETRY_MS,
  EngineUpdates,
} from './engine-updates.ts'

import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'
import type { EngineMode, EnginePersisted, InstalledEngine } from './engine-updates.ts'

const HOUR = 60 * 60_000

function setup(
  engines: InstalledEngine[],
  versions: Partial<Record<LocalAgentProvider, string[]>>,
  saved?: EnginePersisted,
) {
  const clock = { at: Date.parse('2026-12-11T12:00:00Z') }
  const log = { updates: [] as string[], saved: [] as EnginePersisted[], failures: [] as string[] }
  const control = { busy: () => false, failing: new Set<LocalAgentProvider>() }
  const step: Partial<Record<LocalAgentProvider, number>> = {}
  const scheduler = new EngineUpdates({
    now: () => clock.at,
    installed: () => Promise.resolve(engines),
    // Each update moves an engine on to its next version.
    version: (provider) => Promise.resolve(versions[provider]?.[step[provider] ?? 0]),
    update: (provider, mode: EngineMode) => {
      log.updates.push(`${provider}:${mode}`)
      if (control.failing.has(provider)) return Promise.reject(new Error('npm failed'))
      step[provider] = Math.min((step[provider] ?? 0) + 1, (versions[provider]?.length ?? 1) - 1)

      return Promise.resolve()
    },
    busy: () => Promise.resolve(control.busy()),
    load: () => saved,
    save: (value) => log.saved.push(structuredClone(value)),
    changed: () => {},
    fail: (provider) => log.failures.push(provider),
  })

  return { scheduler, clock, log, control }
}

const opencode: InstalledEngine = { provider: 'opencode', name: 'OpenCode', mode: 'self' }
const claude: InstalledEngine = { provider: 'claude-code', name: 'Claude Code', mode: 'self' }
const grokManual: InstalledEngine = { provider: 'grok', name: 'Grok Build', mode: 'manual' }

test('an old engine is updated at launch and its version and date are kept', async () => {
  const { scheduler, log } = setup([opencode], { opencode: ['1.14.25', '1.19.6'] })

  scheduler.start()
  await scheduler.tick()
  assert.deepEqual(log.updates, ['opencode:self'])
  const [engine] = scheduler.state().engines

  assert.equal(engine?.version, '1.19.6')
  assert.equal(engine?.status, 'current')
  assert.equal(engine?.updatedAt, '2026-12-11T12:00:00.000Z')
  assert.equal(log.saved.at(-1)?.engines.opencode?.version, '1.19.6')
})

test('an engine that was already current keeps no update date, only the check', async () => {
  const { scheduler } = setup([claude], { 'claude-code': ['2.1.0'] })

  scheduler.start()
  await scheduler.tick()
  const [engine] = scheduler.state().engines

  assert.equal(engine?.updatedAt, undefined)
  assert.equal(engine?.checkedAt, '2026-12-11T12:00:00.000Z')
})

test('nothing runs before the round is due, then again every six hours', async () => {
  const { scheduler, clock, log } = setup([claude], { 'claude-code': ['2.1.0'] })

  await scheduler.tick()
  scheduler.start()
  await scheduler.tick()
  assert.equal(log.updates.length, 1)
  clock.at += ENGINE_UPDATE_EVERY_MS - 1
  await scheduler.tick()
  assert.equal(log.updates.length, 1)
  clock.at += 1
  await scheduler.tick()
  assert.equal(log.updates.length, 2)
})

test('it waits while a task runs and updates once it is idle', async () => {
  const { scheduler, control, log } = setup([claude, opencode], {
    'claude-code': ['2.1.0'],
    opencode: ['1.14.25', '1.19.6'],
  })

  scheduler.start()
  control.busy = () => true
  await scheduler.tick()
  await scheduler.tick()
  assert.deepEqual(log.updates, [])
  control.busy = () => false
  await scheduler.tick()
  assert.deepEqual(log.updates, ['claude-code:self', 'opencode:self'])
})

test('a task that starts mid-round holds back the engines left, which are not run twice', async () => {
  const { scheduler, control, log } = setup([claude, opencode], {
    'claude-code': ['2.1.0'],
    opencode: ['1.14.25', '1.19.6'],
  })
  let calls = 0

  // Idle for the round's check and the first engine, busy before the second.
  control.busy = () => {
    calls += 1

    return calls === 3
  }
  scheduler.start()
  await scheduler.tick()
  assert.deepEqual(log.updates, ['claude-code:self'])
  await scheduler.tick()
  assert.deepEqual(log.updates, ['claude-code:self', 'opencode:self'])
})

test('a failure shows on that engine, the others go on, and the next try waits an hour', async () => {
  const { scheduler, clock, control, log } = setup([claude, opencode], {
    'claude-code': ['2.1.0'],
    opencode: ['1.14.25', '1.19.6'],
  })

  control.failing.add('claude-code')
  scheduler.start()
  await scheduler.tick()
  const states = Object.fromEntries(scheduler.state().engines.map((e) => [e.provider, e.status]))

  assert.deepEqual(states, { 'claude-code': 'failed', opencode: 'current' })
  assert.deepEqual(log.failures, ['claude-code'])
  clock.at += ENGINE_UPDATE_RETRY_MS - 1
  await scheduler.tick()
  assert.equal(log.updates.filter((u) => u.startsWith('claude-code')).length, 1)
  clock.at += 1
  control.failing.clear()
  await scheduler.tick()
  assert.equal(
    scheduler.state().engines.find((e) => e.provider === 'claude-code')?.status,
    'current',
  )
})

test('retry runs the failed engine now and leaves the others and the schedule alone', async () => {
  const { scheduler, clock, control, log } = setup([claude, opencode], {
    'claude-code': ['2.1.0', '2.2.0'],
    opencode: ['1.14.25', '1.19.6'],
  })

  control.failing.add('claude-code')
  scheduler.start()
  await scheduler.tick()
  log.updates.length = 0
  control.failing.clear()
  clock.at += 60_000
  scheduler.retry()
  await scheduler.tick()
  assert.deepEqual(log.updates, ['claude-code:self'])
  assert.equal(
    scheduler.state().engines.find((e) => e.provider === 'claude-code')?.status,
    'current',
  )
  // The regular round is still the one an hour after the failed one.
  clock.at += ENGINE_UPDATE_RETRY_MS - 60_000
  await scheduler.tick()
  assert.equal(log.updates.length, 3)
})

test('with the switch off nothing runs by itself, but a retry still does', async () => {
  const { scheduler, log } = setup(
    [opencode],
    { opencode: ['1.14.25', '1.19.6'] },
    {
      enabled: false,
      engines: {},
    },
  )

  scheduler.start()
  await scheduler.tick()
  assert.deepEqual(log.updates, [])
  assert.equal(scheduler.state().enabled, false)
  scheduler.retry('opencode')
  await scheduler.tick()
  assert.deepEqual(log.updates, ['opencode:self'])
})

test('turning the switch on again checks at once and the choice is saved', async () => {
  const { scheduler, log } = setup(
    [opencode],
    { opencode: ['1.14.25', '1.19.6'] },
    {
      enabled: false,
      engines: {},
    },
  )

  scheduler.start()
  assert.equal(scheduler.setEnabled(true).enabled, true)
  assert.equal(log.saved.at(-1)?.enabled, true)
  await scheduler.tick()
  assert.deepEqual(log.updates, ['opencode:self'])
})

test('the switch is on for a computer whose owner never chose', () => {
  assert.equal(setup([], {}).scheduler.state().enabled, true)
  assert.equal(setup([], {}, { garbage: 1 } as never).scheduler.state().enabled, true)
})

test('an engine the app does not update is listed but never run', async () => {
  const { scheduler, log } = setup([grokManual], { grok: ['0.1.0'] })

  scheduler.start()
  await scheduler.tick()
  assert.deepEqual(log.updates, [])
  assert.equal(scheduler.state().engines[0]?.status, 'manual')
})

test('an engine updated by hand in a terminal gets the date it was noticed', async () => {
  const { scheduler } = setup(
    [claude],
    { 'claude-code': ['2.2.0'] },
    {
      enabled: true,
      engines: { 'claude-code': { name: 'Claude Code', version: '2.1.0' } },
    },
  )

  scheduler.start()
  await scheduler.tick()
  assert.equal(scheduler.state().engines[0]?.updatedAt, '2026-12-11T12:00:00.000Z')
})

test('a relaunch soon after a round does not repeat it', async () => {
  const lastRunAt = Date.parse('2026-12-11T12:00:00Z') - 5 * 60_000
  const { scheduler, clock, log } = setup(
    [claude],
    { 'claude-code': ['2.1.0'] },
    {
      enabled: true,
      lastRunAt,
      engines: {},
    },
  )

  scheduler.start()
  await scheduler.tick()
  assert.deepEqual(log.updates, [])
  clock.at = lastRunAt + ENGINE_UPDATE_RELAUNCH_MS
  await scheduler.tick()
  assert.equal(log.updates.length, 1)
})

test('an engine taken off the computer leaves the list', async () => {
  const { scheduler, clock } = setup(
    [claude],
    { 'claude-code': ['2.1.0'] },
    {
      enabled: true,
      engines: { codex: { name: 'Codex', version: '0.160.0' } },
    },
  )

  assert.equal(scheduler.state().engines[0]?.provider, 'codex')
  scheduler.start()
  clock.at += HOUR
  await scheduler.tick()
  assert.deepEqual(
    scheduler.state().engines.map((e) => e.provider),
    ['claude-code'],
  )
})

test('looking finds the engines at once, before any round and without updating them', async () => {
  const { scheduler, log } = setup([claude, grokManual], {
    'claude-code': ['2.1.0', '2.2.0'],
    grok: ['0.9.0'],
  })

  assert.deepEqual(scheduler.state().engines, [])
  const state = await scheduler.scan()

  assert.deepEqual(
    state.engines.map(({ name, version }) => `${name} ${version}`),
    ['Claude Code 2.1.0', 'Grok Build 0.9.0'],
  )
  assert.equal(state.scanning, false)
  assert.equal(state.scannedAt, '2026-12-11T12:00:00.000Z')
  assert.deepEqual(log.updates, [])
  assert.equal(log.saved.at(-1)?.scannedAt, Date.parse('2026-12-11T12:00:00Z'))
})

test('looking does not wait for the switch or a running task', async () => {
  const { scheduler, control } = setup(
    [opencode],
    { opencode: ['1.19.6'] },
    {
      enabled: false,
      engines: {},
    },
  )

  control.busy = () => true
  scheduler.start()
  await scheduler.tick()
  assert.deepEqual(scheduler.state().engines, [])
  assert.deepEqual(
    (await scheduler.scan()).engines.map(({ name }) => name),
    ['OpenCode'],
  )
})

test('an engine gone since the last look leaves the list, its failure with it', async () => {
  const engines = [opencode, claude]
  const { scheduler, control } = setup(engines, {
    opencode: ['1.14.25', '1.19.6'],
    'claude-code': ['2.1.0'],
  })

  control.failing.add('opencode')
  scheduler.start()
  await scheduler.tick()
  assert.equal(scheduler.state().engines.find((e) => e.provider === 'opencode')?.status, 'failed')
  engines.splice(0, 1)
  const state = await scheduler.scan()

  assert.deepEqual(
    state.engines.map(({ provider }) => provider),
    ['claude-code'],
  )
})

test('the time of the last look survives a relaunch', () => {
  const { scheduler } = setup([], {}, { enabled: true, scannedAt: 0, engines: {} })
  const { scheduler: later } = setup(
    [],
    {},
    {
      enabled: true,
      scannedAt: Date.parse('2026-12-10T08:00:00Z'),
      engines: {},
    },
  )

  assert.equal(scheduler.state().scannedAt, undefined)
  assert.equal(later.state().scannedAt, '2026-12-10T08:00:00.000Z')
})

test('a failed update exposes its classified error kind and clears on success', async () => {
  const { scheduler, control } = setup([opencode], { opencode: ['1.14.25', '1.19.6'] })

  control.failing.add('opencode')
  scheduler.start()
  await scheduler.tick()
  const [failed] = scheduler.state().engines

  assert.equal(failed?.status, 'failed')
  assert.equal(failed?.errorKind, 'unknown')
  assert.equal(failed?.version, '1.14.25')

  control.failing.delete('opencode')
  scheduler.retry('opencode')
  await scheduler.tick()
  const [recovered] = scheduler.state().engines

  assert.equal(recovered?.status, 'current')
  assert.equal(recovered?.errorKind, undefined)
})

test('classifyEngineUpdateError maps raw errors to safe categories without leaking paths', () => {
  assert.equal(
    classifyEngineUpdateError(new Error('Command failed: /Users/alice/.local/bin/codex\nEACCES')),
    'permission',
  )
  assert.equal(
    classifyEngineUpdateError('\u001b[31mrequest failed: ENOTFOUND registry.npmjs.org\u001b[0m'),
    'network',
  )
  assert.equal(classifyEngineUpdateError(new Error('Command timed out after 120000ms')), 'timeout')
  assert.equal(classifyEngineUpdateError(new Error('Install Node.js to update')), 'node_missing')
  assert.equal(classifyEngineUpdateError(new Error('npm failed')), 'unknown')
  assert.equal(classifyEngineUpdateError(null), 'unknown')
})

test('the programs left to Homebrew are named and kept for the next launch', async () => {
  const saved: EnginePersisted[] = []
  const deps = {
    now: () => 0,
    installed: () => Promise.resolve([]),
    homebrew: () => Promise.resolve(['Codex']),
    version: () => Promise.resolve(undefined),
    update: () => Promise.resolve(),
    busy: () => Promise.resolve(false),
    save: (value: EnginePersisted) => saved.push(structuredClone(value)),
    changed: () => {},
    fail: () => {},
  }

  assert.deepEqual((await new EngineUpdates({ ...deps, load: () => undefined }).scan()).homebrew, [
    'Codex',
  ])
  assert.deepEqual(new EngineUpdates({ ...deps, load: () => saved.at(-1) }).state().homebrew, [
    'Codex',
  ])
})
