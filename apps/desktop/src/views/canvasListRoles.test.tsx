// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

// Run with: cd apps/desktop && bun test src/views/canvasListRoles.test.tsx

let role = 'ADMINISTRATOR'
let rows: object[] = []
let offered = { toolbar: false, emptyState: false, chatButton: false, rowMenu: false }
let openMenu: ((row: object, at: object) => void) | undefined
let menuKeys: string[] = []

mock.module('../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../hooks/useWorkspaceTab', () => ({ useWorkspaceTab: () => ({ isActive: true }) }))
mock.module('../hooks/useToolbarPrimaryAction', () => ({
  useToolbarPrimaryAction: (label: string | null) => {
    offered.toolbar ||= label !== null
  },
}))
mock.module('./VisualStart', () => ({
  VisualStart: (props: { ask?: object }) => {
    offered.emptyState = true
    offered.chatButton = Boolean(props.ask)

    return null
  },
}))
mock.module('./useVisualProjects', () => ({
  useVisualProjects: () => ({ filter: false, includes: () => true }),
}))
mock.module('../components/ContextMenu', () => ({
  ContextMenu: (props: { items: { key: string }[] }) => {
    menuKeys = props.items.map((item) => item.key)

    return null
  },
}))
mock.module('../components/Table', () => ({
  Table: (props: { onRowContextMenu?: (row: object, at: object) => void }) => {
    openMenu = props.onRowContextMenu

    return null
  },
}))
mock.module('../architecture/Canvas', () => ({ DiagramCanvas: () => null }))
mock.module('../design/canvas/DesignCanvas', () => ({ DesignCanvas: () => null }))

const dom = new Window()

Object.assign(dom, {
  api: {
    archListDiagrams: () => Promise.resolve({ diagrams: rows, capabilities: { mapOps: true } }),
    designsList: () => Promise.resolve(rows),
    atlasListTeamMembers: () => Promise.resolve([]),
  },
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  location: dom.location,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { ArchitectureView } = await import('./ArchitectureView')
const { DesignsView } = await import('./DesignsView')

const ROLES = [
  ['ADMINISTRATOR', true],
  ['EDITOR', true],
  ['VIEWER', false],
] as const

const DESCRIPTION = {
  Architecture: 'Architecture diagrams map how your systems connect.',
  Designs: "Lay out a product's screens on one canvas",
}

for (const [name, View] of [
  ['Architecture', ArchitectureView],
  ['Designs', DesignsView],
] as const) {
  test(`${name} offers a Viewer no create button or writing row action`, async () => {
    const { createRoot } = await import('react-dom/client')

    for (const [viewer, allowed] of ROLES) {
      role = viewer
      offered = { toolbar: false, emptyState: false, chatButton: false, rowMenu: false }

      for (const listed of [[], [{ id: 'example', name: 'Example' }]]) {
        rows = listed
        openMenu = undefined
        menuKeys = []
        const container = dom.document.createElement('div')
        const root = createRoot(container as unknown as HTMLElement)

        await act(async () => {
          root.render(
            createElement(
              QueryClientProvider,
              { client: new QueryClient() },
              createElement(View, {
                teamId: 'team-1',
                refreshKey: 0,
                onOpenAgentChat: () => undefined,
              }),
            ),
          )
        })
        await act(() => new Promise((done) => setTimeout(done, 20)))
        if (listed.length === 0)
          assert.equal(
            container.textContent.includes(DESCRIPTION[name]),
            !allowed,
            `${viewer} description`,
          )
        else {
          await act(async () => openMenu!(listed[0]!, { clientX: 0, clientY: 0 }))
          assert.ok(menuKeys.includes('copy-link'), `${viewer} copy link`)
          assert.ok(menuKeys.includes('open-in-chat'), `${viewer} open in chat`)
          offered.rowMenu = menuKeys.includes('delete')
          assert.equal(menuKeys.includes('rename'), allowed && name === 'Designs', viewer)
        }
        await act(() => root.unmount())
      }
      assert.deepEqual(
        offered,
        { toolbar: allowed, emptyState: allowed, chatButton: allowed, rowMenu: allowed },
        viewer,
      )
    }
  })
}
