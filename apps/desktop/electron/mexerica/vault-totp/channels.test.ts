import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const appEvent = { sender: { id: 1 } } as never
const PARENT = { id: 'window' } as never
const APP_CONTENTS = { id: 1 }

// The app's own check of the sender (app-window.ts) answers the app window's contents only.
mock.module('electron', {
  namedExports: {
    BrowserWindow: {
      fromWebContents: (contents: unknown) => (contents === APP_CONTENTS ? PARENT : null),
    },
  },
})
mock.module('../app-window.ts', {
  namedExports: { appWindow: (event: unknown) => (event === appEvent ? APP_CONTENTS : null) },
})
mock.module('./live.ts', {
  namedExports: { totpStore: {}, totpSetups: {}, totpLogin: null, totpWho: null },
})
mock.module('./setup-window.ts', { namedExports: { openSetupWindow: null } })

const { vaultTotpChannels } = await import('./channels.ts')
const { createSetups } = await import('./setup.ts')

type Deps = NonNullable<Parameters<typeof vaultTotpChannels>[0]>

const WHO = {
  userId: 'u1',
  api: 'https://api.example',
  deviceId: 'd1',
  signal: new AbortController().signal,
}
/** Other senders: another window, a webview or subframe, a page the app window navigated to. */
const FOREIGN = [
  { sender: { id: 9 } },
  { sender: { id: 1 }, senderFrame: { url: 'https://evil.example/' } },
] as never[]

function setup(over: Partial<Deps> = {}) {
  const opened: unknown[] = []
  const calls: unknown[][] = []
  const deps: Deps = {
    store: {
      state: async (...args) => {
        calls.push(['state', ...args])

        return { state: 'configured', origins: ['https://login.example.com'], revision: 3 }
      },
      confirm: async (...args) => {
        calls.push(['confirm', ...args])

        return { ok: true }
      },
      remove: async (...args) => {
        calls.push(['remove', ...args])

        return { ok: true }
      },
    },
    setups: createSetups({ store: { save: async () => ({ ok: true }) } }),
    login: async () => ({ title: 'Example', type: 'login', revision: 3 }),
    who: async () => ({ ...WHO }),
    open: async (_setups, parent, at) => {
      opened.push([parent, at])

      return 'saved'
    },
    ...over,
  }

  return { channels: vaultTotpChannels(deps), opened, calls }
}

test('opens the setup window from the app window only, for the login at its revision', async () => {
  const { channels, opened } = setup()

  assert.deepEqual(await channels['vaultTotp:setup'](appEvent, 'e1', 3), { ok: true })
  assert.deepEqual(opened, [
    [
      PARENT,
      {
        target: { ...WHO, id: 'e1', revision: 3 },
        title: 'Example',
        origins: ['https://login.example.com'],
      },
    ],
  ])
  assert.deepEqual(await channels['vaultTotp:setup']({ sender: { id: 9 } } as never, 'e1', 3), {
    ok: false,
    code: 'denied',
  })
  assert.equal(opened.length, 1)
})

test('refuses a setup for another revision, a non-login or an unreadable login', async () => {
  assert.deepEqual(await setup().channels['vaultTotp:setup'](appEvent, 'e1', 2), {
    ok: false,
    code: 'revision_changed',
  })
  const note = setup({ login: async () => ({ title: 'N', type: 'note', revision: 3 }) })

  assert.deepEqual(await note.channels['vaultTotp:setup'](appEvent, 'e1', 3), {
    ok: false,
    code: 'not_a_login',
  })
  const offline = setup({
    login: async () => {
      throw new Error('offline')
    },
  })

  assert.deepEqual(await offline.channels['vaultTotp:setup'](appEvent, 'e1', 3), {
    ok: false,
    code: 'unavailable',
  })
  for (const [id, revision] of [
    ['', 3],
    ['E1', 3],
    ['../e1', 3],
    ['e1', 0],
    ['e1', 1.5],
    [42, 3],
  ] as const)
    assert.deepEqual(await setup().channels['vaultTotp:setup'](appEvent, id, revision), {
      ok: false,
      code: 'denied',
    })
})

test('a closed setup window answers cancelled', async () => {
  const { channels } = setup({ open: async () => 'cancelled' })

  assert.deepEqual(await channels['vaultTotp:setup'](appEvent, 'e1', 3), {
    ok: false,
    code: 'cancelled',
  })
})

test('every channel of the app window refuses any other sender before doing anything', async () => {
  const { channels, calls, opened } = setup()

  for (const event of FOREIGN) {
    assert.deepEqual(await channels['vaultTotp:state'](event, 'e1'), { state: 'unavailable' })
    assert.deepEqual(await channels['vaultTotp:setup'](event, 'e1', 3), {
      ok: false,
      code: 'denied',
    })
    assert.deepEqual(await channels['vaultTotp:confirm'](event, 'e1', 3), {
      ok: false,
      code: 'denied',
    })
    assert.deepEqual(await channels['vaultTotp:remove'](event, 'e1'), { ok: false, code: 'denied' })
  }
  assert.deepEqual(calls, [])
  assert.deepEqual(opened, [])
})

test('a setup window that fails to open answers cancelled', async () => {
  const { channels } = setup({
    open: async () => {
      throw new Error('no window')
    },
  })

  assert.deepEqual(await channels['vaultTotp:setup'](appEvent, 'e1', 3), {
    ok: false,
    code: 'cancelled',
  })
})

test('confirm and remove pass only a valid id and revision', async () => {
  const { channels, calls } = setup()

  assert.deepEqual(await channels['vaultTotp:confirm'](appEvent, 'e1', 4), { ok: true })
  assert.deepEqual(await channels['vaultTotp:remove'](appEvent, 'e1'), { ok: true })
  assert.deepEqual(await channels['vaultTotp:confirm'](appEvent, 'e1', '4'), {
    ok: false,
    code: 'denied',
  })
  assert.deepEqual(await channels['vaultTotp:remove'](appEvent, {}), { ok: false, code: 'denied' })
  assert.deepEqual(calls, [
    ['confirm', 'e1', 4],
    ['remove', 'e1'],
  ])
  assert.deepEqual(await channels['vaultTotp:state'](appEvent, 'E1'), { state: 'unavailable' })
})

test('the app window cannot save through the setup channel', async () => {
  const { channels } = setup()
  const form = { totpUri: 'otpauth://totp/a?secret=x', allowedDomains: ['https://a.example.com'] }

  assert.deepEqual(
    await channels['vaultTotp:setupSave'](
      { sender: { id: 1, mainFrame: { url: 'app://./index.html' } }, senderFrame: null },
      'nonce',
      form,
    ),
    { ok: false, code: 'denied' },
  )
})

test('no channel answer carries more than a state, origins, revision or a fixed code', async () => {
  const { channels } = setup()
  const answers = [
    await channels['vaultTotp:state'](appEvent, 'e1'),
    await channels['vaultTotp:setup'](appEvent, 'e1', 3),
    await channels['vaultTotp:confirm'](appEvent, 'e1', 3),
    await channels['vaultTotp:remove'](appEvent, 'e1'),
  ]

  for (const answer of answers)
    for (const key of Object.keys(answer))
      assert.ok(['state', 'origins', 'revision', 'ok', 'code'].includes(key), key)
})
