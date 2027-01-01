// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { StrictMode, act, createElement } from 'react'

import type { ReactElement, ReactNode } from 'react'

// Run with: cd apps/desktop && bun test src/views/viewerCanvas.test.tsx

let role = 'ADMINISTRATOR'
let addToDesign = false

mock.module('../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../hooks/useWorkspaceTab', () => ({
  useWorkspaceTab: () => ({ conversationId: 'chat-1', isActive: true }),
}))
mock.module('../app/pageMeta', () => ({ PageMeta: (p: { children: ReactNode }) => p.children }))
const page = { version: 1, kind: 'html', title: 'Example', content: '<p>Example</p>' }

mock.module('../components/agent/artifacts/useSessionArtifacts', () => ({
  useArtifactLine: () => [page],
  usePickedArtifactVersion: () => null,
}))
mock.module('../components/agent/artifacts/ArtifactToolbar', () => ({
  ArtifactToolbar: (p: { onAddToDesign?: () => void }) => {
    addToDesign = Boolean(p.onAddToDesign)

    return null
  },
}))
mock.module('../components/agent/artifacts/ArtifactFrame', () => ({ ArtifactFrame: () => null }))
mock.module('../mexerica/projects/queries', () => ({
  refreshProjects: async () => undefined,
  useProjectNotesEnabled: () => true,
  useServerProjects: () => [{ id: 'project-1', name: 'Project' }],
}))

const dom = new Window()

Object.assign(dom, { api: {} })

const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

// React reads the DOM it runs in once, on import.
const { createRoot } = await import('react-dom/client')
const { DiagramCanvas } = await import('../architecture/Canvas')
const { DesignCanvas } = await import('../design/canvas/DesignCanvas')
const { ArtifactView } = await import('./ArtifactView')
const { ThemeContext } = await import('../hooks/useTheme')
const { api } = await import('../api')

/** `strict` wraps the root, as `main.tsx` does: a nested StrictMode does not rerun effects. */
async function mount(element: ReactElement, strict = false) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  const client = new QueryClient()
  const render = (child: ReactElement) => {
    const themed = createElement(
      QueryClientProvider,
      { client },
      createElement(ThemeContext.Provider, { value: { resolved: 'light' } as never }, child),
    )

    return act(async () => root.render(strict ? createElement(StrictMode, null, themed) : themed))
  }

  await render(element)

  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    )
  const fire = (target: Element | null | undefined, type: string) =>
    act(async () => {
      target?.dispatchEvent(new dom.MouseEvent(type, { bubbles: true }) as never)
    })

  return {
    container,
    button,
    fire,
    render,
    text: (value: string) =>
      [...container.querySelectorAll('span, div')].find(
        (el) => el.childElementCount === 0 && el.textContent === value,
      ),
    unmount: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

const ROLES = [
  ['ADMINISTRATOR', true],
  ['EDITOR', true],
  ['VIEWER', false],
] as const

const stamps = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }

const diagram = {
  id: 'diagram-1',
  teamId: 'team-1',
  name: 'Example',
  nodes: [],
  views: [{ id: 'view-1', name: 'Structure', edges: [] }],
  capabilities: { mapOps: true },
  ...stamps,
}

let saves = 0

let refuseSave = false

Object.assign(api, {
  archGetDiagram: async () => diagram,
  archStamp: () => new Promise(() => {}),
  designsStamp: () => new Promise(() => {}),
  designsApplyOps: async () => design,
  archSaveDiagram: async () => {
    saves += 1
    if (refuseSave) throw new Error('refused')

    return diagram
  },
})

/** Longer than the autosave debounce. */
const afterAutosave = () => act(() => new Promise((done) => setTimeout(done, 900)))

test('an open diagram offers a Viewer no edit mode or rename', async () => {
  for (const [name, allowed] of ROLES) {
    role = name
    const view = await mount(createElement(DiagramCanvas, { teamId: 'team-1', initial: diagram }))

    await view.fire(view.button('2D'), 'click')
    assert.equal(Boolean(view.button('Edit')), allowed, name)
    assert.equal(view.container.querySelector('input')!.readOnly, !allowed, name)
    await view.unmount()
  }
})

// The dev build runs under StrictMode, which runs every effect twice on mount.
test('opening a diagram saves nothing, and renaming it still does', async () => {
  role = 'EDITOR'
  saves = 0
  const view = await mount(
    createElement(DiagramCanvas, { teamId: 'team-1', initial: diagram }),
    true,
  )

  await afterAutosave()
  assert.equal(saves, 0, 'on open')

  const input = view.container.querySelector('input')!
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

  await act(async () => {
    setValue.call(input, 'Renamed')
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
  await afterAutosave()
  assert.equal(saves, 1, 'after a rename')
  await view.unmount()
})

test('diagram undo and redo do nothing once the role drops to Viewer', async () => {
  role = 'EDITOR'
  const save = api.archSaveDiagram
  const sent: string[] = []
  const element = () => createElement(DiagramCanvas, { teamId: 'team-1', initial: diagram })

  api.archSaveDiagram = async (_teamId, _id, body) => {
    assert.ok('ops' in body)
    sent.push(body.ops.map((op) => op.type).join())
    const added = body.ops.flatMap((op) => (op.type === 'upsertNodes' ? op.nodes : []))

    return { ...diagram, nodes: added, updatedAt: `2026-01-02T00:00:0${String(sent.length)}Z` }
  }
  const view = await mount(element())
  const press = async (name: string, shiftKey = false) => {
    role = name
    await view.render(element())
    await act(async () => {
      document.body.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key: 'z',
          metaKey: true,
          shiftKey,
          bubbles: true,
        }) as never,
      )
    })
    await afterAutosave()
  }

  await view.fire(view.button('2D'), 'click')
  await view.fire(view.button('Edit'), 'click')
  await view.fire(view.button(' Step'), 'click')
  await afterAutosave()
  assert.deepEqual(sent, ['upsertNodes'], 'added')

  await press('VIEWER')
  assert.deepEqual(sent, ['upsertNodes'], 'Viewer undo')

  // The same keys still work for an Editor, so the history was there all along.
  await press('EDITOR')
  assert.deepEqual(sent, ['upsertNodes', 'deleteNodes'], 'Editor undo')

  await press('VIEWER', true)
  assert.deepEqual(sent, ['upsertNodes', 'deleteNodes'], 'Viewer redo')
  await view.unmount()
  api.archSaveDiagram = save
})

const design = {
  id: 'design-1',
  teamId: 'team-1',
  name: 'Example',
  pages: [
    {
      id: 'page-1',
      name: 'Page 1',
      links: [],
      objects: [
        { id: 'note-1', type: 'note', text: 'Note', x: 0, y: 0, width: 200, height: 120 },
        { id: 'section-1', type: 'section', title: 'Flow', x: 0, y: 200, width: 400, height: 300 },
        {
          id: 'frame-1',
          type: 'frame',
          title: 'Screen',
          x: 500,
          y: 0,
          width: 390,
          height: 640,
          html: '<p>Screen</p>',
        },
      ],
    },
  ],
  ...stamps,
} as const

const designCanvas = () =>
  createElement(DesignCanvas, { teamId: 'team-1', initial: structuredClone(design) as never })

const openDesign = () => mount(designCanvas())

test('a right-click gives a Viewer nothing to delete, resize or link', async () => {
  for (const [name, allowed] of ROLES) {
    role = name
    const view = await openDesign()
    const has = (selector: string) => Boolean(view.container.querySelector(selector))

    assert.equal(has('.react-flow__handle.connectable'), allowed, `${name} link`)
    await view.fire(view.text('Note'), 'contextmenu')
    assert.equal(has('.react-flow__resize-control'), allowed, `${name} resize`)
    for (const type of ['keydown', 'keyup'])
      await act(async () => {
        document.dispatchEvent(
          new dom.KeyboardEvent(type, { key: 'Delete', code: 'Delete', bubbles: true }) as never,
        )
        await new Promise((done) => setTimeout(done, 50))
      })
    assert.equal(Boolean(view.text('Note')), !allowed, `${name} delete`)
    await view.unmount()
  }
})

test('an open design offers a Viewer no tools, history or title editing', async () => {
  for (const [name, allowed] of ROLES) {
    role = name
    const view = await openDesign()

    for (const label of ['Select', 'Sticky note', 'Undo', 'Shape'])
      assert.equal(Boolean(view.button(label)), allowed, `${name} ${label}`)
    assert.equal(view.button('Example')!.disabled, !allowed, name)
    assert.equal(
      Boolean(view.container.querySelector('.react-flow__node.draggable')),
      allowed,
      `${name} drag`,
    )

    await view.fire(view.text('Note'), 'dblclick')
    assert.equal(Boolean(view.container.querySelector('textarea')), allowed, `${name} note`)
    await view.fire(view.text('Flow'), 'dblclick')
    assert.equal(
      Boolean(view.container.querySelector('input[aria-label="Title"]')),
      allowed,
      `${name} section title`,
    )
    await view.unmount()
  }
})

test('a chat page offers a Viewer no "Add to design"', async () => {
  for (const [name, allowed] of ROLES) {
    role = name
    addToDesign = false
    const view = await mount(
      createElement(ArtifactView, {
        teamId: 'team-1',
        artifactId: 'artifact-1',
        onAskAgent: () => undefined,
        onOpenDesign: () => undefined,
      }),
    )

    assert.equal(addToDesign, allowed, name)
    await view.unmount()
  }
})

test('an editor keeps every control of an open canvas, and a Viewer none that writes', async () => {
  for (const [name, allowed] of [
    ['EDITOR', true],
    ['VIEWER', false],
  ] as const) {
    role = name
    const map = await mount(
      createElement(DiagramCanvas, {
        teamId: 'team-1',
        initial: diagram,
        onAsk: () => undefined,
        onCopy: () => undefined,
      }),
    )

    for (const label of ['Ask Mexerica', 'Project memory', 'Browse', 'Edit'])
      assert.equal(Boolean(map.button(label)), allowed, `${name} map ${label}`)
    assert.ok(map.button('3D'), `${name} map 3D`)
    if (allowed) {
      await map.fire(map.button('Edit'), 'click')
      for (const label of [' Step', '+ Group']) assert.ok(map.button(label), `${name} map ${label}`)
      assert.ok(map.container.querySelector('button[title="Undo"]'), `${name} map undo`)
      assert.ok(map.container.querySelector('button[title="Redo"]'), `${name} map redo`)

      refuseSave = true
      await map.fire(map.button(' Step'), 'click')
      await afterAutosave()
      assert.ok(map.button('Try again'), `${name} map retry`)
      assert.ok(map.button('Save a copy'), `${name} map copy`)
      refuseSave = false
    }
    await map.unmount()

    const view = await mount(
      createElement(DesignCanvas, {
        teamId: 'team-1',
        initial: {
          ...structuredClone(design),
          pages: [...design.pages, { id: 'page-2', name: 'Page 2', links: [], objects: [] }],
          reviews: [],
        } as never,
        onOpenAgentChat: () => undefined,
      }),
    )
    const shown = (label: string) =>
      [...document.body.querySelectorAll('[role="menuitem"]')].some(
        (el) => el.textContent === label,
      )

    for (const label of ['Ask Mexerica', 'Project memory'])
      assert.equal(Boolean(view.button(label)), allowed, `${name} design ${label}`)
    assert.ok(view.button('Review screen'), `${name} design review`)

    await view.fire(view.container.querySelector('button[title="Pages"]'), 'click')
    assert.ok(shown('Page 2'), `${name} pages`)
    for (const label of [
      'New page',
      'Move up',
      'Move down',
      'Rename page',
      'Duplicate page',
      'Delete page',
    ])
      assert.equal(shown(label), allowed, `${name} ${label}`)
    await view.unmount()
  }
})

test('undo and redo do nothing once the role drops to Viewer', async () => {
  role = 'EDITOR'
  const view = await openDesign()
  const become = (name: string) => {
    role = name

    return view.render(designCanvas())
  }
  const press = (type: string, key: string, init: Record<string, boolean> = {}) =>
    act(async () => {
      document.body.dispatchEvent(
        new dom.KeyboardEvent(type, { key, code: key, bubbles: true, ...init }) as never,
      )
      await new Promise((done) => setTimeout(done, 50))
    })
  const undo = () => press('keydown', 'z', { metaKey: true })
  const redo = () => press('keydown', 'z', { metaKey: true, shiftKey: true })

  await view.fire(view.text('Note'), 'contextmenu')
  await press('keydown', 'Delete')
  await press('keyup', 'Delete')
  assert.equal(Boolean(view.text('Note')), false, 'deleted')

  await become('VIEWER')
  await undo()
  assert.equal(Boolean(view.text('Note')), false, 'Viewer undo')

  // The same keys still work for an Editor, so the history was there all along.
  await become('EDITOR')
  await undo()
  assert.equal(Boolean(view.text('Note')), true, 'Editor undo')

  await become('VIEWER')
  await redo()
  assert.equal(Boolean(view.text('Note')), true, 'Viewer redo')
  await view.unmount()
})
