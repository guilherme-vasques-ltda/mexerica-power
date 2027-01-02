// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { atlasError, decideErrorToast } from '../api/errors'

import type { Diagram } from '../architecture/schema'
import type { Design } from './schema'
import type { ComponentProps } from 'react'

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

type Rename = { name?: string }

const noop = () => undefined

let saves: { team: string; names: (string | undefined)[]; stamp?: string }[]
let toasts: string[]
const OFFLINE = 'fetch failed'
let hold: Promise<void> | undefined
let refuse: string | undefined

const save =
  <T,>(doc: T) =>
  async (team: string, _id: string, change: unknown): Promise<T> => {
    const { ops = change, updatedAt } = change as { ops?: Rename[]; updatedAt?: string }

    saves.push({ team, names: (ops as Rename[]).map((op) => op.name), stamp: updatedAt })
    const count = saves.length

    await hold
    if (refuse === OFFLINE) throw new Error(OFFLINE)
    if (refuse) throw atlasError({ message: refuse, code: 'refused' })

    return {
      ...doc,
      name: (ops as Rename[]).at(-1)?.name,
      updatedAt: `2026-01-01T00:00:0${count}.000Z`,
    }
  }

mock.module('../api', () => ({
  api: {
    designsStamp: () => new Promise(() => {}),
    designsApplyOps: save(design),
    archStamp: () => new Promise(() => {}),
    archSaveDiagram: save(diagram),
  },
}))
mock.module('../components/ui/toast', () => ({
  toast: {
    // As the real one: no answer from the server is said only with a fallback.
    apiError: (_title: string, e: unknown, opts?: { fallback?: string }) => {
      const said = decideErrorToast(e)

      if (said.action === 'show') toasts.push(said.description)
      else if (opts?.fallback) toasts.push(opts.fallback)
    },
  },
}))

// The strip around the canvas, without what the save has no part in.
mock.module('../views/VisualProject', () => ({ VisualProject: () => null }))
mock.module('./canvas/Toolbar', () => ({ Toolbar: () => null }))
mock.module('./canvas/ZoomMenu', () => ({ ZoomMenu: () => null }))

const { CanvasChrome } = await import('./canvas/CanvasChrome')
const { useDesignSync } = await import('./useDesignSync')
const { useDiagramSync } = await import('../architecture/canvas/useDiagramSync')

let rename: (name: string) => void

function DesignTab() {
  const [doc, setDoc] = useState(design)
  const docRef = useRef(doc)

  useLayoutEffect(() => {
    docRef.current = doc
    rename = (name) => setDoc((d) => ({ ...d, name }))
  })
  const { saveState, retry } = useDesignSync({
    teamId: 'team',
    initial: design,
    design: doc,
    setDesign: setDoc,
    designRef: docRef,
    onRenameRef: useRef(undefined),
    busyRef: useRef(false),
    onRemote: noop,
  })

  return createElement(CanvasChrome, {
    design: doc,
    page: doc.pages[0],
    selectedFrames: [],
    pages: {},
    history: {},
    flow: {},
    saveState,
    retry,
  } as unknown as ComponentProps<typeof CanvasChrome>)
}

function MapTab() {
  const [doc, setDoc] = useState(diagram)
  const docRef = useRef(doc)
  const setHistory = useState<never[]>([])[1] as never

  useLayoutEffect(() => {
    docRef.current = doc
    rename = (name) => setDoc((d) => ({ ...d, name }))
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
    dragSnap: useRef(null),
  })

  return null
}

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
})

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
const type = (name: string) => act(async () => rename(name))
const sent = () => saves.map(({ names }) => names.join())

beforeEach(() => {
  saves = []
  toasts = []
  hold = undefined
  refuse = undefined
})

describe.each([
  ['design', DesignTab],
  ['map', MapTab],
])('leaving a %s', (kind, Tab) => {
  /** The canvas open; returns how to leave it. Strict Mode mounts it twice, as in development. */
  async function open() {
    const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

    await act(async () => root.render(createElement(StrictMode, null, createElement(Tab))))

    return () => act(async () => root.unmount())
  }

  test('sends an edit made just before, once', async () => {
    const leave = await open()

    await type('second')
    await wait(100)
    await leave()
    await wait(5000)
    expect(sent()).toEqual(['second'])
    expect(saves[0]!.team).toBe('team')
  })

  test('sends what changed during a save after that save, and only that', async () => {
    let go = () => {}

    hold = new Promise((resolve) => {
      go = resolve
    })
    const leave = await open()

    await type('second')
    await wait(700)
    await type('third')
    await wait(1000)
    await leave()
    await wait(1000)
    expect(sent()).toEqual(['second'])
    go()
    await wait(5000)
    expect(sent()).toEqual(['second', 'third'])
    if (kind === 'map') expect(saves[1]!.stamp).toBe('2026-01-01T00:00:01.000Z')
  })

  test('sends nothing without an edit, for one that was undone or for one already saved', async () => {
    let leave = await open()

    await leave()
    leave = await open()
    await type('second')
    await type('first')
    await leave()
    await wait(5000)
    expect(sent()).toEqual([])
    leave = await open()
    await type('second')
    await wait(3000)
    await leave()
    await wait(5000)
    expect(sent()).toEqual(['second'])
  })

  test('does not send again what the server refused', async () => {
    refuse = 'conflict'
    const leave = await open()

    await type('second')
    await wait(3000)
    await leave()
    await wait(5000)
    expect(sent()).toEqual(['second'])
    expect(toasts).toEqual(['conflict'])
  })

  test('sends once more what got no answer', async () => {
    refuse = OFFLINE
    const leave = await open()

    await type('second')
    await wait(60_000)
    expect(sent()).toEqual(['second'])
    refuse = undefined
    await leave()
    await wait(5000)
    expect(sent()).toEqual(['second', 'second'])
  })

  test('says so when leaving without a connection', async () => {
    refuse = OFFLINE
    const leave = await open()

    await type('second')
    await leave()
    await wait(60_000)
    expect(sent()).toEqual(['second'])
    expect(toasts).toEqual(['Check your connection and try again.'])
  })

  test('says so when the last save is refused, and does not ask again', async () => {
    refuse = 'not found'
    const leave = await open()

    await type('second')
    await leave()
    await wait(60_000)
    expect(sent()).toEqual(['second'])
    expect(toasts).toEqual(['not found'])
  })

  test('a save refused after leaving keeps back what came after it', async () => {
    let go = () => {}

    hold = new Promise((resolve) => {
      go = resolve
    })
    refuse = 'conflict'
    const leave = await open()

    await type('second')
    await wait(700)
    await type('third')
    await wait(1000)
    await leave()
    go()
    await wait(5000)
    expect(sent()).toEqual(['second'])
    expect(toasts).toEqual(['conflict'])
  })
})

test('a design that could not be saved says so, and Try again saves it', async () => {
  const box = dom.document.createElement('div')

  dom.document.body.appendChild(box)
  const root = createRoot(box as unknown as HTMLElement)

  await act(async () => root.render(createElement(DesignTab)))
  refuse = OFFLINE
  await type('second')
  await wait(60_000)
  const alert = box.querySelector('[role="alert"]')

  expect(alert?.textContent).toBe('Failed to save designTry again')
  // It waits for the person: nothing is sent again by itself.
  expect(sent()).toEqual(['second'])
  refuse = undefined
  await act(async () => alert!.querySelector('button')!.click())
  await wait(5000)
  expect(sent()).toEqual(['second', 'second'])
  expect(box.querySelector('[role="alert"]')).toBeNull()
  await act(async () => root.unmount())
})
