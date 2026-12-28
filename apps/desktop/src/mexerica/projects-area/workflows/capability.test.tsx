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
let workflowsOn = true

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
            ...(workflowsOn ? { projectWorkflows: 1 } : {}),
          },
        }
      if (op.kind === 'list') return { ok: true, value: { projects: [project] } }

      return { ok: true, value: { workflows: [], runs: [] } }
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
  toast: { success: () => true, error: () => true, apiError: () => true },
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
// The real check, which reads the server's answer above.
const { useCapability } = await import('../../projects/queries')

mock.module('../../projects/queries', () => ({
  useCapability,
  useServerProject: () => ({ project, loading: false }),
  useServerProjects: () => [project],
  useProjectsAreaEnabled: () => true,
  useProjectManagementEnabled: () => false,
  useProjectCategoriesEnabled: () => false,
  useProjectDriveFolderEnabled: () => false,
  useProjectNotesEnabled: () => false,
  refreshProjects: async () => true,
}))
mock.module('../../projects/RepoList', () => ({ RepoList: () => null }))
mock.module('../../projects/WhoSees', () => ({ WhoSees: () => null }))
mock.module('../../projects/ProjectNotes', () => ({ ProjectNotes: () => null }))
mock.module('../../projects/ProjectSections', () => ({
  ProjectSections: () => null,
  SectionNav: () => null,
}))
mock.module('../../projects/useProjectSections', () => ({ useFolderSection: () => false }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { ProjectPage } = await import('../../projects/ProjectPage')
const { WorkflowsPage } = await import('./WorkflowsPage')
const { workflowsPageOf } = await import('./navigation')

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container as never)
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
  workflowsOn = true
  opened.splice(0)
})

test('a project page shows Workflows next to Deliverables only when the server offers it', async () => {
  const withIt = await mount(createElement(ProjectPage, { teamId: team, projectId }))

  try {
    await settle(() => button(withIt, 'Entregáveis') !== undefined, 'the deliverables link')
    await settle(() => button(withIt, 'Fluxos de trabalho') !== undefined, 'the workflows link')
    const workflowsButton = button(withIt, 'Fluxos de trabalho')

    assert.ok(workflowsButton)
    await act(async () => workflowsButton.click())
    assert.match(opened[0] ?? '', new RegExp(`/projects/${projectId}/workflows$`))
  } finally {
    await withIt.close()
  }

  workflowsOn = false
  queryClient.clear()
  opened.splice(0)
  const without = await mount(createElement(ProjectPage, { teamId: team, projectId }))

  try {
    await settle(() => button(without, 'Entregáveis') !== undefined, 'the older project page')
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(button(without, 'Fluxos de trabalho'), undefined)
  } finally {
    await without.close()
  }
})

test('the workflows page says when the server does not offer workflows', async () => {
  workflowsOn = false
  queryClient.clear()
  const view = await mount(createElement(WorkflowsPage, { teamId: team, projectId }))

  try {
    await settle(
      () =>
        view.container.textContent?.includes(
          'Os fluxos de trabalho ainda não estão disponíveis neste servidor.',
        ) === true,
      'the unavailable message',
    )
    assert.ok(
      (view.container.textContent ?? '').includes(
        'Os fluxos de trabalho ainda não estão disponíveis neste servidor.',
      ),
    )
  } finally {
    await view.close()
  }
})

test('a workflows address opens a page only with a valid project id', () => {
  assert.deepEqual(workflowsPageOf(`${projectId}/workflows`), { projectId })
  assert.equal(workflowsPageOf('..%2F..%2Fx/workflows'), null)
  assert.equal(workflowsPageOf(`${projectId}/workflows/extra`), null)
  assert.equal(workflowsPageOf(`${projectId}/deliverables`), null)
  assert.equal(workflowsPageOf(undefined), null)
})
