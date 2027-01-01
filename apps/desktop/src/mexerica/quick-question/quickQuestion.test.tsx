import { afterEach, beforeEach, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  QuickQuestionAnswer,
  QuickQuestionOffer,
  QuickQuestionRequest,
} from '../../../shared/mexerica/quick-question'
import type { UserInfo } from '../../types'

const dom = new Window()
const ready: QuickQuestionOffer = {
  version: 1,
  ai: 'ready',
  connections: [{ runtimeId: 'mine', label: 'My AI', models: ['small', 'large'] }],
  research: { service: 'Exa', ready: true, callsPerQuestion: 3, callsPerDay: 50 },
}
let offer: unknown = ready
const asked: {
  request: QuickQuestionRequest
  resolve: (answer: unknown) => void
  reject: (error: unknown) => void
}[] = []
const stopped: string[] = []

Object.assign(dom, {
  api: {
    mexericaQuickQuestionOffer: () => Promise.resolve(offer),
    mexericaAskQuickQuestion: (request: QuickQuestionRequest) =>
      new Promise((resolve, reject) => asked.push({ request, resolve, reject })),
    mexericaCancelQuickQuestion: (id: string) => {
      stopped.push(id)

      return Promise.resolve()
    },
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
Object.defineProperty(globalThis, 'navigator', { value: dom.navigator, configurable: true })

const sections: string[] = []

await mock.module('../settings-link/openSettings', () => ({
  requestSettingsSection: (section: string) => sections.push(section),
}))
const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')
const toasts: unknown[][] = []

toast.apiError = ((title: string, error: unknown, options?: object) =>
  toasts.push([title, error, options])) as never
const { setStorageAccount } = await import('../../app/accountStorage')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { QuickQuestionHost } = await import('./QuickQuestionHost')
const { QuickQuestionMenuItem } = await import('./QuickQuestionMenuItem')
const { openQuickQuestion } = await import('./open')
const { useSearchCommands } = await import('../search/useSearchCommands')

const page = () => dom.document.body.textContent ?? ''
const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 30)))
const field = () => dom.document.querySelector('textarea') as unknown as HTMLTextAreaElement
const button = (name: string) =>
  [...dom.document.querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  )
const press = async (name: string) => {
  const found = button(name)

  if (!found) throw new Error(`No button ${name}: ${page()}`)
  await act(async () => found.click())
  await settle()
}
const type = (value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

    set?.call(field(), value)
    field().dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
const key = async (name: string, more: Record<string, unknown> = {}) => {
  await act(async () => {
    field().dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...more,
      }) as unknown as Event,
    )
  })
  await settle()
}
const answer = (at: number, change: Partial<QuickQuestionAnswer> = {}) =>
  act(async () => {
    asked[at]!.resolve({
      version: 1,
      id: asked[at]!.request.id,
      text: 'Thirty days.',
      research: 'off',
      sources: [],
      ...change,
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
const refuse = (at: number, code: string) =>
  act(async () => {
    asked[at]!.reject(
      new Error(`x __ATLAS_API_ERROR__${JSON.stringify({ message: 'raw words', code })}`),
    )
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
let root: ReturnType<typeof createRoot> | undefined

async function show(teamId: string, open = true) {
  if (!root) {
    const host = dom.document.createElement('div')

    dom.document.body.append(host)
    root = createRoot(host as unknown as Element)
  }
  await act(async () =>
    root?.render(
      <CurrentUserContext.Provider value={{ id: 'ana' } as UserInfo}>
        <QuickQuestionMenuItem teamId={teamId} />
        <QuickQuestionHost teamId={teamId} userId="ana" active />
      </CurrentUserContext.Provider>,
    ),
  )
  await settle()
  if (open) {
    await act(async () => openQuickQuestion(teamId))
    await settle()
  }
}

await mock.module('../../components/ui/menu', () => ({
  MenuItem: ({ children, onClick }: { children: string; onClick: () => void }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}))

let team = 0
const next = () => `team-${String(++team)}`

beforeEach(() => {
  setStorageAccount('ana@server')
  offer = ready
  asked.length = 0
  stopped.length = 0
  toasts.length = 0
  sections.length = 0
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  queryClient.clear()
  dom.document.body.innerHTML = ''
})

test('an older server and a failed read show no entry', async () => {
  offer = null
  await show(next(), false)
  expect(button('Quick question')).toBeUndefined()
  await act(async () => root?.unmount())
  root = undefined
  offer = { version: 9 }
  await show(next(), false)
  expect(button('Quick question')).toBeUndefined()
})

test('the search lists the entry only when offered and typed for', async () => {
  const found: string[][] = []
  const Probe = ({ query, offered }: { query: string; offered: boolean }) => {
    const commands = useSearchCommands(true, false, query, [], offered)

    found.push(commands.map(({ label }) => label))

    return null
  }
  const host = dom.document.createElement('div')

  root = createRoot(host as unknown as Element)
  for (const [query, offered] of [
    ['quick', true],
    ['quick', false],
    ['', true],
  ] as const)
    await act(async () => root?.render(<Probe query={query} offered={offered} />))
  expect(found.map((labels) => labels.includes('Quick question'))).toEqual([true, false, false])
})

test('the entry is ranked by relevance like every other command', async () => {
  const firsts: (string | undefined)[] = []
  const Probe = ({ query, offered }: { query: string; offered: boolean }) => {
    firsts.push(useSearchCommands(true, false, query, [], offered)[0]?.label)

    return null
  }
  const host = dom.document.createElement('div')

  root = createRoot(host as unknown as Element)
  for (const query of ['t', 'k', 'on', 'c'])
    for (const offered of [false, true])
      await act(async () => root?.render(<Probe query={query} offered={offered} />))
  expect(firsts.filter((_, at) => at % 2 === 1)).toEqual(firsts.filter((_, at) => at % 2 === 0))
  await act(async () => root?.render(<Probe query="quick" offered />))
  expect(firsts.at(-1)).toBe('Quick question')
})

test('the menu entry opens the dialog with search off and the field focused', async () => {
  await show(next(), false)
  await press('Quick question')
  expect(dom.document.querySelector('[role="dialog"]')).toBeTruthy()
  expect(dom.document.activeElement).toBe(field() as never)
  expect(dom.document.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false')
  expect(page()).toContain('Exa: up to 3 calls per question and 50 per day.')
})

test('Enter sends, Shift+Enter and composition do not, and search follows the switch', async () => {
  await show(next())
  await type('When?')
  await key('Enter', { shiftKey: true })
  await key('Enter', { isComposing: true })
  await key('Enter', { keyCode: 229 })
  expect(asked).toHaveLength(0)
  await key('Enter')
  expect(asked[0]!.request).toMatchObject({
    runtimeId: 'mine',
    model: 'small',
    question: 'When?',
    search: false,
  })
  await key('Enter')
  expect(asked).toHaveLength(1)
  await answer(0)
  expect(page()).toContain('Thirty days.')
  expect(page()).toContain('Answered without searching the web.')
  expect(field().value).toBe('')
  expect(dom.document.activeElement).toBe(field() as never)

  await act(async () =>
    (dom.document.querySelector('[role="switch"]') as never as HTMLElement).click(),
  )
  await type('And weekends?')
  await key('Enter')
  expect(asked[1]!.request.search).toBe(true)
  expect(asked[1]!.request.previous).toEqual({ question: 'When?', answer: 'Thirty days.' })
})

test('Escape stops the answer first and closes on the next press', async () => {
  await show(next())
  await type('When?')
  await key('Enter')
  await key('Escape', { isComposing: true })
  expect(stopped).toEqual([])
  await new Promise((resolve) => setTimeout(resolve, 40))
  await key('Escape')
  expect(stopped).toEqual([asked[0]!.request.id])
  expect(dom.document.querySelector('[role="dialog"]')).toBeTruthy()
  expect(field().value).toBe('When?')
  await answer(0, { text: 'Too late' })
  expect(page()).not.toContain('Too late')
  await key('Escape')
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 250)))
  expect(dom.document.querySelector('[role="dialog"]')).toBeNull()
})

test('closing keeps the answer, New question clears it', async () => {
  const id = next()

  await show(id)
  await type('When?')
  await key('Enter')
  await answer(0)
  await press('Close modal')
  await act(async () => await new Promise((resolve) => setTimeout(resolve, 250)))
  await act(async () => openQuickQuestion(id))
  await settle()
  expect(page()).toContain('Thirty days.')
  await press('New question')
  expect(page()).not.toContain('Thirty days.')
})

test('another team or account never sees the question, and its late answer is dropped', async () => {
  const first = next()

  await show(first)
  await type('Secret of the first team')
  await key('Enter')
  const second = next()

  await show(second)
  expect(stopped).toEqual([asked[0]!.request.id])
  expect(page()).not.toContain('Secret of the first team')
  await answer(0, { text: 'Late' })
  expect(page()).not.toContain('Late')

  await type('Asked by Ana')
  await key('Enter')
  await answer(1)
  await act(async () => root?.unmount())
  root = undefined
  setStorageAccount('bia@server')
  await show(second)
  expect(page()).not.toContain('Asked by Ana')
  expect(page()).not.toContain('Thirty days.')
})

test('text planted in the answer stays text, and only listed [n] can be pressed', async () => {
  await show(next())
  await type('What is there?')
  await key('Enter')
  const planted =
    '![pixel](https://evil.example/p.png?q=What) <img src="https://evil.example/x"> ' +
    '[click](https://evil.example) <a href="https://evil.example">here</a> **bold** [1] [7]'
  const source = {
    id: 1,
    title: '<img src=x>',
    url: 'https://example.com/a',
    domain: 'example.com',
  }

  await answer(0, {
    text: planted,
    research: 'partial',
    service: 'Exa',
    sources: [
      { ...source, reading: 'found' },
      { ...source, id: 2, title: 'Two', reading: 'partial' },
      { ...source, id: 3, title: 'Three', reading: 'consulted' },
    ],
  })
  expect(page()).toContain(planted)
  expect(dom.document.querySelectorAll('img, strong, b, iframe')).toHaveLength(0)
  expect([...dom.document.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(
    Array.from({ length: 3 }, () => 'https://example.com/a'),
  )
  expect(button('Source 1')).toBeTruthy()
  expect(button('Source 7')).toBeUndefined()
  // Each title keeps its own direction and still starts beside its number.
  expect(dom.document.querySelectorAll('a > bdi')).toHaveLength(3)
  expect(dom.document.querySelector('a[dir]')).toBeNull()
  await press('Source 1')
  expect(dom.document.activeElement?.textContent).toBe('<img src=x>')
  for (const said of ['Found in search', 'Partial read', 'Page consulted', 'Some pages could not'])
    expect(page()).toContain(said)
})

test('a failed search keeps the question and offers an answer without research', async () => {
  await show(next())
  await act(async () =>
    (dom.document.querySelector('[role="switch"]') as never as HTMLElement).click(),
  )
  await type('When?')
  await key('Enter')
  await refuse(0, 'research_daily_limit')
  expect(field().value).toBe('When?')
  expect(page()).not.toContain('raw words')
  const [, , options] = toasts[0] as [string, unknown, { safeDescription: (c: string) => string }]

  expect(options.safeDescription('research_daily_limit')).toBe(
    "You reached today's web research limit.",
  )
  await press('Try again')
  expect(asked[1]!.request.search).toBe(true)
  await refuse(1, 'research_unavailable')
  await press('Answer without research')
  expect(asked[2]!.request).toMatchObject({ question: 'When?', search: false })
})

test('a refusal from the AI offers only another try; a malformed answer is a failure', async () => {
  await show(next())
  await type('When?')
  await key('Enter')
  await refuse(0, 'quick_question_busy')
  expect(button('Answer without research')).toBeUndefined()
  await press('Try again')
  await act(async () => {
    asked[1]!.resolve({ version: 1, id: asked[1]!.request.id, sources: [] })
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  expect(button('Try again')).toBeTruthy()
  expect(toasts).toHaveLength(2)
  expect(field().value).toBe('When?')
})

test('without a service the switch is off, says why and opens Web research', async () => {
  offer = {
    ...ready,
    research: { ...ready.research, service: null, ready: false, problem: 'research_off' },
  }
  await show(next())
  const toggle = dom.document.querySelector('[role="switch"]') as never as HTMLButtonElement

  expect(toggle.disabled).toBe(true)
  expect(page()).toContain('No research service is in use.')
  await press('Open Web research')
  expect(sections).toEqual(['account.research'])
})

test('an AI without support or missing shows no field and asks nothing', async () => {
  for (const [ai, said] of [
    ['unsupported', "can't answer quick questions yet"],
    ['missing', 'Connect your own AI'],
  ] as const) {
    offer = { ...ready, ai, connections: [] }
    await show(next())
    expect(page()).toContain(said)
    expect(dom.document.querySelector('textarea')).toBeNull()
    await press('Connect your AI')
    await act(async () => root?.unmount())
    root = undefined
    queryClient.clear()
    dom.document.body.innerHTML = ''
  }
  expect(sections).toEqual(['workspace.computers', 'workspace.computers'])
  expect(asked).toHaveLength(0)
})
