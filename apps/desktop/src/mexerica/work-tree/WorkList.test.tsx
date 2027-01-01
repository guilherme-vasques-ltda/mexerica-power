import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'

import type { AgentConversation } from '../../api/agent-types'
import type { PartStatus } from '../delegation-card/delegation'
import type { WorkNode, WorkSubject } from './tree'
import type { WorkListHandle } from './WorkList'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })

const stopped: string[] = []
const answers: unknown[] = []
const sent: string[] = []
const toasts: { title: string; action?: { label: string; onClick: () => void } }[] = []

mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../../components/channels/AskedQuestion', () => ({
  AskedQuestion: () => <p>The whole card</p>,
}))
mock.module('../../components/agent/panel/ChoiceCard', () => ({ DecisionBody: () => null }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: string, _: unknown, opts?: { action?: (typeof toasts)[number]['action'] }) =>
      toasts.push({ title, action: opts?.action }),
    error: (title: string) => toasts.push({ title }),
    info: (title: string) => toasts.push({ title }),
  },
}))
mock.module('../../api', () => ({
  api: {
    agentCancelRuntime: (sessionId: string) => {
      stopped.push(sessionId)

      return sessionId === 'stuck' ? Promise.reject(new Error('no')) : Promise.resolve({ ok: true })
    },
  },
}))
mock.module('../../views/inbox/useInbox', () => ({
  useAnsweredOnDevice: () => new Map(),
  answerDecision: (...args: unknown[]) => {
    const refused = args.pop() as (code: string) => void

    answers.push(args)
    if (args[1] !== 'taken') return Promise.resolve(true)
    refused('decision_already_answered')

    return Promise.resolve(false)
  },
}))
mock.module('../confirmed-send/confirmedSend', () => ({
  confirmedSend: (_: string, sessionId: string, text: string) => {
    sent.push(`${sessionId}: ${text}`)

    return Promise.resolve()
  },
  replyFailure: () => '',
}))

const { createRoot } = await import('react-dom/client')
const { WorkList } = await import('./WorkList')
const { withBranch } = await import('./tree')

// Loaded on the first Reply: ready beforehand, so no test waits on how fast the disk is.
await import('./WorkQuestion')

type Subject = WorkSubject & Partial<AgentConversation>

const node = (
  sessionId: string,
  state: PartStatus,
  parentId?: string,
  extra: Partial<Subject> = {},
): WorkNode<Subject> => ({
  conversation: { sessionId, title: sessionId, lastActiveAt: '', isOwner: true, ...extra },
  state,
  depth: parentId ? 2 : 1,
  parentId,
})
const asks = (extra = {}) => ({
  inputRequests: [
    {
      id: 'q',
      category: 'preference',
      question: 'Which photo?',
      options: ['Balcony', 'Studio'],
      askedAt: '2026-12-01',
      status: 'open' as const,
      ...extra,
    },
  ],
})
const branch = (parent: WorkNode<Subject>, below: WorkNode<Subject>[]) => [
  withBranch(parent, below),
  ...below,
]

let place = 0

async function mount(nodes: WorkNode<Subject>[]) {
  const box = document.createElement('div')

  document.body.append(box)
  const root = createRoot(box)
  const opened: string[] = []
  const handle = createRef<WorkListHandle>()

  place += 1
  const workId = String(place)
  const render = (next: WorkNode<Subject>[], selectedId?: string) =>
    act(() =>
      root.render(
        <WorkList
          nodes={next}
          label="Work"
          scope={{ userId: 'u', teamId: 't', workId }}
          selectedId={selectedId}
          onOpen={(id) => opened.push(id)}
          handle={handle}
        />,
      ),
    )

  await render(nodes)
  const button = (name: string) =>
    [...box.querySelectorAll('button')].find(
      (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
    )
  const click = async (name: string) => {
    const found = button(name)

    assert.ok(found, `no button ${name}`)
    await act(async () => {
      found.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }
  const names = () =>
    [...box.querySelectorAll<HTMLElement>('[role="treeitem"]')].map((item) => item.title)
  const close = async () => {
    await act(() => root.unmount())
    box.remove()
  }

  const show = (sessionId: string) => act(() => handle.current?.show(sessionId))

  return { box, render, button, click, names, opened, show, close }
}

test('a question is answered in the tree, and its branch stays open', async () => {
  const list = await mount(
    branch(node('photos', 'done'), [
      node(
        'cover',
        'waiting',
        'photos',
        // As the server sends it, with a key it keeps for itself.
        asks({ explain: { status: 'available' }, privateClarificationKey: 'k' }),
      ),
    ]),
  )

  assert.ok(list.box.textContent?.includes('Which photo?'))
  await list.click('Reply')
  assert.equal(list.button('Reply'), undefined)
  await list.click('Studio')
  assert.deepEqual(answers, [['t', 'cover', 'q', { choices: ['Studio'] }]])
  assert.equal(toasts.at(-1)?.title, 'Answer sent')
  assert.deepEqual(list.opened, [])
  await list.render(branch(node('photos', 'done'), [node('cover', 'running', 'photos')]))
  assert.deepEqual(list.names(), ['photos', 'cover'])
  await list.close()
})

test('a question with more to it opens the whole card, and an approval its conversation', async () => {
  const list = await mount([
    node('files', 'waiting', undefined, asks({ files: ['group'] })),
    node('approval', 'waiting'),
  ])

  await list.click('Reply')
  assert.ok(list.box.textContent?.includes('The whole card'))
  await list.click('Close')
  await act(() =>
    [...list.box.querySelectorAll('button')].findLast((b) => b.textContent === 'Reply')?.click(),
  )
  assert.deepEqual(list.opened, ['approval'])
  await list.close()
})

test('one task stops at once and can go on; a branch asks first and says how many', async () => {
  const list = await mount([
    ...branch(node('texts', 'done'), [
      node('sun', 'running', 'texts'),
      node('stuck', 'running', 'texts'),
      node('ready', 'done', 'texts'),
    ]),
    node('alone', 'running'),
    node('theirs', 'running', undefined, { isOwner: false }),
  ])

  await list.click('Stop')
  assert.deepEqual(stopped, ['alone'])
  assert.equal(toasts.at(-1)?.title, 'Job stopped.')
  toasts.at(-1)?.action?.onClick()
  assert.deepEqual(sent, ['alone: Continue from where you stopped.'])
  await list.click('Stop everything in here')
  assert.deepEqual(stopped, ['alone'])
  assert.ok(list.box.textContent?.includes('2 jobs stop. What is done stays.'))
  await list.click('Stop all')
  assert.deepEqual(stopped, ['alone', 'sun', 'stuck'])
  assert.deepEqual(
    toasts.slice(-2).map(({ title }) => title),
    ['Could not stop the job. It may still be working.', 'Job stopped.'],
  )
  const theirs = list.box.querySelector('[role="treeitem"][title="theirs"]')

  assert.equal(theirs?.parentElement?.querySelector('[aria-label="Stop"]'), null)
  await list.close()
})

test('the question to stop a branch leaves when its work ends by itself', async () => {
  const list = await mount(branch(node('texts', 'done'), [node('sun', 'running', 'texts')]))

  await list.click('Stop everything in here')
  await list.render(branch(node('texts', 'done'), [node('sun', 'failed', 'texts')]))
  assert.equal(list.button('Stop all'), undefined)
  await list.render(branch(node('texts', 'failed'), [node('sun', 'done', 'texts')]))
  assert.ok(list.button('Try again'))
  await list.close()
})

test('what failed is tried again without repeating what went out', async () => {
  const list = await mount([{ ...node('sum', 'failed'), note: 'One test did not pass' }])

  assert.ok(list.box.textContent?.includes('One test did not pass'))
  await list.click('Try again')
  assert.ok(sent.at(-1)?.startsWith('sum: Try again. First check what was already done'))
  await list.close()
})

test('search and filters come with a long list, and find work inside folded branches', async () => {
  const many = Array.from({ length: 10 }, (_, i) => node(`task ${String(i)}`, 'queued'))
  const few = await mount(many)

  assert.equal(few.box.querySelector('input'), null)
  await few.close()
  const list = await mount([
    ...branch(node('texts', 'done'), [node('sun', 'running', 'texts')]),
    ...many,
  ])

  assert.ok(list.box.querySelector('input[type="search"]'))
  assert.equal(list.names().includes('sun'), false)
  await list.click('Running 1')
  assert.deepEqual(list.names(), ['texts', 'sun'])
  await list.click('Running 1')
  await list.click('Expand all')
  assert.ok(list.names().includes('sun'))
  await list.click('Collapse all')
  assert.equal(list.names().includes('sun'), false)
  await list.close()
})

test('the open work shows wherever it is folded away, until the person folds it', async () => {
  const work = [
    ...branch(node('texts', 'done'), [node('sun', 'running', 'texts')]),
    node('menu', 'done'),
  ]
  const list = await mount(work)
  const selected = () =>
    list.box.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]')

  assert.deepEqual(list.names(), ['texts', '1 done'])
  await list.render(work, 'sun')
  assert.equal(selected()?.title, 'sun')
  assert.match(selected()?.closest('.group\\/work')?.className ?? '', /(^| )bg-surface-muted( |$)/)
  await list.render(work, 'menu')
  assert.deepEqual(list.names(), ['texts', '1 done', 'menu'])
  await list.click('1 done')
  assert.equal(selected(), null)
  await list.close()
})

test('opening another work keeps open the branch the person is leaving', async () => {
  const work = [
    ...branch(node('texts', 'done'), [node('sun', 'running', 'texts')]),
    node('icons', 'running'),
  ]
  const list = await mount(work)

  await list.render(work, 'sun')
  await list.click('icons, Running')
  assert.deepEqual(list.opened, ['icons'])
  await list.render(work, 'icons')
  assert.deepEqual(list.names(), ['texts', 'sun', 'icons'])
  await list.close()
})

test('the screen around it can take the person to a row, wherever it is folded away', async () => {
  const work = [
    ...branch(node('texts', 'done'), [
      node('sun', 'running', 'texts'),
      node('shade', 'running', 'texts'),
    ]),
    ...branch(node('menu', 'done'), [node('icons', 'done', 'menu')]),
  ]
  const list = await mount(work)
  const focused = () => (document.activeElement as HTMLElement | null)?.title

  assert.deepEqual(list.names(), ['texts', '1 done'])
  await list.show('texts')
  assert.deepEqual(list.names(), ['texts', 'sun', 'shade', '1 done'])
  assert.equal(focused(), 'texts')
  await list.show('menu')
  assert.deepEqual(list.names(), ['texts', 'sun', 'shade', '1 done', 'menu', 'icons'])
  assert.equal(focused(), 'menu')
  assert.deepEqual(list.opened, [])
  await list.close()
})

test('two jobs are answered from the list, and one a colleague answered first says so', async () => {
  const list = await mount([
    node('mine', 'waiting', undefined, asks({ id: 'q1' })),
    node('taken', 'waiting', undefined, asks({ id: 'q2' })),
  ])

  answers.length = 0
  toasts.length = 0
  await list.click('Reply')
  await list.click('Studio')
  await list.render([
    node('mine', 'running'),
    node('taken', 'waiting', undefined, asks({ id: 'q2' })),
  ])
  await list.click('Reply')
  await list.click('Balcony')
  assert.deepEqual(
    (answers as unknown[][]).map((args) => args.slice(1, 3)),
    [
      ['mine', 'q1'],
      ['taken', 'q2'],
    ],
  )
  assert.deepEqual(
    toasts.map(({ title }) => title),
    ['Answer sent', 'This question was already answered or is no longer open.'],
  )
  assert.deepEqual(list.opened, [])
  await list.close()
})
