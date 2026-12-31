import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'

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
const { focusManager, timeoutManager } = await import('@tanstack/react-query')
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

const { CapyCaptainPage } = await import('./CapyCaptainPage')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const session = await import('./personal-capy-session')

const captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'working' as const,
  description: '',
}
const revision = 'a'.repeat(64)
const refusal = (reason: string, code = 'agent_unauthorized') =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'No', details: { reason } })}`)
const history = { captain, items: [], cursor: null, beforeCursor: null }
const listing = (chosen = [captain]) => ({
  revision,
  connected: true,
  items: chosen,
  chosen,
  cursor: null,
})

type Server = {
  history?: Error
  catalog?: Error
  gone?: boolean
  offered?: boolean
  /** While set, reads wait for it, as a slow refetch does. */
  hold?: Promise<void>
}

async function onPage(
  teamId: string,
  server: Server,
  run: (page: {
    text: () => string
    input: () => InstanceType<typeof dom.HTMLInputElement> | null
    type: (value: string) => Promise<void>
    button: (label: string) => boolean
    wait: () => Promise<void>
    refresh: (kind?: string) => Promise<void>
    poll: () => Promise<void>
    refocus: () => Promise<void>
  }) => Promise<void>,
) {
  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) => {
        if (op.kind === 'capabilities') return { personalCapy: server.offered === false ? 2 : 3 }
        await server.hold
        if (op.kind === 'capy-history') {
          if (server.history) throw server.history

          return history
        }
        if (server.catalog) throw server.catalog

        return listing(server.gone ? [] : [captain])
      },
    },
  })
  const id = `${teamId}:user:1:${revision}`

  session.selectCaptain(id, captain.id, true)
  session.openCaptain(id, captain.id)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 5; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }
  const input = () =>
    container.querySelector('input[type="password"]') as unknown as InstanceType<
      typeof dom.HTMLInputElement
    > | null

  try {
    await act(async () => {
      root.render(
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'user' } as never },
          createElement(CapyCaptainPage, { teamId }),
        ),
      )
    })
    await wait()
    await run({
      text: () => container.textContent,
      input,
      wait,
      type: async (value) => {
        await act(() => {
          Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
            input(),
            value,
          )
          input()!.dispatchEvent(new dom.Event('input', { bubbles: true }))
        })
      },
      button: (label) =>
        [...container.querySelectorAll('button')].some((item) => item.textContent === label),
      refresh: async (kind) => {
        await act(async () => {
          void queryClient.invalidateQueries({
            predicate: (query) => !kind || JSON.stringify(query.queryKey).includes(kind),
          })
        })
        await wait()
      },
      poll: async () => {
        await act(async () => {
          Array.from(polls.values()).forEach((tick) => tick())
        })
        await wait()
      },
      refocus: async () => {
        await act(async () => {
          focusManager.setFocused(false)
          focusManager.setFocused(true)
        })
        await wait()
        focusManager.setFocused(undefined)
      },
    })
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
}

test('a momentary refusal recovers by itself, and offers to try again meanwhile', async () => {
  const server: Server = { history: refusal('key_refused') }

  await onPage('team-momentary', server, async ({ input, button, poll, text }) => {
    assert(input())
    assert(button('Try again'))
    delete server.history
    await poll()
    assert.equal(input(), null)
    assert.match(text(), /No messages to show/)
  })
})

test('a pasted key survives a poll, a focus, a slow refetch and a later outage', async () => {
  const server: Server = {
    history: refusal('key_refused'),
    catalog: refusal('key_refused'),
  }

  await onPage('team-pasted', server, async (page) => {
    const { input, type, poll, refocus, refresh, text, wait } = page

    await type('capy_pasted')
    const field = input()

    for (const again of [poll, refocus]) {
      await again()
      assert.equal(input(), field)
      assert.equal(field?.value, 'capy_pasted')
    }
    let release = () => {}

    server.hold = new Promise<void>((resolve) => {
      release = resolve
    })
    await refresh()
    assert.equal(input(), field)
    delete server.hold
    release()
    await wait()
    server.history = refusal('unreachable', 'bridge_temporary')
    server.catalog = server.history
    await refresh()
    assert.equal(input(), field, text())
    assert.equal(field?.value, 'capy_pasted')
    delete server.history
    delete server.catalog
    await refresh()
    assert.equal(input(), null)
  })
})

test('the form stays the same when the refusal moves from the history to the list', async () => {
  const server: Server = {}

  await onPage('team-moving', server, async ({ input, type, refresh }) => {
    server.history = refusal('key_refused')
    await refresh('capy-history')
    await type('capy_pasted')
    const field = input()

    server.catalog = refusal('key_refused')
    await refresh()
    assert.equal(input(), field)
    assert.equal(field?.value, 'capy_pasted')
    await act(() => session.duringCapyConnectionChange(async () => {}))
    delete server.history
    delete server.catalog
  })
})

test('a form that a background read brings up does not take the focus', async () => {
  const server: Server = {}

  await onPage('team-focus', server, async ({ input, poll }) => {
    server.history = refusal('key_refused')
    await poll()
    assert(input())
    assert.notEqual(dom.document.activeElement, input())
  })
})

test('an archived or removed Captain says so instead of no access', async () => {
  await onPage('team-gone', { gone: true }, async ({ text }) => {
    assert.match(text(), /This Captain is no longer available in Capy\. Choose another Captain\./)
    assert.doesNotMatch(text(), /No access/)
  })
  await onPage('team-unoffered', { offered: false }, async ({ text }) => {
    assert.equal(text(), 'No access')
  })
})
