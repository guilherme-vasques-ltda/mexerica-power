// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { skybergaFixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import { isActionIntent } from '../../../../../packages/skyberga/src/v1.3.ts'
import { skybergaModules } from './wiring'

const owner = { userId: 'owner', deviceId: 'computer', conversationId: 'chat' }
const ctx = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'chat',
  turnKey: 'turn',
  locale: 'en',
  turnOrigin: 'user',
  turnHuman: true,
} as const
const origin = 'https://example.test'
const url = origin + '/'
const input = { action: 'browser_navigate', args: { url } }
const overlay = skybergaFixtures.observing.overlay!
const target = {
  ...overlay,
  appPid: 762,
  windowId: 9,
  redactedWindowTitle: null,
  semantic: { ...overlay.semantic, role: 'AXWindow', redactedLabel: '' },
}
const browser = {
  origin,
  url: 'about:blank',
  tab_id: 'tab',
  target_id: 'target',
  mutation_allowed: true,
  profile: { authenticated: false },
}
const attachment = { pid: 762, windowId: 9, method: 'exact', target, browser }

async function setup(
  options: {
    mode?: string
    bind?: unknown
    revoked?: boolean
    deny?: boolean
    swapped?: boolean
    postChanged?: boolean
  } = {},
) {
  const grant = { ...owner, sessionId: 'session', generation: 1, mode: options.mode ?? 'act' }
  const ops: string[] = []
  const checks: unknown[] = []
  const module = await skybergaModules(
    () => true,
    async () => ({
      owner,
      request: async (op, fields) => {
        ops.push(op)
        if (op === 'status')
          return options.revoked && ops.includes('prepareBrowser') ? null : { grant }
        if (op === 'prepareBrowser') {
          checks.push(fields)

          return 'bind' in options ? options.bind : attachment
        }
        if (op === 'browser') {
          const post = ops.includes('run')

          checks.push(fields?.browser)

          return post ? !options.postChanged : !options.swapped
        }
        if (op === 'gate')
          return options.deny ? { kind: 'policy_denied', status: 403 } : { kind: 'allowed' }
        const intent = fields?.intent

        if (op !== 'run' || !isActionIntent(intent)) throw new Error('Invalid intent')
        checks.push(intent)

        return {
          sessionId: grant.sessionId,
          generation: 1,
          requestId: intent.requestId,
          action: intent.action,
          status: 'completed',
          verification: 'verified',
          uncertainExecution: false,
        }
      },
    }),
    async () => {
      ops.push('mark')
    },
  )[0]!()

  return { run: module.handlers(ctx).skyberga_browser!, grant, ops, checks }
}

test('provision from the owner grant, check the exact empty tab twice and verify the resulting page', async () => {
  const { run, grant, ops, checks } = await setup()
  const reply = await run(input)
  const page = { ...browser, url }

  expect(reply.structuredContent).toMatchObject({ status: 'completed', target, browser: page })
  expect(ops.filter((op) => op !== 'status')).toEqual([
    'mark',
    'prepareBrowser',
    'browser',
    'gate',
    'browser',
    'run',
    'browser',
  ])
  expect(checks).toEqual([
    { grant, origin },
    browser,
    browser,
    expect.objectContaining({ ...input, grant, target, browser }),
    page,
  ])
})

test('no preparation in show mode, on injected bindings or for a noncanonical root', async () => {
  const show = await setup({ mode: 'show' })

  expect((await show.run(input)).isError).toBe(true)
  expect(show.ops).toEqual(['status'])
  const { run, ops } = await setup()

  for (const bad of [
    'http://example.test/',
    url + 'secret',
    'https://u@example.test/',
    'https://localhost/',
    'https://127.0.0.1/',
    url + '?q=a',
    'https://example.test:3100/',
  ])
    expect((await run({ ...input, args: { url: bad } })).isError).toBe(true)
  expect((await run({ ...input, target, browser })).isError).toBe(true)
  expect((await run({ ...input, args: { url, extra: true } })).isError).toBe(true)
  expect(ops.every((op) => op === 'status')).toBe(true)
})

test('missing or inconsistent proof, revocation, tab substitution and gate denial prevent dispatch', async () => {
  for (const options of [
    { bind: null },
    { bind: { ...attachment, pid: 999 } },
    { bind: { ...attachment, windowId: 99 } },
    { bind: { ...attachment, method: 'heuristic' } },
    ...[
      { tab_id: '' },
      { target_id: '' },
      { origin: 'https://other.test' },
      { url: url + 'path' },
      { mutation_allowed: false },
      { profile: { authenticated: true, authorizationId: 'other' } },
    ].map((patch) => ({ bind: { ...attachment, browser: { ...browser, ...patch } } })),
    { revoked: true },
    { swapped: true },
    { deny: true },
  ]) {
    const { run, ops } = await setup(options)

    expect((await run(input)).isError).toBe(true)
    expect(ops).toContain('prepareBrowser')
    expect(ops).not.toContain('run')
  }
})

test('a different page after dispatch remains uncertain and never returns a binding', async () => {
  const { run } = await setup({ postChanged: true })
  const reply = await run(input)

  expect(reply.structuredContent).toMatchObject({
    verification: 'unknown',
    uncertainExecution: true,
  })
  expect(reply.structuredContent).not.toHaveProperty('browser')
})
