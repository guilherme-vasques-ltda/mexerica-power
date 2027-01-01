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
const { CapyHistory } = await import('./PersonalCapyDetails')
const { PersonalCapy } = await import('./PersonalCapy')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const session = await import('./personal-capy-session')

const revision = 'f'.repeat(64)
const captain: Captain = {
  id: 'jam_orchard',
  name: 'Orchard',
  projectId: 'orchard',
  status: 'waiting',
  description: '',
  needsYou: true,
  ask: { kind: 'conversation', text: 'Which shelf goes first?' },
}
const front = { id: 'front_stock', title: 'Count stock', status: 'waiting', needsYou: true }
const error = (code: string, reason: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'No', details: { reason } })}`)
const unreachable = () => error('bridge_temporary', 'unreachable')

type Server = { fails?: Error; revision: string }

function api(server: Server) {
  return {
    mexericaSharedTaskEpoch: async () => 1,
    onMexericaSharedTaskScope: () => () => {},
    mexericaBotBridge: async (_team: string, op: BridgeOp) => {
      if (op.kind === 'capabilities') return { personalCapy: 3 }
      if (server.fails) throw server.fails
      if (op.kind === 'capy-history')
        return { captain, items: [], cursor: null, beforeCursor: null }
      if (op.kind === 'capy-crew') return { items: [front], more: false }

      return {
        connected: true,
        revision: server.revision,
        items: [captain],
        chosen: [captain],
        cursor: null,
      }
    },
  }
}

async function mount(element: Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }

  await act(async () => {
    root.render(element)
  })
  await wait()

  return {
    container,
    wait,
    text: () => container.textContent,
    poll: async () => {
      await act(async () => {
        await queryClient.invalidateQueries()
      })
      await wait()
    },
    row: (title: string) =>
      [...container.querySelectorAll('button')].find((item) => item.textContent.includes(title)),
    close: async () => {
      await act(() => root.unmount())
      queryClient.clear()
      container.remove()
    },
  }
}

const mark = (row: { querySelector: (s: string) => unknown } | undefined) => {
  const found = row?.querySelector('[role="img"]') as
    { getAttribute: (name: string) => string | null; innerHTML: string } | null | undefined

  return found && { label: found.getAttribute('aria-label'), shape: found.innerHTML, found }
}

async function sidebar(teamId: string, server: Server, tasks = false) {
  Object.assign(dom, { api: api(server) })
  session.selectCaptain(`${teamId}:user:1:${revision}`, captain.id, true)

  return mount(
    createElement(
      CurrentUserContext.Provider,
      { value: { id: 'user' } as never },
      createElement(PersonalCapy, { teamId, tasks }),
    ),
  )
}

async function conversation(server: Server) {
  Object.assign(dom, { api: api(server) })
  const scope = {
    teamId: 'team-stale-page',
    userId: 'user',
    epoch: 1,
    connectionVersion: session.capyConnectionState().version,
  }

  return mount(createElement(CapyHistory, { scope, captain, revision }))
}

test('the page keeps what it knew while its history is stale, and drops the mark on recovery', async () => {
  const server: Server = { revision }
  const page = await conversation(server)

  try {
    assert.match(page.text(), /Needs you.*Which shelf goes first\?/)
    server.fails = unreachable()
    await page.poll()
    assert.match(page.text(), /Needs you.*Which shelf goes first\?/)
    assert.match(page.text(), /Not updated · Last updated/)
    assert(page.row('Reply'))
    assert.equal(page.text().split('Could not reach Capy.').length, 2)
    delete server.fails
    await page.poll()
    assert.match(page.text(), /Needs you.*Which shelf goes first\?/)
  } finally {
    await page.close()
  }
})

for (const [name, reason] of [
  ['revoked access', 'no_access'],
  ['a replaced connection', 'connection_changed'],
] as const) {
  test(`${name} removes who was waited for, on the page and in the sidebar`, async () => {
    for (const open of [conversation, (server: Server) => sidebar(`team-${reason}`, server)]) {
      const server: Server = { revision }
      const page = await open(server)

      try {
        assert.match(page.container.innerHTML, /Needs you/)
        server.fails = error('agent_unauthorized', reason)
        await page.poll()
        assert.doesNotMatch(page.container.innerHTML, /Needs you|Not updated|shelf/)
      } finally {
        await page.close()
      }
    }
  })
}

test('a stale sidebar row swaps the hand for its own mark with the last time, until a success', async () => {
  const server: Server = { revision }
  const page = await sidebar('team-stale-sidebar', server)

  try {
    const hand = mark(page.row('Orchard'))

    assert.equal(hand?.label, 'Needs you')
    server.fails = unreachable()
    await page.poll()
    const stale = mark(page.row('Orchard'))

    assert.equal(stale?.label, 'Not updated')
    assert.notEqual(stale.shape, hand.shape)
    assert.match(stale.found.getAttribute('title')!, /^Not updated · Last updated .+/)
    assert.match(page.row('Orchard')!.getAttribute('title')!, /Orchard · Not updated · Last/)
    delete server.fails
    await page.poll()
    assert.deepEqual(mark(page.row('Orchard'))?.label, 'Needs you')
    assert.equal(page.row('Orchard')!.getAttribute('title'), 'Orchard')
  } finally {
    await page.close()
  }
})

test('the Captain and task rows in Jobs go stale with their own reads and recover', async () => {
  const server: Server = { revision }
  const page = await sidebar('team-stale-jobs', server, true)

  try {
    await act(() => page.row('Orchard')!.click())
    await page.wait()
    const labels = () => ['Orchard', 'Count stock'].map((title) => mark(page.row(title))?.label)

    const fresh = ['Needs you · Waiting', 'Needs you · Waiting']

    assert.deepEqual(labels(), fresh)
    server.fails = unreachable()
    await page.poll()
    assert.deepEqual(labels(), ['Not updated · Waiting', 'Not updated · Waiting'])
    delete server.fails
    await page.poll()
    assert.deepEqual(labels(), fresh)
  } finally {
    await page.close()
  }
})
