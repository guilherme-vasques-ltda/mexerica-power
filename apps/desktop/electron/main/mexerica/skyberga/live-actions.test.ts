// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { registerOwnOrigins } from '../../../mexerica/own-desktop.ts'

import { createLiveDirect } from './live-actions.ts'

import { readFocus } from './confirm-policy.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { LiveDirectStep } from './live-actions.ts'
import type { CaptureAdmission, Surface } from './safety-gate.ts'
import type { ResolvedQuickApp } from './quick-runner-types.ts'
import type { CuaGateResult, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

jumpClock()

const grant = (mode: SkybergaGrant['mode'] = 'act'): SkybergaGrant => ({
  userId: 'owner',
  conversationId: 'chat',
  deviceId: 'mac',
  sessionId: 'session',
  generation: 1,
  mode,
})
const notes: Surface = {
  appPid: 40,
  windowId: 41,
  identity: 'notes-41',
  bundleId: 'com.apple.Notes',
  appName: 'Notes',
  windowTitle: 'Groceries',
  category: 'ordinary',
  focused: true,
}
const installed: Record<string, ResolvedQuickApp> = {
  safari: { name: 'Safari', bundleId: 'com.apple.Safari', sensitive: false, ownApp: false },
  '1password': {
    name: '1Password',
    bundleId: 'com.1password.1password',
    sensitive: true,
    ownApp: false,
  },
  mexerica: {
    name: 'Mexerica',
    bundleId: 'computer.mexerica.desktop',
    sensitive: false,
    ownApp: true,
  },
  wallet: {
    name: 'Wallet Helper',
    shown: 'PayPal',
    bundleId: 'com.example.wallet',
    sensitive: false,
    ownApp: false,
  },
  money: {
    name: 'PayPal',
    shown: 'Money',
    bundleId: 'com.example.pay',
    sensitive: false,
    ownApp: false,
  },
  renamed: {
    name: 'Renamed',
    declared: 'PayPal',
    bundleId: 'com.example.renamed',
    sensitive: false,
    ownApp: false,
  },
  journal: {
    name: 'Journal',
    bundleName: 'Vault',
    bundleId: 'com.example.diary',
    sensitive: false,
    ownApp: false,
  },
  plain: { name: 'Plain', bundleId: 'com.paypal.PayPal', sensitive: false, ownApp: false },
  paypal: { name: 'PayPal', bundleId: 'com.paypal.PayPal', sensitive: false, ownApp: false },
}

function rig(
  options: {
    surface?: Surface | null
    admission?: CaptureAdmission
    /** The gate's answer for opening, when it differs from the one for the window in front. */
    open?: CuaGateResult
    key?: CuaGateResult
    executor?: 'sent' | 'refused' | 'unknown'
    running?: string[]
    focus?: AxFacts | null | (() => AxFacts | null)
    /** What was asked for never shows on the screen. */
    nothingSeen?: boolean
    page?: () => { url: string }
    onTrace?: () => void
    /** How long each reading of the window takes. */
    traceMs?: number
    /** The person was typing in the window when the step came. */
    waited?: boolean
  } = {},
) {
  const sent: unknown[] = []
  const cut: unknown[] = []
  const opened: string[] = []
  const urls: string[] = []
  let surface = options.surface === undefined ? notes : options.surface
  const shows = (next: Partial<Surface>) => {
    if (!options.nothingSeen) surface = { ...(surface ?? notes), ...next }
  }
  const run = createLiveDirect({
    platform: 'darwin',
    moveFile: async () => assert.fail('no file is moved here'),
    current: () => true,
    checkCapture: () =>
      options.admission ?? {
        kind: 'allowed',
        surface: surface ?? { appPid: 1, windowId: 1, identity: 'none' },
      },
    checkOpen: () => {
      const { kind } = options.open ?? options.admission ?? { kind: 'allowed' }

      return kind === 'policy_denied' ? { kind, status: 403 } : ({ kind } as CuaGateResult)
    },
    checkKey: () => options.key ?? { kind: 'allowed' },
    surface: () => surface,
    focus: () =>
      typeof options.focus === 'function'
        ? options.focus()
        : options.focus === undefined
          ? { role: 'AXTextArea', title: 'Note' }
          : options.focus,
    page: () => options.page?.() ?? null,
    waited: async () => options.waited === true,
    trace: async (_grant, _target, signal) => {
      options.onTrace?.()
      signal.addEventListener('abort', () => cut.push(signal.reason))
      if (options.traceMs) await new Promise((resolve) => setTimeout(resolve, options.traceMs))

      return String(options.nothingSeen ? 0 : sent.length)
    },
    written: async () => null,
    sendWindow: async (_grant, input, target) => {
      sent.push({ input, target })

      return options.executor ?? 'sent'
    },
    apps: {
      resolve: async (name) =>
        name === 'Unclear' ? 'ambiguous' : (installed[name.toLowerCase()] ?? null),
      resolveBundle: async (bundleId) =>
        bundleId === 'com.example.unclear'
          ? 'ambiguous'
          : (Object.values(installed).find((app) => app.bundleId === bundleId) ?? null),
      running: async (app) => (options.running ?? ['com.apple.Safari']).includes(app.bundleId),
      open: async (app) => {
        opened.push(app.bundleId)
        shows({ bundleId: app.bundleId, appName: app.name })
      },
    },
    openExternal: async (url) => {
      urls.push(url)
      shows({ windowTitle: url })
    },
  })
  const signal = new AbortController().signal

  return {
    sent,
    cut,
    opened,
    urls,
    run: (step: LiveDirectStep, mode: SkybergaGrant['mode'] = 'act') =>
      run(step, grant(mode), signal),
  }
}

test('each Live step runs right away on the happy path', async () => {
  const r = rig()

  assert.equal(await r.run({ action: 'keys', keys: 'return' }), 'done')
  assert.equal(await r.run({ action: 'keys', keys: 'cmd+v' }), 'done')
  assert.equal(await r.run({ action: 'window_scroll', direction: 'down', amount: 3 }), 'done')
  assert.equal(await r.run({ action: 'open_app', app: 'Safari' }), 'done')
  assert.equal(await r.run({ action: 'open_app', app: 'com.apple.Safari' }), 'done')
  assert.equal(await r.run({ action: 'switch_app', app: 'Safari' }, 'background'), 'done')
  assert.equal(await r.run({ action: 'open_url', url: 'https://example.com/docs' }), 'done')
  const target = { appPid: 40, windowId: 41, surfaceIdentity: 'notes-41' }

  assert.deepEqual(r.sent, [
    { input: { action: 'live_keys', keys: 'return' }, target },
    { input: { action: 'live_keys', keys: 'cmd+v' }, target },
    { input: { action: 'window_scroll', direction: 'down', amount: 3 }, target },
  ])
  assert.deepEqual(r.opened, ['com.apple.Safari', 'com.apple.Safari', 'com.apple.Safari'])
  assert.deepEqual(r.urls, ['https://example.com/docs'])
})

test('a key chosen before the person was done in the window is not sent', async () => {
  let looks = 0
  const r = rig({ waited: true, onTrace: () => looks++ })

  assert.equal(await r.run({ action: 'keys', keys: 'return' }), 'person_busy')
  assert.equal(
    await r.run({ action: 'window_scroll', direction: 'down', amount: 1 }),
    'person_busy',
  )
  assert.equal(r.sent.length + looks, 0)
})

test('system keys that lock, log out or force quit never reach the executor', async () => {
  const r = rig()

  for (const keys of ['ctrl+cmd+q', 'cmd+shift+q', 'cmd+opt+shift+q', 'cmd+opt+escape', 'power'])
    assert.equal(await r.run({ action: 'keys', keys }), 'invalid_request', keys)
  assert.equal(r.sent.length, 0)
})

test('cmd+q with Mexerica in front is refused before any key is sent', async () => {
  const own = { ...notes, bundleId: 'computer.mexerica.desktop', appName: 'Mexerica' }

  for (const surface of [own, { ...own, bundleId: 'computer.mexerica.desktop.helper' }]) {
    const r = rig({ surface })

    assert.equal(await r.run({ action: 'keys', keys: 'cmd+q' }), 'protected_app')
    assert.equal(
      await r.run({ action: 'window_scroll', direction: 'up', amount: 1 }),
      'protected_app',
    )
    assert.equal(r.sent.length, 0)
  }
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: 'Mexerica' }), 'protected_app')
  assert.equal(
    await r.run({ action: 'switch_app', app: 'computer.mexerica.desktop' }),
    'protected_app',
  )
  assert.equal(r.opened.length, 0)
})

test('protected apps are refused, whether in front or asked to open', async () => {
  const front = rig({ admission: { kind: 'policy_denied', status: 403 } })

  assert.equal(await front.run({ action: 'keys', keys: 'cmd+a' }), 'protected_app')
  assert.equal(await front.run({ action: 'open_app', app: 'Safari' }), 'protected_app')
  assert.equal(front.sent.length + front.opened.length, 0)
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: '1Password' }), 'protected_app')
  assert.equal(
    await r.run({ action: 'switch_app', app: 'com.1password.1password' }),
    'protected_app',
  )
  assert.equal(r.opened.length, 0)
})

test('Live opens only ordinary web destinations', async (t) => {
  registerOwnOrigins(() => ['https://private.example.test'])
  t.after(() => registerOwnOrigins(() => []))
  const r = rig()

  assert.equal(await r.run({ action: 'open_url', url: 'https://public.example.test/' }), 'done')
  for (const url of [
    'https://private.example.test/',
    'https://bank.example.test/',
    'https://vault.bitwarden.com/',
    'https://www.paypal.com/',
  ])
    assert.equal(await r.run({ action: 'open_url', url }), 'locked')
  assert.equal(r.urls.length, 1)
})

test('Live checks the alternate bundle name before opening or switching', async () => {
  const r = rig({ running: ['com.example.diary'] })

  assert.equal(await r.run({ action: 'open_app', app: 'Journal' }), 'locked')
  assert.equal(await r.run({ action: 'switch_app', app: 'com.example.diary' }), 'locked')
  assert.deepEqual(r.opened, [])
})

test('secure input sends nothing: the gate pauses and the executor refusal is never done', async () => {
  const paused = rig({ admission: { kind: 'comm_error' } })

  assert.equal(await paused.run({ action: 'keys', keys: 'return' }), 'live_paused')
  assert.equal(paused.sent.length, 0)
  const refused = rig({ executor: 'refused' })

  assert.equal(await refused.run({ action: 'keys', keys: 'return' }), 'target_changed')
  assert.equal(await rig({ executor: 'unknown' }).run({ action: 'keys', keys: 'tab' }), 'failed')
})

test('with no window in front, apps and sites open and everything else still waits for one', async () => {
  const empty = {
    surface: null,
    admission: { kind: 'comm_error' },
    open: { kind: 'allowed' },
  } as const

  assert.equal(await rig(empty).run({ action: 'open_app', app: 'Safari' }), 'done')
  assert.equal(await rig(empty).run({ action: 'switch_app', app: 'Safari' }), 'done')
  assert.equal(
    await rig(empty).run({ action: 'open_url', url: 'https://example.com/docs' }),
    'done',
  )
  const r = rig(empty)

  assert.equal(await r.run({ action: 'open_app', app: '1Password' }), 'protected_app')
  assert.equal(await r.run({ action: 'open_app', app: 'PayPal' }), 'locked')
  assert.equal(await r.run({ action: 'open_app', app: 'wallet' }), 'locked')
  assert.equal(
    await r.run({ action: 'open_url', url: 'https://www.paypal.com/checkout' }),
    'locked',
  )
  assert.equal(await r.run({ action: 'open_app', app: 'Safari' }, 'show'), 'act_only')
  assert.equal(await r.run({ action: 'keys', keys: 'return' }), 'live_paused')
  assert.deepEqual([r.sent, r.opened, r.urls], [[], [], []])
})

test('an app that cannot be told for sure is not opened, nor taken for a missing one', async () => {
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: 'Unclear' }), 'app_unsure')
  assert.equal(await r.run({ action: 'switch_app', app: 'Unclear' }), 'app_unsure')
  assert.equal(await r.run({ action: 'open_app', app: 'com.example.unclear' }), 'app_unsure')
  assert.deepEqual(r.opened, [])
})

test('a payment app is known by its bundle id when no name says so', async () => {
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: 'plain' }), 'locked')
  assert.deepEqual(r.opened, [])
})

test('a renamed payment app is known by the name it says of itself', async () => {
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: 'renamed' }), 'locked')
  assert.deepEqual(r.opened, [])
})

test('a payment app is known by its file name when the screen shows another', async () => {
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: 'money' }), 'locked')
  assert.deepEqual(r.opened, [])
})

test('a payment app, payment site or payment window is left to the person', async () => {
  const r = rig()

  assert.equal(await r.run({ action: 'open_app', app: 'PayPal' }), 'locked')
  assert.equal(
    await r.run({ action: 'open_url', url: 'https://www.paypal.com/checkout' }),
    'locked',
  )
  assert.deepEqual([r.opened, r.urls], [[], []])
  const checkout = rig({ surface: { ...notes, bundleId: 'com.paypal.PayPal', appName: 'PayPal' } })

  assert.equal(await checkout.run({ action: 'keys', keys: 'return' }), 'locked')
  assert.equal(checkout.sent.length, 0)
})

test('a session that only shows never acts, and keys, menus and scrolling work in the background too', async () => {
  const r = rig()

  for (const step of [
    { action: 'keys', keys: 'return' },
    { action: 'open_app', app: 'Safari' },
    { action: 'open_url', url: 'https://example.com' },
  ] as const)
    assert.equal(await r.run(step, 'show'), 'act_only')
  assert.deepEqual([r.sent, r.opened, r.urls], [[], [], []])
  await r.run({ action: 'keys', keys: 'return' }, 'background')
  await r.run({ action: 'window_scroll', direction: 'up', amount: 2 }, 'background')
  await r.run({ action: 'menu', menu: 'File > New Note' }, 'background')
  assert.equal(r.sent.length, 3)
  assert.equal(await r.run({ action: 'menu', menu: 'File' }), 'invalid_request')
  assert.equal(await r.run({ action: 'menu', menu: 'Store > Buy now' }), 'locked')
  assert.equal(r.sent.length, 3)
})

test('only http and https addresses open, and switch_app needs the app running', async () => {
  const r = rig({ running: [] })

  for (const url of [
    'file:///etc/hosts',
    'data:text/html,hi',
    'mailto:a@b.c',
    'ftp://x.com',
    'https://user@x.com',
  ])
    assert.equal(await r.run({ action: 'open_url', url }), 'invalid_request', url)
  assert.equal(await r.run({ action: 'switch_app', app: 'Safari' }), 'not_found')
  assert.equal(await r.run({ action: 'open_app', app: 'Nope' }), 'not_found')
  assert.deepEqual([r.opened, r.urls], [[], []])
})

test('the guard focus answer decides the lock: an AX error or a strange answer sends nothing', async () => {
  const keys = { action: 'keys', keys: 'return' } as const
  const scroll = { action: 'window_scroll', direction: 'down', amount: 3 } as const
  const sends = async (output: string) => {
    const r = rig({ focus: readFocus(output) })
    const results = [await r.run(keys), await r.run(scroll)]

    return { results, sent: r.sent.length }
  }

  for (const output of [
    '{"focus":"error","code":-25204}',
    '{"focus":"error","code":-25211}',
    '{"focus":"error","code":-25205}',
    '{"focus":"control","role":"AXSecureTextField"}',
    '{"focus":"control","role":"AXTextField","label":"Card number"}',
    '{"role":"AXTextField"}',
    '{"focus":"none"}',
    '{"focus":"control","role":"AXTextField","value":"x"}',
    'Trace/BPT trap',
    '',
  ])
    assert.deepEqual(await sends(output), { results: ['locked', 'locked'], sent: 0 }, output)
  assert.deepEqual(await sends('{"focus":"none","role":"AXWindow","title":"Notes"}'), {
    results: ['done', 'done'],
    sent: 2,
  })
  const once = rig({ focus: readFocus('{"focus":"none","role":"AXWindow","title":"Notes"}') })

  assert.equal(await once.run(keys), 'done')
  assert.equal(once.sent.length, 1)
  assert.deepEqual(await sends('{"focus":"control","role":"AXTextArea","title":"Message"}'), {
    results: ['done', 'done'],
    sent: 2,
  })
})

test('with the cursor on an item of a menu, no key chooses it: the way to it is not known', async () => {
  for (const title of ['Trash', 'Lixo', 'Open', 'compras.txt']) {
    const r = rig({ focus: { role: 'AXMenuItem', title } })

    for (const keys of ['return', 'enter', 'space', 'down'])
      assert.equal(await r.run({ action: 'keys', keys }), 'locked', title + ' ' + keys)
    assert.equal(r.sent.length, 0)
  }
})

test('with a menu open, no key chooses the marked item: it is pressed by the names on the way to it', async () => {
  for (const menu of ['File > Move to > Trash', 'Ficha > Exportar Como > PDF', ' > Duplicar', '']) {
    const r = rig({ focus: { role: 'AXTextArea', title: 'Note', menu } })

    for (const keys of ['return', 'enter', 'space', 'shift+return', 'opt+return', 'cmd+return'])
      assert.equal(await r.run({ action: 'keys', keys }), 'locked', `${menu} ${keys}`)
    // A letter may be the one underlined in an item, and a shortcut acts on what is selected.
    for (const keys of ['a', 'tab', 'cmd+c', 'cmd+delete'])
      assert.equal(await r.run({ action: 'keys', keys }), 'locked', `${menu} ${keys}`)
    assert.equal(r.sent.length, 0)
    for (const keys of ['down', 'up', 'left', 'right', 'escape'])
      assert.notEqual(await r.run({ action: 'keys', keys }), 'locked', `${menu} ${keys}`)
    assert.equal(r.sent.length, 5)
  }
})

test('with a menu open, an item is pressed by its names: the marked one while marked, or any of the bar', async () => {
  const marked = rig({ focus: { role: 'AXTextArea', menu: ' > Duplicar' } })
  const choice = { action: 'menu', menu: ' > Duplicar', marked: true } as const

  assert.notEqual(await marked.run(choice), 'target_changed')
  assert.deepEqual(
    marked.sent.map((one) => (one as { input: unknown }).input),
    [choice],
  )
  // Another item is marked by now, or the menu closed: what was looked at is not what is there.
  for (const menu of [' > Mover para o Lixo', ' > Duplicar > Duplicar', '', undefined])
    for (const way of [' > Duplicar', 'File > Print']) {
      const r = rig({ focus: { role: 'AXTextArea', ...(menu !== undefined && { menu }) } })

      assert.equal(await r.run({ action: 'menu', menu: way, marked: true }), 'target_changed', menu)
      assert.equal(r.sent.length, 0, String(menu))
    }
  // The helper looks once more, and an item it does not press is not looked for in the bar.
  const late = rig({ focus: { role: 'AXTextArea', menu: ' > Duplicar' }, executor: 'refused' })

  assert.equal(await late.run(choice), 'target_changed')
  const bar = rig({ focus: { role: 'AXTextArea', menu: 'File > Print' } })

  assert.notEqual(await bar.run({ action: 'menu', menu: 'File > Export as > PDF' }), 'locked')
  assert.equal(bar.sent.length, 1)
  // Only a key in a menu becomes the marked item: no step names one.
  for (const menu of [' > Duplicar', '> Duplicar', ' > '])
    assert.equal(await bar.run({ action: 'menu', menu }), 'invalid_request', menu)
})

test('a window that has just opened may take a moment to say where the cursor is', async () => {
  let asked = 0
  const r = rig({
    focus: () => (++asked > 5 ? { role: 'AXWindow', title: 'Untitled' } : null),
  })

  assert.equal(await r.run({ action: 'keys', keys: 'cmd+n' }), 'done')
  assert.equal(r.sent.length, 1)
})

test('a key the typed-text rules refuse is never sent; scrolling does not depend on them', async () => {
  const r = rig({ key: { kind: 'policy_denied', status: 403 } })

  assert.equal(await r.run({ action: 'keys', keys: 'return' }), 'protected_app')
  assert.equal(r.sent.length, 0)
  assert.equal(await r.run({ action: 'window_scroll', direction: 'down', amount: 2 }), 'done')
})

test('a page or a field that turns into a payment while the window is read is left to the person', async () => {
  let url = 'https://shop.example/cart'
  const paid = rig({
    page: () => ({ url }),
    onTrace: () => {
      url = 'https://checkout.stripe.com/x'
    },
  })

  assert.equal(await paid.run({ action: 'keys', keys: 'return' }), 'locked')
  assert.equal(paid.sent.length, 0)
  const options: NonNullable<Parameters<typeof rig>[0]> = {
    onTrace: () => {
      options.focus = { role: 'AXTextField', title: 'Card number' }
    },
  }
  const card = rig(options)

  assert.equal(await card.run({ action: 'keys', keys: 'return' }), 'locked')
  assert.equal(card.sent.length, 0)
})

test('a window slow to read never holds the key, and its reading is not cut short', async () => {
  for (const step of [
    { action: 'keys', keys: 'cmd+a' },
    { action: 'window_scroll', direction: 'down', amount: 3 },
  ] as const) {
    const r = rig({ traceMs: 1500 })
    const started = performance.now()
    const running = r.run(step)

    while (!r.sent.length && performance.now() - started < 2000)
      await new Promise((resolve) => setTimeout(resolve, 10))
    assert.equal(r.sent.length, 1)
    assert.ok(performance.now() - started < 1400, 'it goes before the slow reading ends')
    assert.equal(await running, 'unconfirmed', 'nothing to compare with, so nothing is claimed')
    assert.deepEqual(r.cut, [], 'cutting a reading stops the reader and pauses Live')
  }
})

test('a step whose result never shows on the screen is not reported as done', async () => {
  const r = rig({ nothingSeen: true })
  const steps: LiveDirectStep[] = [
    { action: 'keys', keys: 'return' },
    { action: 'window_scroll', direction: 'down', amount: 3 },
    { action: 'open_app', app: 'Safari' },
    { action: 'open_url', url: 'https://example.com/docs' },
  ]

  assert.deepEqual(
    await Promise.all(steps.map((step) => r.run(step))),
    steps.map(() => 'unconfirmed'),
  )
  assert.equal(r.sent.length, 2, 'each one was sent once and never repeated')
  assert.equal(r.opened.length + r.urls.length, 2)
})

test('a key that only moves the cursor is confirmed by the cursor, and one that sends is not', async () => {
  const pressed = async (keys: string, cursors: string[]) => {
    const r: ReturnType<typeof rig> = rig({
      nothingSeen: true,
      focus: () => ({ role: 'AXTextArea', cursor: cursors[r.sent.length ? 1 : 0] }),
    })

    return r.run({ action: 'keys', keys })
  }

  for (const keys of [
    'right',
    'shift+down',
    'cmd+a',
    'cmd+down',
    'pagedown',
    'delete',
    'opt+backspace',
  ])
    assert.equal(await pressed(keys, ['4:0:40', '5:0:40']), 'done', keys)
  assert.equal(await pressed('right', ['40:0:40', '40:0:40']), 'unconfirmed')
  for (const keys of ['return', 'space', 'cmd+v', 'cmd+delete', 'cmd+backspace'])
    assert.equal(await pressed(keys, ['4:0:40', '5:0:40']), 'unconfirmed', keys)
})

test('a key that only moves the focus is confirmed by the control that has it', async () => {
  const name = { role: 'AXTextField', title: 'Name', cursor: '4:0:4' }
  const day = { role: 'AXRadioButton', title: 'Thursday' }
  const pressed = async (keys: string, after: typeof name | typeof day | null) => {
    const r: ReturnType<typeof rig> = rig({
      nothingSeen: true,
      focus: () => (r.sent.length ? after : name),
    })

    return r.run({ action: 'keys', keys })
  }

  for (const keys of ['tab', 'shift+tab']) {
    assert.equal(await pressed(keys, day), 'done', keys)
    // Still in the same control, or in none that says what it is: nothing is claimed.
    assert.equal(await pressed(keys, name), 'unconfirmed', keys)
    assert.equal(await pressed(keys, null), 'unconfirmed', keys)
  }
  // A key that may send is not confirmed by where the focus went.
  for (const keys of ['return', 'space', 'cmd+v'])
    assert.equal(await pressed(keys, day), 'unconfirmed', keys)
})

test('the cursor of the helper is numbers only', () => {
  const read = (cursor: string) =>
    readFocus(JSON.stringify({ focus: 'control', role: 'AXTextArea', cursor }))

  assert.deepEqual(read('4:0:40'), { role: 'AXTextArea', cursor: '4:0:40' })
  assert.equal(read('hello'), null)
})
