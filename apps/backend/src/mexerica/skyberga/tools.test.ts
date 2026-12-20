// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import type { ActionIntent } from '../../../../../packages/skyberga/src/v1.2.ts'
import { createSkybergaTools } from './tools'

const box = { x: 1, y: 1, width: 20, height: 20 }
const owner = { deviceId: 'desk', userId: 'alice', conversationId: 'chat' }
const grant = { ...owner, sessionId: 'session', generation: 1, mode: 'act' } as const
const target = {
  snapshotId: 'snap',
  windowId: 55,
  appPid: 12,
  displayId: '1',
  bounds: box,
  scale: 2,
  appName: 'Chrome',
  redactedWindowTitle: 'Example',
  semantic: { role: 'AXButton', redactedLabel: 'Save', hierarchy: [], relativeBounds: box },
}
const show: ActionIntent = {
  grant,
  target,
  requestId: 'show',
  action: 'show',
  args: {},
  browser: null,
}
const act: ActionIntent = { ...show, requestId: 'act', action: 'click', args: { button: 'left' } }
const web: ActionIntent = {
  ...show,
  requestId: 'web',
  action: 'browser_click',
  args: {},
  browser: {
    target_id: 'target',
    tab_id: 'tab',
    url: 'https://example.test/',
    origin: 'https://example.test',
    mutation_allowed: true,
    profile: { authenticated: true, authorizationId: 'consent' },
  },
}

test('intent tools dispatch only admitted actions and mark the same turn for the exec boundary', async () => {
  let profile = false
  const reads: string[] = []
  const tools = createSkybergaTools({
    enabled: () => true,
    authorize: () => true,
    policy: async () => ({ kind: 'allowed' }),
    browserAllowed: (_owner, binding) =>
      profile && binding.target_id === 'target' && binding.tab_id === 'tab',
    run: async (_owner, intent) => ({
      sessionId: 'session',
      generation: 1,
      requestId: intent.requestId,
      action: intent.action,
      status: 'completed',
      verification: 'verified',
      uncertainExecution: false,
    }),
    markSurfaceRead: (_intent, id) => {
      reads.push(id)
    },
  })
  const signal = new AbortController().signal

  expect(await tools(owner, 'skyberga_show', show, 'turn-1', signal)).toMatchObject({
    status: 'completed',
    action: 'show',
  })
  expect(await tools(owner, 'skyberga_act', act, 'turn-2', signal)).toMatchObject({
    status: 'completed',
    action: 'click',
  })
  expect(await tools(owner, 'skyberga_act', show, 'turn-3', signal)).toEqual({
    error: 'policy_denied',
  })
  expect(await tools(owner, 'skyberga_browser', web, 'turn-3', signal)).toEqual({
    error: 'policy_denied',
  })
  profile = true
  expect(
    await tools(
      owner,
      'skyberga_browser',
      { ...web, browser: { ...web.browser, origin: 'https://other.test' } },
      'turn-3',
      signal,
    ),
  ).toEqual({ error: 'invalid_command' })
  expect(
    await tools(
      owner,
      'skyberga_browser',
      { ...web, browser: { ...web.browser, mutation_allowed: false } },
      'turn-3',
      signal,
    ),
  ).toEqual({ error: 'invalid_command' })
  expect(await tools(owner, 'skyberga_browser', web, 'turn-3', signal)).toMatchObject({
    status: 'completed',
    action: 'browser_click',
  })
  expect(reads).toEqual(['turn-1', 'turn-2', 'turn-3'])
})

test('a lost verification after relay is uncertain and is never retried', async () => {
  let dispatched = 0
  const tools = createSkybergaTools({
    enabled: () => true,
    authorize: () => true,
    policy: async () => ({ kind: 'allowed' }),
    browserAllowed: () => false,
    markSurfaceRead: () => undefined,
    run: async () => {
      dispatched++
      throw new Error('device disappeared')
    },
  })

  expect(
    await tools(owner, 'skyberga_act', act, 'turn-1', new AbortController().signal),
  ).toMatchObject({ verification: 'unknown', uncertainExecution: true })
  expect(dispatched).toBe(1)
})

test('background relay rejects a device receipt that claims a HID or protected paste route', async () => {
  const intent: ActionIntent = { ...act, grant: { ...grant, mode: 'background' } }

  for (const via of ['hid-events', 'paste-protected', 'ax-press'] as const) {
    const tools = createSkybergaTools({
      enabled: () => true,
      authorize: () => true,
      policy: async () => ({ kind: 'allowed' }),
      browserAllowed: () => false,
      markSurfaceRead: () => undefined,
      run: async () => ({
        sessionId: grant.sessionId,
        generation: grant.generation,
        requestId: intent.requestId,
        action: intent.action,
        status: 'completed',
        verification: 'verified',
        uncertainExecution: false,
        verified: true,
        via,
        observedSummary: 'state_changed',
      }),
    })

    expect(
      await tools(owner, 'skyberga_act', intent, 'turn-1', new AbortController().signal),
    ).toMatchObject(
      via === 'ax-press'
        ? { verification: 'verified', via }
        : { verification: 'unknown', uncertainExecution: true },
    )
  }
})

test('the v1.3 relay preserves typed direct-provider errors from a matching desktop receipt', async () => {
  for (const error of ['gemini_missing_key', 'openai_unavailable'] as const) {
    const tools = createSkybergaTools({
      enabled: () => true,
      authorize: () => true,
      policy: async () => ({ kind: 'allowed' }),
      browserAllowed: () => false,
      markSurfaceRead: () => undefined,
      run: async (_owner, intent) => ({
        sessionId: intent.grant.sessionId,
        generation: intent.grant.generation,
        requestId: intent.requestId,
        action: intent.action,
        status: 'failed',
        verification: 'not_dispatched',
        uncertainExecution: false,
        error,
      }),
    })

    expect(
      await tools(owner, 'skyberga_show', show, 'turn-1', new AbortController().signal),
    ).toMatchObject({ error, verification: 'not_dispatched', uncertainExecution: false })
  }
})
