// Another voice picked on the open call, as the person sees it afterwards.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: Object.assign(dom, {
    api: {
      apiUrlSync: () => 'https://voice.example.test',
      mexericaVoiceKeys: () => Promise.resolve([]),
      mexericaLiveCallOptions: (provider: string) =>
        Promise.resolve({
          provider,
          models: ['gpt-live-1.2'],
          defaultModel: 'gpt-live-1.2',
          voices: ['marin', 'cedar', 'sage'],
          defaultVoice: 'marin',
        }),
    },
  }),
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { savedLiveCallPicks } = await import('../realtime-contract')
const { liveCalls } = await import('./store')
const { CallVoiceChoices } = await import('./VoiceControl')
const { createRoot } = await import('react-dom/client')

test('the usual voice just picked is the one shown, and the one kept', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const state = {
    sessionId: 'b',
    provider: 'openai',
    phase: 'live',
    muted: false,
    card: false,
  } as const

  await act(() =>
    root.render(
      createElement(
        CurrentUserContext.Provider,
        { value: { id: 'u' } as never },
        createElement(CallVoiceChoices, { state }),
      ),
    ),
  )
  const trigger = () => container.querySelector('[role="combobox"]') as unknown as HTMLElement

  for (let tries = 0; !trigger() && tries < 200; tries++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  assert.equal(trigger().textContent, 'Marin')
  for (const [voice, label] of [
    ['cedar', 'Cedar'],
    ['sage', 'Sage'],
  ]) {
    await act(() => trigger().click())
    const option = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
      item.textContent?.includes(label),
    ) as unknown as HTMLElement

    await act(() => option.click())
    assert.equal(trigger().textContent, label)
    assert.equal(savedLiveCallPicks('u').voice, voice)
  }
  await act(() => root.unmount())
})

test("while the Bot's own voice is saved the list keeps the focus and takes no other pick", async () => {
  const live = {
    enabled: true,
    choice: { provider: 'openai', model: 'gpt-live-1.2', voice: 'marin' },
  }
  const saves: { value: typeof live; answer: () => void }[] = []

  Object.assign((dom as unknown as { api: object }).api, {
    mexericaBotVoiceArea: () => Promise.resolve({ value: live, revision: 'r1', inherited: false }),
    mexericaSaveBotVoiceArea: (
      _t: string,
      _b: string,
      _a: string,
      change: { value: typeof live },
    ) =>
      new Promise((resolve) => {
        saves.push({
          value: change.value,
          answer: () => {
            const before = { ...live, choice: { ...live.choice } }

            Object.assign(live, change.value)
            resolve({ view: { value: live, revision: 'r2', inherited: false }, before })
          },
        })
      }),
  })
  const { lastRequest } = liveCalls

  liveCalls.lastRequest = () => ({ teamId: 't', useBotSettings: true }) as never
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const state = {
    sessionId: 'b',
    provider: 'openai',
    phase: 'live',
    muted: false,
    card: false,
  } as const
  const trigger = () => container.querySelector('[role="combobox"]') as unknown as HTMLElement
  const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  const pick = async (label: string) => {
    await act(() => trigger().click())
    const option = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
      item.textContent?.includes(label),
    ) as unknown as HTMLElement

    await act(() => option.click())
  }

  try {
    await act(() =>
      root.render(
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'own' } as never },
          createElement(CallVoiceChoices, { state }),
        ),
      ),
    )
    for (let tries = 0; !trigger() && tries < 200; tries++) await wait()
    await act(() => trigger().focus())
    await pick('Cedar')
    for (let tries = 0; !saves.length && tries < 200; tries++) await wait()
    assert.equal(trigger().textContent, 'Cedar')
    assert.ok(!trigger().hasAttribute('disabled') && !trigger().hasAttribute('data-disabled'))
    assert.ok(dom.document.activeElement === (trigger() as never))
    await pick('Sage')
    await wait()
    assert.equal(trigger().textContent, 'Cedar')
    assert.equal(saves.length, 1)
    await act(async () => saves[0]?.answer())
    await wait()
    assert.equal(saves.length, 1)
    assert.equal(trigger().textContent, 'Cedar')
    assert.equal(saves[0]?.value.choice.voice, 'cedar')
  } finally {
    liveCalls.lastRequest = lastRequest
    await act(() => root.unmount())
  }
})
