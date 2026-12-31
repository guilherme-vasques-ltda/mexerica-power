import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useLayoutEffect, useRef, useState } from 'react'

import type { TabDropPlacement } from './tabsTypes'
import type { TabDropTarget, TabPointerDrag } from './useTabDragPreview'
import type { WorkspaceTabState } from '../../workspaceTabState'
import type { MutableRefObject, ReactNode } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { Event, KeyboardEvent, MouseEvent, PointerEvent } = dom
const { createRoot } = await import('react-dom/client')
const { useTabDragEvents } = await import('./useTabDragEvents')
const { useTabDragPreview } = await import('./useTabDragPreview')

type Save = { id: string; target: string; placement: TabDropPlacement }
type Probe = {
  dropTargetRef: MutableRefObject<TabDropTarget>
  tabPointerDragRef: MutableRefObject<TabPointerDrag | null>
  suppressTabClickRef: MutableRefObject<string | null>
}

const tabsOf = (ids: string[]) => ids.map((id) => ({ id }) as WorkspaceTabState)

function place(node: HTMLDivElement, index: number) {
  const left = index * 120

  node.getBoundingClientRect = () =>
    ({
      x: left,
      y: 8,
      left,
      right: left + 100,
      top: 8,
      bottom: 38,
      width: 100,
      height: 30,
      toJSON() {
        return {}
      },
    }) as DOMRect
}

function Strip({
  ids,
  onReorder,
  onSelect,
  probeRef,
}: {
  ids: string[]
  onReorder: (id: string, target: string, placement: TabDropPlacement) => void
  onSelect: (id: string) => void
  probeRef: { current: Probe | null }
}) {
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<TabDropTarget>(null)
  const [, setDragOffsetX] = useState(0)
  const [dragSlotWidth, setDragSlotWidth] = useState(0)
  const [tabDropSettling, setTabDropSettling] = useState(false)
  const tabRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const tabs = tabsOf(ids)
  const {
    clearTabDragState,
    dropTargetRef,
    tabDropSettlingFrameRef,
    tabPointerDragRef,
    suppressTabClickRef,
    resolveTabDropTarget,
    tabPreviewOffsets,
  } = useTabDragPreview({
    tabs,
    tabRefs,
    draggingTabId,
    dropTarget,
    dragSlotWidth,
    setDraggingTabId,
    setDropTarget,
    setDragOffsetX,
    setDragSlotWidth,
  })
  const { handleTabPointerDown, handleTabMouseDown } = useTabDragEvents({
    onSelect,
    onReorder,
    tabRefs,
    setDraggingTabId,
    setDragOffsetX,
    setDragSlotWidth,
    setDropTarget,
    setTabDropSettling,
    resolveTabDropTarget,
    dropTargetRef,
    tabPointerDragRef,
    suppressTabClickRef,
    tabDropSettlingFrameRef,
    clearTabDragState,
  })

  useLayoutEffect(() => {
    probeRef.current = { dropTargetRef, tabPointerDragRef, suppressTabClickRef }
  })

  return (
    <div data-strip data-drop-settling={tabDropSettling ? 'true' : undefined}>
      {ids.map((id, index) => (
        <div
          key={id}
          data-tab={id}
          data-dragging={draggingTabId === id ? 'true' : undefined}
          data-preview-shift={tabPreviewOffsets.get(id) ? 'true' : undefined}
          ref={(node) => {
            if (!node) {
              tabRefs.current.delete(id)

              return
            }
            place(node, index)
            tabRefs.current.set(id, node)
          }}
        >
          <button
            type="button"
            data-hit={id}
            onPointerDown={(event) => {
              if (event.button === 0) onSelect(id)
              handleTabPointerDown(event, id)
            }}
            onMouseDown={(event) => handleTabMouseDown(event, id)}
            onClick={(event) => {
              if (event.defaultPrevented) return
              if (suppressTabClickRef.current === id) {
                event.preventDefault()
                suppressTabClickRef.current = null

                return
              }
              if (event.detail !== 0) return
              onSelect(id)
            }}
          >
            {id}
          </button>
        </div>
      ))}
    </div>
  )
}

function pointer(type: string, pointerId: number, clientX: number, clientY = 16) {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    pointerId,
    clientX,
    clientY,
  })
}

async function mount(ids = ['a', 'b', 'c']) {
  const host = document.createElement('div')
  const saves: Save[] = []
  const selects: string[] = []
  const probe: { current: Probe | null } = { current: null }
  let view: ReactNode = (
    <Strip
      ids={ids}
      onReorder={(id, target, placement) => saves.push({ id, target, placement })}
      onSelect={(id) => selects.push(id)}
      probeRef={probe}
    />
  )
  const root = createRoot(host)

  document.body.replaceChildren()
  document.body.append(host)
  const render = async (node: ReactNode) => {
    view = node
    await act(async () => root.render(node))
  }

  await render(view)
  const hit = (id: string) => host.querySelector<HTMLButtonElement>(`[data-hit="${id}"]`)!
  const preview = () => host.querySelector('[data-preview-shift], [data-dragging]')

  return {
    host,
    saves,
    selects,
    probe,
    hit,
    preview,
    render,
    async unmount() {
      await act(async () => root.unmount())
      host.remove()
    },
  }
}

async function cross(view: Awaited<ReturnType<typeof mount>>, id = 'a') {
  await act(async () => {
    view.hit(id).dispatchEvent(pointer('pointerdown', 1, 40))
  })
  await act(async () => {
    window.dispatchEvent(pointer('pointermove', 1, 170))
  })
}

test('cancelling after crossing tabs saves nothing and clears the preview', async () => {
  const view = await mount()

  await cross(view)
  assert.equal(view.preview() !== null, true, 'crossing tabs shows a preview')
  await act(async () => {
    window.dispatchEvent(pointer('pointercancel', 1, 170))
    window.dispatchEvent(pointer('pointerup', 1, 170))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  assert.equal(view.saves.length, 0)
  assert.equal(view.preview(), null)
  assert.equal(view.probe.current?.dropTargetRef.current, null)
  assert.equal(view.probe.current?.tabPointerDragRef.current, null)
  assert.equal(view.host.querySelector('[data-drop-settling]'), null)
  await view.unmount()
})

test('window blur, a hidden document and Escape cancel without saving', async () => {
  for (const end of ['blur', 'hidden', 'escape'] as const) {
    const view = await mount()

    await cross(view)
    await act(async () => {
      if (end === 'blur') window.dispatchEvent(new Event('blur'))
      if (end === 'hidden') {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
        document.dispatchEvent(new Event('visibilitychange'))
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
      }
      if (end === 'escape') {
        const event = new KeyboardEvent('keydown', {
          key: 'Escape',
          cancelable: true,
          bubbles: true,
        })

        window.dispatchEvent(event)
        assert.equal(event.defaultPrevented, true, 'Escape is consumed only while dragging')
      }
    })
    assert.equal(view.saves.length, 0, end)
    assert.equal(view.preview(), null, end)
    assert.equal(view.probe.current?.tabPointerDragRef.current, null, end)
    await act(async () => {
      window.dispatchEvent(pointer('pointerup', 1, 170))
    })
    assert.equal(view.saves.length, 0, `${end} release does not save`)
    await view.unmount()
  }
})

test('Escape does nothing when no drag is in progress', async () => {
  const view = await mount()
  const idle = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
  const pressed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })

  await act(async () => {
    window.dispatchEvent(idle)
    view.hit('a').dispatchEvent(pointer('pointerdown', 1, 40))
    window.dispatchEvent(pressed)
  })
  assert.equal(idle.defaultPrevented, false)
  assert.equal(pressed.defaultPrevented, false)
  assert.equal(view.saves.length, 0)
  await view.unmount()
})

test('unmounting during a drag saves nothing', async () => {
  const view = await mount()

  await cross(view)
  await view.unmount()
  assert.equal(view.saves.length, 0)
  assert.equal(document.querySelector('[data-dragging], [data-preview-shift]'), null)
})

test('a valid release saves once; a strange pointer and a repeated event do not', async () => {
  const view = await mount()

  await cross(view)
  await act(async () => {
    window.dispatchEvent(pointer('pointerup', 9, 170))
    window.dispatchEvent(pointer('pointercancel', 9, 170))
  })
  assert.equal(view.saves.length, 0, 'a foreign pointer is ignored')
  assert.equal(view.probe.current?.tabPointerDragRef.current?.pointerId, 1)
  await act(async () => {
    window.dispatchEvent(pointer('pointerup', 1, 170))
    window.dispatchEvent(pointer('pointerup', 1, 170))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  assert.equal(view.saves.length, 1)
  assert.equal(view.saves[0]?.id, 'a')
  assert.equal(view.saves[0]?.target, 'b')
  assert.equal(view.preview(), null)
  await view.unmount()
})

test('mouse and pointer releases of one gesture save once', async () => {
  const view = await mount()

  await act(async () => {
    view.hit('a').dispatchEvent(pointer('pointerdown', 1, 40))
    view
      .hit('a')
      .dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 40, clientY: 16 }),
      )
  })
  await act(async () => {
    window.dispatchEvent(pointer('pointermove', 1, 170))
    window.dispatchEvent(
      new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: 170, clientY: 16 }),
    )
  })
  await act(async () => {
    window.dispatchEvent(pointer('pointerup', 1, 170))
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  assert.equal(view.saves.length, 1)
  await view.unmount()
})

test('the click of a cancelled gesture does not select again, and the next gesture works', async () => {
  const view = await mount()

  await cross(view)
  await act(async () => {
    window.dispatchEvent(pointer('pointercancel', 1, 170))
  })
  assert.equal(view.probe.current?.suppressTabClickRef.current, null)
  const outside = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })

  await act(async () => {
    window.dispatchEvent(outside)
    view
      .hit('a')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    view
      .hit('b')
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }))
  })
  assert.equal(outside.defaultPrevented, false)
  assert.equal(view.selects.at(-1), 'b')
  assert.equal(view.saves.length, 0)
  await cross(view)
  await act(async () => {
    window.dispatchEvent(pointer('pointerup', 1, 170))
  })
  assert.equal(view.saves.length, 1)
  await view.unmount()
})

test('a dependency change during a drag is not an unmount', async () => {
  const host = document.createElement('div')
  const saves: Save[] = []
  const root = createRoot(host)
  const probe: { current: Probe | null } = { current: null }

  document.body.append(host)

  function Host({ extra }: { extra: string | null }) {
    const ids = extra ? ['a', 'b', 'c', extra] : ['a', 'b', 'c']
    const onReorder = (id: string, target: string, placement: TabDropPlacement) =>
      saves.push({ id, target, placement })

    return <Strip ids={ids} onReorder={onReorder} onSelect={() => {}} probeRef={probe} />
  }

  await act(async () => root.render(<Host extra={null} />))
  const hit = () => host.querySelector<HTMLButtonElement>('[data-hit="a"]')!

  await act(async () => {
    hit().dispatchEvent(pointer('pointerdown', 1, 40))
  })
  await act(async () => {
    window.dispatchEvent(pointer('pointermove', 1, 170))
  })
  await act(async () => root.render(<Host extra="d" />))
  assert.equal(saves.length, 0, 'new tabs must not end the gesture')
  assert.equal(host.querySelector('[data-dragging="true"]')?.getAttribute('data-tab'), 'a')
  await act(async () => {
    window.dispatchEvent(pointer('pointermove', 1, 180))
    window.dispatchEvent(pointer('pointerup', 1, 180))
  })
  assert.equal(saves.length, 1)
  await act(async () => root.unmount())
  host.remove()
})
