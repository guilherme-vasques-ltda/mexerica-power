import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createAuthorizations } from './authorization.ts'
import { createFillTotp, FILL_TOTP_RELEASED } from './fill.ts'

import type { FieldFacts } from './field.ts'
import type { FillDeps, ProtectedPage } from './fill.ts'

const ORIGIN = 'https://login.example.com'
// A synthetic 20-byte key; no real secret.
const KEY = () => Buffer.from('12345678901234567890')
const field: FieldFacts = {
  tag: 'input',
  type: 'text',
  autocomplete: 'one-time-code',
  topFrame: true,
  connected: true,
  visible: true,
  readOnly: false,
  disabled: false,
  contentEditable: false,
  focusedByPerson: true,
  maxLength: -1,
  otherCodeInputs: 0,
  formAction: null,
}
const call = { t: 'call', session: 's1', turn: 'turn-1', action: 'fill_totp', team: 't1', tab: 7 }

function page(over: Partial<ProtectedPage> = {}) {
  const written: string[] = []
  const p: ProtectedPage & { written: string[] } = {
    written,
    document: () => 'doc-1',
    url: () => `${ORIGIN}/2fa`,
    awaitField: async () => ({ ...field }),
    same: () => true,
    write: async (code) => {
      written.push(code)

      return true
    },
    ...over,
  }

  return p
}

function setup(over: Partial<FillDeps> = {}, pageOver: Partial<ProtectedPage> = {}) {
  const protectedPage = page(pageOver)
  const offered: unknown[] = []
  const used: string[] = []
  let wall = 30_000
  let mono = 0
  const deps: FillDeps = {
    ready: () => true,
    account: async () => ({ userId: 'u1', deviceId: 'd1' }),
    tabOrigin: (session, tab) => (session === 's1' && tab === 7 ? ORIGIN : null),
    store: {
      configured: async () => ['e1', 'e2'],
      state: async (id) =>
        id === 'e1'
          ? { state: 'configured', origins: [ORIGIN], revision: 3 }
          : { state: 'configured', origins: ['https://other.example.com'], revision: 1 },
      forUse: async (id) => {
        used.push(id)

        return {
          revision: 3,
          origins: [ORIGIN],
          secret: { algorithm: 'SHA1', digits: 8, period: 30, key: KEY() },
        }
      },
    },
    describe: async (id) => (id === 'e1' ? 'Example login' : 'Other'),
    approve: async (offer) => {
      offered.push(offer)

      return 'e1'
    },
    flow: { open: async () => protectedPage },
    auth: createAuthorizations(),
    clocks: {
      wall: () => wall,
      mono: () => mono,
      wait: async (ms) => {
        wall += ms
        mono += ms
      },
    },
    timeoutMs: 60_000,
    ...over,
  }

  return {
    fill: createFillTotp(deps),
    deps,
    page: protectedPage,
    offered,
    used,
    skew: (ms: number) => {
      wall += ms
    },
  }
}

const statusOf = (result: { content: { type: string; text?: string }[] }) =>
  JSON.parse(result.content[0]?.text ?? 'null') as unknown

test('ships switched off: every call is manual until the protected flow is proven', async () => {
  assert.equal(FILL_TOTP_RELEASED, false)
  const { fill, offered, used } = setup({ ready: () => false })

  assert.deepEqual(statusOf(await fill(call)), { status: 'manual_required' })
  assert.deepEqual(offered, [])
  assert.deepEqual(used, [])
  const noFlow = setup({ flow: null })

  assert.deepEqual(statusOf(await noFlow.fill(call)), { status: 'manual_required' })
})

test('fills the focused code field of the approved origin once, with the code only', async () => {
  const { fill, page: p, offered } = setup()
  const result = await fill(call)

  assert.deepEqual(result, { content: [{ type: 'text', text: '{"status":"filled"}' }] })
  // RFC 6238 appendix B: 59 s is counter 1, as is 30 s.
  assert.deepEqual(p.written, ['94287082'])
  // Only the logins kept for this origin are offered, by title and origin.
  assert.deepEqual(offered, [{ origin: ORIGIN, logins: [{ id: 'e1', title: 'Example login' }] }])
})

test('refuses a call with anything beyond the tab', async () => {
  const { fill, offered } = setup()

  for (const extra of [
    { script: 'x' },
    { path: 'otp.txt' },
    { selector: '#otp' },
    { origin: ORIGIN },
    { item: 'e1' },
    { value: '123456' },
  ])
    assert.deepEqual(statusOf(await fill({ ...call, ...extra })), { status: 'unavailable' })
  for (const tab of [0, -1, 1.5, '7', undefined])
    assert.deepEqual(statusOf(await fill({ ...call, tab })), { status: 'unavailable' })
  assert.deepEqual(offered, [])
})

test("another conversation's tab, or one already filling, is denied", async () => {
  const { fill } = setup()

  assert.deepEqual(statusOf(await fill({ ...call, session: 's2' })), { status: 'denied' })
  const slow = setup({}, { awaitField: () => new Promise((r) => setTimeout(() => r(field), 20)) })
  const [first, second] = await Promise.all([slow.fill(call), slow.fill(call)])

  assert.deepEqual(
    [statusOf(first), statusOf(second)],
    [{ status: 'filled' }, { status: 'denied' }],
  )
})

test('the person declining, or no login kept for the origin, stays manual or denied', async () => {
  assert.deepEqual(statusOf(await setup({ approve: async () => null }).fill(call)), {
    status: 'denied',
  })
  const none = setup({ tabOrigin: () => 'https://elsewhere.example.com' })

  assert.deepEqual(statusOf(await none.fill(call)), { status: 'manual_required' })
  // A choice that was not offered is refused.
  assert.deepEqual(statusOf(await setup({ approve: async () => 'e2' }).fill(call)), {
    status: 'denied',
  })
})

test('a page that left the origin, a refused field or a swapped target writes nothing', async () => {
  for (const pageOver of [
    { url: () => 'https://login.example.com.evil.test/2fa' },
    { url: () => 'http://login.example.com/2fa' },
    { awaitField: async () => ({ ...field, readOnly: true }) },
    { awaitField: async () => ({ ...field, topFrame: false }) },
    { same: () => false },
  ] as Partial<ProtectedPage>[]) {
    const { fill, page: p } = setup({}, pageOver)

    assert.deepEqual(statusOf(await fill(call)), { status: 'denied' })
    assert.deepEqual(p.written, [])
  }
})

test('a navigation after approval spends the authorization', async () => {
  let doc = 'doc-1'
  const { fill, page: p } = setup(
    {},
    {
      document: () => doc,
      awaitField: async () => {
        doc = 'doc-2'

        return { ...field }
      },
    },
  )

  assert.deepEqual(statusOf(await fill(call)), { status: 'expired' })
  assert.deepEqual(p.written, [])
})

test('the person not reaching the field in time expires; closing it is denied', async () => {
  assert.deepEqual(statusOf(await setup({}, { awaitField: async () => 'timeout' }).fill(call)), {
    status: 'expired',
  })
  assert.deepEqual(statusOf(await setup({}, { awaitField: async () => 'cancelled' }).fill(call)), {
    status: 'denied',
  })
})

test('a code is never entered twice for the same login and time step', async () => {
  const { fill, page: p } = setup()

  assert.deepEqual(statusOf(await fill(call)), { status: 'filled' })
  assert.deepEqual(statusOf(await fill(call)), { status: 'denied' })
  assert.equal(p.written.length, 1)
})

test('a system clock changed during the operation cancels it', async () => {
  const s = setup(
    {},
    {
      awaitField: async () => {
        s.skew(5_000)

        return { ...field }
      },
    },
  )

  assert.deepEqual(statusOf(await s.fill(call)), { status: 'unavailable' })
  assert.deepEqual(s.page.written, [])
})

test('a login whose key no longer opens (revision, device, removal) is unavailable', async () => {
  const { fill, page: p } = setup({
    store: {
      configured: async () => ['e1'],
      state: async () => ({ state: 'configured', origins: [ORIGIN], revision: 3 }),
      forUse: async () => null,
    },
  })

  assert.deepEqual(statusOf(await fill(call)), { status: 'unavailable' })
  assert.deepEqual(p.written, [])
})

test('the result never carries the code, the origin or the login', async () => {
  const { fill } = setup()
  const text = JSON.stringify(await fill(call))

  for (const marker of ['94287082', ORIGIN, 'e1', 'Example login', 'doc-1'])
    assert.ok(!text.includes(marker), marker)
})
