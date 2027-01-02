// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, describe, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { Diagram, MapPatch } from '../architecture/schema'
import type { Design } from '../design/schema'

const design: Design = {
  id: 'doc',
  teamId: 'team',
  name: 'first',
  pages: [{ id: 'page', name: 'page', objects: [], links: [] }],
  createdBy: 'user',
  createdAt: '0',
  updatedAt: '1',
}
const diagram: Diagram = {
  id: 'doc',
  teamId: 'team',
  name: 'first',
  nodes: [],
  views: [{ id: 'view', name: 'view', edges: [] }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  capabilities: { mapOps: true },
}

let server: { name: string; updatedAt: string }
let reads: number
let saves: unknown[]
let offline: boolean
let holdSave: Promise<void> | undefined

const stamp = async () => {
  reads += 1
  if (offline) throw new Error('offline')

  return { updatedAt: server.updatedAt }
}
const save =
  <T,>(doc: T) =>
  async (_team: string, _id: string, change: unknown): Promise<T> => {
    saves.push(change)
    await holdSave
    server = { name: 'local', updatedAt: '2026-01-01T00:00:01.000Z' }

    return { ...doc, ...server }
  }

mock.module('../api', () => ({
  api: {
    designsStamp: stamp,
    designsGet: async () => ({ ...design, ...server }),
    designsApplyOps: save(design),
    archStamp: stamp,
    archGetDiagram: async () => ({ ...diagram, ...server }),
    archSaveDiagram: save(diagram) satisfies (t: string, i: string, p: MapPatch) => unknown,
  },
}))
mock.module('../components/ui/toast', () => ({ toast: { apiError: () => undefined } }))

const { useDesignSync } = await import('../design/useDesignSync')
const { useDiagramSync } = await import('../architecture/canvas/useDiagramSync')

const noop = () => undefined

let shown: string
let rename: (name: string) => void
let busy: (on: boolean) => void

function DesignTab() {
  const [doc, setDoc] = useState(design)
  const docRef = useRef(doc)
  const busyRef = useRef(false)

  useLayoutEffect(() => {
    docRef.current = doc
    shown = doc.name
    rename = (name) => setDoc((d) => ({ ...d, name }))
    busy = (on) => {
      busyRef.current = on
    }
  })
  useDesignSync({
    teamId: 'team',
    initial: design,
    design: doc,
    setDesign: setDoc,
    designRef: docRef,
    onRenameRef: useRef(undefined),
    busyRef,
    onRemote: noop,
  })

  return null
}

function DiagramTab() {
  const [doc, setDoc] = useState(diagram)
  const docRef = useRef(doc)
  const dragSnap = useRef<{ nodes: []; views: [] } | null>(null)
  const setHistory = useState<never[]>([])[1] as never

  useLayoutEffect(() => {
    docRef.current = doc
    shown = doc.name
    rename = (name) => setDoc((d) => ({ ...d, name }))
    busy = (on) => {
      dragSnap.current = on ? { nodes: [], views: [] } : null
    }
  })
  useDiagramSync({
    teamId: 'team',
    initial: diagram,
    diagram: doc,
    setDiagram: setDoc,
    diagramRef: docRef,
    onRenameRef: useRef(undefined),
    setPast: setHistory,
    setFuture: setHistory,
    dragSnap: dragSnap as never,
  })

  return null
}

let dom: Window
let visibility: 'visible' | 'hidden'
let unmount: () => Promise<void>
let restore: () => void

const flush = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
  })

async function advance(ms: number) {
  for (let spent = 0; spent < ms; spent += 100) {
    await act(async () => void jest.advanceTimersByTime(100))
    await flush()
  }
}

async function setWindow(next: typeof visibility) {
  visibility = next
  await act(async () => void dom.document.dispatchEvent(new dom.Event('visibilitychange')))
  await flush()
}

beforeEach(() => {
  server = { name: 'first', updatedAt: design.updatedAt }
  reads = 0
  saves = []
  offline = false
  holdSave = undefined
  visibility = 'visible'
  dom = new Window()
  Object.defineProperty(dom.document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  restore = () => {
    for (const [key, value] of original) {
      if (value) Object.defineProperty(globalThis, key, value)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
  jest.useFakeTimers()
})

afterEach(async () => {
  await unmount()
  jest.useRealTimers()
  await dom.happyDOM.close()
  restore()
})

describe.each([
  ['design', DesignTab, design.updatedAt],
  ['diagram', DiagramTab, diagram.updatedAt],
] as const)('%s canvas', (_name, Tab, updatedAt) => {
  beforeEach(async () => {
    server.updatedAt = updatedAt
    const container = dom.document.createElement('div')
    const root = createRoot(container as unknown as HTMLElement)

    unmount = () => act(async () => root.unmount())
    await act(async () => root.render(createElement(Tab)))
  })

  test('a visible window reads every 2 s', async () => {
    await advance(60_000)
    assert.equal(reads, 30)
  })

  test('a hidden window reads nothing, then once at once on return, then every 2 s', async () => {
    await setWindow('hidden')
    await advance(60_000)
    assert.equal(reads, 0)

    await setWindow('visible')
    assert.equal(reads, 1)
    await advance(4_000)
    assert.equal(reads, 3)
  })

  test('a change made elsewhere while hidden shows on return', async () => {
    await setWindow('hidden')
    server = { name: 'remote', updatedAt: '2026-01-01T00:00:09.000Z' }
    await advance(10_000)
    assert.equal(shown, 'first')

    await setWindow('visible')
    assert.equal(shown, 'remote')
  })

  test('a failed read on return is made up by the next one', async () => {
    await setWindow('hidden')
    server = { name: 'remote', updatedAt: '2026-01-01T00:00:09.000Z' }
    offline = true
    await setWindow('visible')
    assert.equal(shown, 'first')

    offline = false
    await advance(2_000)
    assert.equal(shown, 'remote')
  })

  test('an edit made just before hiding is still sent after its delay', async () => {
    await act(async () => rename('local'))
    await setWindow('hidden')
    await advance(500)
    assert.equal(saves.length, 0)
    await advance(100)
    assert.equal(saves.length, 1)
    assert.equal(shown, 'local')
  })

  test('the read on return waits for a drag or a save in progress', async () => {
    await setWindow('hidden')
    busy(true)
    await setWindow('visible')
    assert.equal(reads, 0)
    busy(false)

    const { promise, resolve: finishSave } = Promise.withResolvers<void>()

    holdSave = promise
    await act(async () => rename('local'))
    await setWindow('hidden')
    await advance(600)
    assert.equal(saves.length, 1)
    await setWindow('visible')
    assert.equal(reads, 0)
    finishSave()
    await flush()
    assert.equal(shown, 'local')
  })

  test('a closed canvas no longer reads when the window returns', async () => {
    await setWindow('hidden')
    await unmount()
    unmount = async () => {}
    await setWindow('visible')
    await advance(4_000)
    assert.equal(reads, 0)
  })
})
