// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { locale, t } from '../../i18n'
import { MEXERIQUINHA_DEFAULTS } from '../../mexerica/mexeriquinhas'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { RuntimeInstance } from '../../types/runtime'
import type { ReactNode } from 'react'

let runtime: RuntimeInstance | null = null
let servers: RuntimeInstance[] = []
let engineEnabled = true
const created: unknown[] = []
const groups: unknown[][] = []
const introductions: string[] = []

mock.module('../agent/panel/useNewConversationRuntime', () => ({
  useNewConversationRuntime: () => ({
    engineEnabled,
    newConversationRuntime: runtime,
    runtimeInstances: servers,
    botComputer: { userId: 'owner', deviceId: 'computer' },
    newConversationSessionConfig: { model: 'nuphos-custom/chosen' },
    runtimeInstancesLoading: false,
    runtimeInstancesError: null,
  }),
}))
mock.module('../../api', () => ({
  api: {
    agentStartBotOnboarding: (botId: string) => {
      introductions.push(botId)

      return Promise.resolve()
    },
    agentCreateBot: (_team: string, bot: unknown) => {
      created.push(bot)

      return Promise.resolve({ sessionId: 'made-bot' })
    },
    atlasListTeamMembers: () => Promise.resolve([]),
    agentCreateChannel: (team: string, group?: boolean) => {
      groups.push([team, group])

      return Promise.resolve({ sessionId: 'made-group' })
    },
  },
}))
mock.module('../channels/channelKind', () => ({ markChannel: () => {} }))
// The menu as plain elements, as Modal is below: its items are always rendered.
mock.module('../ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuTrigger: ({ children, ...props }: { children: ReactNode }) =>
    createElement('button', { type: 'button', ...props }, children),
  MenuContent: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  MenuItem: ({ children, onClick }: { children: ReactNode; onClick: () => void }) =>
    createElement('div', { role: 'menuitem', onClick }, children),
}))
mock.module('../../lib/agentAvatarChoices', () => ({
  receiveAgentAvatars: () => {},
  useAgentAvatarPick: () => undefined,
  useAgentAvatarBackground: () => undefined,
}))
mock.module('../ui/select', () => ({
  AppSelect: ({
    options,
    onValueChange,
  }: {
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'div',
      null,
      ...options.map(({ value, label }) =>
        createElement(
          'button',
          {
            type: 'button',
            'data-server-option': true,
            key: value,
            onClick: () => onValueChange(value),
          },
          label,
        ),
      ),
    ),
}))
const told: string[] = []

mock.module('../ui/toast', () => ({
  toast: { apiError: () => {}, info: (text: string) => told.push(text) },
}))
mock.module('../channels/botChannel', () => ({
  createBotChannel: () => Promise.resolve('made-chat'),
  openChatWithBot: () => Promise.resolve('made-dm'),
}))
mock.module('../agent/useTeamDirectory', () => ({ useTeamDirectory: () => [] }))
// What the server announces about public Bots.
let publicBots = false

mock.module('../../mexerica/guest-bot/usePublicBots', () => ({ usePublicBots: () => publicBots }))
mock.module('../channels/BotImportDialog', () => ({ BotImportDialog: () => null }))
mock.module('../channels/BotTemplateDialog', () => ({ BotTemplateDialog: () => null }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../agent/TeammatePicker', () => ({ TeammatePicker: () => null }))
mock.module('../Modal', () => ({
  Modal: ({ children, title }: { children: ReactNode; title: string }) =>
    createElement('div', { 'data-modal': title }, children),
}))
mock.module('../../mexerica/first-use/ConnectAiStep', () => ({
  ConnectAiStep: ({ onReady }: { onReady: () => void }) =>
    createElement(
      'button',
      { type: 'button', 'data-ai-ready': true, onClick: onReady },
      'Connect an agent here',
    ),
}))
mock.module('../../mexerica/first-use/FirstUseGuide', () => ({ FirstUseGuide: () => null }))
mock.module('../../mexerica/MexeriquinhaImage', () => ({
  MexeriquinhaImage: () => createElement('img'),
}))
// The face offered before any pick, which the Bot must be created with.
const offered: (string | undefined)[] = []

mock.module('../../mexerica/MexeriquinhaPicker', () => ({
  MexeriquinhaPicker: ({ value, onPick }: { value?: string; onPick: (id: string) => void }) => {
    offered.push(value)

    return createElement(
      'button',
      { type: 'button', 'data-pick-avatar': true, onClick: () => onPick('codaba') },
      'Avatar',
    )
  },
}))

const { NewChatButton } = await import('./NewChatButton')

test('external connection actions follow the server offer in the menu and on the start screen', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const { queryClient } = await import('../../lib/query/client')
  const { queryKeys } = await import('../../lib/query/keys')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = (teamId: string, empty = false) =>
    act(() => root.render(createElement(NewChatButton, { teamId, empty, onCreated: () => {} })))
  const grok = t('Connect external Bot')
  const muse = t('Connect Muse')
  const choices = (selector: string) =>
    [...container.querySelectorAll(selector)]
      .map((item) => item.textContent ?? '')
      .filter((text) => text.includes(grok) || text.includes(muse))

  notifyManager.setScheduler(queueMicrotask)
  try {
    for (const [teamId, offer, expected] of [
      ['empty-offer', { providers: [] }, []],
      ['muse-offer', { providers: [{ id: 'muse', wake: 'poll' }] }, [muse]],
      ['legacy-offer', undefined, [grok]],
    ] as const) {
      const pending = Promise.withResolvers<unknown>()
      const listKey = [...queryKeys.team(teamId), 'external-bots', 'me']

      Object.assign(dom, {
        api: {
          mexericaBotBridge: async (_team: string, op: BridgeOp) =>
            op.kind === 'capabilities' ? pending.promise : [],
        },
      })
      await render(teamId)
      assert.equal(queryClient.getQueryState(listKey)?.status, 'success')
      assert.deepEqual(choices('[role="menuitem"]'), [], 'the offer is still loading')
      await act(() => {
        if (offer) pending.resolve(offer)
        else pending.reject(new Error('Unsupported operation'))
      })
      assert.deepEqual(choices('[role="menuitem"]'), expected)
      await render(teamId, true)
      assert.equal(choices('button').length, expected.some((name) => name === grok) ? 1 : 0)
    }
    // In a browser the connection is made in the app: a sentence, and nothing asked of the server.
    Object.assign(globalThis, { mexericaNoComputer: true })
    await render('muse-offer')
    const item = [...container.querySelectorAll('[role="menuitem"]')].find(
      ({ textContent }) => textContent === muse,
    )

    await act(() => (item as unknown as HTMLElement).click())
    assert.deepEqual(told, [
      t('To connect {name}, use the Mexerica app on your computer.', { name: 'Muse' }),
    ])
  } finally {
    Reflect.deleteProperty(globalThis, 'mexericaNoComputer')
    await act(() => root.unmount())
    queryClient.clear()
    notifyManager.setScheduler((callback) => setTimeout(callback, 0))
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
    mock.restore()
  }
})

test('connect before creating, preserving the name and avatar when returning to the form', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[] = []
  const render = () =>
    act(() =>
      root.render(
        createElement(NewChatButton, {
          teamId: 'team',
          onCreated: (id) => opened.push(id),
        }),
      ),
    )
  const click = async (selector: string) =>
    act(() => (container.querySelector(selector) as unknown as HTMLElement).click())
  // "+" opens a menu of New Bot and New Group Chat.
  const pick = async (label: string) => {
    const item = [...container.querySelectorAll('[role="menuitem"]')].find((one) =>
      one.textContent?.includes(label),
    ) as unknown as HTMLElement

    await act(() => item.click())
  }
  const submit = async () =>
    act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    })

  try {
    await render()
    await pick('New Agent')
    assert.match(container.textContent ?? '', /Choose your mascot/)
    assert.match(container.textContent ?? '', /ready-made role and instructions/)
    // A server that does not announce public Bots gets no switch for them.
    assert.doesNotMatch(container.textContent ?? '', /Teammates can find this Agent/)
    publicBots = true
    await render()
    assert.match(container.textContent ?? '', /Teammates can find this Agent/)
    publicBots = false
    await render()
    // A new Bot starts on a Mexeriquinha the server could have derived, never a legacy face.
    assert.ok(MEXERIQUINHA_DEFAULTS.includes(offered[0] ?? ''), `offered ${String(offered[0])}`)
    const input = container.querySelector('input')!
    const form = container.querySelector('form')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Helper',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await click('[data-pick-avatar]')
    await submit()
    assert.equal(created.length, 0, 'no Agent shell is created before an agent exists')
    assert.ok(container.querySelector('[data-modal="Connect your AI"]'))
    assert.ok(form.closest('[hidden]'))
    const back = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Back',
    )!

    await act(() => back.click())
    assert.equal(container.querySelector('form'), form, 'the draft form remains mounted')
    assert.equal(container.querySelector('input')!.value, 'Helper')
    runtime = {
      id: 'ready-runtime',
      provider: 'codex',
      label: 'Codex',
      kind: 'managed',
      status: 'active',
      createdAt: '',
    }
    await render()
    await submit()
    assert.deepEqual(created, [
      {
        onboarding: true,
        locale,
        title: 'Helper',
        public: false,
        avatar: 'codaba',
        runtimeId: 'ready-runtime',
        agentRuntime: 'codex',
        runtimeLabel: 'Codex',
      },
    ])
    assert.deepEqual(opened, ['made-chat'])
    // New Group Chat only opens its dialog: nothing exists until Create.
    await pick('New channel')
    await act(async () => {
      await import('./NewGroupChatDialog')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.deepEqual(groups, [])
    assert.ok(container.querySelector('[data-modal="New channel"]'))
    assert.deepEqual(opened, ['made-chat'])
    assert.deepEqual(introductions, ['made-bot'])
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
    mock.restore()
  }
})

test('an AI connected from the form goes on to make the Bot, without pressing Create again', () =>
  createConnectedBot(true))
test('without Engine support a new Bot keeps the selected OpenCode card', () =>
  createConnectedBot(false))

test('a linked Engine stops creation rather than silently dropping coordination', () =>
  createConnectedBot(true, true))
test('a regular runtime keeps the coordination starter independently of the mascot', () =>
  createConnectedBot(false, true))

async function createConnectedBot(enabled: boolean, coordinate = false) {
  engineEnabled = enabled
  const dom = new Window()
  const values = {
    MutationObserver: dom.MutationObserver,
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[] = []
  const render = () =>
    act(() =>
      root.render(
        createElement(NewChatButton, { teamId: 'team', onCreated: (id) => opened.push(id) }),
      ),
    )

  runtime = null
  created.length = 0
  try {
    await render()
    const item = [...container.querySelectorAll('[role="menuitem"]')].find((one) =>
      one.textContent?.includes('New Agent'),
    ) as unknown as HTMLElement

    await act(() => item.click())
    const input = container.querySelector('input')!

    if (coordinate) {
      const checkbox = container.querySelector('input[type="checkbox"]')

      assert.ok(checkbox)
      await act(() => checkbox.click())
      assert.equal(
        container.querySelector('[role="checkbox"]')?.getAttribute('aria-checked'),
        'true',
      )
    }
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Helper',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    })
    assert.equal(created.length, 0)
    assert.ok(container.querySelector('[data-modal="Connect your AI"]'))
    // The AI connects and its runtime lists: the form carries on with the name it held.
    const local = {
      ownerUserId: 'owner',
      deviceId: 'computer',
      deviceLabel: 'Computer',
      signedIn: true,
      online: true,
    }

    runtime = {
      id: enabled
        ? 'local_owner_computer_mexerica-engine_profile'
        : 'local_owner_computer_opencode_card',
      provider: enabled ? 'mexerica-engine' : 'opencode',
      label: enabled ? 'Studio' : 'OpenCode',
      local: {
        ...local,
        instanceId: enabled ? 'profile' : 'card',
        engine: { origin: enabled ? 'embedded' : 'external', version: '1' },
      },
      kind: 'local',
      status: 'active',
      createdAt: '',
    }
    const calls: unknown[] = []

    Object.assign(dom, {
      api: {
        engineDefault: async (...args: unknown[]) => {
          calls.push(args)

          return runtime
        },
      },
    })
    await act(() => (container.querySelector('[data-ai-ready]') as unknown as HTMLElement).click())
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.deepEqual(
      calls,
      enabled && !coordinate ? [['team', runtime.id, 'nuphos-custom/chosen']] : [],
    )
    if (coordinate && enabled) {
      assert.equal(created.length, 0)
      assert.match(container.textContent ?? '', /Coordination doesn't work with this AI yet/)
      assert.equal(
        container.querySelector('[role="checkbox"]')?.getAttribute('aria-checked'),
        'false',
      )
      assert.equal(input.value, 'Helper')

      return
    }
    assert.equal(created.length, 1, 'the Bot is made without pressing Create again')
    assert.equal(
      (created[0] as { starter?: string }).starter,
      coordinate ? 'coordinate' : undefined,
    )
    assert.equal((created[0] as { runtimeId: string }).runtimeId, runtime.id)
    assert.deepEqual(created[0] && (created[0] as { title: string }).title, 'Helper')
    assert.deepEqual(opened, ['made-chat'])
  } finally {
    engineEnabled = true
    runtime = null
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
    mock.restore()
  }
}

test('a VPS must be picked for this Bot and a changed model cannot silently replace the pick', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')

  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = () =>
    act(() => root.render(createElement(NewChatButton, { teamId: 'team', onCreated: () => {} })))
  const submit = () =>
    act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    })
  const instanceId = 'engine-3307636b-f4fc-4606-88ea-978f32713d56'
  const server = (model: string): RuntimeInstance => ({
    id: `local_owner_server_mexerica-engine_${instanceId}`,
    provider: 'mexerica-engine',
    kind: 'local',
    label: 'Remote',
    createdAt: '',
    status: 'active',
    local: {
      instanceId,
      ownerUserId: 'owner',
      deviceId: 'server',
      deviceLabel: 'Server',
      online: true,
      signedIn: true,
      engine: { origin: 'embedded', vps: true, model, version: '1', kind: 'card' },
    },
  })
  const calls: unknown[] = []

  Object.assign(dom, {
    api: {
      engineDefault: async (...args: unknown[]) => {
        calls.push(args)

        return servers[0]
      },
    },
  })
  runtime = null
  servers = [server('first')]
  created.length = 0
  try {
    await render()
    const item = container.querySelector('[role="menuitem"]')!

    await act(() => item.click())
    const input = container.querySelector('input')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Helper',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    const selectServer = async () => {
      const choice = container.querySelectorAll('[data-server-option]')[1]

      assert.ok(choice)
      await act(() => choice.click())
      assert.match(container.textContent ?? '', /Coordination doesn't work with this AI yet/)
      assert.equal(
        container.querySelector('[role="checkbox"]')?.getAttribute('aria-disabled'),
        'true',
      )
    }

    await selectServer()
    servers = [server('second')]
    await render()
    await submit()
    assert.equal(created.length, 0)
    assert.deepEqual(calls, [])
    await selectServer()
    await submit()
    assert.deepEqual(calls, [['team', servers[0]!.id, 'second']])
    assert.equal((created[0] as { runtimeId: string }).runtimeId, servers[0]!.id)
  } finally {
    servers = []
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
    mock.restore()
  }
})

test('Back from Connect your AI with no AI left says why and waits, instead of reopening the step', async () => {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const buttons = (label: string) =>
    [...container.querySelectorAll('button')].filter((one) => one.textContent === label)
  const submit = () =>
    act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    })

  runtime = null
  created.length = 0
  try {
    await act(() =>
      root.render(createElement(NewChatButton, { teamId: 'team', onCreated: () => {} })),
    )
    const item = [...container.querySelectorAll('[role="menuitem"]')].find((one) =>
      one.textContent?.includes('New Agent'),
    ) as unknown as HTMLElement

    await act(() => item.click())
    const input = container.querySelector('input')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'Helper',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await submit()
    assert.ok(container.querySelector('[data-modal="Connect your AI"]'), 'the first try opens it')
    await act(() => buttons('Back')[0]!.click())
    assert.equal(container.querySelector('[data-modal="Connect your AI"]'), null)
    await submit()
    assert.equal(
      container.querySelector('[data-modal="Connect your AI"]'),
      null,
      'a second Create does not reopen the same step on its own',
    )
    assert.ok(container.querySelector('[role="alert"]')?.textContent?.includes('needs an AI'))
    await act(() => buttons('Connect your AI')[0]!.click())
    assert.ok(container.querySelector('[data-modal="Connect your AI"]'), 'the person can reopen it')
    assert.deepEqual(created, [])
  } finally {
    await act(() => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
    mock.restore()
  }
})
