// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, test } from 'bun:test'

const globalWithChrome = globalThis as unknown as { chrome?: unknown }
const previousChrome = globalWithChrome.chrome
let saved: Record<string, unknown>
let kept: Record<string, unknown>
let open: Set<number>
let urls: Map<number, string>
let removed: (id: number, info?: { isWindowClosing: boolean }) => void
let created: (tab: { id: number; pendingUrl?: string }) => void
let updated: (id: number, change: { url?: string }) => void
let replaced: (id: number, previousId: number) => void
let failWrite: boolean
let failRead: boolean
let failTabRead: number | undefined
let writes: number
let moduleIndex = 0

const manager = () =>
  import(`../src/background/tab-manager.ts?test=${++moduleIndex}`) as Promise<
    typeof import('../src/background/tab-manager')
  >

// Chrome 120, the oldest the extension runs on, has no `URL.parse`.
Object.defineProperty(URL, 'parse', { configurable: true, value: undefined })

beforeEach(() => {
  failWrite = false
  failRead = false
  failTabRead = undefined
  writes = 0
  open = new Set([41, 42, 43, 44, 45])
  urls = new Map()
  kept = {}
  saved = {
    'mexerica.managedTabBuckets': {
      visible: { color: 'orange', title: 'Test', tabs: [...open] },
    },
  }
  globalWithChrome.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(kept),
        set: async (updates: Record<string, unknown>) => {
          Object.assign(kept, structuredClone(updates))
        },
      },
      session: {
        get: async () => {
          if (failRead) {
            failRead = false
            throw new Error('Storage temporarily unavailable.')
          }

          return structuredClone(saved)
        },
        set: async (updates: Record<string, unknown>) => {
          writes++
          if (failWrite) throw new Error('Storage failed.')
          Object.assign(saved, structuredClone(updates))
        },
      },
    },
    tabs: {
      get: async (id: number) => {
        if (failTabRead === id) {
          failTabRead = undefined
          throw new Error('Tab metadata temporarily unavailable.')
        }
        if (!open.has(id)) throw new Error(`No tab with id: ${id}.`)

        return { id, title: `Tab ${id}`, url: urls.get(id) ?? 'https://example.com' }
      },
      query: async () =>
        [...open].map((id) => ({ id, url: urls.get(id) ?? 'https://example.com' })),
      remove: async (ids: number[]) => {
        for (const id of ids) open.delete(id)
      },
      onRemoved: {
        addListener: (callback: typeof removed) => {
          removed = callback
        },
      },
      onCreated: {
        addListener: (callback: typeof created) => {
          created = callback
        },
      },
      onReplaced: {
        addListener: (callback: typeof replaced) => {
          replaced = callback
        },
      },
      onUpdated: {
        addListener: (callback: typeof updated) => {
          updated = callback
        },
      },
    },
    windows: { onRemoved: { addListener: () => {} } },
  }
})

afterEach(() => {
  globalWithChrome.chrome = previousChrome
})

test('debugger links survive the worker but store only ids and omit a stopped scope on a shared tab', async () => {
  const original = await manager()

  await original.rememberDebuggerLink(41, 'first-scope')
  await original.rememberDebuggerLink(41, 'second-scope')
  await original.rememberDebuggerLink(42, 'first-scope')
  expect(saved['mexerica.debuggerLinksToRelease']).toEqual([
    [41, 'first-scope'],
    [41, 'second-scope'],
    [42, 'first-scope'],
  ])
  expect(kept).toEqual({})
  const restarted = await manager()

  expect(await restarted.debuggerTabsToRelease('first-scope')).toEqual([41, 42])
  expect(await restarted.canReleaseDebugger(41, 'first-scope')).toBe(false)
  expect(await restarted.debuggerTabsToRelease('second-scope')).toEqual([41])
  expect(await restarted.debuggerTabsToRelease('first-scope')).toEqual([42])
  expect(await restarted.canReleaseDebugger(42, 'first-scope')).toBe(true)
})

test('closing a tab prunes its debugger link without changing other tabs', async () => {
  const worker = await manager()

  worker.installTabManagerListeners()
  await worker.rememberDebuggerLink(41, 'fixture-scope')
  await worker.rememberDebuggerLink(42, 'fixture-scope')
  open.delete(41)
  removed(41)
  expect(await worker.debuggerTabsToRelease('fixture-scope')).toEqual([42])
})

test('taking over keeps one tab out of tools and batch close after worker restart', async () => {
  const original = await manager()

  await original.ensureTabManagerHydrated()
  expect(await original.listSessionTabs('visible')).toHaveLength(5)
  expect(original.reserveTabForPerson('visible', 45)).toBe(true)
  expect(original.personHasTab(45)).toBe(true)
  expect(await original.confirmTabForPerson('visible', 45)).toBe(true)
  const restarted = await manager()

  await restarted.ensureTabManagerHydrated()
  expect(restarted.personHasTab(45)).toBe(true)
  const toolTabs = await restarted.listSessionTabs('visible')

  expect(toolTabs.map((tab) => tab.tabId)).toEqual([41, 42, 43, 44])
  const panelTabs = await restarted.listSessionTabs('visible', null, new Set())

  expect(panelTabs[4]).toMatchObject({ tabId: 45, control: 'person' })
  expect(await restarted.closeSessionTabs('visible')).toBe(4)
  expect([...open]).toEqual([45])
  expect(await restarted.returnTabToAgent('another conversation', 45)).toBe(false)
  expect(await restarted.returnTabToAgent('visible', 45)).toBe(true)
  expect(restarted.personHasTab(45)).toBe(false)
})

test('a failed write leaves the tab unavailable and its control unconfirmed', async () => {
  const state = await manager()

  await state.ensureTabManagerHydrated()
  failWrite = true
  expect(state.reserveTabForPerson('visible', 41)).toBe(true)
  await expect(state.confirmTabForPerson('visible', 41)).rejects.toThrow('Storage failed')
  expect(await state.returnTabToAgent('visible', 41)).toBe(false)
  expect(await state.listSessionTabs('visible', null, new Set())).toContainEqual(
    expect.objectContaining({ tabId: 41, control: 'taking' }),
  )
  failWrite = false
  expect(await state.confirmTabForPerson('visible', 41)).toBe(true)
  failWrite = true
  await expect(state.returnTabToAgent('visible', 41)).rejects.toThrow('Storage failed')
  expect(state.personHasTab(41)).toBe(true)
})

test('closing a held tab prunes the saved permission record', async () => {
  const state = await manager()

  await state.ensureTabManagerHydrated()
  state.installTabManagerListeners()
  expect(state.reserveTabForPerson('visible', 41)).toBe(true)
  expect(await state.confirmTabForPerson('visible', 41)).toBe(true)
  open.delete(41)
  removed(41)
  expect(state.personHasTab(41)).toBe(false)
  expect(await state.listSessionTabs('visible', null, new Set())).toHaveLength(4)
  expect(await state.returnTabToAgent('visible', 41)).toBe(false)
})

test('a rejected session storage read leaves saved controls intact until the next operation', async () => {
  saved['mexerica.personTabs'] = { 45: { sessionKey: 'visible', confirmed: true } }
  failRead = true
  const worker = await manager()

  await expect(worker.closeSessionTabs('visible')).rejects.toThrow(
    'Storage temporarily unavailable',
  )
  expect(worker.reserveTabForPerson('visible', 42)).toBe(false)
  expect(writes).toBe(0)
  expect([...open]).toEqual([41, 42, 43, 44, 45])
  expect(saved['mexerica.personTabs']).toEqual({ 45: { sessionKey: 'visible', confirmed: true } })

  expect(await worker.closeSessionTabs('visible')).toBe(4)
  expect(worker.personHasTab(45)).toBe(true)
  expect([...open]).toEqual([45])
})

test('a refused lookup of a personal tab does not publish partial state or forget the reservation', async () => {
  saved['mexerica.managedTabBuckets'] = {
    visible: { color: 'orange', title: 'Test', tabs: [41, 42, 43, 44] },
  }
  saved['mexerica.personTabs'] = { 45: { sessionKey: 'visible', confirmed: true } }
  failTabRead = 45
  const worker = await manager()

  await expect(worker.ensureTabManagerHydrated()).rejects.toThrow(
    'Tab metadata temporarily unavailable',
  )
  expect(worker.getSessionManagedTabIds('visible')).toEqual([])
  expect(writes).toBe(0)
  expect(saved['mexerica.personTabs']).toEqual({ 45: { sessionKey: 'visible', confirmed: true } })

  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(45)).toBe(true)
  expect(await worker.listSessionTabs('visible', null, new Set())).toContainEqual(
    expect.objectContaining({ tabId: 45, control: 'person' }),
  )
})

test('a lookup that confirms a reserved tab closed prunes it on restart', async () => {
  saved['mexerica.personTabs'] = { 45: { sessionKey: 'visible', confirmed: true } }
  open.delete(45)
  const worker = await manager()

  await worker.ensureTabManagerHydrated()
  expect(saved['mexerica.personTabs']).toEqual({})
})

const BANK = 'https://bank.example/account'
const panelOf = (tab: number, session = 'chat', account = 'me') =>
  JSON.stringify([`tab-${tab}`, account, 'team', session])

/** Takes tab 45 over at `BANK`, as the side panel of tab 41 does. */
async function takeBank() {
  const state = await manager()

  urls.set(45, BANK)
  state.installTabManagerListeners()
  await state.ensureTabManagerHydrated()
  expect(state.reserveTabForPerson(panelOf(41), 45, BANK)).toBe(true)
  expect(await state.confirmTabForPerson(panelOf(41), 45)).toBe(true)

  return state
}

/** Chrome closes: its session storage goes, and the tabs come back with other ids. */
function restartChrome(tabs: Record<number, string>) {
  saved = {}
  open = new Set(Object.keys(tabs).map(Number))
  urls = new Map(Object.entries(tabs).map(([id, url]) => [Number(id), url]))
}

test('a held tab stays with the person after Chrome restarts and renumbers it', async () => {
  await takeBank()
  updated(45, { url: `${BANK}/statement` })
  await Bun.sleep(5)
  removed(45, { isWindowClosing: true })
  await Bun.sleep(5)
  restartChrome({ 141: 'https://other.example/', 145: `${BANK}/statement` })
  const worker = await manager()

  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(145)).toBe(true)
  expect(worker.personHasTab(141)).toBe(false)
  expect(await worker.returnTabToAgent(panelOf(141), 145)).toBe(true)
  expect(worker.personHasTab(145)).toBe(false)
  expect(JSON.stringify(kept)).not.toContain('bank.example')
})

test('a held page that came back at the sign-in of its site is held there', async () => {
  await takeBank()
  restartChrome({ 141: 'https://other.example/', 145: 'https://bank.example/login' })
  const worker = await manager()

  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(145)).toBe(true)
  expect(worker.personHasTab(141)).toBe(false)
})

test('a held page that comes back after the start is held as it opens', async () => {
  await takeBank()
  restartChrome({ 141: 'https://other.example/' })
  const worker = await manager()

  worker.installTabManagerListeners()
  await worker.ensureTabManagerHydrated()
  open.add(150)
  created({ id: 150, pendingUrl: BANK })
  created({ id: 151, pendingUrl: 'https://bank.example/other' })
  await Bun.sleep(5)
  expect(worker.personHasTab(150)).toBe(true)
  expect(worker.personHasTab(151)).toBe(false)
})

test('an update of the extension keeps the tab held, wherever it went meanwhile', async () => {
  await takeBank()
  saved = {}
  urls.set(45, 'https://elsewhere.example/')
  const worker = await manager()

  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(45)).toBe(true)
  expect(worker.personHasTab(44)).toBe(false)
})

test('closing the held tab ends it, also for the next start', async () => {
  await takeBank()
  open.delete(45)
  removed(45, { isWindowClosing: false })
  await Bun.sleep(5)
  expect(JSON.stringify(kept)).not.toContain('bank.example')
  restartChrome({ 145: BANK })
  const worker = await manager()

  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(145)).toBe(false)
})

test('the same conversation returns the tab from the side panel of another tab', async () => {
  const state = await takeBank()
  const [held] = (await state.listSessionTabs(panelOf(42), 42, new Set())).filter(
    (tab) => tab.tabId === 45,
  )

  expect(held).toMatchObject({ control: 'person' })
  expect(await state.returnTabToAgent(panelOf(42), 45)).toBe(true)
})

test('another conversation only sees a held tab when open on it, and has to take it first', async () => {
  const state = await takeBank()
  const other = panelOf(45, 'other chat')

  expect(await state.listSessionTabs(panelOf(42, 'other chat'), 42, new Set())).not.toContainEqual(
    expect.objectContaining({ tabId: 45 }),
  )
  expect(await state.listSessionTabs(other, 45, new Set())).toContainEqual(
    expect.objectContaining({ tabId: 45, control: 'elsewhere' }),
  )
  expect(await state.listSessionTabs(other, 45)).toEqual([])
  expect(await state.returnTabToAgent(other, 45)).toBe(false)
  expect(state.reserveTabForPerson(other, 45)).toBe(true)
  expect(state.personHasTab(45)).toBe(true)
  expect(await state.confirmTabForPerson(other, 45)).toBe(true)
  expect(await state.returnTabToAgent(panelOf(41), 45)).toBe(false)
  expect(await state.returnTabToAgent(other, 45)).toBe(true)
})

/** Chrome unloads the bank tab to save memory: the same page, under another number. */
function unloadBank() {
  open.delete(45)
  open.add(145)
  urls.set(145, BANK)
}
test('a held tab that Chrome unloads while the extension sleeps stays with the person', async () => {
  await takeBank()
  unloadBank()
  const worker = await manager()

  worker.installTabManagerListeners()
  replaced(145, 45)
  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(145)).toBe(true)
  await Bun.sleep(5)
  expect(await worker.listSessionTabs(panelOf(41), 145)).toEqual([])
  const again = await manager()

  await again.ensureTabManagerHydrated()
  expect(again.personHasTab(145)).toBe(true)
  expect(await again.returnTabToAgent(panelOf(41), 145)).toBe(true)
  expect(JSON.stringify(kept)).not.toContain('bank.example')
})
test('the news that Chrome unloaded a held tab may come after the holds load', async () => {
  await takeBank()
  unloadBank()
  const worker = await manager()

  worker.installTabManagerListeners()
  await worker.ensureTabManagerHydrated()
  expect(worker.personHasTab(145)).toBe(false)
  replaced(145, 45)
  expect(worker.personHasTab(145)).toBe(true)
})
test.each(['worker', 'update'])(
  'a held page that moved on while the extension slept is found after a restart (%s)',
  async (kind) => {
    await takeBank()
    urls.set(45, 'https://app.bank.example/home')
    if (kind === 'update') saved = {}
    await (await manager()).ensureTabManagerHydrated()
    restartChrome({ 141: 'https://other.example/', 145: 'https://app.bank.example/home' })
    const worker = await manager()

    await worker.ensureTabManagerHydrated()
    expect(worker.personHasTab(145)).toBe(true)
    expect(worker.personHasTab(141)).toBe(false)
  },
)
test('a window closed by mistake and opened again at once keeps its page with the person', async () => {
  const state = await takeBank()

  open.delete(45)
  removed(45, { isWindowClosing: true })
  expect(state.personHasTab(45)).toBe(false)
  open.add(145)
  urls.set(145, BANK)
  created({ id: 145, pendingUrl: BANK })
  await Bun.sleep(5)
  expect(state.personHasTab(145)).toBe(true)
  created({ id: 146, pendingUrl: BANK })
  await Bun.sleep(5)
  expect(state.personHasTab(146)).toBe(false)
})
test('a page that came back goes to the conversation that held that very page', async () => {
  const pages = await import('../src/background/held-pages')
  const claimed = pages.claimRestored(
    [
      { sessionKey: 'one', url: `${BANK}/gone` },
      { sessionKey: 'two', url: `${BANK}/statement` },
    ],
    [{ id: 145, url: `${BANK}/statement` }] as chrome.tabs.Tab[],
  )

  expect(claimed.get(145)?.sessionKey).toBe('two')
})
test('a tab the Agent opens at a page held before the restart stays with the Agent', async () => {
  await takeBank()
  restartChrome({ 141: 'https://other.example/' })
  const worker = await manager()

  worker.installTabManagerListeners()
  await worker.ensureTabManagerHydrated()
  Object.assign((globalWithChrome.chrome as { tabs: object }).tabs, {
    create: async () => {
      open.add(160)
      created({ id: 160, pendingUrl: BANK })
      await Bun.sleep(5)

      return { id: 160, pendingUrl: BANK }
    },
  })
  await worker.openBackgroundTab({
    sessionKey: panelOf(141),
    sessionTitle: 'Test',
    url: BANK,
    mode: 'tab-group',
  })
  expect(worker.personHasTab(160)).toBe(false)
})
