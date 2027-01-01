import assert from 'node:assert/strict'

import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { IssuesOperation } from '../../../shared/mexerica/project-issues/request'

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

const { answer, forgetAnswers } = await import('../../../test-fixtures/projects/issues-server')
const { PROJECT_ID, TEAM } = await import('../../../test-fixtures/projects/issues-data')

let screen = 'list'
let sent: Op[] = []
const nothing = (_op: Op): unknown => undefined
let override = nothing
const api: Record<string, unknown> = {
  mexericaProjects: async (_team: string, op: Op) => {
    sent.push(op)

    return override(op) ?? answer(screen, op)
  },
  agentListConversations: async () => ({ conversations: [] }),
}

Object.assign(dom, {
  api: new Proxy(api, { get: (target, name) => target[String(name)] ?? (async () => null) }),
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { toastManager } = await import('../../components/ui/toast')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ProjectIssues } = await import('./ProjectIssues')

const toasts: string[] = []

toastManager.add = (options) => {
  toasts.push(`${String(options.title)} / ${String(options.description)}`)

  return ''
}

let unmount = () => Promise.resolve()
const settle = (ms = 700) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const page = () => dom.document.body as unknown as HTMLElement
const button = (name: RegExp) =>
  [...page().querySelectorAll<HTMLElement>('button')].find((each) =>
    name.test(each.getAttribute('aria-label') ?? each.textContent ?? ''),
  )
const press = async (element: HTMLElement | undefined) => {
  assert.ok(element, 'the control is on screen')
  await act(async () => element.click())
  await settle()
}
const of = <K extends Op['kind']>(kind: K) =>
  sent.filter((op): op is Extract<Op, { kind: K }> => op.kind === kind)

async function open(state: string) {
  screen = state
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
          <ProjectIssues
            teamId={TEAM}
            projectId={PROJECT_ID}
            issueId={null}
            onIssueChange={() => {}}
          />
        </CurrentUserContext.Provider>
      </QueryClientProvider>,
    ),
  )
  await settle()

  return box as unknown as HTMLElement
}

afterEach(async () => {
  await unmount()
  queryClient.clear()
  dom.document.body.innerHTML = ''
  override = nothing
  forgetAnswers()
  sent = []
  toasts.length = 0
})

test('a server without the issues shows nothing and is asked nothing else', async () => {
  const box = await open('noserver')

  assert.equal(box.innerHTML, '')
  assert.deepEqual(
    sent.map((op) => op.kind),
    ['capabilities'],
  )
})

test('someone without access sees no names and no issues', async () => {
  const box = await open('noaccount')

  assert.match(box.textContent ?? '', /Connect your Linear to see the issues/)
  assert.doesNotMatch(box.textContent ?? '', /LOJ-|Loja/)
  assert.equal(of('projectIssues').length, 0)
})

test('a connected account without access is told so, and never asked to connect', async () => {
  const box = await open('noaccess')
  const text = box.textContent ?? ''

  assert.match(text, /Your Linear account has no access to this Linear team/)
  assert.match(text, /Ask whoever manages this Linear workspace/)
  assert.doesNotMatch(text, /Connect your Linear|LOJ-|Loja/)
  assert.equal(of('projectIssues').length, 0)
})

test('while the project creates issues, the first question says so', async () => {
  await open('consent')
  assert.match(
    page().textContent ?? '',
    /update Linear in your name.*without an issue will get one/,
  )
})

test('the yes is sent with the generation of the link', async () => {
  await open('consent')
  await press(button(/^Allow updates$/))

  assert.deepEqual(of('projectIssueConsent'), [
    {
      kind: 'projectIssueConsent',
      projectId: PROJECT_ID,
      allowed: true,
      creating: true,
      generation: '90000000-0000-4000-8000-000000000001',
    },
  ])
})

for (const [name, create] of [
  ['Allow', true],
  ['Not now', false],
] as const) {
  test(`asked about creating issues, ${name} answers only that`, async () => {
    await open('askcreate')
    assert.match(page().textContent ?? '', /create issues in your name/)
    await press(button(new RegExp(`^${name}$`)))

    assert.deepEqual(of('projectIssueConsent'), [
      {
        kind: 'projectIssueConsent',
        projectId: PROJECT_ID,
        allowed: true,
        create,
        generation: '90000000-0000-4000-8000-000000000001',
      },
    ])
  })
}

test('a new issue tried again after a failure keeps the same id', async () => {
  let fail = true

  override = (op) => {
    if (op.kind !== 'projectIssueCreate' || !fail) return undefined
    fail = false

    return { ok: false, status: 502, message: 'No answer' }
  }
  await open('list')
  await press(button(/^Create issue$/))
  const title = page().querySelector<HTMLInputElement>('[aria-label="Title"]')!
  const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

  await act(async () => {
    set.call(title, 'A new one')
    title.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  const submit = () =>
    [...page().querySelectorAll<HTMLElement>('[role="dialog"] button')].find((each) =>
      each.textContent?.startsWith('Create issue'),
    )

  await press(submit())
  await press(submit())

  const [first, second] = of('projectIssueCreate')

  assert.ok(first && second)
  assert.equal(second.draft.id, first.draft.id)
})

test('a move on the board that Linear refuses goes back and says why', async () => {
  override = (op) =>
    op.kind === 'projectIssueUpdate'
      ? {
          ok: false,
          status: 422,
          code: 'linear_refused',
          message: `__ATLAS_API_ERROR__${JSON.stringify({ message: 'Not allowed by the team.', code: 'linear_refused' })}`,
        }
      : undefined
  const box = await open('list')

  await press(button(/^View as board$/))
  const columns = [...box.querySelectorAll<HTMLElement>('[data-column]')]
  const from = columns.find((column) => column.querySelector('[data-issue]'))!
  const card = from.querySelector<HTMLElement>('[data-issue]')!
  const id = card.dataset.issue!
  const to = columns.find((column) => column !== from)!
  const drop = new dom.Event('drop', { bubbles: true, cancelable: true })

  Object.defineProperty(drop, 'dataTransfer', { value: { getData: () => id } })
  await act(async () => void to.dispatchEvent(drop as unknown as Event))
  await settle()

  assert.equal(of('projectIssueUpdate')[0]?.changes.stateId, to.dataset.column)
  assert.ok(from.isConnected && from.querySelector(`[data-issue="${id}"]`))
  assert.match(toasts.join(), /Not allowed by the team/)
})

test('linking sends the account and the part of Linear chosen', async () => {
  await open('link')
  await press(button(/^Link to Linear$/))
  await press(
    page().querySelector<HTMLElement>('[role="radiogroup"][aria-label="One team"] [role="radio"]')!,
  )
  await press(button(/^Link$/))

  const [link] = of('projectIssueSaveLink')

  assert.equal(link?.accountId, 'key:1')
  assert.equal(link?.scope.kind, 'team')
})

for (const own of [false, true])
  test(`a Task that fell behind is announced only to its owner (own: ${String(own)})`, async () => {
    override = (op) =>
      op.kind === 'projectIssueTasks'
        ? {
            ok: true,
            value: {
              tasks: [
                {
                  sessionId: 'behind',
                  title: 'Behind',
                  own,
                  status: 'open',
                  bot: null,
                  pulls: [],
                  issueId: null,
                  sync: 'pending',
                  errorCode: 'linear_own_account_required',
                },
              ],
            },
          }
        : undefined
    await open('consent')
    const text = page().textContent ?? ''

    assert.equal(/Could not update .* in Linear/.test(text), own)
    assert.equal(/update Linear in your name/.test(text), !own)
  })
