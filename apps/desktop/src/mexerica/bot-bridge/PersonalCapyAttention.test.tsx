import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { Captain, Front } from './personal-capy-queries'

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
const { capyConnectionState, selectCaptain } = await import('./personal-capy-session')

const revision = 'd'.repeat(64)
const captain: Captain = {
  id: 'jam_orchard',
  name: 'Orchard',
  projectId: 'orchard',
  status: 'waiting',
  description: '',
}
const task = (id: string, title: string, extra: Partial<Front>): Front => ({
  id,
  title,
  status: 'waiting',
  ...extra,
})
const stock = task('front_stock', 'Count stock', {
  needsYou: true,
  ask: { kind: 'conversation', text: 'Which shelf goes first?' },
})
const access = task('front_access', 'Open the shop', { needsYou: true })

type Server = { captain: Captain; crew: Front[]; denied?: boolean; asked: string[] }

function bridge(server: Server) {
  return async (_team: string, op: BridgeOp) => {
    server.asked.push(op.kind)
    if (server.denied)
      throw new Error('__ATLAS_API_ERROR__{"message":"No","code":"agent_unauthorized"}')
    if (op.kind === 'capabilities') return { personalCapy: 3 }
    if (op.kind === 'capy-history')
      return { captain: server.captain, items: [], cursor: null, beforeCursor: null }
    if (op.kind === 'capy-crew') return { items: server.crew, more: false }
    const items = [server.captain]

    return { connected: true, revision, items, chosen: items, cursor: null }
  }
}

async function mount(element: () => Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 4; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }
  const render = async (next = element) => {
    await act(async () => {
      root.render(next())
    })
    await wait()
  }
  const poll = async () => {
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await wait()
  }
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text))
  const press = async (text: string) => {
    const found = button(text)

    assert(found, text)
    // A native button in the tab order: Enter and Space click it.
    assert.notEqual(found.getAttribute('tabindex'), '-1')
    found.focus()
    assert.equal(dom.document.activeElement, found)
    await act(() => found.click())
    await wait()
  }
  const status = () => container.querySelector('[role="status"]')
  const close = async () => {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }

  await render()

  return { container, render, poll, button, press, status, close, wait }
}

const scope = () => ({
  teamId: 'team-attention',
  userId: 'user',
  epoch: 1,
  connectionVersion: capyConnectionState().version,
})
const conversation = (current: Captain, rev = revision) =>
  createElement(CapyHistory, {
    key: `${rev}:${current.id}`,
    scope: scope(),
    captain: current,
    revision: rev,
  })

async function open(server: Server) {
  Object.assign(dom, { api: { mexericaBotBridge: bridge(server) } })

  return mount(() => conversation(server.captain))
}

test('two tasks waiting for different things are listed, and a resolved one leaves', async () => {
  const server: Server = {
    captain: { ...captain, needsYou: false, crewNeedsYou: 2 },
    crew: [stock, access],
    asked: [],
  }
  const page = await open(server)

  try {
    assert.equal(page.status()?.textContent, '2 jobs need you')
    assert.match(page.button('Count stock')!.textContent, /Which shelf goes first\?/)
    // Without a kind or a reason from Capy, nothing is claimed about an answer.
    assert.match(page.button('Open the shop')!.textContent, /Needs you/)
    assert.equal(page.button('Count stock')!.getAttribute('aria-expanded'), 'false')
    await page.press('Count stock')
    assert.equal(page.button('Count stock')!.getAttribute('aria-expanded'), 'true')
    assert.match(page.container.textContent, /Open this job in Capy to answer\./)
    server.captain = { ...server.captain, crewNeedsYou: 1 }
    server.crew = [{ ...stock, needsYou: false }, access]
    await page.poll()
    assert.equal(page.status()?.textContent, '1 job needs you')
    assert.equal(page.button('Count stock'), undefined)
    assert(page.button('Open the shop'))
    server.captain = { ...server.captain, crewNeedsYou: 0 }
    server.crew = [
      { ...stock, needsYou: false },
      { ...access, needsYou: false },
    ]
    await page.poll()
    assert.equal(page.status()?.textContent, 'Its jobs are still open')
    assert.equal(page.container.querySelector('ul'), null)
  } finally {
    await page.close()
  }
})

test('the Captain needing the person shows the reason, focuses the message box and stays quiet', async () => {
  const server: Server = {
    captain: { ...captain, needsYou: true, ask: { kind: 'conversation' } },
    crew: [],
    asked: [],
  }
  const page = await open(server)

  try {
    assert.equal(page.status()?.textContent, 'Needs youWaiting for your answer')
    assert.equal(server.asked.includes('capy-crew'), false)
    await page.press('Reply')
    assert.equal(dom.document.activeElement, page.container.querySelector('textarea'))
    let changes = 0
    const observer = new dom.MutationObserver((records) => {
      changes += records.length
    })

    observer.observe(page.status() as never, {
      subtree: true,
      childList: true,
      characterData: true,
    })
    const region = page.status()

    await page.poll()
    await page.poll()
    await Bun.sleep(5)
    assert.equal(page.status(), region)
    assert.equal(changes, 0)
    observer.disconnect()
    server.captain = { ...captain, status: 'idle', needsYou: false }
    await page.poll()
    assert.equal(page.status()?.textContent, '')
    assert.equal(page.button('Reply'), undefined)
  } finally {
    await page.close()
  }
})

test('revoked access removes who was waiting', async () => {
  const server: Server = {
    captain: { ...captain, needsYou: false, crewNeedsYou: 1 },
    crew: [stock],
    asked: [],
  }
  const page = await open(server)

  try {
    assert.match(page.container.textContent, /Count stock/)
    server.denied = true
    await page.poll()
    assert.doesNotMatch(page.container.textContent, /Count stock|needs you|shelf/)
    assert.match(page.container.textContent, /No access/)
  } finally {
    await page.close()
  }
})

test('a late answer for another Captain or an earlier connection never comes back', async () => {
  const late: (() => void)[] = []
  const harbor: Captain = { ...captain, id: 'jam_harbor', name: 'Harbor', needsYou: false }
  const orchard: Captain = { ...captain, needsYou: false, crewNeedsYou: 1 }

  Object.assign(dom, {
    api: {
      mexericaBotBridge: async (_team: string, op: BridgeOp) => {
        if (op.kind === 'capy-history')
          return {
            captain: op.captain === orchard.id && op.revision === revision ? orchard : harbor,
            items: [],
            cursor: null,
            beforeCursor: null,
          }
        assert.equal(op.kind, 'capy-crew')
        if (op.captain !== orchard.id || op.revision !== revision) return { items: [], more: false }

        return new Promise((resolve) => late.push(() => resolve({ items: [stock], more: false })))
      },
    },
  })
  const page = await mount(() => conversation(orchard))

  try {
    assert.equal(late.length, 1)
    for (const [next, rev] of [
      [harbor, revision],
      [orchard, 'e'.repeat(64)],
    ] as const) {
      await page.render(() => conversation(next, rev))
      await act(async () => late.forEach((answer) => answer()))
      await page.wait()
      assert.doesNotMatch(page.container.textContent, /Count stock|needs you/)
    }
  } finally {
    await page.close()
  }
})

test('the sidebar and the task list mark who needs the person, by name and not only by color', async () => {
  const server: Server = {
    captain: { ...captain, needsYou: false, crewNeedsYou: 2 },
    crew: [stock, { ...access, needsYou: false }],
    asked: [],
  }

  for (const tasks of [false, true]) {
    const teamId = `team-marks-${tasks}`

    Object.assign(dom, {
      api: {
        mexericaSharedTaskEpoch: async () => 1,
        onMexericaSharedTaskScope: () => () => {},
        mexericaBotBridge: bridge(server),
      },
    })
    selectCaptain(`${teamId}:user:1:${revision}`, captain.id, true)
    const page = await mount(() =>
      createElement(
        CurrentUserContext.Provider,
        { value: { id: 'user' } as never },
        createElement(PersonalCapy, { teamId, tasks }),
      ),
    )
    const mark = (text: string) =>
      page.button(text)!.querySelector('[role="img"]')?.getAttribute('aria-label')

    try {
      assert.equal(mark('Orchard'), tasks ? '2 jobs need you · Waiting' : '2 jobs need you')
      assert.equal(page.status(), null)
      if (tasks) {
        await page.press('Orchard')
        assert.equal(mark('Count stock'), 'Needs you · Waiting')
        assert.equal(mark('Open the shop'), 'Waiting')
      }
    } finally {
      await page.close()
    }
  }
})

test('an older server shows the plain state and reads nothing more', async () => {
  const server: Server = { captain, crew: [stock], asked: [] }
  const page = await open(server)

  try {
    assert.equal(page.status()?.textContent, '')
    assert.equal(page.container.querySelector('[role="img"]'), null)
    assert.match(page.container.textContent, /Waiting/)
    // The conversation also asks what the server offers, to show delivered files.
    assert.deepEqual(
      [...new Set(server.asked)].filter((kind) => kind !== 'capabilities'),
      ['capy-history'],
    )
  } finally {
    await page.close()
  }
})
