import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ChatSummary, ChatSummaryItem } from '../../../shared/mexerica/chat-summary'
import type { UserInfo } from '../../types'

const dom = new Window()
const item = (kind: ChatSummaryItem['kind'], text: string, ...ids: number[]): ChatSummaryItem => ({
  kind,
  text,
  sources: ids.map((index) => ({
    messageId: `m${String(index)}`,
    index,
    revision: `r${String(index)}`,
  })),
})
const made = (sessionId: string): ChatSummary => ({
  version: 1,
  sessionId,
  partial: false,
  items: [item('asked', `Pedido de ${sessionId}`, 1), item('happened', 'Etiquetas trocadas', 2, 3)],
})
let available = true
let there: string[] = []
const summarize = mock((_team: string, sessionId: string, _locale: string) =>
  Promise.resolve(made(sessionId)),
)
const sources = mock((_team: string, sessionId: string, _sources: unknown[]) =>
  Promise.resolve({ version: 1, sessionId, messageIds: there }),
)

type Change = { teamId: string; sessionId: string | null; connected?: boolean }
const listeners = new Set<(change: Change) => void>()

Object.assign(dom, {
  api: {
    agentFollowChanges: () => Promise.resolve(),
    onAgentChanges: (listener: (change: Change) => void) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    mexericaChatSummaryAvailable: () => Promise.resolve(available),
    mexericaChatSummary: summarize,
    mexericaChatSummarySources: sources,
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  CustomEvent: dom.CustomEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })

const revealed = mock((_target: unknown) => {})

await mock.module('../search/useSearchMessageReveal', () => ({
  dispatchMessageSearchReveal: revealed,
}))
const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')
const errors: unknown[] = []

toast.error = (title: unknown) => errors.push(title) as never
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ChatSummaryButton } = await import('./ChatSummaryButton')

const refusal = (code: string) =>
  new Error(`x __ATLAS_API_ERROR__${JSON.stringify({ message: 'raw server words', code })}`)
const page = () => dom.document.body.textContent
const tell = async (change: Change) => {
  await act(async () => {
    for (const listener of listeners) listener(change)
  })
  await settle()
}
const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 20)))
const press = async (name: string) => {
  const button = [...dom.document.querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  )

  if (!button) throw new Error(`No button ${name}: ${page()}`)
  await act(async () => button.click())
  await settle()
}
let root: ReturnType<typeof createRoot> | undefined

async function show(sessionId: string, kind: 'channel' | 'agent' = 'agent', visible = true) {
  if (!root) {
    const host = dom.document.createElement('div')

    dom.document.body.append(host)
    root = createRoot(host as unknown as Element)
  }
  await act(async () =>
    root?.render(
      <QueryClientProvider client={client}>
        <CurrentUserContext.Provider value={{ id: 'ana' } as UserInfo}>
          <ChatSummaryButton teamId="team" sessionId={sessionId} kind={kind} visible={visible} />
        </CurrentUserContext.Provider>
      </QueryClientProvider>,
    ),
  )
  await settle()
}
let client: QueryClient

beforeEach(() => {
  client = new QueryClient()
  available = true
  there = ['m1', 'm2', 'm3']
  errors.length = 0
  for (const call of [summarize, sources, revealed]) call.mockClear()
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.replaceChildren()
})

test('an older server shows no button', async () => {
  available = false
  await show('a')
  expect(dom.document.querySelector('[data-chat-summary-button]')).toBeNull()
})

test('nothing is asked before the person asks', async () => {
  await show('a')
  expect(dom.document.querySelector('[data-chat-summary-button]')).not.toBeNull()
  expect(summarize).not.toHaveBeenCalled()
})

test('each entry opens its own message, checked with the server first', async () => {
  await show('a')
  await press('Summarize conversation')
  expect(summarize).toHaveBeenCalledWith('team', 'a', 'en')
  expect(page()).toContain('Pedido de a')
  expect(page()).toContain('Etiquetas trocadas')
  await press('Source 3')
  expect(sources).toHaveBeenCalledWith('team', 'a', [
    { messageId: 'm1', revision: 'r1' },
    { messageId: 'm2', revision: 'r2' },
    { messageId: 'm3', revision: 'r3' },
  ])
  expect(revealed).toHaveBeenCalledWith({
    sessionId: 'a',
    messageId: 'm3',
    messageIndex: 3,
    conversationKind: 'agent',
  })
})

test('a message that is gone takes its entry away and is never opened', async () => {
  await show('a', 'channel')
  await press('Summarize conversation')
  there = ['m1', 'm2']
  await press('Source 3')
  expect(revealed).not.toHaveBeenCalled()
  expect(errors).toEqual(['This message changed or is no longer in the conversation.'])
  expect(page()).not.toContain('Etiquetas trocadas')
  expect(page()).toContain('Pedido de a')
  there = []
  await press('Source 1')
  expect(page()).not.toContain('Pedido de a')
  expect(page()).toContain(
    'The messages behind this summary changed or are no longer in the conversation.',
  )
})

test('a message edited or taken back while the summary is open takes its entry away at once', async () => {
  await show('a')
  await press('Summarize conversation')
  there = ['m1', 'm2']
  await tell({ teamId: 'team', sessionId: 'b' })
  await tell({ teamId: 'other', sessionId: 'a' })
  await tell({ teamId: 'team', sessionId: null, connected: false })
  expect(sources).not.toHaveBeenCalled()
  expect(page()).toContain('Etiquetas trocadas')
  await tell({ teamId: 'team', sessionId: 'a' })
  expect(sources).toHaveBeenCalledTimes(1)
  expect(page()).not.toContain('Etiquetas trocadas')
  expect(page()).toContain('Pedido de a')
  there = []
  await tell({ teamId: 'team', sessionId: null, connected: true })
  expect(page()).not.toContain('Pedido de a')
  expect(summarize).toHaveBeenCalledTimes(1)
})

test('many changes in a row are checked one at a time, and the last one counts', async () => {
  await show('a')
  await press('Summarize conversation')
  let answer = () => {}

  sources.mockImplementationOnce(
    (_team, sessionId) =>
      new Promise((resolve) => {
        answer = () => resolve({ version: 1, sessionId, messageIds: ['m1', 'm2', 'm3'] })
      }),
  )
  for (let at = 0; at < 5; at += 1) await tell({ teamId: 'team', sessionId: 'a' })
  expect(sources).toHaveBeenCalledTimes(1)
  there = []
  await act(async () => answer())
  await settle()
  expect(sources).toHaveBeenCalledTimes(2)
  expect(page()).not.toContain('Pedido de a')
})

test('a check still running never takes away a summary asked for after it', async () => {
  for (const late of [
    () => Promise.resolve({ version: 1, sessionId: 'a', messageIds: [] }),
    () => Promise.reject(refusal('not_found')),
  ]) {
    let answer = () => {}

    await show('b')
    await show('a')
    await press('Summarize conversation')
    sources.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(late())
        }),
    )
    await tell({ teamId: 'team', sessionId: 'a' })
    await press('Summarize again')
    await act(async () => answer())
    await settle()
    expect(page()).toContain('Pedido de a')
    expect(page()).not.toContain('no longer')
  }
})

test('a closed summary, or one of another tab, hears nothing; opening it checks it again', async () => {
  await show('a')
  await press('Summarize conversation')
  await press('Close')
  there = ['m1']
  await tell({ teamId: 'team', sessionId: 'a' })
  expect(sources).not.toHaveBeenCalled()
  await press('Summarize conversation')
  expect(sources).toHaveBeenCalledTimes(1)
  expect(page()).not.toContain('Etiquetas trocadas')
  await show('b')
  await tell({ teamId: 'team', sessionId: 'a' })
  expect(sources).toHaveBeenCalledTimes(1)
})

test('a text is copied only while all of the summary still holds', async () => {
  const copied: string[] = []

  Object.defineProperty(dom.navigator, 'clipboard', {
    value: { writeText: (text: string) => Promise.resolve(copied.push(text)) },
    configurable: true,
  })
  Object.assign(dom, { getSelection: () => 'Etiquetas trocadas' })
  await show('a')
  await press('Summarize conversation')
  const copy = async () => {
    const event = new dom.Event('copy', { bubbles: true, cancelable: true })
    const entry = [...dom.document.querySelectorAll('li span')][0]

    await act(async () => void entry?.dispatchEvent(event))
    await settle()

    return event.defaultPrevented
  }

  await press('Copy')
  expect(copied.pop()).toBe('What was asked\nPedido de a\n\nWhat happened\nEtiquetas trocadas')
  expect(await copy()).toBe(true)
  expect(copied).toEqual(['Etiquetas trocadas'])
  there = ['m1', 'm2']
  expect(await copy()).toBe(true)
  expect(copied).toHaveLength(1)
  expect(errors).toEqual(['Not copied: this summary was out of date.'])
  expect(page()).not.toContain('Etiquetas trocadas')
})

test('says when part of the conversation was left out, and only then', async () => {
  const words = 'Only part of this conversation was read'

  await show('a')
  await press('Summarize conversation')
  expect(page()).not.toContain(words)
  summarize.mockImplementationOnce((_team, id) => Promise.resolve({ ...made(id), partial: true }))
  await show('b')
  await press('Summarize conversation')
  expect(page()).toContain(words)
})

test('losing the conversation hides the whole summary', async () => {
  await show('a')
  await press('Summarize conversation')
  sources.mockImplementationOnce(() => Promise.reject(refusal('not_found')))
  await press('Source 1')
  expect(page()).not.toContain('Pedido de a')
  expect(page()).toContain('You can no longer open this conversation.')
  expect(revealed).not.toHaveBeenCalled()
})

test('another tab starts without a summary, also when the first one answers late', async () => {
  let answer = (_summary: ChatSummary) => {}

  summarize.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve
      }),
  )
  await show('a')
  await press('Summarize conversation')
  expect(page()).toContain('Summarizing this conversation…')
  await show('b')
  await act(async () => answer(made('a')))
  await settle()
  expect(page()).not.toContain('Pedido de a')
  await press('Summarize conversation')
  expect(page()).toContain('Pedido de b')
  await show('a')
  expect(page()).not.toContain('Pedido de b')
})

test('says why there is no summary, never in the server’s words', async () => {
  for (const [code, words, again] of [
    ['chat_summary_empty', 'There is nothing to summarize yet.', true],
    ['chat_summary_unsupported', 'The AI of this conversation cannot write summaries.', false],
    ['chat_summary_failed', 'Could not summarize this conversation. Try again.', true],
  ] as const) {
    summarize.mockImplementationOnce(() => Promise.reject(refusal(code)))
    await show(code)
    await press('Summarize conversation')
    expect(page()).toContain(words)
    expect(page()).not.toContain('raw server words')
    expect(page().includes('Try againTry') || page().endsWith('Try again')).toBe(again)
  }
})

const isOpen = () => dom.document.querySelector('[aria-expanded="true"]') !== null

test('opening a source closes the panel, which would cover the message', async () => {
  await show('a')
  await press('Summarize conversation')
  expect(isOpen()).toBe(true)
  await press('Source 1')
  expect(revealed).toHaveBeenCalledTimes(1)
  expect(isOpen()).toBe(false)
  await press('Summarize conversation')
  expect(page()).toContain('Pedido de a')
  expect(summarize).toHaveBeenCalledTimes(1)
})

test('the panel closes when its conversation goes behind another view, and stays closed', async () => {
  await show('a')
  await press('Summarize conversation')
  await show('a', 'agent', false)
  expect(isOpen()).toBe(false)
  await show('a')
  expect(isOpen()).toBe(false)
})

test('a server that does not answer opens and copies nothing, and takes nothing away', async () => {
  const copied: string[] = []

  Object.defineProperty(dom.navigator, 'clipboard', {
    value: { writeText: (text: string) => Promise.resolve(copied.push(text)) },
    configurable: true,
  })
  Object.assign(dom, { getSelection: () => 'Etiquetas trocadas' })
  await show('a')
  await press('Summarize conversation')
  sources.mockImplementationOnce(() => Promise.reject(new Error('timeout')))
  await press('Source 1')
  sources.mockImplementationOnce(() => Promise.reject(new Error('timeout')))
  await act(async () => {
    dom.document
      .querySelector('li span')
      ?.dispatchEvent(new dom.Event('copy', { bubbles: true, cancelable: true }))
  })
  await settle()
  expect(errors).toEqual([
    'Could not reach the server. Try again.',
    'Could not reach the server. Try again.',
  ])
  expect(revealed).not.toHaveBeenCalled()
  expect(copied).toEqual([])
  expect(page()).toContain('Pedido de a')
  expect(page()).toContain('Etiquetas trocadas')
  await press('Source 1')
  expect(revealed).toHaveBeenCalledTimes(1)
})

test('asking too often is said so and keeps the summary; losing the conversation does not', async () => {
  await show('a')
  await press('Summarize conversation')
  summarize.mockImplementationOnce(() => Promise.reject(refusal('chat_summary_busy')))
  await press('Summarize again')
  expect(page()).toContain('Too many attempts; wait a few minutes')
  expect(page()).toContain('Pedido de a')
  summarize.mockImplementationOnce(() => Promise.reject(refusal('not_found')))
  await press('Summarize again')
  expect(page()).toContain('You can no longer open this conversation.')
  expect(page()).not.toContain('Pedido de a')
})
