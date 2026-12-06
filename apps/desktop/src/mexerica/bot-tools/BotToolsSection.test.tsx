import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotTools, BotToolsOffer } from './client'

let offer: BotToolsOffer | null = null
let stored: BotTools | null = { transcription: false, translation: false }
let refuse = false
const reads: string[] = []
const saves: BotTools[] = []

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaBotToolsOffer: async () => offer,
    mexericaBotTools: async (bot: string) => {
      reads.push(bot)

      return stored
    },
    mexericaSaveBotTools: async (_bot: string, tools: BotTools) => {
      saves.push(tools)
      if (refuse) throw Object.assign(new Error('refused'), { status: 500 })

      return tools
    },
  },
})
mock.module('posthog-js', () => ({ default: {} }))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { BotToolsSection } = await import('./BotToolsSection')
const { refreshBotTranscriptions } = await import('./use-bot-tools')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render(owned = true) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotToolsSection teamId="team" bot="bot" owned={owned} />
      </CurrentUserContext>,
    ),
  )
  await settle()
  const switches = () => [...container.querySelectorAll('[role="switch"]')]

  return {
    container,
    switches,
    toggle: async (index: number) => {
      await act(async () => (switches()[index] as unknown as HTMLElement).click())
      await settle()
    },
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      reads.length = 0
      saves.length = 0
      refuse = false
      stored = { transcription: false, translation: false }
    },
  }
}

const checked = (element: Element | undefined) => element?.getAttribute('aria-checked') === 'true'

test('an older server (no botTools) shows no card and asks nothing about the bot', async () => {
  offer = null
  const view = await render()

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(reads, [])
  } finally {
    await view.unmount()
  }
})

test("someone else's Bot shows no card", async () => {
  offer = { translation: true }
  const view = await render(false)

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(reads, [])
  } finally {
    await view.unmount()
  }
})

test('a 404 on the bot route hides the card', async () => {
  offer = { translation: true }
  stored = null
  const view = await render()

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(reads, ['bot'])
  } finally {
    await view.unmount()
  }
})

test('the owner sees both switches off and who pays; a change sends both', async () => {
  offer = { translation: true }
  const view = await render()

  try {
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Bot tools'))
    assert.ok(text.includes('Anyone who talks to the bot can use these, and you pay for them.'))
    assert.equal(view.switches().length, 2)
    assert.deepEqual(view.switches().map(checked), [false, false])
    await view.toggle(1)
    assert.deepEqual(saves, [{ transcription: false, translation: true }])
    assert.deepEqual(view.switches().map(checked), [false, true])
  } finally {
    await view.unmount()
  }
})

test('a server without translation shows only the transcription switch', async () => {
  offer = { translation: false }
  const view = await render()

  try {
    assert.equal(view.switches().length, 1)
    assert.ok(view.container.textContent?.includes('Transcription tools'))
  } finally {
    await view.unmount()
  }
})

test('a refused save puts the switch back', async () => {
  offer = { translation: true }
  refuse = true
  const view = await render()

  try {
    await view.toggle(0)
    assert.deepEqual(saves, [{ transcription: true, translation: false }])
    assert.deepEqual(view.switches().map(checked), [false, false])
  } finally {
    await view.unmount()
  }
})

test('a changed transcription key makes the card read the bot again', async () => {
  offer = { translation: true }
  const view = await render()

  try {
    assert.deepEqual(reads, ['bot'])
    await act(async () => {
      await refreshBotTranscriptions()
    })
    await settle()
    assert.deepEqual(reads, ['bot', 'bot'])
  } finally {
    await view.unmount()
  }
})
