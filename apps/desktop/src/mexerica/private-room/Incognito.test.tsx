import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ToastAction } from '../../components/ui/toast'
import type { UserInfo } from '../../types'

let offered = true
let runtimeId = 'local_u1_mac-1'
const toasts: string[] = []
const closed: string[] = []
let action: ToastAction | undefined

mock.module('./use-private-room', () => ({
  usePrivateCapabilities: () => ({ privateRooms: offered }),
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: ['bot-1', 'bot-unopened', 'bot-left', 'bot-late', 'bot-hidden'].map((sessionId) => ({
      sessionId,
      runtimeId,
    })),
  }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string, _err: unknown, options?: { action?: ToastAction }) => {
      toasts.push(title)
      action = options?.action

      return 'incognito-error'
    },
    error: (title: string) => toasts.push(title),
    info: (title: string) => toasts.push(title),
  },
  toastManager: { close: (id: string) => closed.push(id) },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  CustomEvent: dom.CustomEvent,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Call = [string, ...unknown[]]
const calls: Call[] = []
const thread: { role: string; text: string }[] = []
let needsConfirmation = false
let hostName = 'Mac do escritório'
let fingerprint = 'AB12'
/** Main's answer to the next create: the key it finds may not be the one shown. */
let createFails: string | null = null
let checkHost: (() => Promise<never>) | undefined
const failure = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code })}`)

Object.assign(dom, {
  api: {
    mexericaPrivateHost: async (...args: unknown[]) => {
      calls.push(['host', ...args])
      if (checkHost) return checkHost()

      return {
        deviceId: 'mac-2',
        name: hostName,
        fingerprint,
        needsConfirmation,
      }
    },
    mexericaPrivateCreate: async (...args: unknown[]) => {
      calls.push(['create', ...args])
      if (createFails) {
        const code = createFails

        createFails = null
        throw failure(code)
      }

      return { room: 'room-1' }
    },
    mexericaPrivateSend: async (room: string, text: string) => {
      calls.push(['send', room, text])
      thread.push({ role: 'user', text }, { role: 'assistant', text: 'resposta' })

      return { ok: true }
    },
    mexericaPrivateRead: async (_room: string, after: number) => ({
      messages: thread.slice(after),
      nextAfter: thread.length,
      bad: 0,
    }),
  },
})

const { IncognitoSidePanel, IncognitoToggle } = await import('./Incognito')
const { setIncognitoPanel } = await import('./incognito-panel')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { useSettingsRequests } = await import('../settings-link/openSettings')
const { createRoot } = await import('react-dom/client')

async function mount(bot = 'bot-1') {
  const container = dom.document.createElement('div')

  dom.document.body.appendChild(container)
  const root = createRoot(container as unknown as HTMLElement)

  const settings: string[] = []
  const openSettings = (section: string) => settings.push(section)
  const SettingsListener = () => {
    useSettingsRequests(openSettings, true)

    return null
  }
  const render = (
    user: string | null,
    teamId: string,
    foreground = true,
    conversationId = 'chat-1',
  ) =>
    act(async () => {
      root.render(
        createElement(
          CurrentUserContext.Provider,
          { value: user ? ({ id: user } as UserInfo) : null },
          createElement(SettingsListener),
          createElement(IncognitoToggle, { bot }),
          createElement(IncognitoSidePanel, { teamId, bot, foreground, conversationId }),
        ),
      )
    })

  await render('u1', 't1')

  return { container, root, render, settings }
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

test('no Incognito button where the server offers none', async () => {
  offered = false
  const { container, root } = await mount()

  assert.equal(container.querySelector('[data-incognito-toggle]'), null)
  await act(() => root.unmount())
  offered = true
})

test('the button opens the side chat with no ceremony when the Bot runs on this computer', async () => {
  calls.length = 0
  const { container, root } = await mount()
  const toggle = container.querySelector('[data-incognito-toggle]') as unknown as HTMLElement

  assert.ok(toggle)
  await act(async () => toggle.click())
  await settle()

  assert.ok(container.querySelector('[data-incognito-panel="side"]'))
  assert.deepEqual(calls, [
    ['host', 'local_u1_mac-1'],
    ['create', 'bot-1', 'local_u1_mac-1', undefined],
  ])

  const field = container.querySelector('textarea') as unknown as HTMLTextAreaElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set as (
    value: string,
  ) => void

  await act(async () => {
    setter.call(field, 'oi')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await act(async () => {
    field.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
    )
  })
  await settle()

  assert.deepEqual(calls.at(-1), ['send', 'room-1', 'oi'])
  assert.match(container.textContent ?? '', /resposta/)

  // /compact is explained, never sent to the AI.
  const sent = calls.length

  await act(async () => {
    setter.call(field, '/compact')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  await act(async () => {
    field.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
    )
  })
  await settle()
  assert.equal(calls.length, sent)
  assert.equal(field.value, '')
  assert.match(toasts.pop() ?? '', /nothing to compact/)

  // Closed and opened again, the same chat comes back without a new room.
  await act(async () => setIncognitoPanel({ bot: null }))
  assert.equal(container.querySelector('[data-incognito-panel]'), null)
  await act(async () => setIncognitoPanel({ bot: 'bot-1' }))
  await settle()
  assert.equal(calls.filter(([name]) => name === 'create').length, 1)
  assert.match(container.textContent ?? '', /resposta/)
  await act(() => root.unmount())
})

test('a Bot on another computer asks once for its code before any room exists', async () => {
  calls.length = 0
  thread.length = 0
  needsConfirmation = true
  const { container, root } = await mount()
  const panel = () => container.querySelector('[data-incognito-panel]')

  // A fresh start: forget the room from the test before.
  await act(async () => setIncognitoPanel({ bot: 'bot-1' }))
  const fresh = [...container.querySelectorAll('button')].find(
    (button) => button.getAttribute('aria-label') === 'New incognito chat',
  ) as unknown as HTMLElement

  await act(async () => fresh.click())
  await settle()

  assert.ok(panel())
  assert.match(container.textContent ?? '', /AB12/)
  assert.equal(calls.filter(([name]) => name === 'create').length, 0)

  const matches = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'The code matches',
  ) as unknown as HTMLElement

  await act(async () => matches.click())
  await settle()
  assert.deepEqual(calls.at(-1), [
    'create',
    'bot-1',
    'local_u1_mac-1',
    { deviceId: 'mac-2', fingerprint: 'AB12' },
  ])
  assert.doesNotMatch(container.textContent ?? '', /AB12/)
  assert.deepEqual(toasts, [])
  await act(() => root.unmount())
  needsConfirmation = false
})

test('a key swapped after the code was shown asks again with the new code, never opens', async () => {
  calls.length = 0
  toasts.length = 0
  needsConfirmation = true
  hostName = ''
  const { container, root } = await mount()
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(
      (item) => item.textContent === label || item.getAttribute('aria-label') === label,
    ) as unknown as HTMLElement

  await act(async () => setIncognitoPanel({ bot: 'bot-1' }))
  await act(async () => button('New incognito chat').click())
  await settle()

  // No name: a plain one, never the device id.
  assert.match(container.textContent ?? '', /Agent computer/)
  assert.doesNotMatch(container.textContent ?? '', /mac-2/)

  // Between showing AB12 and the click, main finds another key.
  createFails = 'private_needs_confirmation'
  fingerprint = 'CD34'
  await act(async () => button('The code matches').click())
  await settle()

  assert.deepEqual(calls.slice(-2), [
    ['create', 'bot-1', 'local_u1_mac-1', { deviceId: 'mac-2', fingerprint: 'AB12' }],
    ['host', 'local_u1_mac-1'],
  ])
  assert.match(container.textContent ?? '', /The code changed/)
  assert.match(container.textContent ?? '', /CD34/)
  assert.ok(container.querySelector('[data-incognito-panel]'))
  assert.deepEqual(toasts, [])

  await act(async () => button('The code matches').click())
  await settle()
  assert.deepEqual(calls.at(-1), [
    'create',
    'bot-1',
    'local_u1_mac-1',
    { deviceId: 'mac-2', fingerprint: 'CD34' },
  ])
  assert.doesNotMatch(container.textContent ?? '', /CD34/)
  await act(() => root.unmount())
  needsConfirmation = false
  hostName = 'Mac do escritório'
  fingerprint = 'AB12'
})

test('refusals show text without starting a room or opening settings', async () => {
  const { container, root, settings } = await mount('bot-unopened')
  const toggle = container.querySelector('[data-incognito-toggle]') as unknown as HTMLElement

  for (const code of [
    'private_no_vault_device',
    'private_no_host',
    'private_host_changed',
    'private_bot_unavailable',
    'private_failed',
  ]) {
    calls.length = 0
    settings.length = 0
    checkHost = async () => {
      throw failure(code)
    }
    await act(async () => toggle.click())
    await settle()
    assert.equal(container.querySelector('[data-incognito-panel]'), null)
    assert.deepEqual(calls, [['host', 'local_u1_mac-1']])
    assert.equal(action, undefined)
    assert.deepEqual(settings, [])
  }

  checkHost = undefined
  await act(() => root.unmount())
})

test('a changed computer, account, team or foreground conversation discards a pending refusal', async () => {
  const { container, root, render, settings } = await mount('bot-unopened')
  const toggle = container.querySelector('[data-incognito-toggle]') as unknown as HTMLElement

  for (const change of [
    () => render('u1', 't2'),
    () => render('u2', 't1'),
    () => render(null, 't1'),
    () => render('u1', 't1', false),
    () => render('u1', 't1', true, 'chat-2'),
    () => {
      runtimeId = 'local_u1_mac-2'

      return render('u1', 't1')
    },
  ]) {
    runtimeId = 'local_u1_mac-1'
    calls.length = 0
    await render('u1', 't1')
    let reject!: (reason: unknown) => void
    const pending = new Promise<never>((_resolve, fail) => {
      reject = fail
    })

    checkHost = () => pending
    await act(async () => toggle.click())
    await settle()
    const before = toasts.length

    assert.deepEqual(calls, [['host', 'local_u1_mac-1']])
    await change()
    runtimeId = 'local_u1_mac-1'
    await render('u1', 't1')
    await act(async () => reject(failure('private_no_host')))
    assert.equal(toasts.length, before)
    assert.ok(container.querySelector('[data-incognito-panel]'))
    assert.deepEqual(calls, [['host', 'local_u1_mac-1']])
    assert.deepEqual(settings, [])
    await act(async () => setIncognitoPanel({ bot: null }))
  }
  runtimeId = 'local_u1_mac-1'
  checkHost = undefined
  await act(() => root.unmount())
})

test('a refusal from a closed opening cannot interrupt reopening the same Bot', async () => {
  const { container, root, settings } = await mount('bot-unopened')
  let reject!: (reason: unknown) => void
  const pending = new Promise<never>((_resolve, fail) => {
    reject = fail
  })

  calls.length = 0
  checkHost = () => pending
  await act(async () => setIncognitoPanel({ bot: 'bot-unopened' }))
  await settle()
  const before = toasts.length

  assert.deepEqual(calls, [['host', 'local_u1_mac-1']])
  checkHost = undefined
  await act(async () => {
    setIncognitoPanel({ bot: null })
    setIncognitoPanel({ bot: 'bot-unopened' })
    reject(failure('private_no_vault_device'))
  })
  await settle()
  assert.equal(toasts.length, before)
  assert.deepEqual(settings, [])
  assert.deepEqual(calls, [
    ['host', 'local_u1_mac-1'],
    ['host', 'local_u1_mac-1'],
    ['create', 'bot-unopened', 'local_u1_mac-1', undefined],
  ])
  assert.ok(container.querySelector('[data-incognito-panel]'))
  await act(async () => setIncognitoPanel({ bot: null }))
  await act(() => root.unmount())
})

const refuse = async (): Promise<never> => {
  throw failure('private_no_vault_device')
}
const pressToggle = (container: Awaited<ReturnType<typeof mount>>['container']) =>
  act(async () =>
    (container.querySelector('[data-incognito-toggle]') as unknown as HTMLElement).click(),
  )

test('a panel left open while it opened says nothing when its chat comes back', async () => {
  let reject!: (reason: unknown) => void
  const pending = new Promise<never>((_resolve, fail) => {
    reject = fail
  })
  const left = await mount('bot-left')

  checkHost = () => pending
  toasts.length = 0
  await pressToggle(left.container)
  await settle()
  await act(() => left.root.unmount())
  await act(async () => reject(failure('private_no_vault_device')))

  checkHost = refuse
  calls.length = 0
  const back = await mount('bot-left')

  await settle()
  assert.deepEqual(calls, [], 'the Vault key is not read')
  assert.deepEqual(toasts, [])
  assert.equal(back.container.querySelector('[data-incognito-panel]'), null)

  // Asked for again, it says why.
  await pressToggle(back.container)
  await settle()
  assert.deepEqual(toasts, ['Incognito did not open'])
  checkHost = undefined
  await act(() => back.root.unmount())
})

test('a click that waited too long for the Bots no longer speaks for the person', async () => {
  const { container, root } = await mount('bot-late')
  const now = Date.now

  checkHost = refuse
  calls.length = 0
  toasts.length = 0
  await act(async () => {
    ;(container.querySelector('[data-incognito-toggle]') as unknown as HTMLElement).click()
    Date.now = () => now() + 60_000
  })
  await settle()
  Date.now = now
  assert.deepEqual(calls, [], 'the Vault key is not read')
  assert.deepEqual(toasts, [])
  assert.equal(container.querySelector('[data-incognito-panel]'), null)
  checkHost = undefined
  await act(() => root.unmount())
})

test('the notice leaves with the window, and none is raised while it is hidden', async () => {
  const { container, root } = await mount('bot-hidden')
  const hide = (hidden: boolean) => {
    Object.defineProperty(dom.document, 'hidden', { configurable: true, value: hidden })
    dom.document.dispatchEvent(new dom.Event('visibilitychange'))
  }

  checkHost = refuse
  toasts.length = 0
  closed.length = 0
  await pressToggle(container)
  await settle()
  assert.deepEqual(toasts, ['Incognito did not open'])
  assert.deepEqual(closed, [])
  hide(true)
  assert.ok(closed.includes('incognito-error'))

  toasts.length = 0
  await pressToggle(container)
  await settle()
  assert.deepEqual(toasts, [])
  hide(false)
  checkHost = undefined
  await act(() => root.unmount())
})
