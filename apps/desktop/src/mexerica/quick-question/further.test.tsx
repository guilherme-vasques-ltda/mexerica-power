import { afterEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { QuickQuestionAnswer } from '../../../shared/mexerica/quick-question'
import type { DriveOperation } from '../drive/contract'

const dom = new Window()
const driveCalls: DriveOperation[] = []
const continued: unknown[] = []
const asked: unknown[] = []
const opened: string[] = []
const seeded: unknown[][] = []
let copyKeyOn = true
let saveStatus = 200
let saveCode = ''
let continueStatus = 200
let continueNext = ''
let holdContinue: Promise<void> | undefined
let destination: string | null = 'bot-1'
let chatError = ''
const token = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:1'

Object.assign(dom, {
  api: {
    mexericaAskQuickQuestion: (request: unknown) => {
      asked.push(request)

      return Promise.reject(new Error('a new question'))
    },
    mexericaContinueQuickQuestion: async (request: unknown) => {
      continued.push(request)
      if (holdContinue) await holdContinue
      if (continueStatus !== 200)
        throw new Error(
          `x __ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: saveCode || 'research_continuation_unavailable' })}`,
        )

      return {
        version: 1,
        text: 'The rest of the page.',
        reading: 'consulted',
        ...(continueNext ? { next: continueNext } : {}),
      }
    },
    mexericaDrive: (_teamId: string, op: DriveOperation) => {
      driveCalls.push(op)
      if (op.kind === 'capabilities')
        return Promise.resolve({ ok: true, value: { driveCopyKey: copyKeyOn } })
      if (op.kind === 'hosts')
        return Promise.resolve({
          ok: true,
          value: { hosts: [{ id: 'pc', label: 'Desk', state: 'ready' }] },
        })
      if (saveStatus !== 200)
        return Promise.resolve({
          ok: false,
          status: saveStatus,
          message: `x __ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: saveCode })}`,
        })

      return Promise.resolve({ ok: true, value: { id: 'doc-1', title: 'Q', content: '' } })
    },
    agentListConversations: (_teamId: string, options?: { cursor?: string }) =>
      Promise.resolve(
        options?.cursor === 'more'
          ? {
              conversations: [
                { sessionId: 'bot-2', title: 'Later', isOwner: true, avatar: 'a', kind: 'bot' },
              ],
              nextCursor: null,
              hasMore: false,
            }
          : {
              conversations: [
                { sessionId: 'bot-1', title: 'Mina', isOwner: true, avatar: 'a', kind: 'bot' },
                { sessionId: 'other', title: 'Theirs', isOwner: false, avatar: 'a', kind: 'bot' },
              ],
              nextCursor: 'more',
              hasMore: true,
            },
      ),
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
  openChatWithBot: async (_teamId: string, botId: string) => {
    if (chatError)
      throw new Error(`x __ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: chatError })}`)

    return `chat-${botId}`
  },
}))
await mock.module('../chat/private-bot', () => ({
  privateDestination: async () => destination,
}))
await mock.module('../../components/sidebar/sidebarModeStore', () => ({
  setSidebarMode: () => undefined,
}))
await mock.module('../../components/channels/channelSeed', () => ({
  seedChannelComposer: (...args: unknown[]) => seeded.push(args),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { toast } = await import('../../components/ui/toast')
const { FurtherPreview } = await import('./FurtherPreview')
const { activeDestinations } = await import('./activeDestinations.test.ts')
const { forgetCopies } = await import('./copyMemory.ts')
const { QuickQuestionResult } = await import('./QuickQuestionResult')
const toasts: unknown[][] = []

toast.apiError = ((...args: unknown[]) => toasts.push(args)) as never

const source = (
  id: number,
  url: string,
  reading: 'found' | 'partial' | 'consulted',
  title: string,
  next?: string,
) => ({ id, title, url, domain: 'example.com', reading, ...(next ? { next } : {}) })
const answer: QuickQuestionAnswer = {
  version: 1,
  id: 'q1',
  text: 'Thirty [1]. Rain [2].',
  research: 'partial',
  sources: [
    source(1, 'https://example.com/a', 'consulted', 'Calendar'),
    source(2, 'https://example.com/b', 'partial', 'Rain', token),
    source(3, 'http://127.0.0.1/secret', 'found', 'Desk'),
    source(4, 'https://example.com/c', 'found', 'Only found'),
  ],
}
const page = () => dom.document.body.textContent ?? ''
const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 40)))
const box = (name: string) =>
  dom.document.querySelector(`[role="checkbox"][aria-label="${name}"]`) as HTMLElement | null
const button = (name: string) =>
  [...dom.document.querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  ) as HTMLElement | undefined
const choose = async (kind: 'agent' | 'drive') => {
  const radio = [...dom.document.querySelectorAll('input[type="radio"]')][
    kind === 'agent' ? 0 : 1
  ] as HTMLInputElement | undefined

  if (!radio) throw new Error(`No ${kind} destination`)
  await act(async () => radio.click())
  await settle()
}
const press = async (name: string) => {
  const found = button(name)

  if (!found) throw new Error(`No button ${name}: ${page()}`)
  await act(async () => found.click())
  await settle()
}
const field = () => dom.document.querySelector('textarea') as HTMLTextAreaElement
const typeExcerpt = (value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

    set?.call(field(), value)
    field().dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
let root: ReturnType<typeof createRoot> | undefined

async function show(
  excerpt = 'Thirty [1]. Rain was heavy [2] [3].',
  onLeft: () => void = () => {},
) {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root?.render(
      <FurtherPreview
        teamId="team"
        userId="ana"
        question="When?"
        answer={answer}
        initialExcerpt={excerpt}
        onBack={() => {}}
        onLeft={onLeft}
      />,
    ),
  )
  await settle()
}

afterEach(async () => {
  forgetCopies()
  await act(async () => root?.unmount())
  root = undefined
  queryClient.clear()
  dom.document.body.innerHTML = ''
  driveCalls.length = 0
  continued.length = 0
  asked.length = 0
  opened.length = 0
  seeded.length = 0
  toasts.length = 0
  copyKeyOn = true
  saveStatus = 200
  saveCode = ''
  continueStatus = 200
  continueNext = ''
  holdContinue = undefined
  destination = 'bot-1'
  chatError = ''
})

test('a partial selection, a public link and a private link start in the right state', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  root = createRoot(host)
  const taken: string[] = []
  const node = dom.document.createTextNode('Thirty')

  await act(async () =>
    root?.render(
      <QuickQuestionResult
        turn={{ question: 'When?', answer }}
        onFurther={(excerpt) => taken.push(excerpt)}
      />,
    ),
  )
  const answerNode = dom.document.querySelectorAll('p')[1] ?? node
  const selection = () => ({
    rangeCount: 1,
    isCollapsed: false,
    anchorNode: answerNode,
    focusNode: answerNode,
    toString: () => 'Thirty',
  })
  const view = dom.document.defaultView ?? dom

  view.getSelection = selection as never
  dom.getSelection = selection as never
  globalThis.getSelection = selection as never
  const { excerptFromSelection } = await import('./carry.ts')

  expect(excerptFromSelection(answerNode.parentElement as HTMLElement, 'whole')).toBe('Thirty')
  const further = button('Take it further')

  await act(async () =>
    further?.dispatchEvent(new dom.MouseEvent('mousedown', { bubbles: true, cancelable: true })),
  )
  await act(async () => further?.click())
  expect(taken[0]).toContain('Thirty')
  const selected = { text: 'Stale pick' }

  view.getSelection = (() => ({
    rangeCount: 1,
    isCollapsed: false,
    anchorNode: answerNode ?? node,
    focusNode: answerNode ?? node,
    toString: () => selected.text,
  })) as never
  await act(async () =>
    further?.dispatchEvent(new dom.MouseEvent('mousedown', { bubbles: true, cancelable: true })),
  )
  selected.text = 'Fresh pick'
  await act(async () => further?.click())
  expect(taken.at(-1)).toContain('Fresh pick')
  expect(taken.at(-1)).not.toContain('Stale')
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
  await show()
  expect(page()).toContain('Private link')
  expect(box('Calendar')?.getAttribute('aria-checked')).toBe('true')
  expect(box('Desk')?.getAttribute('aria-checked')).toBe('false')
  expect([...dom.document.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
    'https://example.com/a',
    'https://example.com/b',
    'https://example.com/c',
  ])
  expect(button('Read the rest')).toBeTruthy()
  expect(
    [...dom.document.querySelectorAll('button')].filter(
      (one) => one.textContent === 'Read the rest',
    ),
  ).toHaveLength(1)
  await typeExcerpt('   ')
  await settle()
  await choose('drive')
  expect(button('Save a copy')?.hasAttribute('disabled')).toBe(true)
  await typeExcerpt('Kept by keyboard')
  await act(async () => {
    field().focus()
    field().dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(asked).toHaveLength(0)
  expect(field().value).toBe('Kept by keyboard')
})

test('reading the rest never asks again, and an expired or changed key stays on screen', async () => {
  await show('See [2].')
  await press('Read the rest')
  expect(continued).toEqual([
    { teamId: 'team', id: 'q1', url: 'https://example.com/b', continuation: token },
  ])
  expect(asked).toHaveLength(0)
  expect(page()).toContain('The rest of the page.')
  expect(button('Read the rest')).toBeUndefined()
  await press('Add to excerpt')
  expect(field().value).toContain('The rest of the page.')
  for (const status of [409, 404]) {
    continueStatus = status
    saveCode = status === 404 ? 'route_not_found' : 'research_continuation_unavailable'
    await act(async () => root?.unmount())
    root = undefined
    dom.document.body.innerHTML = ''
    continued.length = 0
    await show('See [2].')
    await press('Read the rest')
    expect(page()).toContain('This part is no longer available.')
    expect(asked).toHaveLength(0)
  }
})

test('a lost chat stays in the preview, and a double click does not draft twice', async () => {
  await show()
  await choose('agent')
  await act(async () => button('Choose an Agent')?.click())
  await settle()
  const option = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
    item.textContent?.includes('Mina'),
  ) as HTMLElement | undefined

  expect(page()).not.toContain('Theirs')
  if (!option) throw new Error(page())
  await act(async () => option.click())
  await settle()
  destination = null
  await press('Add to the draft')
  expect(page()).toContain('That chat is no longer yours.')
  expect(dom.document.querySelector('[data-quick-further]')).toBeTruthy()
  expect(seeded).toHaveLength(0)
  destination = 'bot-1'
  await press('Add to the draft')
  await press('Add to the draft')
  expect(seeded).toHaveLength(1)
  expect(seeded[0]?.[2]).toEqual({ append: true })
  expect(asked).toHaveLength(0)
  expect(opened.some((href) => href.includes('agent'))).toBe(true)
})

test('a lost save is not retried, a failure can move to a draft, and an old server omits the key', async () => {
  await show('See ![x](https://evil.test/a.png) <img src=x> https://evil.test/bare [1].')
  await choose('drive')
  await press('Save a copy')
  const created = () => driveCalls.filter((op) => op.kind === 'create')
  const first = created()[0]

  expect(first?.kind === 'create' && first.input.copyKey).toBeTruthy()
  expect(first?.kind === 'create' && first.input.scope).toBe('personal')
  expect(first?.kind === 'create' && first.input.folder).toBe('')
  expect(first?.kind === 'create' && first.input.template).toBe(false)
  expect(first?.kind === 'create' && first.input.content.includes('](https://example.com/a)')).toBe(
    true,
  )
  expect(first?.kind === 'create' && activeDestinations(first.input.content)).toEqual([
    'https://example.com/a',
  ])
  await press('Open in Drive')
  expect(created()).toHaveLength(1)
  saveStatus = 0
  await typeExcerpt('Changed after the first copy')
  await press('Save a copy')
  expect(page()).toContain('It may have been saved. Check your Drive.')
  expect(created()).toHaveLength(2)
  await press('Open Drive')
  expect(created()).toHaveLength(2)
  saveStatus = 500
  saveCode = 'drive_unavailable'
  await typeExcerpt('Try the other destination')
  await press('Save a copy')
  expect(toasts.length).toBeGreaterThan(0)
  await choose('agent')
  await act(async () => button('Choose an Agent')?.click())
  const option = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
    item.textContent?.includes('Mina'),
  ) as HTMLElement

  await act(async () => option.click())
  await settle()
  await press('Add to the draft')
  expect(seeded).toHaveLength(1)
  copyKeyOn = false
  queryClient.clear()
  saveStatus = 200
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
  driveCalls.length = 0
  await show()
  await choose('drive')
  await press('Save a copy')
  const old = created()[0]

  expect(old?.kind === 'create' && old.input.copyKey).toBeUndefined()
})

test('a changed copy can be saved again, and editing the excerpt keeps a manual source choice', async () => {
  await show()
  const desk = box('Desk')

  await act(async () => desk?.click())
  await settle()
  expect(desk?.getAttribute('aria-checked')).toBe('true')
  await choose('drive')
  await press('Save a copy')
  const key = () => {
    const op = driveCalls.filter((call) => call.kind === 'create').at(-1)

    return op?.kind === 'create' ? op.input.copyKey : ''
  }
  const first = key()

  saveStatus = 409
  saveCode = 'drive_version_conflict'
  await typeExcerpt('A different excerpt [1].')
  expect(desk?.getAttribute('aria-checked')).toBe('true')
  await press('Save a copy')
  expect(page()).toContain('The earlier copy changed. Save another one.')
  saveStatus = 200
  await press('Save another copy')
  expect(key()).not.toBe(first)
  expect(asked).toHaveLength(0)
})

async function pickMina() {
  await choose('agent')
  await act(async () => button('Choose an Agent')?.click())
  await settle()
  const option = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
    item.textContent?.includes('Mina'),
  ) as HTMLElement | undefined

  if (!option) throw new Error(page())
  await act(async () => option.click())
  await settle()
}

test('the click reads the selection, and a save stays closed until Open in Drive', async () => {
  const left: string[] = []

  await show('See [1].', () => left.push('left'))
  await choose('drive')
  await press('Save a copy')
  expect(opened).toEqual([])
  expect(page()).toContain('Saved to your Drive')
  await press('Open in Drive')
  expect(left).toEqual(['left'])
  expect(opened.some((href) => href.includes('documents'))).toBe(true)
})

test('an unanswered save with a copy key can be tried again on that key', async () => {
  saveStatus = 0
  await show('See [1].')
  await choose('drive')
  await press('Save a copy')
  const first = driveCalls.filter((op) => op.kind === 'create')[0]
  const key = first?.kind === 'create' ? first.input.copyKey : ''

  expect(button('Try again')).toBeTruthy()
  expect(button('Open Drive')).toBeTruthy()
  await press('Try again')
  const again = driveCalls.filter((op) => op.kind === 'create')[1]

  expect(again?.kind === 'create' && again.input.copyKey).toBe(key)
  expect(opened).toEqual([])
})

test('a conflict after an unanswered save offers another copy, not another try', async () => {
  saveStatus = 0
  await show('See [1].')
  await choose('drive')
  await press('Save a copy')
  saveStatus = 409
  saveCode = 'drive_version_conflict'
  await press('Try again')
  expect(button('Try again')).toBeUndefined()
  expect(page()).toContain('The earlier copy changed. Save another one.')
  saveStatus = 200
  await press('Save another copy')
  const keys = driveCalls.flatMap((op) => (op.kind === 'create' ? [op.input.copyKey] : []))

  expect(keys).toHaveLength(3)
  expect(keys[2]).not.toBe(keys[1])
  expect(button('Open in Drive')).toBeTruthy()
})

test('an unanswered save without a copy key only opens Drive', async () => {
  copyKeyOn = false
  saveStatus = 0
  await show('See [1].')
  await choose('drive')
  await press('Save a copy')
  expect(button('Try again')).toBeUndefined()
  expect(button('Open Drive')).toBeTruthy()
})

test('a network failure is only a toast, and a missing chat is the lost notice', async () => {
  await show()
  await pickMina()
  chatError = 'internal_error'
  await press('Add to the draft')
  expect(page()).not.toContain('That chat is no longer yours.')
  expect(toasts.length).toBeGreaterThan(0)
  chatError = 'not_found'
  await press('Add to the draft')
  expect(page()).toContain('That chat is no longer yours.')
})

test('changing destination clears the lost-chat notice', async () => {
  await show()
  await pickMina()
  destination = null
  await press('Add to the draft')
  expect(page()).toContain('That chat is no longer yours.')
  await choose('drive')
  expect(page()).not.toContain('That chat is no longer yours.')
})

test('a lost next part keeps the text already read', async () => {
  continueNext = token
  await show('See [2].')
  await press('Read the rest')
  expect(page()).toContain('The rest of the page.')
  continueStatus = 404
  continueNext = ''
  await press('Read the rest')
  expect(page()).toContain('The rest of the page.')
  expect(page()).toContain('This part is no longer available.')
  expect(button('Add to excerpt')).toBeTruthy()
})

test('the carried reading is the one after Read the rest', async () => {
  await show('See [2].')
  await press('Read the rest')
  await choose('drive')
  await press('Save a copy')
  const created = driveCalls.filter((op) => op.kind === 'create')[0]

  expect(created?.kind === 'create' && created.input.content.includes('Page consulted')).toBe(true)
  expect(created?.kind === 'create' && created.input.content.includes('Partial read')).toBe(false)
})

test('Read the rest takes a new copy key only when the carried text changes', async () => {
  const keys = () =>
    driveCalls.flatMap((op) => (op.kind === 'create' ? [String(op.input.copyKey)] : []))
  const save = async () => {
    saveStatus = 0
    await press(button('Try again') ? 'Try again' : 'Save a copy')
  }

  // An unmarked source is not carried, so the same copy can still be tried again.
  await show('See [1].')
  await choose('drive')
  await save()
  await press('Read the rest')
  await save()
  expect(keys()[1]).toBe(keys()[0])
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
  driveCalls.length = 0

  // A marked one changes its state in the text: the old key would answer with a conflict.
  await show('See [2].')
  await choose('drive')
  await save()
  await press('Read the rest')
  await save()
  expect(keys()[1]).not.toBe(keys()[0])
})

test('a source marked while its next part is on the way also takes a new copy key', async () => {
  let release = () => {}

  holdContinue = new Promise((resolve) => {
    release = resolve
  })
  saveStatus = 0
  await show('See [1].')
  await choose('drive')
  await act(async () => button('Read the rest')?.click())
  await act(async () => box('Rain')?.click())
  await settle()
  await press('Save a copy')
  release()
  await settle()
  await press(button('Try again') ? 'Try again' : 'Save a copy')
  const keys = driveCalls.flatMap((op) => (op.kind === 'create' ? [op.input.copyKey] : []))

  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
})

test('the Agent list reads every page', async () => {
  await show()
  await choose('agent')
  await act(async () => button('Choose an Agent')?.click())
  await settle()
  expect(page()).toContain('Later')
  expect(page()).not.toContain('Theirs')
})

test('another Read the rest waits while one page is still loading', async () => {
  let release = () => {}

  holdContinue = new Promise((resolve) => {
    release = resolve
  })
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  root = createRoot(host)
  const two = {
    ...answer,
    sources: [
      source(1, 'https://example.com/a', 'partial', 'Calendar', token),
      source(2, 'https://example.com/b', 'partial', 'Rain', token),
    ],
  }

  await act(async () =>
    root?.render(
      <FurtherPreview
        teamId="team"
        userId="ana"
        question="When?"
        answer={two}
        initialExcerpt="See [1] [2]."
        onBack={() => {}}
      />,
    ),
  )
  await settle()
  const reads = [...dom.document.querySelectorAll('button')].filter(
    (one) => one.textContent === 'Read the rest',
  )

  await act(async () => reads[0]?.click())
  const waiting = [...dom.document.querySelectorAll('button')].filter(
    (one) => one.textContent === 'Read the rest',
  )

  expect(waiting[0]?.hasAttribute('disabled')).toBe(true)
  release()
  await settle()
})

test('opening Drive or adding the draft closes the dialog and shows the destination', async () => {
  const left: string[] = []

  saveStatus = 0
  copyKeyOn = false
  await show('See [1].', () => left.push('drive'))
  await choose('drive')
  await press('Save a copy')
  await press('Open Drive')
  expect(left).toEqual(['drive'])
  expect(opened.some((href) => href.includes('documents'))).toBe(true)
  await act(async () => root?.unmount())
  root = undefined
  dom.document.body.innerHTML = ''
  left.length = 0
  opened.length = 0
  saveStatus = 200
  copyKeyOn = true
  await show('See [1].', () => left.push('agent'))
  await pickMina()
  await press('Add to the draft')
  expect(left).toEqual(['agent'])
  expect(opened.some((href) => href.includes('agent'))).toBe(true)
  expect(seeded[0]?.[2]).toEqual({ append: true })
})

test('Back puts focus on Take it further', async () => {
  const { QuickQuestionForm } = await import('./QuickQuestionForm')
  const { quickQuestionScope, updateQuickQuestion } = await import('./store.ts')

  updateQuickQuestion(quickQuestionScope('team', 'ana'), {
    draft: '',
    search: false,
    turn: { question: 'When?', answer },
  })
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root?.render(
      <QuickQuestionForm
        teamId="team"
        userId="ana"
        offer={{
          version: 1,
          ai: 'ready',
          connections: [{ runtimeId: 'mine', label: 'My AI', models: ['small'] }],
          research: { service: null, ready: false, callsPerQuestion: 0, callsPerDay: 0 },
        }}
        onOpenSettings={() => {}}
      />,
    ),
  )
  await settle()
  await press('Take it further')
  await press('Back')
  expect(dom.document.activeElement?.hasAttribute('data-take-further')).toBe(true)
})
