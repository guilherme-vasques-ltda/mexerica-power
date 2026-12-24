import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { Captain } from './personal-capy-queries'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')
const { createRoot } = await import('react-dom/client')
const { timeoutManager } = await import('@tanstack/react-query')
const polls = new Map<ReturnType<typeof setInterval>, () => void>()

timeoutManager.setTimeoutProvider({
  setTimeout,
  clearTimeout,
  setInterval: (callback, delay) => {
    const timer = setInterval(callback, delay)

    polls.set(timer, callback)

    return timer
  },
  clearInterval: (timer) => {
    polls.delete(timer)
    clearInterval(timer)
  },
})

const { CapyHistory } = await import('./PersonalCapyDetails')
const { PersonalCapy } = await import('./PersonalCapy')
const { CapyCaptainPage } = await import('./CapyCaptainPage')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { capyConnectionState, duringCapyConnectionChange, selectCaptain } =
  await import('./personal-capy-session')
const apiError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'Failure' })}`)
const captain: Captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'working',
  description: '',
}

/** The sidebar next to the main area, as the shell shows them. */
function Shell({ teamId, tasks }: { teamId: string; tasks?: boolean }) {
  const [current, setCurrent] = useState(false)

  return createElement(
    CurrentUserContext.Provider,
    { value: { id: 'user' } as never },
    createElement(PersonalCapy, { teamId, tasks, current, onOpen: () => setCurrent(true) }),
    current ? createElement('main', null, createElement(CapyCaptainPage, { teamId })) : null,
  )
}

test('an uncertain send is retried manually, once, without an optimistic message or a saved draft', async () => {
  const scope = {
    teamId: 'team',
    userId: 'user',
    epoch: 1,
    connectionVersion: capyConnectionState().version,
  }
  const attempts: string[] = []
  const items: unknown[] = []
  let revoked = false

  Object.assign(dom, {
    api: {
      mexericaBotBridge: async (_team: string, op: BridgeOp) => {
        if (revoked) throw apiError('agent_unauthorized')
        if (op.kind === 'capy-history')
          return { captain, items: [...items], cursor: null, beforeCursor: null }
        assert.equal(op.kind, 'capy-send')
        assert.equal(op.captain, captain.id)
        assert.equal(op.text, 'Check stock')
        attempts.push(op.clientKey)
        if (attempts.length === 1) throw new Error('No confirmation')

        return { id: 'sent', deduped: true }
      },
    },
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const flush = () =>
    act(async () => {
      await Bun.sleep(15)
    })
  const refresh = async () => {
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await flush()
  }

  try {
    await act(() =>
      root.render(createElement(CapyHistory, { scope, captain, revision: 'a'.repeat(64) })),
    )
    await flush()
    const input = container.querySelector('textarea')
    const form = container.querySelector('form')

    assert(input && form)
    assert.equal(container.querySelector('select'), null)
    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        'Check stock',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    const submit = () =>
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))

    await act(async () => {
      submit()
      submit()
      await Bun.sleep(0)
    })
    await flush()
    assert.equal(attempts.length, 1)
    assert.equal(input.value, 'Check stock')
    assert.equal(
      form.querySelector('button[type="submit"]')?.getAttribute('aria-label'),
      'Try again',
    )
    assert.match(container.querySelector('[role="alert"]')?.textContent ?? '', /Could not confirm/)
    await act(async () => {
      submit()
      await Bun.sleep(0)
    })
    await flush()
    assert.equal(attempts.length, 2)
    assert.equal(attempts[0], attempts[1])
    assert.equal(input.value, '')
    assert.match(container.textContent, /Queued/)
    assert.equal(container.querySelectorAll('li').length, 0)
    items.push(
      { id: 'sent', source: 'user', text: 'Check stock' },
      { id: 'reply', source: 'assistant', text: 'All set' },
    )
    await refresh()
    assert.equal(container.querySelectorAll('li').length, 2)
    assert.doesNotMatch(container.textContent, /Queued/)
    const firstPage = items.splice(
      0,
      2,
      ...Array.from({ length: 40 }, (_, i) => ({
        id: `later-${i}`,
        source: 'assistant',
        text: `Update ${i}`,
      })),
    )

    await refresh()
    assert.doesNotMatch(container.textContent, /Queued/)
    await act(() => root.render(null))
    await flush()
    await act(() =>
      root.render(createElement(CapyHistory, { scope, captain, revision: 'a'.repeat(64) })),
    )
    await flush()
    assert.equal(container.querySelectorAll('li').length, 40)
    assert.doesNotMatch(container.textContent, /Queued/)
    items.splice(0, items.length, ...firstPage)
    await refresh()
    assert.match(container.textContent, /All set/)
    revoked = true
    await refresh()
    assert.equal(container.querySelector('textarea'), null)
    assert.doesNotMatch(container.textContent, /Check stock|All set/)
    assert.doesNotMatch(
      JSON.stringify([dom.localStorage, dom.sessionStorage]),
      /Check stock|All set/,
    )
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
})

for (const failure of [
  'capabilities',
  'catalog',
  'chosen',
  'history',
  'missing',
  'legacy',
  'offline',
  'replacement',
  'revoked',
]) {
  test(`personal Capy handles ${failure} without losing a draft or duplicating an uncertain send`, async () => {
    const revision = 'b'.repeat(64)
    const teamId = `team-${failure}`
    const accepted = new Set<string>()
    const attempts: string[] = []
    let temporary = false
    let denied = false
    let discoveries = 0

    Object.assign(dom, {
      api: {
        mexericaSharedTaskEpoch: async () => 1,
        onMexericaSharedTaskScope: () => () => {},
        mexericaBotBridge: async (_team: string, op: BridgeOp) => {
          if (op.kind === 'capabilities') {
            discoveries++
            if (failure === 'legacy') return { personalCapy: 2 }
            if (failure === 'offline' && discoveries === 1) throw new Error('Offline')
          }
          if (failure === 'missing') throw new Error('HTTP 404')
          if (failure === 'revoked' && op.kind === 'capy-captains')
            throw apiError('agent_unauthorized')
          if (op.kind === 'capy-send') {
            attempts.push(op.clientKey)
            accepted.add(op.clientKey)
            if (attempts.length === 1) throw new Error('Network timeout')

            return { id: 'sent', deduped: true }
          }
          const source =
            op.kind === 'capy-captains'
              ? op.pinned
                ? 'chosen'
                : 'catalog'
              : op.kind === 'capy-history'
                ? 'history'
                : 'capabilities'

          if (source === failure && denied) throw apiError('bridge_unavailable')
          if (source === failure && temporary)
            throw failure === 'capabilities'
              ? new Error('fetch failed')
              : apiError('bridge_temporary')
          if (op.kind === 'capabilities') return { personalCapy: 3 }
          if (op.kind === 'capy-history')
            return { captain, items: [], cursor: null, beforeCursor: null }

          return { revision, connected: true, items: [captain], chosen: [captain], cursor: null }
        },
      },
    })
    selectCaptain(`${teamId}:user:1:${revision}`, captain.id, true)
    const container = dom.document.createElement('div')

    dom.document.body.append(container)
    const root = createRoot(container as unknown as HTMLElement)
    const wait = async () => {
      for (let i = 0; i < 4; i++)
        await act(async () => {
          await Bun.sleep(8)
        })
    }
    const show = async (tasks = false) => {
      await act(async () => {
        root.render(createElement(Shell, { teamId, tasks }))
      })
      await wait()
    }
    const refresh = async () => {
      await act(async () => {
        await queryClient.invalidateQueries()
      })
      await wait()
    }
    const input = () => dom.document.querySelector('textarea')
    const open = async () => {
      const button = [...container.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Orchard'),
      )

      assert(button)
      await act(() => button.click())
      await wait()
      assert(input())
    }
    const submit = async () => {
      await act(() => {
        dom.document
          .querySelector('form')!
          .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
      })
      await wait()
    }

    try {
      await show()
      if (failure === 'missing' || failure === 'legacy') {
        assert.equal(container.textContent, '')
        await show(true)
        assert.equal(container.textContent, '')
        assert.equal(polls.size, 0)

        return
      }
      if (failure === 'revoked') {
        assert.match(container.textContent, /No access/)
        assert.match(container.textContent, /Manage/)
        assert.doesNotMatch(container.textContent, /Orchard|Failure/)
        await show(true)
        assert.match(container.textContent, /No access/)
        assert.match(container.textContent, /Manage/)

        return
      }
      if (failure === 'offline') {
        assert.equal(container.textContent, '')
        const tick = async () => {
          await act(() => {
            Array.from(polls.values()).forEach((poll) => poll())
          })
          await wait()
        }

        await tick()
        assert.match(container.textContent, /Orchard/)
        await tick()
        assert.equal(discoveries, 2)

        return
      }
      await open()
      await act(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
          input(),
          'Approve the order',
        )
        input()!.dispatchEvent(new dom.Event('input', { bubbles: true }))
      })
      temporary = true
      await refresh()
      assert.equal(input()?.value, 'Approve the order')
      await submit()
      await refresh()
      assert.equal(input()?.value, 'Approve the order')
      assert.match(dom.document.body.textContent, /Could not confirm/)
      temporary = false
      await act(() => root.render(null))
      await wait()
      if (failure === 'replacement')
        await assert.rejects(
          duringCapyConnectionChange(() => Promise.reject(apiError('agent_unauthorized'))),
        )
      await show()
      await open()
      assert.equal(input()?.value, 'Approve the order')
      assert.match(dom.document.body.textContent, /Could not confirm/)
      await submit()
      assert.equal(attempts.length, 2)
      assert.equal(accepted.size, 1)
      assert.equal(input()?.value, '')
      if (failure === 'replacement') {
        assert.match(dom.document.body.textContent, /Queued/)
        await act(() => root.render(null))
        await wait()
        await show()
        await open()
        assert.doesNotMatch(dom.document.body.textContent, /Queued/)

        return
      }
      denied = true
      await refresh()
      assert.equal(input(), null)
      denied = false
      temporary = true
      await refresh()
      assert.equal(input(), null)
    } finally {
      await act(() => root.unmount())
      queryClient.clear()
      container.remove()
    }
  })
}

type Mounted = {
  container: ReturnType<typeof dom.document.createElement>
  wait: () => Promise<void>
  click: (element: unknown) => Promise<void>
  button: (text: string) => ReturnType<typeof dom.document.querySelector>
}

async function inShell(
  teamId: string,
  tasks: boolean,
  bridge: (op: BridgeOp) => unknown,
  chosen: string[],
  run: (mounted: Mounted) => Promise<void>,
) {
  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) =>
        op.kind === 'capabilities' ? { personalCapy: 3 } : bridge(op),
    },
  })
  for (const id of chosen) selectCaptain(`${teamId}:user:1:${'c'.repeat(64)}`, id, true)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }
  const click = async (element: unknown) => {
    assert(element)
    await act(() => (element as { click: () => void }).click())
    await wait()
  }
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text)) ?? null

  try {
    await act(async () => {
      root.render(createElement(Shell, { teamId, tasks }))
    })
    await wait()
    await run({ container, wait, click, button })
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
}

const listing = (items: Captain[]) => ({
  revision: 'c'.repeat(64),
  connected: true,
  items,
  chosen: items,
  cursor: null,
})

test('each Captain opens as its own formatted conversation, without loading what a message points to', async () => {
  const orchard: Captain = { ...captain, face: { emoji: '🍊', background: '#2255aa' } }
  const harbor: Captain = { ...captain, id: 'jam_harbor', name: 'Harbor' }
  const reply = [
    'This is **bold**, with a [guide](https://example.com/guide) and `npm test`.',
    '',
    '- first item',
    '- second item',
    '',
    '![chart](https://images.example.com/chart.png)',
    '',
    '<img src="https://images.example.com/raw.png">',
    '',
    '```mermaid',
    'graph TD',
    '  A["<img src=\'https://images.example.com/diagram.png\'>"] --> B',
    '```',
  ].join('\n')
  const typed = 'First line\nSecond line'

  await inShell(
    'team-format',
    false,
    (op) => {
      if (op.kind === 'capy-captains') return listing([orchard, harbor])
      assert.equal(op.kind, 'capy-history')
      const current = op.captain === orchard.id ? orchard : harbor

      return {
        captain: current,
        items: [
          { id: `${current.id}-mine`, source: 'user', text: typed },
          {
            id: `${current.id}-reply`,
            source: 'assistant',
            text: current === orchard ? reply : 'Harbor only',
          },
        ],
        cursor: null,
        beforeCursor: null,
      }
    },
    [orchard.id, harbor.id],
    async ({ container, wait, click, button }) => {
      const main = () => container.querySelector('main')!
      const type = async (text: string) => {
        const input = main().querySelector('textarea')!

        await act(() => {
          Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
            input,
            text,
          )
          input.dispatchEvent(new dom.Event('input', { bubbles: true }))
        })
      }

      assert.doesNotMatch(container.textContent, /Personal/)
      assert.equal(container.querySelector('main'), null)
      await click(button('Orchard'))
      assert.equal(dom.document.querySelector('[role="dialog"]'), null)
      assert.equal(button('Orchard')?.getAttribute('aria-current'), 'page')
      assert.equal(button('Harbor')?.getAttribute('aria-current'), null)
      assert.match(button('Orchard')!.textContent, /🍊/)
      assert.doesNotMatch(button('Harbor')!.textContent, /🍊/)
      assert.match(main().textContent, /This is bold, with a guide/)
      assert.doesNotMatch(main().textContent, /\*\*/)
      assert.equal(main().querySelector('[data-streamdown="strong"]')?.textContent, 'bold')
      assert.equal(main().querySelector('a')?.getAttribute('href'), 'https://example.com/guide')
      assert.equal(main().querySelector('code')?.textContent, 'npm test')
      assert.equal(main().querySelectorAll('ul li').length, 2)
      assert.equal(main().querySelector('img[src*="images.example.com"]'), null)
      assert.match(main().textContent, /Click to load image from images\.example\.com/)
      // A diagram draws outside images on its own, so here it stays a code block.
      await wait()
      await wait()
      assert.equal(Boolean(main().querySelector('[data-streamdown^="mermaid"]')), false)
      assert.match(main().textContent, /graph TD/)
      assert.match(main().querySelector('.user-message-bubble')!.innerHTML, /whitespace-pre-wrap/)
      assert.equal(main().querySelector('h2')?.textContent, 'Orchard')
      await type('For the orchard')
      await click(button('Harbor'))
      assert.equal(button('Harbor')?.getAttribute('aria-current'), 'page')
      assert.match(main().textContent, /Harbor only/)
      assert.doesNotMatch(main().textContent, /bold|🍊/)
      assert.equal(main().querySelector('textarea')?.value, '')
      await click(button('Orchard'))
      assert.doesNotMatch(main().textContent, /Harbor only/)
      assert.equal(main().querySelector('textarea')?.value, 'For the orchard')
    },
  )
})

test('the main area asks for a Captain when none was chosen', async () => {
  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) =>
        op.kind === 'capabilities' ? { personalCapy: 3 } : listing([captain]),
    },
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'user' } as never },
          createElement(CapyCaptainPage, { teamId: 'team-none' }),
        ),
      )
    })
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
    assert.match(container.textContent, /Choose a Captain in the sidebar/)
    assert.equal(container.querySelector('textarea'), null)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
})

test('the task list keeps the order, names each state and only offers to expand what has children', async () => {
  const fronts = [
    {
      id: 'front_many',
      title: 'A very long task title that has to stay on one line',
      status: 'working',
    },
    { id: 'front_none', title: 'Second task', status: 'waiting' },
    { id: 'front_done', title: 'Third task', status: 'failed' },
  ] as const
  const asked: string[] = []

  await inShell(
    'team-crew',
    true,
    (op) => {
      if (op.kind === 'capy-captains') return listing([captain])
      if (op.kind === 'capy-crew') return { items: fronts, more: false }
      assert.equal(op.kind, 'capy-subagents')
      asked.push(op.thread)

      return {
        items:
          op.thread === 'front_many'
            ? [{ id: 'sub', path: '1.1', title: 'Helper', status: 'done' }]
            : [],
        cursor: null,
      }
    },
    [captain.id],
    async ({ container, click, button }) => {
      const arrow = (title: string) => button(title)!.querySelector('[data-expand]')

      assert.equal(button('Orchard')!.getAttribute('aria-expanded'), 'false')
      await click(button('Orchard'))
      const rows = [...container.querySelectorAll('button')].slice(1)

      assert.deepEqual(
        rows.map((row) => row.querySelector('bdi')?.textContent),
        fronts.map((front) => front.title),
      )
      assert.deepEqual(
        rows.map((row) => row.querySelector('[role="img"]')?.getAttribute('aria-label')),
        ['Working', 'Waiting', 'Failed'],
      )
      // Each state has its own shape, not only its own color.
      assert.equal(
        new Set(rows.map((row) => row.querySelector('[role="img"] svg')!.innerHTML)).size,
        3,
      )
      assert.deepEqual(asked, [])
      assert.match(arrow('Second task')!.getAttribute('class')!, /opacity-0/)
      await click(button('A very long task'))
      assert.match(container.textContent, /1\.1.*Helper/)
      assert.equal(container.querySelector('li [role="img"]')?.getAttribute('aria-label'), 'Done')
      await click(button('A very long task'))
      assert.doesNotMatch(arrow('A very long task')!.getAttribute('class')!, /opacity-0/)
      await click(button('Second task'))
      assert.match(container.textContent, /No jobs to show/)
      assert.equal(arrow('Second task'), null)
      assert.deepEqual(asked, ['front_many', 'front_none'])
    },
  )
})
