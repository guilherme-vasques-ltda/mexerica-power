import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { BridgeOp } from '../../../shared/mexerica/bot-bridge'
import type { Item } from '../../components/sidebar/types'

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
const { PersonalCapy } = await import('./PersonalCapy')
const { useCapyProjectRows } = await import('./useCapyProjectRows')
const { SidebarSectionList } = await import('../../components/sidebar/sections-list')
const { useServerProjects } = await import('../projects/queries')
const { withServerProjects } = await import('../projects/sidebar')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { selectCaptain } = await import('./personal-capy-session')

const revision = 'c'.repeat(64)
const power = '11111111-1111-4111-8111-111111111111'
const captain = (id: string, name: string) => ({
  id,
  name,
  projectId: 'orchard',
  status: 'idle' as const,
  description: '',
})
const linked = captain('jam_orchard', 'Orchard')
const loose = captain('jam_harbor', 'Harbor')
const jobs: Item[] = [
  {
    key: 'agent-session:s1',
    label: 'Native job',
    enabled: true,
    task: true,
    mexericaProjectId: power,
  },
]

function Tasks({ teamId }: { teamId: string }) {
  const [folded, setFolded] = useState<string[]>([])
  const toggle = ({ title }: { title?: string }) =>
    setFolded((all) =>
      all.includes(title!) ? all.filter((key) => key !== title) : [...all, title!],
    )
  const projects = useServerProjects(teamId)
  const wrap = useCapyProjectRows(teamId, toggle)
  const items = wrap(
    withServerProjects(jobs, projects, (key) => ({ onActivate: () => toggle({ title: key }) })),
  )
  const nothing = () => {}

  return createElement(SidebarSectionList, {
    sections: [{ items, compact: true }],
    scope: { kind: 'team', teamId },
    active: '',
    teamView: true,
    newChatActive: false,
    archivingIds: new Set<string>(),
    isGroupCollapsed: ({ title }) => folded.includes(title!),
    toggleGroup: toggle,
    favoriteMatch: () => undefined,
    canFavorite: () => false,
    toggleFavorite: nothing,
    onItemMenu: nothing,
    onSelect: nothing,
  })
}

function App({ teamId, manage }: { teamId: string; manage?: boolean }) {
  return createElement(
    CurrentUserContext.Provider,
    { value: { id: 'user' } as never },
    createElement('nav', null, createElement(PersonalCapy, { teamId, tasks: true })),
    createElement('section', { id: 'tree' }, createElement(Tasks, { teamId })),
    manage ? createElement(PersonalCapy, { teamId, onClose: () => {} }) : null,
  )
}

type Link = { source: string; sourceId: string; mexericaProject: string }

async function mount(teamId: string, server: { links: Link[]; offered: boolean }, manage = false) {
  const asked: string[] = []
  const bridge = async (_team: string, op: BridgeOp) => {
    asked.push(op.kind)
    if (op.kind === 'capabilities')
      return { personalCapy: 3, ...(server.offered && { capyProjects: 1 }) }
    if (op.kind === 'capy-captains')
      return { connected: true, revision, items: [], chosen: [linked, loose], cursor: null }
    if (op.kind === 'capy-tree')
      return {
        connected: true,
        revision,
        links: server.links,
        captains: server.links.map((link) => ({
          ...linked,
          mexericaProject: link.mexericaProject,
        })),
      }
    if (op.kind === 'capy-sources')
      return { projects: [{ id: 'orchard', name: 'Orchard project' }], captains: [linked, loose] }
    if (op.kind === 'capy-link') {
      server.links = []

      return { ok: true }
    }
    assert.fail(`unexpected ${op.kind}`)
  }

  Object.assign(dom, {
    api: {
      mexericaSharedTaskEpoch: async () => 1,
      onMexericaSharedTaskScope: () => () => {},
      mexericaBotBridge: bridge,
      mexericaProjects: async (_team: string, op: { kind: string }) => ({
        ok: true,
        value:
          op.kind === 'capabilities'
            ? { projects: 1 }
            : {
                projects: [
                  {
                    id: power,
                    name: 'Mexerica Power',
                    folder: 'Mexerica/power',
                    repos: [],
                    revision: 1,
                  },
                ],
              },
      }),
    },
  })
  for (const { id } of [linked, loose]) selectCaptain(`${teamId}:user:1:${revision}`, id, true)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const wait = async () => {
    for (let i = 0; i < 6; i++)
      await act(async () => {
        await Bun.sleep(8)
      })
  }

  await act(async () => {
    root.render(createElement(App, { teamId, manage }))
  })
  await wait()
  const text = (selector: string) => container.querySelector(selector)?.textContent ?? ''
  const button = (label: string) =>
    [...dom.document.querySelectorAll('button, [role="button"]')].find(
      (item) => item.textContent.trim() === label,
    )
  const click = async (label: string) => {
    const element = button(label)

    assert(element, label)
    await act(() => (element as unknown as { click: () => void }).click())
    await wait()
  }
  const close = async () => {
    await act(() => root.unmount())
    queryClient.clear()
    container.remove()
  }

  return { asked, text, click, close, body: () => dom.document.body.textContent }
}

const link: Link = { source: 'captain', sourceId: linked.id, mexericaProject: power }

test('a linked Captain shows once, inside its project, and its group folds', async () => {
  const page = await mount('team-linked', { links: [link], offered: true })

  try {
    assert.match(page.text('#tree'), /Mexerica Power.*Capy.*Orchard.*Mexerica.*Native job/)
    assert.match(page.text('nav'), /Harbor/)
    assert.doesNotMatch(page.text('nav'), /Orchard/)
    await page.click('Capy')
    assert.doesNotMatch(page.text('#tree'), /Orchard/)
    assert.match(page.text('#tree'), /Native job/)
  } finally {
    await page.close()
  }
})

test('unlinking returns the Captain to the general section and restores the project', async () => {
  const page = await mount('team-unlink', { links: [link], offered: true }, true)

  try {
    assert.match(page.body(), /Captain: Orchard/)
    await page.click('Unlink')
    // The pressed button is gone, so focus lands on the add row instead of the page.
    assert.equal(document.activeElement?.getAttribute('aria-label'), 'Capy project or Captain')
    assert.match(page.text('nav'), /Orchard/)
    assert.doesNotMatch(page.text('#tree'), /Capy|Orchard/)
    assert.match(page.text('#tree'), /Mexerica Power.*Native job/)
  } finally {
    await page.close()
  }
})

test('an older server offers no links and is never asked for them', async () => {
  const page = await mount('team-old', { links: [link], offered: false }, true)

  try {
    assert.equal(
      page.asked.some((kind) => ['capy-tree', 'capy-sources', 'capy-link'].includes(kind)),
      false,
    )
    assert.doesNotMatch(page.body(), /Show in your projects/)
    assert.match(page.text('nav'), /Orchard/)
    assert.doesNotMatch(page.text('#tree'), /Capy/)
  } finally {
    await page.close()
  }
})
