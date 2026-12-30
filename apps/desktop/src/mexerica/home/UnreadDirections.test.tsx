import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { unreadTargets } from './unreadTargets'

test('finds the nearest unread on both sides and ignores visible, filtered, read and hidden rows', () => {
  const win = new Window()
  const list = win.document.createElement('nav')
  const bounds = (top: number, height: number) => () => new win.DOMRect(0, top, 150, height)

  list.getBoundingClientRect = bounds(100, 200)
  function add(top: number, height = 30) {
    const row = win.document.createElement('button')

    row.setAttribute('data-unread-target', '')
    row.getBoundingClientRect = bounds(top, height)
    list.append(row)

    return row
  }
  const far = add(10)
  const above = add(65)

  add(90)
  add(160)
  add(290)
  add(305, 0)
  const below = add(310)
  const next = add(370)
  const targets = () => unreadTargets(list as unknown as HTMLElement)

  expect(targets().above).toBe(above as unknown as HTMLElement)
  expect(targets().below).toBe(below as unknown as HTMLElement)
  above.remove()
  below.removeAttribute('data-unread-target')
  expect(targets().above).toBe(far as unknown as HTMLElement)
  expect(targets().below).toBe(next as unknown as HTMLElement)
  far.remove()
  next.remove()
  expect(targets()).toEqual({})
})

test('the arrow brings the nearest unread to the middle and the keyboard goes along', async () => {
  const win = new Window({ url: 'https://mexerica.local' })
  let resized = () => {}
  const globals: Record<string, unknown> = {
    window: win,
    navigator: win.navigator,
    ResizeObserver: class {
      constructor(measure: () => void) {
        resized = measure
      }
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const key of Object.getOwnPropertyNames(win))
    if (!(key in globalThis)) globals[key] ??= Reflect.get(win, key)
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const { act, createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { UnreadDirections } = await import('./UnreadDirections')
  const list = win.document.createElement('nav')
  const row = win.document.createElement('div')
  const opens = win.document.createElement('button')
  const mount = win.document.createElement('div')
  const scrolls: unknown[] = []
  let opened = 0

  row.setAttribute('data-unread-target', '')
  row.append(opens)
  list.append(row)
  win.document.body.append(list, mount)
  opens.addEventListener('click', () => {
    opened += 1
  })
  list.getBoundingClientRect = () => new win.DOMRect(0, 100, 150, 200)
  let top = 500
  let moves: unknown[] = []

  row.getBoundingClientRect = () => new win.DOMRect(0, top, 150, 40)
  Object.defineProperty(list, 'getAnimations', { value: () => moves })
  Object.defineProperty(list, 'clientHeight', { value: 200 })
  Object.defineProperty(row, 'offsetHeight', { value: 40 })
  list.scrollBy = ((to: unknown) => scrolls.push(to)) as never
  const root = createRoot(mount as unknown as HTMLElement)
  const frame = () => act(() => new Promise<void>((done) => setTimeout(done, 40)))

  await act(async () =>
    root.render(createElement(UnreadDirections, { list: { current: list as never } })),
  )
  await frame()
  const arrows = () => [...mount.querySelectorAll('button')]

  expect(arrows().map((arrow) => arrow.getAttribute('aria-label'))).toEqual(['Next · Unread reply'])
  await act(async () => arrows()[0]?.click())
  expect(scrolls).toEqual([{ behavior: 'instant', top: 320 }])
  expect(win.document.activeElement).toBe(opens)
  expect(opened).toBe(0)

  let stop = () => {}
  const timing = (endTime: number) => ({ getComputedTiming: () => ({ endTime }) })

  moves = [
    { playState: 'running', effect: timing(Infinity), finished: new Promise(() => {}) },
    {
      playState: 'running',
      effect: timing(250),
      finished: new Promise<void>((done) => {
        stop = done
      }),
    },
  ]
  resized()
  await frame()
  expect(arrows()).toHaveLength(1)
  top = 120
  moves = []
  stop()
  await frame()
  expect(arrows()).toEqual([])
  top = 500
  resized()
  await frame()
  expect(arrows()).toHaveLength(1)

  row.removeAttribute('data-unread-target')
  resized()
  await frame()
  expect(arrows()).toEqual([])
  await act(async () => root.unmount())
})
