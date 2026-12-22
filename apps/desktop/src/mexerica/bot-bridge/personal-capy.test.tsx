import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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
    assert.match(container.textContent, /Try again/)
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
        root.render(
          createElement(
            CurrentUserContext.Provider,
            { value: { id: 'user' } as never },
            createElement(PersonalCapy, { teamId, tasks }),
          ),
        )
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
