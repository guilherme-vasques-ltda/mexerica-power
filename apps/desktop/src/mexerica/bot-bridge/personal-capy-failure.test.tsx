import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { CapyHealth } from './personal-capy-health'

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
const { capyReason } = await import('./personal-capy-failure')
const { useCapyHealth } = await import('./personal-capy-health')
const { CapyCaptainPage } = await import('./CapyCaptainPage')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const session = await import('./personal-capy-session')

const secret = `capy_${'F'.repeat(43)}`
const failure = (code: string, reason?: string) =>
  new Error(
    `__ATLAS_API_ERROR__${JSON.stringify({
      code,
      message: `${secret} private words`,
      details: { reason, body: `${secret} private words` },
    })}`,
  )
const captain = {
  id: 'jam_example',
  projectId: 'orchard',
  name: 'Orchard',
  status: 'working' as const,
  description: '',
}
const first = 'a'.repeat(64)
const second = 'b'.repeat(64)
const history = (text: string) => ({
  captain,
  items: [{ id: 'm1', source: 'assistant', text }],
  cursor: null,
  beforeCursor: null,
})
const listing = (revision: string) => ({
  revision,
  connected: true,
  items: [captain],
  chosen: [captain],
  cursor: null,
})

type Answer = (op: BridgeOp) => unknown

async function onPage(
  teamId: string,
  answer: Answer,
  run: (page: {
    text: () => string
    status: () => string[]
    refresh: () => Promise<void>
    wait: () => Promise<void>
    click: (label: string) => Promise<void>
    health: () => CapyHealth
  }) => Promise<void>,
) {
  let health: CapyHealth = {}

  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: async (_team: string, op: BridgeOp) =>
        op.kind === 'capabilities' ? { personalCapy: 3 } : answer(op),
    },
  })
  const id = `${teamId}:user:1:${first}`

  session.selectCaptain(id, captain.id, true)
  session.openCaptain(id, captain.id)

  function Probe() {
    health = useCapyHealth(
      {
        teamId,
        userId: 'user',
        epoch: 1,
        connectionVersion: session.capyConnectionState().version,
      },
      { kind: 'capy-history', captain: captain.id, projectId: captain.projectId, revision: first },
    )

    return null
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }

  try {
    await act(async () => {
      root.render(
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'user' } as never },
          createElement(CapyCaptainPage, { teamId }),
          createElement(Probe),
        ),
      )
    })
    await wait()
    await run({
      text: () => container.textContent,
      status: () =>
        [...container.querySelectorAll('[role="status"]')].map((node) => node.textContent),
      wait,
      refresh: async () => {
        await act(async () => {
          void queryClient.invalidateQueries()
        })
        await wait()
      },
      click: async (label) => {
        const button = [...container.querySelectorAll('button')].find(
          (item) => item.textContent === label,
        )

        assert(button, label)
        await act(() => button.click())
        await wait()
      },
      health: () => health,
    })
    assert.doesNotMatch(container.innerHTML, /private words|capy_F/)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }
}

test('maps each reason, keeps our server apart and ignores what it does not know', () => {
  for (const reason of [
    'key_refused',
    'no_access',
    'captain_gone',
    'connection_changed',
    'rate_limited',
    'unreachable',
  ])
    assert.equal(capyReason(failure('agent_unauthorized', reason)), reason)
  assert.equal(capyReason(failure('agent_unauthorized')), undefined)
  assert.equal(capyReason(failure('agent_unauthorized', 'something_new')), undefined)
  assert.equal(capyReason(new Error('HTTP 429')), 'rate_limited')
  assert.equal(capyReason(new Error('TypeError: fetch failed')), 'server_unreachable')
  assert.equal(capyReason(new Error('HTTP 502')), 'server_unreachable')
  assert.equal(capyReason(new Error('AccountChangedError')), undefined)
})

test('a temporary failure keeps the old messages and the time of the last real read', async () => {
  let fails: Error | undefined

  await onPage(
    'team-temporary',
    (op) => {
      if (op.kind === 'capy-captains') return listing(first)
      if (fails) throw fails

      return history('All set')
    },
    async ({ text, status, refresh, health }) => {
      const read = health().lastSuccessAt

      assert(read)
      for (const [error, words] of [
        [failure('bridge_temporary', 'unreachable'), 'Could not reach Capy.'],
        [failure('bridge_temporary', 'rate_limited'), 'Too many requests.'],
        [new Error('HTTP 429'), 'Too many requests.'],
        [new Error('fetch failed'), 'Could not reach the server.'],
      ] as const) {
        fails = error
        await refresh()
        assert.match(text(), /All set/)
        assert(status().some((line) => line.startsWith(words) && line.includes('Last updated')))
        assert.equal(health().lastSuccessAt, read)
        assert(health().failure)
      }
      fails = undefined
      await refresh()
      assert.doesNotMatch(text(), /Last updated|Could not reach|Too many/)
      assert.equal(health().failure, undefined)
      assert(health().lastSuccessAt! > read)
    },
  )
})

test('a refused key offers a new one, a profile without access says where to check', async () => {
  for (const [reason, words] of [
    ['key_refused', 'Capy did not accept the key. Paste a new key.'],
    ['no_access', 'No access in Capy. Check your access there.'],
    ['captain_gone', 'This Captain is no longer available in Capy. Choose another Captain.'],
  ] as const) {
    let fails = false

    await onPage(
      `team-${reason}`,
      (op) => {
        if (op.kind === 'capy-captains') return listing(first)
        if (fails) throw failure('agent_unauthorized', reason)

        return history('All set')
      },
      async ({ text, refresh }) => {
        fails = true
        await refresh()
        assert(text().includes(words), text())
        assert.match(text(), /Last updated/)
        assert.doesNotMatch(text(), /All set/)
        assert.equal(
          dom.document.querySelector('input[type="password"]') !== null,
          reason === 'key_refused',
        )
        assert.equal(text().includes('Try again'), reason !== 'captain_gone')
      },
    )
  }
})

test('an older server keeps the generic screen, with no time', async () => {
  let fails = false

  await onPage(
    'team-older',
    (op) => {
      if (op.kind === 'capy-captains') return listing(first)
      if (fails) throw failure('agent_unauthorized')

      return history('All set')
    },
    async ({ text, refresh }) => {
      fails = true
      await refresh()
      assert.match(text(), /No access/)
      assert.doesNotMatch(text(), /Last updated|All set/)
    },
  )
})

test('a connection replaced by another window drops the selection and reloads', async () => {
  let revision = first

  await onPage(
    'team-windows',
    (op) => {
      if (op.kind === 'capy-captains') return listing(revision)
      assert.equal(op.kind, 'capy-history')
      if (op.revision !== revision) throw failure('agent_unauthorized', 'connection_changed')

      return history('From the first connection')
    },
    async ({ text, wait, click, health }) => {
      revision = second
      await act(async () => {
        void queryClient.invalidateQueries({
          predicate: (query) => JSON.stringify(query.queryKey).includes('capy-history'),
        })
      })
      await wait()
      assert.match(text(), /The Capy connection changed\. Reload to continue\./)
      assert.doesNotMatch(text(), /From the first connection|Last updated/)
      assert.equal(health().lastSuccessAt, undefined)
      await click('Reload')
      assert.match(text(), /Choose a Captain in the sidebar/)
    },
  )
})

test('an answer that arrives after the connection was replaced here is never shown', async () => {
  let release = (_value: unknown) => {}
  let revision = first

  await onPage(
    'team-flight',
    (op) => {
      if (op.kind === 'capy-captains') return listing(revision)

      return new Promise((resolve) => {
        release = resolve
      })
    },
    async ({ text, wait, health }) => {
      const late = release

      revision = second
      await act(() => session.duringCapyConnectionChange(async () => {}))
      await wait()
      await act(async () => {
        late(history('From the old key'))
      })
      await wait()
      assert.doesNotMatch(text(), /From the old key/)
      assert.match(text(), /Choose a Captain in the sidebar/)
      assert.deepEqual(health(), {})
    },
  )
})
