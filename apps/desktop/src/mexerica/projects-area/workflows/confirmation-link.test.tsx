import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Workflow } from './model'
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

const ops: ProjectOperation[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_team: string, op: ProjectOperation): Promise<ProjectResponse> => {
      ops.push(op)

      return { ok: false, status: 500, message: 'stop here' }
    },
  },
})
mock.module('../../../components/ui/toast', () => ({
  toast: { success: () => {}, error: () => {}, apiError: () => {} },
}))
mock.module('../../../components/Modal', () => ({
  Modal: (props: { children: unknown; footer?: unknown }) =>
    createElement('div', { 'data-modal': true }, props.children as never, props.footer as never),
}))

const { createRoot } = await import('react-dom/client')
const { WorkflowCard } = await import('./WorkflowCard')

const workflow: Workflow = {
  id: 'a'.repeat(24),
  projectId: '00000000-0000-4000-8000-000000000001',
  name: 'Pedidos',
  sessionId: 's1',
  createdBy: 'owner',
  enabled: true,
  revision: 1,
  maxConcurrentRuns: 2,
  maxAttemptsPerStage: 3,
  maxTokensPerRun: null,
  stages: [{ kind: 'confirmation_wait', key: 'c', title: 'Assinatura', timeoutMinutes: 60 }],
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-20T12:00:00.000Z',
}
let root: ReturnType<typeof createRoot> | undefined

async function openStart(userId: string, canLink?: boolean) {
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  root = createRoot(container)
  await act(async () =>
    root!.render(
      createElement(WorkflowCard, {
        teamId: 't',
        userId,
        projectId: workflow.projectId,
        workflow,
        runs: [],
        library: { canEdit: true },
        canLink,
      }),
    ),
  )
  await click(start(container))
  const dialog = container.querySelector('[data-modal]')!

  return { dialog, link: () => dialog.querySelector<HTMLInputElement>('input[type="url"]') }
}
const start = (scope: ParentNode) =>
  [...scope.querySelectorAll('button')].find(
    (entry) => entry.textContent?.trim() === 'Iniciar execução',
  )!
const click = (target: HTMLElement) =>
  act(async () => {
    target.click()
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
const type = (target: Element, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      target,
      value,
    )
    target.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })

afterEach(async () => {
  await act(async () => root?.unmount())
  dom.document.body.innerHTML = ''
  ops.length = 0
})

test.each([
  ['someone other than the creator', 'someone', true],
  ['a server that does not announce it', 'owner', undefined],
] as const)('no link field for %s', async (_name, userId, canLink) => {
  const { link } = await openStart(userId, canLink)

  assert.equal(link(), null)
})

test('an invalid link blocks the start, a valid one goes with it', async () => {
  const { dialog, link } = await openStart('owner', true)

  await type(dialog.querySelector('input')!, '482')
  for (const bad of ['http://sign.example.com', 'https://ana:x@sign.example.com', 'portal']) {
    await type(link()!, bad)
    assert.equal(start(dialog).hasAttribute('disabled'), true, bad)
    assert.equal(link()!.getAttribute('aria-invalid'), 'true')
  }
  await type(link()!, 'https://sign.example.com/a')
  await click(start(dialog))
  assert.deepEqual(
    ops.find((op) => op.kind === 'startWorkflowRun'),
    {
      kind: 'startWorkflowRun',
      projectId: workflow.projectId,
      workflowId: workflow.id,
      confirmationRequest: '482',
      confirmationLink: 'https://sign.example.com/a',
      expectedRevision: 1,
    },
  )
})
