import { afterEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { QuickQuestionAnswer } from '../../../shared/mexerica/quick-question'
import type { DriveOperation } from '../drive/contract'

const dom = new Window()
const created: { content: string; copyKey?: string }[] = []
const opened: string[] = []
const seeded: unknown[][] = []
const left: string[] = []
let copyKeys = true
let failing = new Set<string>()
let hold: Promise<void> | undefined
let refusal = ''

const ipc = (code: string, message = 'x') =>
  new Error(
    `Error invoking remote method 'x': Error: __ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
  )

Object.assign(dom, {
  api: {
    mexericaContinueQuickQuestion: async () => {
      if (refusal) throw ipc(refusal, 'Route POST /mexerica-quick-question/continue not found')

      return { version: 1, text: 'The rest of the page.', reading: 'consulted' }
    },
    mexericaDrive: async (_teamId: string, op: DriveOperation) => {
      if (failing.has(op.kind)) return { ok: false, status: 0, message: 'x' }
      if (op.kind === 'capabilities') return { ok: true, value: { driveCopyKey: copyKeys } }
      if (op.kind === 'hosts')
        return { ok: true, value: { hosts: [{ id: 'pc', label: 'Desk', state: 'ready' }] } }
      if (op.kind === 'create') created.push(op.input)
      await hold
      if (refusal) return { ok: false, status: 409, message: ipc(refusal).message }

      return { ok: true, value: { id: 'doc-1' } }
    },
    agentListConversations: async () => {
      if (failing.has('bots')) throw new Error('fetch failed')

      return {
        conversations: [
          { sessionId: 'bot-1', title: 'Mina', isOwner: true, avatar: 'a', kind: 'bot' },
        ],
        nextCursor: null,
        hasMore: false,
      }
    },
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })

await mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
await mock.module('../../components/channels/botChannel', () => ({
  openChatWithBot: async () => {
    await hold
    if (refusal) throw ipc(refusal)

    return 'chat-1'
  },
}))
await mock.module('../chat/private-bot', () => ({ privateDestination: async () => 'bot-1' }))
await mock.module('../../components/sidebar/sidebarModeStore', () => ({
  setSidebarMode: () => undefined,
}))
await mock.module('../../components/channels/channelSeed', () => ({
  seedChannelComposer: (...args: unknown[]) => seeded.push(args),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { FurtherPreview } = await import('./FurtherPreview')
const memory = await import('./copyMemory.ts')

const token = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:1'

const page = () => dom.document.body.textContent ?? ''
const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 40)))
const all = (selector: string) =>
  [...dom.document.querySelectorAll(selector)] as never as HTMLElement[]
const button = (name: string) => all('button').find((one) => one.textContent === name)
const click = async (element: HTMLElement | undefined) => {
  if (!element) throw new Error(`Nothing to click: ${page()}`)
  await act(async () => element.click())
  await settle()
}
const press = (name: string) => click(button(name))
const toDrive = () => click(all('input[type="radio"]')[1])
const pickMina = async () => {
  await click(all('input[type="radio"]')[0])
  await click(dom.document.querySelector('[aria-label="Choose an Agent"]') as never)
  await click(all('[role="option"]')[0])
}
const type = (value: string) =>
  act(async () => {
    const field = dom.document.querySelector('textarea')!
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

    set?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
const source = (id: number, url: string, title: string, next?: string) => ({
  id,
  title,
  url,
  domain: 'example.com',
  reading: next ? ('partial' as const) : ('found' as const),
  ...(next ? { next } : {}),
})
const answer: QuickQuestionAnswer = {
  version: 1,
  id: 'q1',
  text: 'Thirty [1].',
  research: 'partial',
  sources: [
    source(1, 'https://example.com/a', 'Calendar', token),
    source(2, 'https://wiki.internal/plan?k=1', 'https://wiki.internal/plan?k=1'),
  ],
}
let root: ReturnType<typeof createRoot> | undefined

async function show(excerpt = 'See [1].') {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  root = createRoot(host as never)
  await act(async () =>
    root?.render(
      <FurtherPreview
        teamId="team"
        userId="ana"
        question="When?"
        answer={answer}
        initialExcerpt={excerpt}
        onBack={() => {}}
        onLeft={() => left.push('left')}
      />,
    ),
  )
  await settle()
}
async function back() {
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
}
function gate() {
  const { promise, resolve } = Promise.withResolvers<void>()

  hold = promise

  return () => {
    hold = undefined
    resolve()
  }
}

afterEach(async () => {
  await back()
  queryClient.clear()
  memory.forgetCopies()
  for (const list of [created, opened, seeded, left]) list.length = 0
  copyKeys = true
  failing = new Set()
  hold = undefined
  refusal = ''
})

test('access lost, as IPC delivers it, is the notice on screen', async () => {
  await show()
  expect(page()).not.toContain('wiki.internal')
  await pickMina()
  refusal = 'not_found'
  await press('Add to the draft')
  expect(page()).toContain('That chat is no longer yours.')
  expect(seeded).toHaveLength(0)
})

test('a server without /continue, as IPC delivers it, says the part is unavailable', async () => {
  for (const code of ['route_not_found', 'not_found', 'research_continuation_unavailable']) {
    await show()
    refusal = code
    await press('Read the rest')
    expect(page()).toContain('This part is no longer available.')
    expect(button('Read the rest')).toBeUndefined()
    await back()
  }
})

test('a preview closed while the chat opens gets no draft and goes nowhere', async () => {
  await show()
  await pickMina()
  const release = gate()

  await press('Add to the draft')
  await back()
  release()
  await settle()
  expect([seeded.length, opened.length, left.length]).toEqual([0, 0, 0])
})

test('while it saves, everything but Back is locked', async () => {
  await show()
  await press('Read the rest')
  await toDrive()
  const release = gate()
  const off = (element: Element | undefined) =>
    Boolean(element?.matches(':disabled') || element?.hasAttribute('data-disabled'))

  await press('Save a copy')
  expect(off(dom.document.querySelector('textarea') as never)).toBe(true)
  expect(all('input[type="radio"]').map(off)).toEqual([true, true])
  expect(all('[role="checkbox"]').map(off)).toEqual([true, true])
  expect(off(button('Add to excerpt'))).toBe(true)
  expect(off(button('Back'))).toBe(false)
  release()
  await settle()
  expect(off(dom.document.querySelector('textarea') as never)).toBe(false)
})

test('the same content is never copied twice: Back, undo and a server without the key', async () => {
  for (const keyed of [true, false]) {
    copyKeys = keyed
    await show()
    await toDrive()
    await press('Save a copy')
    await back()
    await show()
    await toDrive()
    expect(button('Open in Drive')).toBeTruthy()
    await type('Another excerpt')
    await settle()
    expect(button('Save a copy')).toBeTruthy()
    await type('See [1].')
    await settle()
    expect(button('Open in Drive')).toBeTruthy()
    expect(created).toHaveLength(1)
    await back()
    queryClient.clear()
    memory.forgetCopies()
    created.length = 0
  }
})

test('a save left behind keeps its key, and its answer reaches the preview opened again', async () => {
  await show()
  await toDrive()
  const release = gate()

  await press('Save a copy')
  await back()
  await show()
  await toDrive()
  expect(button('Saving…')?.hasAttribute('disabled')).toBe(true)
  release()
  await settle()
  expect(button('Open in Drive')).toBeTruthy()
  expect(created).toHaveLength(1)
})

test('Agents, computers and the Drive capability that fail to load can be tried again', async () => {
  failing = new Set(['bots', 'capabilities'])
  await show()
  await click(all('input[type="radio"]')[0])
  failing.delete('bots')
  await press('Try again')
  expect(button('Try again')).toBeUndefined()
  await toDrive()
  failing = new Set(['hosts'])
  await press('Try again')
  refusal = 'drive_choose_host'
  await press('Save a copy')
  expect(button('Try again')).toBeTruthy()
  failing.clear()
  await press('Try again')
  expect(button('Try again')).toBeUndefined()
})
