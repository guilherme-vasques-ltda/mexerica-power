import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PartStatus } from '../../delegation-card/delegation'
import type { ProjectWork } from './projectWork'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })

mock.module('../../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../../../components/agent/panel/ThreadBadge', () => ({
  ThreadBadge: () => <i>badge</i>,
}))
mock.module('../../agent-exchanges/AgentExchangeButton', () => ({
  AgentExchangeButton: () => <i>messages</i>,
}))

const { createRoot } = await import('react-dom/client')
const { StartedWork } = await import('./StartedWork')
const { StartedWorkContext } = await import('./startedWorkContext')
const { withBranch } = await import('../../work-tree/tree')

const LAUNCH = '33333333-3333-4333-8333-333333333333'
const node = (sessionId: string, title: string, state: PartStatus, parentId = ''): ProjectWork => ({
  conversation: { sessionId, title, lastActiveAt: '' },
  state,
  parentId,
  face: { id: sessionId, name: 'Nina' },
})
const PARTS = [
  node('banner', 'Banner', 'waiting', LAUNCH),
  node('prices', 'Prices', 'running', LAUNCH),
  node('menu', 'Menu', 'done', LAUNCH),
]
const SPLIT = [withBranch(node(LAUNCH, 'Launch', 'done'), PARTS), ...PARTS]

async function mount(nodes: ProjectWork[] | null, inSight: boolean, more: object = {}) {
  const box = document.createElement('div')
  const root = createRoot(box)
  const calls: string[] = []
  const badge = (
    <StartedWork
      teamId="t"
      part={{
        type: 'tool',
        toolCallId: 'c',
        toolName: 'create_thread',
        state: 'output-available',
        input: { title: 'Launch' },
        output: { threadId: LAUNCH },
        ...more,
      }}
    />
  )

  await act(() =>
    root.render(
      nodes ? (
        <StartedWorkContext
          value={{
            teamId: 't',
            nodes,
            onOpen: (id) => calls.push(`open ${id}`),
            onShow: inSight ? (id) => calls.push(`show ${id}`) : undefined,
          }}
        >
          {badge}
        </StartedWorkContext>
      ) : (
        badge
      ),
    ),
  )

  return {
    calls,
    box,
    text: () => box.textContent ?? '',
    press: (within: string, text: string) =>
      act(() =>
        [...box.querySelectorAll<HTMLButtonElement>(`${within} button`)]
          .find((one) => one.textContent?.includes(text))!
          .click(),
      ),
    close: () => act(() => root.unmount()),
  }
}

test('work split into parts shows each one, and opens it', async () => {
  const view = await mount(SPLIT, false)

  assert.match(view.text(), /Banner.*Waiting for you.*Prices.*Running.*Menu.*Done/)
  assert.match(view.text(), /1 of 3 done · 1 waiting for you · 1 running/)
  assert.match(view.text(), /messages/)
  await view.press('', 'Prices')
  await view.press('', 'Launch')
  assert.deepEqual(view.calls, ['open prices', `open ${LAUNCH}`])
  await view.close()
})

test('beside the tree it is one line, which finds the work there', async () => {
  const view = await mount(SPLIT, true)
  const line = view.box.querySelector('.project-home-wide')!

  assert.match(line.textContent ?? '', /^Launch1 of 3 done · 1 waiting for you · 1 running$/)
  await view.press('.project-home-wide', 'Launch')
  assert.deepEqual(view.calls, [`show ${LAUNCH}`])
  // A narrow window has no tree beside the chat.
  assert.match(view.box.querySelector('.project-home-narrow')?.textContent ?? '', /Banner/)
  await view.close()
})

test('work in one piece is a line that opens it', async () => {
  const view = await mount([node(LAUNCH, 'Launch', 'running')], true)

  assert.equal(view.text(), 'LaunchRunningmessages')
  await view.press('', 'Launch')
  assert.deepEqual(view.calls, [`open ${LAUNCH}`])
  await view.close()
})

test('outside a project, not listed yet, still starting or only messaged, the badge stays', async () => {
  for (const view of [
    await mount(null, false),
    await mount([], false),
    await mount(SPLIT, false, { state: 'input-available', output: undefined }),
    await mount(SPLIT, false, { toolName: 'send_message_to_thread', input: { threadId: LAUNCH } }),
  ]) {
    assert.equal(view.text(), 'badge')
    await view.close()
  }
})

test('the person stops one part, or everything after a question that says how many', async () => {
  const mine = SPLIT.map((one) => ({
    ...one,
    conversation: { ...one.conversation, isOwner: true },
  }))
  const view = await mount(mine, false)
  const buttons = () =>
    [...view.box.querySelectorAll('button')].map(
      (one) => one.getAttribute('aria-label') ?? one.textContent ?? '',
    )

  // What is over has nothing to stop.
  assert.deepEqual(
    buttons().filter((name) => name.startsWith('Stop')),
    ['Stop “Banner”', 'Stop “Prices”', 'Stop all'],
  )
  await view.press('', 'Stop all')
  assert.match(view.text(), /2 jobs stop\. What is done stays\./)
  await view.press('[role=group]', 'Cancel')
  assert.doesNotMatch(view.text(), /2 jobs stop/)
  await view.close()

  const theirs = await mount(SPLIT, false)

  assert.doesNotMatch(theirs.text(), /Stop/)
  await theirs.close()
})
