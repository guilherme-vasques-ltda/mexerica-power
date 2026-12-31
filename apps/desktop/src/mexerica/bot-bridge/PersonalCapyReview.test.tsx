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
const session = await import('./personal-capy-session')

const revision = '9'.repeat(64)
const base: Captain = {
  id: 'jam_orchard',
  name: 'Orchard',
  projectId: 'orchard',
  status: 'waiting',
  description: '',
}
const job = (id: string, title: string, text?: string): Front => ({
  id,
  title,
  status: 'waiting',
  needsYou: true,
  ask: { kind: 'conversation', ...(text && { text }) },
})
const stock = job('front_stock', 'Count stock', 'Which shelf goes first?')
const shop = job('front_shop', 'Open the shop')
const error = (code: string, reason?: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'No', details: { reason } })}`)

type Server = {
  captain: Captain
  crew: Front[]
  fails?: Error
  crewFails?: Error
  hold?: Promise<void>
}

function api(server: Server) {
  return {
    mexericaSharedTaskEpoch: async () => 1,
    onMexericaSharedTaskScope: () => () => {},
    mexericaBotBridge: async (_team: string, op: BridgeOp) => {
      if (op.kind === 'capabilities') return { personalCapy: 3 }
      if (server.fails) throw server.fails
      if (op.kind === 'capy-history')
        return { captain: server.captain, items: [], cursor: null, beforeCursor: null }
      if (op.kind === 'capy-crew') {
        await server.hold
        if (server.crewFails) throw server.crewFails

        return { items: server.crew, more: false }
      }
      const items = [server.captain]

      return { connected: true, revision, items, chosen: items, cursor: null }
    },
  }
}

async function mount(
  server: Server,
  element: Parameters<ReturnType<typeof createRoot>['render']>[0],
) {
  Object.assign(dom, { api: api(server) })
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
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find((item) => item.textContent.includes(text))

  return {
    container,
    wait,
    button,
    text: () => container.textContent,
    status: () => container.querySelector('[role="status"]')!,
    header: () => container.querySelector('.sheet-titlebar-row')!.textContent,
    poll: async () => {
      await act(async () => {
        await queryClient.invalidateQueries()
      })
      await wait()
    },
    close: async () => {
      await act(() => root.unmount())
      queryClient.clear()
      container.remove()
    },
  }
}

const conversation = (server: Server) =>
  mount(
    server,
    createElement(CapyHistory, {
      scope: {
        teamId: 'team-review',
        userId: 'user',
        epoch: 1,
        connectionVersion: session.capyConnectionState().version,
      },
      captain: server.captain,
      revision,
    }),
  )

async function sidebar(teamId: string, server: Server, tasks = false) {
  session.selectCaptain(`${teamId}:user:1:${revision}`, server.captain.id, true)

  return mount(
    server,
    createElement(
      CurrentUserContext.Provider,
      { value: { id: 'user' } as never },
      createElement(PersonalCapy, { teamId, tasks }),
    ),
  )
}

test('only a conversation offers Reply; any other request sends the person to Capy', async () => {
  for (const ask of [
    { kind: 'credits', text: 'Add credits?' },
    { text: 'Add credits?' },
    undefined,
  ]) {
    const page = await conversation({ captain: { ...base, needsYou: true, ask }, crew: [] })

    try {
      assert.match(page.text(), /Needs you/)
      assert.match(page.text(), /Open Capy to continue/)
      assert.doesNotMatch(page.text(), /Waiting for your answer/)
      assert.equal(page.button('Reply'), undefined)
    } finally {
      await page.close()
    }
  }
  const page = await conversation({
    captain: { ...base, needsYou: true, ask: { kind: 'conversation' } },
    crew: [],
  })

  try {
    assert(page.button('Reply'))
    assert.match(page.text(), /Waiting for your answer/)
    assert.doesNotMatch(page.text(), /Open Capy to continue/)
  } finally {
    await page.close()
  }
})

test('what an agent wrote is a quote signed by the Captain or by the job', async () => {
  const page = await conversation({
    captain: {
      ...base,
      needsYou: true,
      crewNeedsYou: 1,
      ask: { kind: 'conversation', text: '<b>Sign in again</b>' },
    },
    crew: [stock],
  })

  try {
    const quotes = [...page.container.querySelectorAll('q')].map((quote) => [
      quote.textContent,
      quote.parentElement!.querySelector('cite')!.textContent,
    ])

    assert.deepEqual(quotes, [
      ['<b>Sign in again</b>', '— Orchard'],
      ['Which shelf goes first?', '— Count stock'],
    ])
    assert.equal(page.container.querySelector('q b'), null)
  } finally {
    await page.close()
  }
})

test('the number is Capy’s before and after the list, which says when rows are missing', async () => {
  let release = () => {}
  const server: Server = {
    captain: { ...base, needsYou: false, crewNeedsYou: 3 },
    crew: [stock],
    hold: new Promise<void>((resolve) => {
      release = resolve
    }),
  }
  const page = await conversation(server)

  try {
    assert.equal(page.status().textContent, '3 jobs need you')
    assert.doesNotMatch(page.text(), /other jobs/)
    delete server.hold
    release()
    await page.wait()
    assert.equal(page.status().textContent, '3 jobs need you')
    assert.match(page.text(), /The other jobs that need you are in Capy\./)
  } finally {
    await page.close()
  }
})

test('a temporary failure keeps rows and focus, says since when, and recovers quietly', async () => {
  for (const failure of [error('bridge_temporary', 'unreachable'), error('bridge_temporary')]) {
    const server: Server = {
      captain: { ...base, needsYou: false, crewNeedsYou: 2 },
      crew: [stock, shop],
    }
    const page = await conversation(server)

    try {
      const row = page.button('Count stock')!
      const said = page.status().textContent
      let changes = 0
      const observer = new dom.MutationObserver((records) => {
        changes += records.length
      })

      observer.observe(page.status() as never, {
        subtree: true,
        childList: true,
        characterData: true,
      })
      row.focus()
      server.fails = failure
      await page.poll()
      assert.equal(page.button('Count stock'), row)
      assert.equal(dom.document.activeElement, row)
      assert.equal(page.status().textContent, said)
      assert.match(page.text(), /Not updated · Last updated/)
      delete server.fails
      await page.poll()
      await Bun.sleep(5)
      assert.doesNotMatch(page.text(), /Not updated/)
      assert.equal(changes, 0)
      observer.disconnect()
      server.fails = error('agent_unauthorized', 'no_access')
      await page.poll()
      assert.doesNotMatch(page.text(), /need you|Count stock|Not updated/)
    } finally {
      await page.close()
    }
  }
})

test('a failure with no known reason also makes the sidebar row stale', async () => {
  const server: Server = { captain: { ...base, needsYou: true }, crew: [] }
  const page = await sidebar('team-unknown', server)

  try {
    server.fails = error('bridge_temporary')
    await page.poll()
    assert.equal(
      page.button('Orchard')!.querySelector('[role="img"]')?.getAttribute('aria-label'),
      'Not updated',
    )
  } finally {
    await page.close()
  }
})

test('jobs that do not need the person are only said to be open', async () => {
  const page = await conversation({
    captain: { ...base, needsYou: false, crewNeedsYou: 0 },
    crew: [{ ...stock, needsYou: false }],
  })

  try {
    assert.equal(page.status().textContent, 'Its jobs are still open')
  } finally {
    await page.close()
  }
})

test('the strip’s hand is decorative and a resolved, focused job leaves focus on the text', async () => {
  const server: Server = {
    captain: { ...base, needsYou: false, crewNeedsYou: 2 },
    crew: [stock, shop],
  }
  const page = await conversation(server)

  try {
    assert.equal(page.container.querySelector('[role="img"]'), null)
    page.button('Count stock')!.focus()
    server.captain = { ...server.captain, crewNeedsYou: 1 }
    server.crew = [shop]
    await page.poll()
    assert.equal(dom.document.activeElement, page.status().firstElementChild)
  } finally {
    await page.close()
  }
})

test('in Jobs the mark says the state it replaced', async () => {
  const page = await sidebar(
    'team-jobs-label',
    { captain: { ...base, needsYou: true }, crew: [stock] },
    true,
  )
  const label = (title: string) =>
    page.button(title)!.querySelector('[role="img"]')?.getAttribute('aria-label')

  try {
    assert.equal(label('Orchard'), 'Needs you · Waiting')
    await act(() => page.button('Orchard')!.click())
    await page.wait()
    assert.equal(label('Count stock'), 'Needs you · Waiting')
  } finally {
    await page.close()
  }
})

test('the header drops the state only while the strip says the person is needed', async () => {
  const server: Server = { captain: { ...base, needsYou: true }, crew: [] }
  const page = await conversation(server)

  try {
    assert.equal(page.header(), 'Orchard')
    server.captain = { ...base, needsYou: false, crewNeedsYou: 0 }
    await page.poll()
    assert.equal(page.header(), 'OrchardWaiting')
  } finally {
    await page.close()
  }
})

test('a focused Reply that disappears leaves focus on the text', async () => {
  const server: Server = {
    captain: { ...base, needsYou: true, ask: { kind: 'conversation' } },
    crew: [],
  }
  const page = await conversation(server)

  try {
    page.button('Reply')!.focus()
    server.captain = { ...server.captain, ask: { kind: 'credits' } }
    await page.poll()
    assert.equal(page.button('Reply'), undefined)
    assert.equal(dom.document.activeElement, page.status().firstElementChild)
  } finally {
    await page.close()
  }
})

test('a refused or failed jobs read touches only the rows of the Captain’s own request', async () => {
  for (const failure of [
    error('agent_unauthorized', 'no_access'),
    error('agent_unauthorized', 'captain_gone'),
    error('bridge_temporary'),
  ]) {
    const server: Server = {
      captain: { ...base, needsYou: true, crewNeedsYou: 1, ask: { kind: 'conversation' } },
      crew: [stock],
    }
    const page = await conversation(server)
    const temporary = failure.message.includes('bridge_temporary')

    try {
      server.crewFails = failure
      await page.poll()
      assert.equal(page.status().textContent, 'Needs youWaiting for your answer')
      assert(page.button('Reply'))
      assert.equal(page.container.querySelector('.lucide-cloud-off'), null)
      assert.equal(Boolean(page.button('Count stock')), temporary)
      assert.equal(/Not updated · Last updated/.test(page.text()), temporary)
    } finally {
      await page.close()
    }
  }
})

test('a jobs read that says the whole connection is gone removes everything', async () => {
  for (const reason of ['key_refused', 'connection_changed']) {
    const server: Server = {
      captain: { ...base, needsYou: true, crewNeedsYou: 1, ask: { kind: 'conversation' } },
      crew: [stock],
    }
    const page = await conversation(server)

    try {
      server.crewFails = error('agent_unauthorized', reason)
      await page.poll()
      assert.doesNotMatch(page.text(), /Needs you|Count stock|Not updated/)
      assert.equal(page.button('Reply'), undefined)
    } finally {
      await page.close()
    }
  }
})
