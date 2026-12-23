import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useEffect } from 'react'

import type { ReplySwitch } from '../../../shared/mexerica/reply-suggestions'
import type { AgentPersistedMessage } from '../../api'
import type { UserInfo } from '../../types'
import type { ReplyOffer } from './replies'

const dom = new Window()
let server: ReplySwitch | null
let refuse = false
const asked = mock((_channel: string, messageId: string) =>
  Promise.resolve({ version: 1, messageId, suggestions: ['Qual o prazo?', 'Prefiro a azul'] }),
)
const saved = mock((enabled: boolean) => {
  if (refuse) return Promise.reject(new Error('offline'))
  server = server && { ...server, enabled }

  return Promise.resolve({ version: 1, enabled })
})

Object.assign(dom, {
  api: {
    mexericaReplySwitch: () => Promise.resolve(server),
    mexericaSetReplySwitch: saved,
    mexericaReplySuggestions: asked,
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

const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')
const errors: unknown[] = []

toast.error = (title: unknown) => errors.push(title) as never
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { NextPromptBar } = await import('./NextPromptBar')
const { setShowsNextPrompt } = await import('./preference')
const { answerable, useReplySuggestions } = await import('./replies')
const { ReplySuggestionsPreference } = await import('./ReplySuggestionsPreference')

const said = (id: string, type: 'agent' | 'user', ago = 0): AgentPersistedMessage => ({
  id,
  role: type === 'agent' ? 'assistant' : 'user',
  parts: [{ type: 'text', text: 'oi' }],
  metadata: {
    version: 1,
    sender: { type, id: type, displayName: type },
    source: type === 'agent' ? 'agent.thread' : 'nuphos',
    sentAt: new Date(Date.now() - ago).toISOString(),
  },
})

async function mount(node: React.ReactNode) {
  const host = dom.document.createElement('div')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const rerender = (next: React.ReactNode) =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <CurrentUserContext.Provider value={{ id: 'ana' } as UserInfo}>
            {next}
          </CurrentUserContext.Provider>
        </QueryClientProvider>,
      ),
    )

  await rerender(node)
  await act(() => Bun.sleep(10))

  return {
    host,
    rerender,
    button: (name: string) =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(name)) as
        HTMLButtonElement | undefined,
    done: () => act(() => root.unmount()),
  }
}

let offer: ReplyOffer | undefined

type ChatProps = { messages: AgentPersistedMessage[]; free?: boolean; working?: boolean }

function Chat({ messages, free = true, working = false }: ChatProps) {
  const current = useReplySuggestions('team', 'chat', messages, { free, working })

  useEffect(() => {
    offer = current
  }, [current])

  return null
}

/** Past the wait for the Bot's last message, then the answer. */
async function settle() {
  await act(() => Bun.sleep(700))
  await act(() => Bun.sleep(20))
}

beforeEach(() => {
  server = { version: 1, enabled: true, ai: 'ready' }
  refuse = false
  offer = undefined
  asked.mockClear()
  saved.mockClear()
  errors.length = 0
  setShowsNextPrompt('ana', true)
})

test('asks once for the message the Bot settled on, and drops it when the chat moves on', async () => {
  const first = said('m1', 'agent')
  const last = said('m2', 'agent')
  const view = await mount(<Chat messages={[first]} />)

  await view.rerender(<Chat messages={[first, last]} />)
  await settle()
  expect(asked.mock.calls).toEqual([['chat', 'm2']])
  expect(offer).toEqual({ teamId: 'team', id: 'm2', options: ['Qual o prazo?', 'Prefiro a azul'] })
  // A question or an approval comes first, and nothing is asked again after it.
  await view.rerender(<Chat messages={[first, last]} free={false} />)
  expect(offer).toBeUndefined()
  await view.rerender(<Chat messages={[first, last]} />)
  expect(offer?.id).toBe('m2')
  await view.rerender(<Chat messages={[first, last, said('m3', 'user')]} />)
  expect(offer).toBeUndefined()
  await settle()
  expect(asked).toHaveBeenCalledTimes(1)
  await view.done()
})

test('a chat just opened waits; what arrives in it is asked about at once, and shown when the Bot is done', async () => {
  const first = said('m1', 'agent')
  const last = said('m2', 'agent')
  const view = await mount(<Chat messages={[first]} working />)

  await act(() => Bun.sleep(300))
  expect(asked).not.toHaveBeenCalled()
  await view.rerender(<Chat messages={[first, last]} working />)
  await act(() => Bun.sleep(30))
  expect(asked.mock.calls).toEqual([['chat', 'm2']])
  expect(offer).toBeUndefined()
  await view.rerender(<Chat messages={[first, last]} />)
  expect(offer?.id).toBe('m2')
  await settle()
  expect(asked).toHaveBeenCalledTimes(1)
  await view.done()
})

test('off, hidden here, without an AI or on an older server: the AI is never asked', async () => {
  const messages = [said('m1', 'agent')]

  for (const state of [
    { version: 1, enabled: false, ai: 'ready' },
    { version: 1, enabled: true, ai: 'missing' },
    { version: 1, enabled: true, ai: 'unsupported' },
    null,
  ] as (ReplySwitch | null)[]) {
    server = state
    const view = await mount(<Chat messages={messages} />)

    await settle()
    await view.done()
  }
  server = { version: 1, enabled: true, ai: 'ready' }
  setShowsNextPrompt('ana', false)
  const hidden = await mount(<Chat messages={messages} />)

  await settle()
  expect(asked).not.toHaveBeenCalled()
  await hidden.done()
}, 15_000)

test('an old message, the person’s own and an empty chat have nothing to answer', () => {
  expect(answerable([])).toBeUndefined()
  expect(answerable([said('m', 'user')])).toBeUndefined()
  expect(answerable([said('m', 'agent', 25 * 60 * 60 * 1000)])).toBeUndefined()
  expect(answerable([said('m', 'agent', 60_000)])).toBe('m')
})

test('each reply fills the box with its own words; Dismiss and Esc only take the row away', async () => {
  const acts: unknown[][] = []
  const shown = { scope: 'chat', id: 'm1', text: 'Qual o prazo?' }
  const view = await mount(
    <NextPromptBar
      offer={shown}
      replies={{ teamId: 'team', id: 'm1', options: ['Qual o prazo?', 'Prefiro a azul'] }}
      idle
      editorRef={createRef()}
      onAct={(...args) => acts.push(args) > 0}
    />,
  )

  expect(view.host.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
    'Suggested replies',
  )
  expect(view.host.textContent).toContain('These suggestions use your own AI.')
  await act(() => view.button('Prefiro a azul')!.click())
  expect(acts).toEqual([[shown, true, 'Prefiro a azul']])
  await act(() => view.button('Dismiss')!.click())
  expect(acts.at(-1)).toEqual([shown, false])
  await view.done()
})

test('Settings says whose AI it uses, follows the server and only changes once the server confirms', async () => {
  server = { version: 1, enabled: false, ai: 'ready' }
  const view = await mount(<ReplySuggestionsPreference teamId="team" />)
  const toggle = () => view.host.querySelector('[role="switch"]') as HTMLElement

  expect(view.host.textContent).toContain('written by the AI you connected with your key')
  expect(view.host.textContent).not.toContain('Connect an AI')
  expect(toggle().getAttribute('aria-checked')).toBe('false')
  refuse = true
  await act(() => toggle().click())
  await act(() => Bun.sleep(10))
  expect(toggle().getAttribute('aria-checked')).toBe('false')
  expect(errors).toEqual(['Could not change suggested replies. Try again.'])
  refuse = false
  await act(() => toggle().click())
  await act(() => Bun.sleep(10))
  expect(toggle().getAttribute('aria-checked')).toBe('true')
  await view.done()
})

test('without an AI, Settings says so and leads to where one is connected', async () => {
  const opened: unknown[] = []

  dom.addEventListener('mexerica:open-settings', (event) =>
    opened.push((event as unknown as CustomEvent).detail),
  )
  server = { version: 1, enabled: false, ai: 'missing' }
  const view = await mount(<ReplySuggestionsPreference teamId="team" />)

  expect(view.host.textContent).toContain('No AI is connected on your computer yet.')
  await act(() => view.button('Connect an AI')!.click())
  expect(opened).toEqual(['device.connectAi'])
  await view.done()
  server = { version: 1, enabled: true, ai: 'unsupported' }
  const plan = await mount(<ReplySuggestionsPreference teamId="team" />)

  expect(plan.host.textContent).toContain('Suggestions do not use subscription plans yet.')
  expect(plan.button('Connect an AI')).toBeDefined()
  await plan.done()
  server = null
  const old = await mount(<ReplySuggestionsPreference teamId="team" />)

  expect(old.host.textContent).toBe('')
  await old.done()
})
