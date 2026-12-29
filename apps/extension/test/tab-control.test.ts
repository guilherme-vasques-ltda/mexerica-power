// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, expect, test } from 'bun:test'

const globalWithChrome = globalThis as unknown as { chrome?: unknown }
const previousChrome = globalWithChrome.chrome
let saved: Record<string, unknown>
let open: Set<number>
let removed: (id: number) => void
let failWrite: boolean
let failRead: boolean
let failTabRead: number | undefined
let writes: number
let moduleIndex = 0

const manager = () =>
  import(`../src/background/tab-manager.ts?test=${++moduleIndex}`) as Promise<
    typeof import('../src/background/tab-manager')
  >

beforeEach(() => {
  failWrite = false
  failRead = false
  failTabRead = undefined
  writes = 0
  open = new Set([41, 42, 43, 44, 45])
  saved = {
    'mexerica.managedTabBuckets': {
      visible: { color: 'orange', title: 'Test', tabs: [...open] },
    },
  }
  globalWithChrome.chrome = {
    storage: {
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

        return { id, title: `Tab ${id}`, url: 'https://example.com' }
      },
      remove: async (ids: number[]) => {
        for (const id of ids) open.delete(id)
      },
      onRemoved: {
        addListener: (callback: (id: number) => void) => {
          removed = callback
        },
      },
      onReplaced: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
    },
    windows: { onRemoved: { addListener: () => {} } },
  }
})

afterEach(() => {
  globalWithChrome.chrome = previousChrome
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
