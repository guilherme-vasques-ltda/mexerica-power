// A happy-dom window and a fake server for the saved answers' component tests.
import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { SavedAnswer, SavedAnswerList } from '../../../../shared/mexerica/saved-answers'
import type { ReactNode } from 'react'

export const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

export const refusal = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'server text', code })}`)

export const answer = (over: Partial<SavedAnswer> = {}): SavedAnswer => ({
  id: 'a1',
  question: 'What size do I ask for?',
  options: ['Ask the size', 'Show the chart'],
  multiSelect: false,
  answer: { choices: ['Show the chart'] },
  scope: 'agent',
  agentSessionId: 'nina',
  agentName: 'Nina',
  keptBy: { userId: 'me', name: 'Me' },
  version: 1,
  createdAt: '2026-12-28T12:00:00.000Z',
  updatedAt: '2026-12-28T12:00:00.000Z',
  canManage: true,
  ...over,
})

type Handler = (...args: unknown[]) => unknown

export const server: {
  calls: [string, ...unknown[]][]
  offered: Handler
  list: () => SavedAnswerList | Promise<SavedAnswerList>
  question: Handler
  keep: Handler
  change: Handler
  remove: Handler
  projects: Handler
} = {} as never

export function resetServer() {
  server.calls = []
  server.offered = () => true
  server.list = () => ({ items: [answer()], paused: false })
  server.question = () => ({ canKeep: false, places: {} })
  server.keep = () => answer()
  server.change = () => answer({ version: 2 })
  server.remove = () => undefined
  server.projects = () => ({ ok: true, value: {} })
}

const call = (name: keyof typeof server, args: unknown[]) => {
  server.calls.push([name, ...args])

  return Promise.resolve().then(() => (server[name] as Handler)(...args))
}

const api: Record<string, Handler> = {
  mexericaSavedAnswersOffered: (...args) => call('offered', args),
  mexericaSavedAnswers: (...args) => call('list', args),
  mexericaKeepableQuestion: (...args) => call('question', args),
  mexericaKeepAnswer: (...args) => call('keep', args),
  mexericaChangeSavedAnswer: (...args) => call('change', args),
  mexericaDeleteSavedAnswer: (...args) => call('remove', args),
  mexericaProjects: (...args) => call('projects', args),
}

Object.assign(dom, {
  api: new Proxy(api, {
    get: (target, key) =>
      typeof key !== 'string' || key === 'then'
        ? undefined
        : (target[key] ?? (() => Promise.resolve(null))),
  }),
})

export const written = () =>
  server.calls.filter(([name]) => ['keep', 'change', 'remove'].includes(name))

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { queryClient } = await import('../../../lib/query/client')
const { CardConversationContext } =
  await import('../../../components/agent/panel/connectCardContext')

const user = { id: 'me', name: 'Me', username: 'me', email: '' }
const conversation = { teamId: 't'.repeat(24), sessionId: 'chat' }

export const body = dom.document.body as unknown as HTMLElement
let root: ReturnType<typeof createRoot> | undefined

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)))

export async function render(node: ReactNode) {
  const host = body.appendChild(document.createElement('div'))

  root = createRoot(host)
  await act(async () =>
    root!.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext value={user}>
          <CardConversationContext value={conversation}>{node}</CardConversationContext>
        </CurrentUserContext>
      </QueryClientProvider>,
    ),
  )
  await settle()
}

export async function unmount() {
  await act(async () => root?.unmount())
  queryClient.clear()
  body.innerHTML = ''
}

export const text = () => body.textContent ?? ''

const named = (element: Element) =>
  element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''

export function find(label: string, selector = 'button,[role=checkbox],[role=radio]') {
  const found = [...body.querySelectorAll<HTMLElement>(selector)].find((element) => {
    const labelledBy = element.getAttribute('aria-labelledby')

    return (
      named(element) === label ||
      (labelledBy && document.getElementById(labelledBy)?.textContent === label) ||
      element.closest('label')?.textContent?.trim() === label
    )
  })

  if (!found) throw new Error(`Missing "${label}" in ${text()}`)

  return found
}

export async function click(label: string | HTMLElement) {
  const target = typeof label === 'string' ? find(label) : label
  // happy-dom ignores the preventDefault of a checkbox inside its label: click the label once.
  const box = target.getAttribute('role') === 'checkbox' ? target.closest('label') : null

  await act(async () => (box ?? target).click())
  await settle()
}

export async function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = Object.getPrototypeOf(field) as object

  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new (dom.Event as unknown as typeof Event)('input', { bubbles: true }))
    field.dispatchEvent(new (dom.Event as unknown as typeof Event)('change', { bubbles: true }))
  })
  await settle()
}
