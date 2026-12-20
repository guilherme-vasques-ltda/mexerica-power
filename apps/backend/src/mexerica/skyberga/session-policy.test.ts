// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import type { ActionIntent, SkybergaGrant } from '../../../../../packages/skyberga/src/v1.2.ts'
import { mexericaSkybergaConfig } from '../../config/mexerica-skyberga'

import { createSessionGrants } from './session-grant'
import { createSkybergaPolicy, skybergaCommandStatus } from './session-policy'

const owner = { deviceId: 'desk', userId: 'u', conversationId: 'chat' }
const first: SkybergaGrant = { ...owner, sessionId: 'session', generation: 1, mode: 'show' }
const intent: ActionIntent = {
  grant: first,
  action: 'show',
  args: {},
  requestId: 'read',
  browser: null,
  target: {
    appName: 'Calculator',
    redactedWindowTitle: null,
    displayId: 'display',
    snapshotId: 's1',
    windowId: 1,
    appPid: 2,
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    scale: 2,
    semantic: {
      role: 'AXButton',
      redactedLabel: 'Add',
      hierarchy: [],
      relativeBounds: { x: 0, y: 0, width: 10, height: 10 },
    },
  },
}

test('Skyberga defaults on and the operational switch overrides that default', () => {
  const key = 'MEXERICA_SKYBERGA_ENABLED'
  const legacy = 'NUPHOS_SKYBERGA_ENABLED'
  const saved = new Map([key, legacy].map((name) => [name, process.env[name]] as const))

  try {
    delete process.env[key]
    delete process.env[legacy]
    expect(mexericaSkybergaConfig().enabled).toBe(true)
    for (const flag of ['false', '0']) {
      process.env[key] = flag
      expect(mexericaSkybergaConfig().enabled).toBe(false)
    }
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('a disabled request never reaches Full Access or the device', async () => {
  const grants = createSessionGrants({ enabled: () => false })
  const policy = createSkybergaPolicy({
    enabled: () => false,
    authorize: () => {
      throw new Error('must not ask for authority')
    },
    localGate: async () => {
      throw new Error('must not dispatch')
    },
  })

  expect(grants.issue(owner, first)).toBeNull()
  expect(
    await policy(owner, {
      route: 'full_access',
      grant: first,
      turnId: 't',
      operation: 'override',
      intent,
    }),
  ).toEqual({ kind: 'policy_denied', status: 403 })
})

test('the grant binds every field, expires, and cannot be replayed after mode, generation or session changes', () => {
  let time = 0
  const grants = createSessionGrants({ enabled: () => true, now: () => time, ttlMs: 20 })

  expect(grants.issue(owner, { ...first, mode: 'act' })).toBeNull()
  expect(grants.issue(owner, first)).toEqual(first)
  expect(grants.authorize(owner, first)).toBe(true)
  for (const change of [
    { sessionId: 'other' },
    { generation: 2 },
    { mode: 'act' },
    { userId: 'other' },
    { deviceId: 'other' },
    { conversationId: 'other' },
  ])
    expect(grants.authorize(owner, { ...first, ...change })).toBe(false)
  expect(grants.issue(owner, { ...first, sessionId: 'other', generation: 2 })).toBeNull()
  const acting = { ...first, mode: 'act' as const, generation: 2 }

  expect(grants.issue(owner, acting)).toEqual(acting)
  expect(grants.authorize(owner, first)).toBe(false)
  grants.revoke(owner, acting, false)
  expect(grants.authorize(owner, acting)).toBe(false)
  const resumed = { ...acting, generation: 3 }

  expect(grants.issue(owner, resumed)).toEqual(resumed)
  time += 20
  expect(grants.authorize(owner, resumed)).toBe(false)
  expect(grants.issue(owner, resumed)).toBeNull()
  grants.revoke(owner, resumed)
  expect(grants.issue(owner, { ...resumed, generation: 4 })).toBeNull()
  expect(grants.issue(owner, { ...first, generation: 4, sessionId: 'new' })).toMatchObject({
    mode: 'show',
  })
})

test('each legacy route and Full Access require an explicit policy decision for the same grant', async () => {
  const transfers: unknown[] = []
  const grants = createSessionGrants({ enabled: () => true })
  const policy = createSkybergaPolicy({
    enabled: () => true,
    authorize: grants.authorize,
    localGate: async (_who, request) => {
      transfers.push(request)

      return { kind: 'busy_human', status: 409 }
    },
  })

  grants.issue(owner, first)
  for (const operation of ['run_steps', 'run_script', 'local_cua.code']) {
    expect(
      await policy(owner, { route: 'local_cua', operation, grant: first, turnId: 't', intent }),
    ).toEqual({ kind: 'policy_denied', status: 403 })
  }
  expect(
    await policy(owner, {
      route: 'local_browser',
      operation: 'local_browser.eval',
      grant: first,
      turnId: 't',
      intent,
    }),
  ).toEqual({ kind: 'policy_denied', status: 403 })
  expect(
    await policy(owner, {
      route: 'full_access',
      operation: 'exec',
      grant: first,
      turnId: 't',
      intent,
    }),
  ).toEqual({ kind: 'policy_denied', status: 403 })
  expect(transfers).toEqual([])
  expect(
    await policy(owner, {
      route: 'local_exec',
      operation: 'exec',
      grant: first,
      turnId: 't',
      command: 'git status --short',
    }),
  ).toEqual({ kind: 'policy_denied', status: 403 })
  const acting = { ...first, mode: 'act' as const, generation: 2 }

  grants.issue(owner, acting)
  expect(
    await policy(owner, {
      route: 'local_exec',
      operation: 'exec',
      grant: acting,
      turnId: 't',
      command: 'git status --short',
    }),
  ).toEqual({ kind: 'busy_human', status: 409 })
  expect(transfers).toHaveLength(1)
  expect(transfers[0]).toMatchObject({ command: 'git status --short', turnId: 't' })
})

test('invalid or unreachable device responses fail closed, and revocation during RPC wins', async () => {
  const store = createSessionGrants({ enabled: () => true })

  store.issue(owner, first)
  const request = { route: 'action' as const, grant: first, intent }

  for (const localGate of [
    async () => true,
    async () => {
      throw new Error('offline')
    },
  ]) {
    const policy = createSkybergaPolicy({
      enabled: () => true,
      authorize: store.authorize,
      localGate,
    })

    expect(await policy(owner, request)).toEqual({ kind: 'comm_error' })
  }
  const policy = createSkybergaPolicy({
    enabled: () => true,
    authorize: store.authorize,
    localGate: async () => {
      store.revoke(owner, first)

      return { kind: 'allowed' }
    },
  })

  expect(await policy(owner, request)).toEqual({ kind: 'policy_denied', status: 403 })
})

test('HTTP adapters map contention to 409 without disclosing a snapshot', () => {
  expect(skybergaCommandStatus({ ok: false, error: 'busy_session' })).toBe(409)
  expect(skybergaCommandStatus({ ok: false, error: 'policy_denied' })).toBe(403)
  expect(skybergaCommandStatus({ ok: false, error: 'comm_error' })).toBe(503)
})

test('B.1 backend rejects mismatched legacy route, operation, intent and extra fields before the device', async () => {
  const transfers: unknown[] = []
  const policy = createSkybergaPolicy({
    enabled: () => true,
    authorize: () => true,
    localGate: async (_who, request) => {
      transfers.push(request)

      return { kind: 'allowed' }
    },
  })
  const native = {
    route: 'local_cua',
    operation: 'get_window_state',
    grant: first,
    turnId: 't',
    intent,
  }
  const browserIntent = {
    ...intent,
    action: 'get_browser_state',
    browser: {
      target_id: 'target',
      tab_id: 'tab',
      url: 'https://example.test/',
      origin: 'https://example.test',
      profile: { authenticated: false },
      mutation_allowed: false,
    },
  }
  const browser = {
    ...native,
    route: 'local_browser',
    operation: 'get_browser_state',
    intent: browserIntent,
  }

  for (const bad of [
    { ...browser, intent },
    { ...native, intent: browserIntent },
    { ...native, operation: 'run_script' },
    { ...native, route: 'full_access', operation: 'override' },
    { ...native, code: 'raw extra' },
    { ...native, grant: { ...first, mode: 'act' } },
    { route: 'local_exec', operation: 'exec', grant: first, turnId: 't', command: 'pwd' },
  ])
    expect(await policy(owner, bad)).toEqual({ kind: 'policy_denied', status: 403 })

  expect(transfers).toHaveLength(0)
  expect(await policy(owner, native)).toEqual({ kind: 'allowed' })
  expect(await policy(owner, browser)).toEqual({ kind: 'allowed' })
  expect(transfers).toHaveLength(2)
})

test('B.1 pausing preserves the exclusive lock and partial revocation cannot revive an expired grant', () => {
  let time = 0
  const grants = createSessionGrants({ enabled: () => true, now: () => time, ttlMs: 20 })
  const other = { ...owner, conversationId: 'other' }
  const competitor = { ...first, ...other, sessionId: 'competing', generation: 2 }

  expect(grants.issue(owner, first)).toEqual(first)
  grants.revoke(owner, first, false)
  expect(grants.issue(other, competitor)).toBeNull()
  const resumed = { ...first, generation: 2 }

  expect(grants.issue(owner, resumed)).toEqual(resumed)
  time += 20
  grants.revoke(owner, resumed, false)
  expect(grants.authorize(owner, resumed)).toBe(false)
  expect(grants.issue(owner, { ...resumed, generation: 3 })).toBeNull()
  expect(grants.issue(other, { ...competitor, generation: 3 })).toBeNull()
  grants.revoke(owner, resumed, true)
  expect(grants.issue(other, { ...competitor, generation: 3 })).toMatchObject({
    sessionId: 'competing',
  })
})

test('background intents need an exact dedicated grant and never enable legacy local_exec', async () => {
  const grants = createSessionGrants({ enabled: () => true })
  const background = { ...first, mode: 'background', generation: 2 } as const
  const offered = { ...intent, action: 'click', args: { button: 'left' }, grant: background }
  const policy = createSkybergaPolicy({
    enabled: () => true,
    authorize: (requestOwner, grant) => grants.authorize(requestOwner, grant),
    localGate: async () => ({ kind: 'allowed' }),
  })

  expect(grants.issue(owner, first)).toEqual(first)
  expect(grants.issue(owner, background)).toEqual(background)
  expect(await policy(owner, { route: 'action', grant: background, intent: offered })).toEqual({
    kind: 'allowed',
  })
  const act = { ...background, mode: 'act' }

  expect(
    await policy(owner, { route: 'action', grant: act, intent: { ...offered, grant: act } }),
  ).toEqual({ kind: 'policy_denied', status: 403 })
  expect(
    await policy(owner, {
      route: 'local_exec',
      operation: 'exec',
      grant: background,
      turnId: 'turn',
      command: 'pwd',
    }),
  ).toEqual({ kind: 'policy_denied', status: 403 })
})
