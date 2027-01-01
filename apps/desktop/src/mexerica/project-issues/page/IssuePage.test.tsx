import assert from 'node:assert/strict'

import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { IssuesOperation } from '../../../../shared/mexerica/project-issues/request'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

type Op = IssuesOperation | { kind: 'capabilities' }

const { answer } = await import('../../../../test-fixtures/projects/issues-server')
const { PAGES } = await import('../../../../test-fixtures/projects/issues-page-server')
const { ISSUES, PROJECT_ID, TEAM } = await import('../../../../test-fixtures/projects/issues-data')

let sent: Op[] = []
const nothing = (_op: Op): unknown => undefined
let override = nothing
const api: Record<string, unknown> = {
  mexericaProjects: async (_team: string, op: Op) => {
    sent.push(op)

    return override(op) ?? answer('issue', op)
  },
  agentListConversations: async () => ({ conversations: [] }),
}

Object.assign(dom, {
  api: new Proxy(api, { get: (target, name) => target[String(name)] ?? (async () => null) }),
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { toastManager } = await import('../../../components/ui/toast')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { ProjectIssues } = await import('../ProjectIssues')

toastManager.add = () => ''

let unmount = () => Promise.resolve()
let opened: string[] = []
const settle = (ms = 700) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const page = () => dom.document.body as unknown as HTMLElement
const button = (name: RegExp) =>
  [...page().querySelectorAll<HTMLElement>('button')].find(
    (each) =>
      !each.closest('[inert]') &&
      name.test(each.getAttribute('aria-label') ?? each.textContent ?? ''),
  )
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element, 'the control is on screen')
  await act(async () => element.click())
  await settle()
}
const field = (label: string) =>
  page().querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
const setValue = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!
const type = (element: HTMLTextAreaElement, text: string) =>
  act(async () => {
    element.focus()
    setValue.call(element, text)
    element.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
const key = (element: HTMLElement, name: string, extra: object = {}) =>
  act(async () => {
    element.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...extra,
      }) as unknown as Event,
    )
  })
const of = <K extends Op['kind']>(kind: K) =>
  sent.filter((op): op is Extract<Op, { kind: K }> => op.kind === kind)
const failing = { ok: false, status: 502, message: 'No answer' }

function Screen({ start }: { start: string | null }) {
  const [issueId, setIssueId] = useState(start)

  return (
    <ProjectIssues
      teamId={TEAM}
      projectId={PROJECT_ID}
      issueId={issueId}
      onIssueChange={setIssueId}
      onOpenTask={(id) => opened.push(id)}
    />
  )
}

async function open(start: string | null) {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)

  dom.document.body.append(box)
  unmount = () => act(async () => root.unmount())
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext.Provider
          value={{ id: 'u', name: 'M', username: 'm', email: 'm@example.invalid' }}
        >
          <Screen start={start} />
        </CurrentUserContext.Provider>
      </QueryClientProvider>,
    ),
  )
  await settle(1200)

  return box as unknown as HTMLElement
}

afterEach(async () => {
  await unmount()
  queryClient.clear()
  dom.document.body.innerHTML = ''
  override = nothing
  sent = []
  opened = []
})

test('a title changed in Linear while being typed is neither lost nor written over', async () => {
  await open(PAGES.issue!)
  const title = field('Title')

  await type(title, 'Mine')
  override = (op) =>
    op.kind === 'projectIssue'
      ? answer('issue', op).then((read) => {
          const value = structuredClone((read as { value: { issue: { title: string } } }).value)

          value.issue.title = 'Theirs'

          return { ok: true, value }
        })
      : undefined
  await act(async () => title.blur())
  await settle()

  assert.equal(of('projectIssueUpdate').length, 0)
  assert.equal(field('Title').value, 'Mine')
  assert.match(page().textContent ?? '', /changed in Linear while you were typing/)
  await press(button(/^Keep mine$/))
  assert.deepEqual(of('projectIssueUpdate')[0]?.changes, { title: 'Mine' })
})

test('a comment that fails stays, also after moving to another issue and back', async () => {
  override = (op) => (op.kind === 'projectIssueComment' ? failing : undefined)
  await open(PAGES.issue!)
  const label = 'Write a comment. @ mentions someone.'

  await type(field(label), 'Do not lose this')
  await key(field(label), 'Enter', { ctrlKey: true })
  await settle()
  assert.equal(field(label).value, 'Do not lose this')
  await press(button(/^Next issue$/))
  assert.equal(field(label).value, '')
  await press(button(/^Previous issue$/))
  assert.equal(field(label).value, 'Do not lose this')
  await press(button(/^Comment$/))

  const [first, second] = of('projectIssueComment')

  assert.ok(first && second)
  assert.equal(second.id, first.id)
})

test('one sub-issue that fails keeps only its line and its id', async () => {
  let fail = true

  override = (op) => {
    if (op.kind !== 'projectIssueCreate' || op.draft.title !== 'two' || !fail) return
    fail = false

    return failing
  }
  await open(PAGES.issue!)
  await press(button(/^Create sub-issue$/))
  const box = field('Sub-issue title')

  await type(box, 'one\ntwo\nthree')
  await key(box, 'Enter')
  await settle(2500)
  assert.equal(field('Sub-issue title').value, 'two')
  await key(field('Sub-issue title'), 'Enter')
  await settle()

  const drafts = of('projectIssueCreate').map((op) => op.draft)

  assert.deepEqual(
    drafts.map((draft) => draft.title),
    ['one', 'two', 'three', 'two'],
  )
  assert.equal(drafts[3]?.id, drafts[1]?.id)
  assert.ok(drafts.every((draft) => draft.parentId === PAGES.issue))
})

test('starting a Task again after a failure asks for the same one', async () => {
  let fail = true

  override = (op) => {
    if (op.kind !== 'projectIssueStart' || !fail) return
    fail = false

    return failing
  }
  await open(PAGES.issueempty!)
  await press(button(/^Start Job$/))
  const submit = () =>
    [...page().querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
      (each) => each.textContent === 'Start Job',
    )

  await press(submit())
  await press(submit())

  const [first, second] = of('projectIssueStart')

  assert.ok(first && second)
  assert.equal(second.id, first.id)
  assert.deepEqual(opened, ['started'])
})

test('going back lands on the row the person left, a level at a time', async () => {
  const box = await open(null)
  const row = box.querySelector<HTMLElement>(`[data-open="${PAGES.issue}"]`)!

  await press(row)
  const sub = ISSUES.find((issue) => issue.identifier === 'LOJ-34')!.id
  const inPage = () =>
    [...page().querySelectorAll<HTMLElement>(`[data-open="${sub}"]`)].find(
      (each) => !each.closest('[inert]'),
    )

  await press(inPage())
  assert.match(page().textContent ?? '', /Testar|LOJ-34/)
  await press(button(/^Back to LOJ-30$/))
  assert.equal(dom.document.activeElement as unknown, inPage())
  await press(button(/^Back to the issues$/))
  assert.equal(dom.document.activeElement as unknown, row)
  assert.ok(row.isConnected)
})

test('a new order that Linear refuses goes back', async () => {
  override = (op) =>
    op.kind === 'projectIssueUpdate'
      ? { ok: false, status: 422, code: 'linear_refused', message: 'Not allowed.' }
      : undefined
  await open(PAGES.issue!)
  const order = () =>
    [...page().querySelectorAll<HTMLElement>('[data-sub]')].map((each) => each.dataset.sub)
  const before = order()

  assert.ok(before.length > 1)
  await key(page().querySelector<HTMLElement>('[data-sub]')!, 'ArrowDown', { altKey: true })
  await settle()

  assert.equal(of('projectIssueUpdate').length, 1)
  assert.equal(typeof of('projectIssueUpdate')[0]?.changes.subIssueSortOrder, 'number')
  assert.deepEqual(order(), before)
})

const comment = (text: string) =>
  [...page().querySelectorAll<HTMLElement>('article')].find((each) =>
    each.textContent?.includes(text),
  )!
const inside = (box: HTMLElement, name: string) =>
  [...box.querySelectorAll<HTMLElement>('button')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
  )

test('a reply goes under the comment it answers', async () => {
  await open(PAGES.issue!)
  await press(inside(comment('samambaia'), 'Reply'))
  const box = field('Reply to Ana Prado')

  await type(box, 'Go ahead')
  await key(box, 'Enter', { ctrlKey: true })
  await settle()

  assert.equal(of('projectIssueComment')[0]?.parentId, 'c0000000-0000-4000-8000-000000000001')
  assert.match(comment('samambaia').textContent ?? '', /Go ahead/)
  assert.equal(page().querySelector('textarea[aria-label="Reply to Ana Prado"]'), null)
})

test('an edited comment keeps the mention as Linear reads it', async () => {
  await open(PAGES.issue!)
  await press(inside(comment('pull request com as fotos'), 'Edit comment'))
  await type(field('Edit comment'), 'Ready @Caio Lemos')
  await press(button(/^Save$/))

  assert.equal(
    of('projectIssueCommentEdit')[0]?.body,
    'Ready https://linear.app/example/profiles/3',
  )
  assert.ok(comment('Ready @Caio Lemos'))
})

test('an existing issue is linked as a sub-issue of this one', async () => {
  await open(PAGES.issue!)
  await press(button(/^Link existing$/))
  const found = [...page().querySelectorAll<HTMLElement>('[role="dialog"] button')].find((each) =>
    each.textContent?.includes('LOJ-49'),
  )

  await press(found)

  assert.deepEqual(of('projectIssueUpdate')[0]?.changes, { parentId: PAGES.issue })
  assert.equal(page().querySelector('[role="dialog"]'), null)
})

const inDialog = (name: RegExp) =>
  [...page().querySelectorAll<HTMLElement>('[role="dialog"] button')].find((each) =>
    name.test(each.getAttribute('aria-label') ?? each.textContent ?? ''),
  )

test('splitting again after failures creates and starts only what is missing', async () => {
  let createFails = true
  let startFails = true

  override = (op) => {
    if (op.kind === 'projectIssueCreate' && op.draft.title === 'Corrigir' && createFails) {
      createFails = false

      return failing
    }
    if (op.kind === 'projectIssueStart' && startFails) {
      startFails = false

      return failing
    }
  }
  await open(PAGES.issue!)
  await press(button(/^Split with Agent$/))
  await settle()
  await press(inDialog(/^Start a Job on each one$/))
  await press(inDialog(/^Create 3 sub-issues$/))
  await settle(2500)
  assert.match(page().textContent ?? '', /Not created/)
  assert.match(page().textContent ?? '', /Job not started/)
  await press(inDialog(/^Try again$/))
  await settle(2500)

  const drafts = of('projectIssueCreate').map((op) => op.draft)
  const starts = of('projectIssueStart')

  assert.equal(drafts.length, 4)
  assert.equal(new Set(drafts.map((draft) => draft.id)).size, 3)
  assert.ok(drafts.every((draft) => draft.parentId === PAGES.issue))
  assert.equal(starts.length, 4)
  assert.equal(new Set(starts.map((start) => start.id)).size, 3)
  assert.equal(page().querySelector('[role="dialog"]'), null)
})

test('giving up while the Agent reads stops the request', async () => {
  override = (op) => (op.kind === 'projectIssueSplit' ? new Promise(() => undefined) : undefined)
  await open(PAGES.issue!)
  await press(button(/^Split with Agent$/))
  await press(inDialog(/^Cancel$/))

  const [asked] = of('projectIssueSplit')

  assert.equal(of('projectIssueSplitCancel')[0]?.requestId, asked?.requestId)
  assert.equal(of('projectIssueCreate').length, 0)
})

test('an AI that cannot suggest says what to do and leaves creating by hand', async () => {
  override = (op) =>
    op.kind === 'projectIssueSplit'
      ? { ok: false, status: 409, code: 'issue_split_unsupported', message: 'No AI' }
      : undefined
  await open(PAGES.issue!)
  await press(button(/^Split with Agent$/))
  await settle()
  assert.match(page().textContent ?? '', /None of your AIs can suggest this/)
  await press(inDialog(/^Create by hand$/))
  assert.ok(field('Sub-issue title'))
})

test('a split that half fails stays open when the first sub-issue appears', async () => {
  override = (op) =>
    op.kind === 'projectIssueCreate' && op.draft.title === 'Corrigir' ? failing : undefined
  await open(PAGES.issueempty!)
  await press(button(/^Split with Agent$/))
  await settle()
  await press(inDialog(/^Create 3 sub-issues$/))
  await settle(2500)

  assert.match(page().textContent ?? '', /Not created/)
  assert.equal(of('projectIssueSplit').length, 1)
})
