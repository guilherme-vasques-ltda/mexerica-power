import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

const dom = new Window({
  settings: { navigator: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' } },
})
const browser: Record<string, unknown> = {
  window: dom,
  CustomEvent: dom.CustomEvent,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { createSkybergaPreloadApi } = await import('../../../electron/preload-parts/skyberga.ts')
const { SETTINGS_IPC } = await import('../../../electron/main/mexerica/skyberga/settings-wire.ts')
const { BAR_IPC, CHAT_IPC, HOST_IPC, INK_STATE_IPC, REPLY_IPC } =
  await import('../../../electron/main/mexerica/skyberga/host-wire.ts')
const { SKYBERGA_IPC } = await import('../../../../../packages/skyberga/src/v1.3.ts')
const { skybergaFixtures } = await import('../../../../../packages/skyberga/src/fixtures.ts')
const { DEFAULT_SETTINGS } = await import('./memory-settings.ts')
const { DesktopHud } = await import('./DesktopHud')
const { NO_ACTIVITY } = await import('./bar-view.ts')
const { DesktopSettings } = await import('./DesktopSettings')
const { unifiedSettingsGroups } = await import('../settings/catalog.ts')
const { SKYBERGA_SECTION } = await import('./desktop-bridge.ts')
const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  for (const root of roots.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
  Reflect.deleteProperty(dom, 'mexericaSkyberga')
})
const listed = () =>
  unifiedSettingsGroups([], { berga: false, files: false }).some((group) =>
    group.items.some((item) => item.key === SKYBERGA_SECTION),
  )

async function mount(Component: typeof DesktopHud) {
  const el = dom.document.createElement('div')

  dom.document.body.append(el)
  const root = createRoot(el as unknown as HTMLElement)

  roots.push(root)
  await act(async () => {
    root.render(createElement(StrictMode, null, createElement(Component)))
  })

  return el
}
test('without the preload switch, in a subframe or with an incomplete bridge nothing mounts', async () => {
  for (const bridge of [
    undefined,
    createSkybergaPreloadApi({} as never, false),
    { settings: {} },
  ]) {
    Object.assign(dom, { mexericaSkyberga: bridge })
    assert.equal(listed(), false)
    assert.equal((await mount(DesktopSettings)).innerHTML, '')
    assert.equal((await mount(DesktopHud)).innerHTML, '')
  }
})
test('real preload mounts Settings and the isolated panel; dictation fills the composer and never sends', async () => {
  const invoked: unknown[][] = []

  type Listener = (event: unknown, value: unknown) => void

  const heard = new Map<string, Set<Listener>>()
  // As in Electron, each part of the page that listens hears it.
  const listeners = {
    get: (ch: string) => (event: unknown, value: unknown) => {
      for (const listener of [...(heard.get(ch) ?? [])]) listener(event, value)
    },
  }
  const ipc = {
    invoke: async (channel: string, ...args: unknown[]) => {
      invoked.push([channel, ...args])
      if (channel === HOST_IPC) return 'conversation'
      if (channel === SETTINGS_IPC.load)
        return {
          ...DEFAULT_SETTINGS,
          decision: { source: 'byok', consent: false, availability: 'missing_key' },
        }
      if (channel === SKYBERGA_IPC.getSnapshot) return skybergaFixtures.idle

      return null
    },
    on: (ch: string, fn: Listener) => heard.set(ch, (heard.get(ch) ?? new Set()).add(fn)),
    removeListener: (ch: string, fn: Listener) => heard.get(ch)?.delete(fn),
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc, true) })
  assert.equal(listed(), true)
  const settings = await mount(DesktopSettings)

  assert.equal(settings.querySelector('h1')?.textContent, 'Skyberga')
  const sources = [...settings.querySelectorAll('[data-jev-source]')].map((option) =>
    option.getAttribute('data-jev-source'),
  )

  assert.deepEqual(sources, ['byok', 'gemini', 'openai', 'openrouter'], 'no Mexerica Cloud here')
  assert.equal(
    settings
      .querySelector('[data-jev-recommended]')
      ?.closest('[data-jev-source]')
      ?.getAttribute('data-jev-source'),
    'byok',
  )
  assert.equal(settings.querySelectorAll('[data-jev-recommended]').length, 1)
  assert.ok(settings.querySelector('[aria-label="Add the TypeSafe key"]'))
  assert.equal(
    settings
      .querySelector('[role="switch"][aria-label="Send screen labels to Jev"]')
      ?.hasAttribute('disabled'),
    true,
    'no permission before the chosen provider has a key',
  )
  const hud = await mount(DesktopHud)

  assert.ok(hud.querySelector('[data-skyberga-hud] [data-state="idle"]'))
  const bar = () => hud.querySelector('[data-skyberga-bar]')

  assert.match(bar()?.textContent ?? '', /Ready/)
  await act(() => {
    listeners.get(HOST_IPC)({}, { type: 'phase', phase: 'recording' })
  })
  assert.match(bar()?.textContent ?? '', /Listening/)
  await act(() => {
    listeners.get(HOST_IPC)({}, { type: 'phase', phase: 'idle' })
  })
  assert.match(bar()?.textContent ?? '', /Ready/)
  assert.equal(hud.querySelector('input'), null, 'the box is there only while the bar is open')
  await act(() => hud.querySelector<HTMLElement>('[data-bar-say]')?.click())
  assert.deepEqual(invoked.pop(), [HOST_IPC, { type: 'takeFocus' }])
  assert.ok(hud.querySelector('input'))
  assert.equal(
    dom.document.activeElement,
    hud.querySelector('input'),
    'a click on the words is to write',
  )
  assert.equal(Reflect.get(dom, 'api'), undefined)
  await act(() => {
    listeners.get(HOST_IPC)({}, { type: 'transcript', text: 'Question' })
  })
  assert.equal(hud.querySelector('input')?.value, 'Question')
  assert.ok(
    invoked.every(
      ([ch, value]) =>
        ch !== HOST_IPC || ['context', 'barState'].includes((value as { type: string }).type),
    ),
  )
  await act(() => hud.querySelector('input')?.click())
  assert.deepEqual(
    invoked.at(-1),
    [HOST_IPC, { type: 'takeFocus' }],
    'a click on the box is to write',
  )
  const clear = () =>
    [...hud.querySelectorAll('button')].find((button) => button.textContent === 'Clear drawings')

  assert.equal(clear(), undefined)
  await act(() => {
    listeners.get(INK_STATE_IPC)({}, { type: 'inkState', visible: true })
  })
  assert.ok(clear())
  await act(() => {
    clear()?.click()
    listeners.get(INK_STATE_IPC)({}, { type: 'inkState', visible: false })
  })
  assert.deepEqual(invoked.at(-1), [HOST_IPC, { type: 'clearInk' }])
  assert.equal(clear(), undefined)
  await act(() => {
    hud
      .querySelector('input')
      ?.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  assert.deepEqual(
    invoked.filter(([ch, value]) => ch === HOST_IPC && (value as { type: string }).type === 'send'),
    [[HOST_IPC, { type: 'send', text: 'Question' }]],
  )
})

test('loaded before the click, the page shows that it opens and becomes the bar of the session', async () => {
  let open!: (id: string) => void
  const invoked: string[] = []
  const ipc = {
    invoke: (channel: string, value: unknown) => {
      invoked.push(channel)
      if (channel === HOST_IPC && (value as { type: string }).type === 'context')
        return new Promise((resolve) => {
          open = resolve
        })

      return Promise.resolve(channel === SKYBERGA_IPC.getSnapshot ? skybergaFixtures.idle : null)
    },
    on: () => undefined,
    removeListener: () => undefined,
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc, true) })
  const hud = await mount(DesktopHud)

  assert.ok(hud.querySelector('[data-skyberga-bar="opening"] .skyberga-pill'))
  assert.match(hud.textContent ?? '', /^Opening$/)
  assert.equal(hud.querySelector('button, input'), null, 'nothing to press yet')
  assert.equal(invoked.includes(SKYBERGA_IPC.getSnapshot), false, 'and nothing asked of a session')
  await act(async () => open('conversation'))
  assert.equal(hud.querySelector('[data-skyberga-bar="opening"]'), null)
  assert.match(hud.textContent ?? '', /Ready/)
})
test('a pause is not called one until main says that everything stopped', async () => {
  let answer = (_: unknown) => {}
  const bar = new Promise((resolve) => {
    answer = resolve
  })
  const ipc = {
    invoke: async (channel: string, value?: { type: string }) => {
      if (channel === HOST_IPC) return value?.type === 'barState' ? bar : 'conversation'

      return channel === SKYBERGA_IPC.getSnapshot ? skybergaFixtures.paused_human : null
    },
    on: () => {},
    removeListener: () => {},
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc as never, true) })
  const hud = await mount(DesktopHud)
  const said = () => hud.querySelector('[data-skyberga-bar]')?.textContent ?? ''

  assert.match(said(), /Pausing…/)
  assert.doesNotMatch(said(), /Paused|I stopped/)
  await act(async () => {
    answer({ ...NO_ACTIVITY, halt: 'stopped' })
    await bar
  })
  assert.match(said(), /Paused/)
})

test('a request that was cut or never came is said in the panel until the name is heard again', async () => {
  // The panel listens twice: the notices and the text box each on their own.
  const listeners = new Set<(event: unknown, value: unknown) => void>()
  const sent: unknown[] = []
  const ipc = {
    invoke: async (channel: string, value?: { type: string }) => {
      if (channel === HOST_IPC && !['context', 'barState'].includes(value?.type ?? ''))
        sent.push(value)
      if (channel === HOST_IPC) return 'conversation'

      return channel === SKYBERGA_IPC.getSnapshot ? skybergaFixtures.idle : null
    },
    on: (ch: string, fn: (event: unknown, value: unknown) => void) => {
      if (ch === HOST_IPC) listeners.add(fn)
    },
    removeListener: (_ch: string, fn: (event: unknown, value: unknown) => void) =>
      listeners.delete(fn),
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc as never, true) })
  const hud = await mount(DesktopHud)
  const tell = (value: unknown) =>
    act(() => {
      for (const listener of [...listeners]) listener({}, value)
    })
  const says = (text: string) => (hud.textContent ?? '').includes(text)

  await tell({ type: 'heard' })
  await tell({ type: 'transcript', text: 'escreve um e-mail' })
  await tell({ type: 'notice', code: 'request_too_long' })
  assert.ok(says('went past 15 seconds, so Skyberga did not send it'))
  assert.equal(hud.querySelector('input')?.value, 'escreve um e-mail')
  assert.deepEqual(sent, [])
  await tell({ type: 'heard' })
  assert.ok(!says('went past 15 seconds'))
  await tell({ type: 'notice', code: 'request_missed' })
  assert.ok(says('Skyberga heard its name but no request.'))
  await tell({ type: 'notice', code: 'request_unsure' })
  assert.ok(says('Skyberga may not have heard all of it'))
  await tell({ type: 'notice', code: 'yes_unconfirmed' })
  assert.ok(says('To confirm, click the button or write “yes”.'))
  await tell({ type: 'notice', code: 'request_missed' })
  await tell({ type: 'notice', code: 'anything_else' })
  assert.ok(says('Skyberga heard its name but no request.'))
})

test('the segments follow how loud the person is, and only while it listens', async () => {
  const listeners = new Map<(event: unknown, value: unknown) => void, string>()
  const update = (state: string) => ({ ...NO_ACTIVITY, voice: { state, mic: 'open' } })
  const ipc = {
    invoke: async (channel: string, value?: { type: string }) => {
      if (channel === HOST_IPC)
        return value?.type === 'barState' ? update('sleeping') : 'conversation'

      return channel === SKYBERGA_IPC.getSnapshot ? skybergaFixtures.idle : null
    },
    on: (ch: string, fn: (event: unknown, value: unknown) => void) => listeners.set(fn, ch),
    removeListener: (_ch: string, fn: (event: unknown, value: unknown) => void) =>
      listeners.delete(fn),
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc as never, true) })
  const hud = await mount(DesktopHud)
  const tell = (value: unknown, channel: string = HOST_IPC) =>
    act(() => {
      for (const [listener, on] of [...listeners]) if (on === channel) listener({}, value)
    })
  const lit = () =>
    [...hud.querySelectorAll<SVGPathElement>('.skyberga-segments path')].map((e) => e.style.opacity)
  const nothing = Array.from({ length: 8 }, () => '')

  assert.match(
    hud.querySelector('[data-skyberga-bar]')?.textContent ?? '',
    /SleepingSay “Hey, Berga”\./,
  )
  await tell({ type: 'level', level: 0.15 })
  assert.deepEqual(lit(), nothing, 'a voice nearby is not for it')
  await tell(update('listening'), BAR_IPC)
  await tell({ type: 'level', level: 0.15 })
  assert.deepEqual(new Set(lit()), new Set(['1.00']))
  await tell({ type: 'level', level: 0.075 })
  assert.deepEqual(lit(), ['0.22', '0.22', '1.00', '1.00', '1.00', '1.00', '0.22', '0.22'])
  await tell(update('understanding'), BAR_IPC)
  await tell({ type: 'level', level: 0.15 })
  assert.deepEqual(lit(), nothing)
})

test('a command that was not done returns to the box, unless something else was typed', async () => {
  let answer: (code: string | null) => void = () => {}
  const listeners = new Set<(event: unknown, value: unknown) => void>()
  const ipc = {
    invoke: async (channel: string, value?: { type: string }) => {
      if (channel === HOST_IPC)
        return value?.type === 'send'
          ? new Promise<string | null>((done) => {
              answer = done
            })
          : 'conversation'

      return channel === SKYBERGA_IPC.getSnapshot ? skybergaFixtures.idle : null
    },
    on: (ch: string, fn: (event: unknown, value: unknown) => void) => {
      if (ch === HOST_IPC) listeners.add(fn)
    },
    removeListener: (_ch: string, fn: (event: unknown, value: unknown) => void) =>
      listeners.delete(fn),
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc as never, true) })
  const hud = await mount(DesktopHud)

  // Something heard opens the bar, and with it the box.
  await act(() => {
    for (const listener of [...listeners]) listener({}, { type: 'transcript', text: 'oi' })
  })
  const box = () => hud.querySelector('input') as unknown as HTMLInputElement | null
  const open = () =>
    act(() => void hud.querySelector<HTMLButtonElement>('[data-bar-say]' as never)?.click())
  const type = (text: string) => {
    const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    set?.call(box(), text)
    box()!.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  }
  const send = async (text: string, code: string | null, meanwhile?: string) => {
    await open()
    await act(() => type(text))
    await act(() => {
      box()!.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event,
      )
    })
    assert.equal(box(), null, 'sent, the pill goes back to saying what it does')
    if (meanwhile) {
      await open()
      await act(() => type(meanwhile))
    }
    await act(async () => answer(code))

    return box()?.value ?? ''
  }

  assert.equal(await send('rola para baixo', 'quick_paused'), 'rola para baixo')
  assert.ok((hud.textContent ?? '').includes('Skyberga is paused.'))
  assert.equal(await send('rola para baixo', 'quick_not_allowed', 'outra coisa'), 'outra coisa')
  assert.equal(await send('procura por laranja', 'quick_find_term_not_written'), '')
  assert.equal(await send('de novo', 'quick_not_repeated'), '')
  for (const [code, said] of [
    ['quick_undone', 'I put the earlier text back.'],
    ['quick_undo_none', 'I do not undo clicks, sends or saved files.'],
    ['quick_undo_changed', 'so I changed nothing.'],
    ['quick_undo_unsure', 'Check the screen'],
    ['quick_setting_undone', 'I put the setting back as it was.'],
    ['quick_setting_changed', 'so I left it as it is.'],
    ['quick_setting_unsure', 'Check it on your Mac.'],
  ] as const) {
    assert.equal(await send('desfaz', code), '')
    assert.ok((hud.textContent ?? '').includes(said), code)
  }
  assert.equal(await send('resume esta página', null), '')

  // What the conversation refused comes back the same way, after anything typed since.
  await open()
  await act(() => type('outra coisa'))
  await act(() => {
    for (const listener of [...listeners])
      listener({}, { type: 'transcript', text: 'um pedido longo' })
  })
  assert.equal(box()?.value, 'outra coisa um pedido longo')
})

test('the app opens Skyberga in its own conversation and lends it Settings and the voice', async () => {
  const actions: string[] = []

  type Land = (text: string, options: { send: boolean }) => void
  const takes: Land[] = []
  const calls: unknown[][] = []
  const listeners = new Map<string, (event: unknown, value: unknown) => void>()
  const ipc = {
    invoke: async (channel: string, ...args: unknown[]) => {
      calls.push([channel, ...args])
      if (channel === SETTINGS_IPC.load) return { ...DEFAULT_SETTINGS, enabled: true }
      if (channel === SKYBERGA_IPC.command) return { ok: true, snapshot: skybergaFixtures.idle }
      if (channel === CHAT_IPC) return { conversationId: 'own' }

      return null
    },
    on: (ch: string, fn: (event: unknown, value: unknown) => void) => listeners.set(ch, fn),
    removeListener: (ch: string) => listeners.delete(ch),
  }

  mock.module('../../components/agent/panel/useVoiceDictation', () => ({
    useVoiceDictation: (options: { onText: Land }) => {
      takes.push(options.onText)

      return {
        phase: { kind: 'idle' },
        start: () => actions.push('start'),
        stop: (how?: { send?: boolean }) => actions.push(how?.send ? 'stop and send' : 'stop'),
        cancel: () => actions.push('cancel'),
      }
    },
  }))
  const { SkybergaControl } = await import('./SkybergaControl')
  const { openHere } = await import('./opener.ts')
  const Control = () => createElement(SkybergaControl, { teamId: 'team' })

  assert.equal((await mount(Control)).innerHTML, '')
  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc, true) })
  const el = await mount(Control)

  assert.equal(el.innerHTML, '')
  await act(async () => openHere()?.())
  assert.deepEqual(calls.slice(-2), [
    [CHAT_IPC, 'team'],
    [SKYBERGA_IPC.command, { type: 'start', conversationId: 'own' }],
  ])
  const ask = (request: unknown) =>
    listeners.get(HOST_IPC)?.(
      {},
      { teamId: 'team', conversationId: 'own', sessionId: 'session', request },
    )
  const opened: string[] = []

  dom.addEventListener(
    'mexerica:open-settings',
    (event) => opened.push(Reflect.get(event, 'detail') as string),
    { once: true },
  )
  await act(() => {
    ask({ type: 'startVoice' })
    ask({ type: 'stopVoice' })
    ask({ type: 'settings', part: 'jev' })
  })
  assert.deepEqual(actions, ['start', 'stop and send'])
  takes.at(-1)?.('said to the end', { send: true })
  takes.at(-1)?.('ended on its own', { send: false })
  assert.deepEqual(calls.slice(-2), [
    [HOST_IPC, { type: 'transcript', text: 'said to the end', send: true }, 'session'],
    [HOST_IPC, { type: 'transcript', text: 'ended on its own' }, 'session'],
  ])
  assert.deepEqual(opened, [SKYBERGA_SECTION])
})

test('the answer is said in the panel, with what waits, and closes only when it is over', async () => {
  const listeners = new Map<string, (event: unknown, value: unknown) => void>()
  const ipc = {
    invoke: async (channel: string) => {
      if (channel === HOST_IPC) return 'conversation'

      return channel === SKYBERGA_IPC.getSnapshot ? skybergaFixtures.idle : null
    },
    on: (ch: string, fn: (event: unknown, value: unknown) => void) => listeners.set(ch, fn),
    removeListener: (ch: string) => listeners.delete(ch),
  }

  Object.assign(dom, { mexericaSkyberga: createSkybergaPreloadApi(ipc as never, true) })
  const hud = await mount(DesktopHud)
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
  const tell = (reply: unknown) => act(async () => listeners.get(REPLY_IPC)?.({}, reply))
  const card = () => hud.querySelector('[data-skyberga-reply]')
  const close = () => card()?.querySelector('button')

  assert.equal(card(), null)
  await tell({ id, status: 'working', text: '', waiting: 1 })
  assert.match(card()?.textContent ?? '', /Thinking/)
  assert.match(card()?.textContent ?? '', /Your next request starts when this one ends/)
  assert.equal(close(), null)
  await tell({ id, status: 'done', text: 'Abri o Chrome.', waiting: 0 })
  assert.equal(card()?.textContent, 'Abri o Chrome.')
  await tell({ id, status: 'done', text: 'x', waiting: 0, more: 'unknown field' })
  assert.equal(card()?.textContent, 'Abri o Chrome.')
  await act(async () => close()?.click())
  assert.equal(card(), null)
  await tell({ id, status: 'failed', text: '', waiting: 0 })
  assert.match(card()?.textContent ?? '', /could not finish this request/)
})
