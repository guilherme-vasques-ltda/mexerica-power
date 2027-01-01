import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentConversation } from '../../api/agent-types'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { TeamChats } from './useTeamChats'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true })
mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
let listed: { data?: AgentConversation[]; isError: boolean } = { isError: false }

mock.module('../../components/sidebar/agentSessions', () => ({ useAgentSessions: () => listed }))

const { createRoot } = await import('react-dom/client')
const { subTasksSection } = await import('./subTasksSection')
const { setSubAgentsFilter } = await import('../../lib/chatSummaryPanel')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { useTeamChats } = await import('./useTeamChats')
const { newestChatsQuery } = await import('../conversation-lifecycle/newestChats')

const chat = (sessionId: string, parentSessionId: string) =>
  ({
    sessionId,
    parentSessionId,
    title: sessionId,
    lastActiveAt: '2026-12-01',
  }) as AgentConversation

const family = [chat('A', 'root'), chat('A1', 'A'), chat('A11', 'A1'), chat('B', 'root')]
const states = new Map<string, RuntimeExecution>([['A11', { state: 'active' }]])

type Team = Partial<Pick<TeamChats, 'chats' | 'listing' | 'retryListing'>>

async function mount(team: Team, work = 'root') {
  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)
  const opened: string[] = []
  const render = async (next: Team) => {
    const section = subTasksSection({
      team: next,
      teamId: 'team',
      sessionId: work,
      userId: 'user',
      runtimeStates: states,
      onOpen: (id) => opened.push(id),
    })

    await act(() => root.render(section ? section.content : <p>none</p>))
  }

  await render(team)
  const items = () => [...node.querySelectorAll<HTMLButtonElement>('[role="treeitem"]')]
  const names = () => items().map((item) => item.title)
  const item = (title: string) => items().find((row) => row.title === title)!
  const focused = () => (document.activeElement as HTMLElement | null)?.title
  const press = async (key: string) => {
    await act(() => {
      document.activeElement?.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as KeyboardEvent,
      )
    })
  }
  const close = async () => {
    await act(() => root.unmount())
    node.remove()
  }

  return { node, render, items, names, item, focused, press, close, opened }
}

test('a tree names its levels and statuses, and only one row takes Tab', async () => {
  setSubAgentsFilter('all')
  const view = await mount({ chats: family }, 'aria')

  await view.render({ chats: family.map((row) => ({ ...row })) })
  assert.equal(view.node.textContent, 'none', 'another work holds none of them')
  await view.close()

  const tree = await mount({ chats: family })

  assert.equal(tree.node.querySelector('[role="tree"]')?.getAttribute('aria-label'), 'Helper jobs')
  assert.deepEqual(tree.names(), ['A', 'A1', 'A11', 'B'])
  assert.deepEqual(
    tree.items().map((row) => row.getAttribute('aria-level')),
    ['1', '2', '3', '1'],
  )
  assert.equal(tree.item('A').getAttribute('aria-expanded'), 'true')
  assert.equal(tree.item('B').getAttribute('aria-expanded'), null)
  assert.equal(tree.item('A11').getAttribute('aria-label'), 'A11, Running')
  assert.equal(tree.item('B').getAttribute('aria-label'), 'B, Unconfirmed')
  assert.deepEqual(
    tree.items().map((row) => row.tabIndex),
    [0, -1, -1, -1],
  )
  await tree.close()
})

test('arrows, Home, End and Enter move, fold, unfold and open', async () => {
  const tree = await mount({ chats: family }, 'root')

  await act(() => tree.item('A').focus())
  await tree.press('ArrowDown')
  assert.equal(tree.focused(), 'A1')
  await tree.press('ArrowUp')
  assert.equal(tree.focused(), 'A')
  await tree.press('End')
  assert.equal(tree.focused(), 'B')
  await tree.press('Home')
  assert.equal(tree.focused(), 'A')
  await tree.press('ArrowRight')
  assert.equal(tree.focused(), 'A1')
  await tree.press('ArrowLeft')
  assert.deepEqual(tree.names(), ['A', 'A1', 'B'])
  assert.equal(tree.item('A1').getAttribute('aria-label'), 'A1, Unconfirmed, Inside: Running')
  await tree.press('ArrowLeft')
  assert.equal(tree.focused(), 'A')
  await tree.press('ArrowDown')
  await tree.press('ArrowRight')
  assert.deepEqual(tree.names(), ['A', 'A1', 'A11', 'B'])
  await tree.press('Enter')
  assert.deepEqual(tree.opened, ['A1'])
  await tree.close()
})

test('right to left swaps the arrows that fold and unfold', async () => {
  document.documentElement.dir = 'rtl'
  const tree = await mount({ chats: family }, 'root')

  await act(() => tree.item('A').focus())
  await tree.press('ArrowRight')
  assert.deepEqual(tree.names(), ['A', 'B'])
  await tree.press('ArrowLeft')
  assert.deepEqual(tree.names(), ['A', 'A1', 'A11', 'B'])
  document.documentElement.dir = 'ltr'
  await tree.close()
})

test('coming back keeps folded branches, the filter and the scroll of that work only', async () => {
  const done = { status: 'done', summary: 's', updatedAt: '2026-12-01' } as const
  const ready = { status: 'ready', at: '2026-12-01' } as const
  const chats = [...family, { ...chat('C', 'root'), checkpoint: done }].map((row) => ({
    ...row,
    ...(row.sessionId === 'B' && { taskReport: ready }),
    parentSessionId: row.parentSessionId === 'root' ? 'kept' : row.parentSessionId,
  }))
  const tree = (node: HTMLElement) => node.querySelector<HTMLElement>('[role="tree"]')!
  const first = await mount({ chats }, 'kept')

  await act(() => first.node.querySelector<HTMLButtonElement>('[data-toggle]')!.click())
  await act(() => first.node.querySelector<HTMLButtonElement>('[data-filter="active"]')!.click())
  await act(() => {
    tree(first.node).scrollTop = 40
    tree(first.node).dispatchEvent(new dom.Event('scroll', { bubbles: true }) as unknown as Event)
  })
  await act(() => first.item('B').click())
  assert.deepEqual(first.opened, ['B'])
  await first.close()
  setSubAgentsFilter('all')
  const back = await mount({ chats }, 'kept')

  assert.deepEqual(back.names(), ['A', 'B'], 'what is going on inside A puts it first')
  assert.equal(tree(back.node).scrollTop, 40)
  await back.close()
  const other = await mount({ chats: family }, 'root')

  assert.equal(tree(other.node).scrollTop, 0)
  await other.close()
})

test('loading, a partial first page, a failure and an empty list each read differently', async () => {
  let retried = 0
  const view = await mount({ chats: [], listing: 'loading' }, 'states')

  assert.ok(view.node.textContent?.includes('Still loading helper jobs…'))
  await view.render({
    chats: family.map((row) => ({ ...row, parentSessionId: 'states' })),
    listing: 'partial',
  })
  assert.ok(view.node.textContent?.includes('Still loading helper jobs…'))
  assert.equal(view.items().length, 4)
  await view.render({
    chats: [],
    listing: 'failed',
    retryListing: () => {
      retried += 1
    },
  })
  assert.ok(view.node.querySelector('[role="alert"]')?.textContent?.includes('Couldn’t load'))
  const retry = [...view.node.querySelectorAll('button')].find((b) => b.textContent === 'Try again')

  await act(() => retry?.click())
  assert.equal(retried, 1)
  await view.render({ chats: [], listing: 'ready' })
  assert.equal(view.node.textContent, 'none')
  await view.close()
})

test('1,000 rows draw a few at a time', async () => {
  const many = Array.from({ length: 1000 }, (_, i) => chat(`n${String(i)}`, 'many'))
  const view = await mount({ chats: many }, 'many')
  const more = () =>
    [...view.node.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Show'))!

  assert.equal(view.items().length, 10)
  assert.equal(more().textContent, 'Show 100 more')
  await act(() => more().click())
  assert.equal(view.items().length, 110)
  await view.close()
})

test('the list is partial until every page is read, and follows the team', async () => {
  const client = new QueryClient()
  const seen: string[] = []
  const Probe = ({ teamId }: { teamId: string }) => {
    const { listing, chats } = useTeamChats(teamId)

    seen.push(`${teamId}:${listing}:${chats.map((row) => row.sessionId).join()}`)

    return null
  }
  const root = createRoot(document.createElement('div'))
  const show = (teamId: string) =>
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe teamId={teamId} />
        </QueryClientProvider>,
      ),
    )

  await show('one')
  assert.equal(seen.at(-1), 'one:loading:')
  await act(async () => {
    client.setQueryData(newestChatsQuery('one').queryKey, [chat('new', 'root')])
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  assert.equal(seen.at(-1), 'one:partial:new')
  listed = { data: [chat('all', 'root')], isError: false }
  await show('one')
  assert.equal(seen.at(-1), 'one:ready:all')
  listed = { data: [chat('all', 'root')], isError: true }
  await show('one')
  assert.equal(seen.at(-1), 'one:ready:all', 'a passing failure keeps the list it had')
  listed = { data: undefined, isError: true }
  await show('two')
  assert.equal(seen.at(-1), 'two:failed:')
  await act(() => root.unmount())
})

test('focus follows to the parent or a neighbour when its row leaves, only from the tree', async () => {
  setSubAgentsFilter('all')
  const chats = family.map((row) => ({
    ...row,
    parentSessionId: row.parentSessionId === 'root' ? 'focus' : row.parentSessionId,
  }))
  const tree = await mount({ chats }, 'focus')

  await act(() => tree.item('A11').focus())
  await tree.render({ chats: chats.filter((row) => row.sessionId !== 'A11') })
  assert.equal(tree.focused(), 'A1')
  await act(() => tree.item('B').focus())
  await tree.render({ chats: chats.filter((row) => row.sessionId === 'A') })
  assert.equal(tree.focused(), 'A')
  await tree.render({ chats })
  await act(() => tree.item('B').focus())
  await act(async () => {
    tree.item('B').blur()
    await Promise.resolve()
  })
  await tree.render({ chats: chats.filter((row) => row.sessionId !== 'B') })
  assert.equal(document.activeElement, document.body)
  await tree.close()
})

test('the fold arrow hands focus back to its row, so the arrows keep working', async () => {
  const tree = await mount({ chats: family }, 'root')
  const arrow = () => tree.item('A').previousElementSibling as HTMLButtonElement

  await act(() => tree.item('A11').focus())
  await act(() => {
    arrow().focus()
    arrow().click()
  })
  assert.equal(tree.focused(), 'A')
  await tree.press('ArrowRight')
  assert.equal(tree.names().includes('A1'), true)
  await tree.close()
})

test('Alt, Ctrl and Meta with an arrow are left to the system', async () => {
  const tree = await mount({ chats: family }, 'root')

  await act(() => tree.item('A').focus())
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey']) {
    const event = new dom.KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
      [modifier]: true,
    }) as unknown as KeyboardEvent

    await act(() => {
      document.activeElement?.dispatchEvent(event)
    })
    assert.equal(event.defaultPrevented, false, modifier)
    assert.equal(tree.focused(), 'A', modifier)
  }
  await tree.close()
})

test('the indent stops growing at level 6 while the level stays true', async () => {
  const chain = Array.from({ length: 10 }, (_, i) =>
    chat(`d${String(i + 1)}`, i === 0 ? 'deep' : `d${String(i)}`),
  )
  const tree = await mount({ chats: chain }, 'deep')
  const indent = (title: string) => tree.item(title).parentElement!.style.paddingInlineStart

  assert.equal(indent('d6'), '90px')
  assert.equal(indent('d10'), '90px')
  assert.equal(tree.item('d10').getAttribute('aria-level'), '10')
  await tree.close()
})

test('a branch waiting for you comes first, and the button says when one is still cut off', async () => {
  setSubAgentsFilter('all')
  const asks = {
    inputRequests: [
      { id: 'q', category: 'preference', question: '?', askedAt: 'x', status: 'open' },
    ],
  } as Partial<AgentConversation>
  const calm = Array.from({ length: 12 }, (_, i) => chat(`c${String(i)}`, 'cut'))
  const late = [chat('p', 'cut'), { ...chat('k', 'p'), ...asks }]
  const tree = await mount({ chats: [...calm, ...late] }, 'cut')
  const more = () =>
    [...tree.node.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Show'))!

  assert.deepEqual(tree.names().slice(0, 2), ['p', 'k'])
  assert.equal(more().textContent, 'Show 4 more')
  await tree.close()
  const many = Array.from({ length: 12 }, (_, i) => ({ ...chat(`w${String(i)}`, 'full'), ...asks }))
  const full = await mount({ chats: many }, 'full')

  assert.ok(full.node.textContent?.includes('Show 2 more · Waiting for you'))
  await full.close()
})
