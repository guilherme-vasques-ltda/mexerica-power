import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
notifyManager.setScheduler(queueMicrotask)

const team = 'team-a'
const projectId = '00000000-0000-4000-8000-000000000001'
const groupId = '22222222-2222-2222-2222-222222222222'
const owner = 'owner'
const opened: string[] = []
const project = {
  id: projectId,
  name: 'Loja',
  folder: 'Mexerica/loja',
  repos: [],
  instructions: '',
  visibility: 'team' as const,
  memberIds: [],
  createdBy: owner,
  canEdit: true,
  revision: 1,
}
let deliverablesOn = true
const task = {
  ref: 'task:a',
  title: 'Tarefa A',
  state: 'waiting' as const,
  who: 'Codex',
  lastActivityAt: null,
  source: 'native' as const,
  sessionId: 's1',
}

Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation): Promise<ProjectResponse> => {
      if (op.kind === 'capabilities')
        return {
          ok: true,
          value: {
            projects: 1,
            area: 1,
            ...(deliverablesOn ? { deliverables: 1 } : {}),
          },
        }

      return { ok: true, value: { projects: [project] } }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: owner }) }))
mock.module('../../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((option) =>
        createElement('option', { key: option.value, value: option.value }, option.label),
      ),
    ),
}))
mock.module('../../../components/ui/toast', () => ({
  toast: { success: () => undefined, error: () => undefined, apiError: () => undefined },
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
// The real check, which reads the server's answer above.
const { useCapability } = await import('../../projects/queries')
const { projectCapabilities, request } = await import('../../projects/client')

mock.module('../../projects/queries', () => ({
  useCapability,
  useServerProject: () => ({ project, loading: false }),
  useServerProjects: () => [project],
  useProjectCatalog: () => ({ projects: [project], complete: true }),
  useProjectsAreaEnabled: () => true,
  useProjectManagementEnabled: () => false,
  useProjectBotEnabled: () => false,
  useProjectCategoriesEnabled: () => false,
  useProjectDriveFolderEnabled: () => false,
  useProjectNotesEnabled: () => false,
  refreshProjects: async () => undefined,
}))
mock.module('../../projects/RepoList', () => ({ RepoList: () => null }))
mock.module('../../projects/WhoSees', () => ({ WhoSees: () => null }))
mock.module('../../projects/ProjectNotes', () => ({ ProjectNotes: () => null }))
mock.module('../../projects/ProjectSections', () => ({
  ProjectSections: () => null,
  SectionNav: () => null,
}))
mock.module('../../projects/useProjectSections', () => ({ useFolderSection: () => false }))
mock.module('../../plugins/queries', () => ({
  usePlugins: () => ({ data: { destinations: [], features: [] } }),
}))
mock.module('../home/ProjectHome', () => ({ ProjectHome: () => null }))
mock.module('../CaptainChat', () => ({ CaptainChat: () => null }))
mock.module('../berga/Welcome', () => ({ BergaFace: () => null }))
mock.module('../../lib/taskProjects', () => ({ startNextTaskIn: () => undefined }))
mock.module('../../projects/client', () => ({
  ProjectError: class ProjectError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message)
    }
  },
  projectCapabilities,
  createProject: async () => project,
  removeProject: async () => undefined,
  updateProject: async () => project,
  request,
  loadArea: async () => ({
    groups: [{ id: groupId, name: 'Front end', order: 1 }],
    placements: [],
  }),
  createGroup: async () => undefined,
  renameGroup: async () => undefined,
  deleteGroup: async () => undefined,
  placeTask: async () => undefined,
  localProjectFolder: async () => '/home/me/Mexerica/loja',
}))
mock.module('../useAreaData', () => ({
  linkedConnections: () => [],
  areaKeys: { area: () => ['area'], external: () => ['external'] },
  useNativeTasks: () => ({ byProject: new Map([[projectId, [task]]]), settled: true }),
  useExternalTasks: () => ({
    settled: true,
    byProject: new Map(),
    failed: false,
    behindSince: null,
  }),
  useProjectArea: () => ({
    area: {
      groups: [{ id: groupId, name: 'Front end', order: 1 }],
      placements: [{ ref: 'task:a', groupId }],
    },
    ready: true,
    error: false,
    refetch: async () => undefined,
  }),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { ProjectPage } = await import('../../projects/ProjectPage')
const { ProjectsPage } = await import('../ProjectsPage')
const { clearGroupDeliverablesFilter, deliverablesPageOf, groupDeliverablesFilter } =
  await import('./navigation')

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(element))

  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}
const button = (view: { container: Element }, label: string) =>
  [...view.container.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === label,
  )

afterEach(() => {
  queryClient.clear()
  deliverablesOn = true
  opened.length = 0
  clearGroupDeliverablesFilter()
})

test('a project page shows the Deliverables link only when the server offers it', async () => {
  deliverablesOn = true
  const withIt = await mount(createElement(ProjectPage, { teamId: team, projectId }))

  try {
    await settle(() => withIt.container.querySelector('h1') !== null, 'the project page')
    await settle(() => button(withIt, 'Entregáveis') !== undefined, 'the deliverables link')
    await act(async () => button(withIt, 'Entregáveis')!.click())
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables$`))
  } finally {
    await withIt.close()
  }

  deliverablesOn = false
  queryClient.clear()
  opened.length = 0
  const without = await mount(createElement(ProjectPage, { teamId: team, projectId }))

  try {
    await settle(() => without.container.querySelector('h1') !== null, 'the older project page')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(button(without, 'Entregáveis'), undefined)
  } finally {
    await without.close()
  }
})

test('a group shows Deliverables only with the capability and opens the filtered list', async () => {
  deliverablesOn = true
  const view = await mount(
    createElement(ProjectsPage, {
      teamId: team,
      filter: `${projectId}/${groupId}`,
      onFilterChange: () => undefined,
      onOpenConversation: () => undefined,
      onOpenAgentChat: () => undefined,
    }),
  )

  try {
    await settle(() => view.container.querySelector('h1')?.textContent === 'Front end', 'the group')
    await settle(() => button(view, 'Entregáveis') !== undefined, 'the group deliverables link')
    await act(async () => button(view, 'Entregáveis')!.click())
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/deliverables$`))
    assert.deepEqual(groupDeliverablesFilter(team, projectId), {
      teamId: team,
      projectId,
      sessionIds: ['s1'],
      groupName: 'Front end',
    })
  } finally {
    await view.close()
  }

  deliverablesOn = false
  queryClient.clear()
  opened.length = 0
  const older = await mount(
    createElement(ProjectsPage, {
      teamId: team,
      filter: `${projectId}/${groupId}`,
      onFilterChange: () => undefined,
      onOpenConversation: () => undefined,
      onOpenAgentChat: () => undefined,
    }),
  )

  try {
    await settle(
      () => older.container.querySelector('h1')?.textContent === 'Front end',
      'the older group',
    )
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(button(older, 'Entregáveis'), undefined)
  } finally {
    await older.close()
  }
})

test('a deliverables address opens a page only with valid ids', () => {
  const deliverableId = '10000000-0000-4000-8000-000000000001'

  assert.deepEqual(deliverablesPageOf(`${projectId}/deliverables`), { projectId })
  assert.deepEqual(deliverablesPageOf(`${projectId}/deliverables/${deliverableId}`), {
    projectId,
    deliverableId,
  })
  assert.equal(deliverablesPageOf('..%2F..%2Fx/deliverables'), null)
  assert.equal(deliverablesPageOf(`${projectId}/deliverables/../../etc`), null)
  assert.equal(deliverablesPageOf(`${projectId}/deliverables/not-an-id`), null)
  const trash = { projectId, view: 'trash' }

  assert.deepEqual(deliverablesPageOf(`${projectId}/deliverables/trash`), trash)
  assert.deepEqual(deliverablesPageOf(`${projectId}/deliverables/${deliverableId}/history`), {
    projectId,
    deliverableId,
    view: 'history',
  })
  assert.equal(deliverablesPageOf(`${projectId}/deliverables/${deliverableId}/trash`), null)
  assert.equal(deliverablesPageOf(`${projectId}/deliverables/trash/history`), null)
  assert.equal(deliverablesPageOf(`${projectId}/${groupId}`), null)
  assert.equal(deliverablesPageOf(undefined), null)
})
