import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract'
import type { Workflow, WorkflowRun, WorkflowsOperation } from './contract'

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
const at = '2026-12-20T12:00:00.000Z'
const ops: WorkflowsOperation[] = []
const messages: string[] = []
const opened: string[] = []
let failures: Partial<
  Record<WorkflowsOperation['kind'], { status: number; code: string; message: string }>
> = {}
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
const stageAgent = {
  key: 'work',
  title: 'Trabalho',
  kind: 'agent_step' as const,
  timeoutMinutes: 60,
  instructions: 'Faça o trabalho',
}
const stageApproval = {
  key: 'approve',
  title: 'Aprovar',
  kind: 'human_approval' as const,
  timeoutMinutes: 1_440,
  prompt: 'Aprovar o deploy?',
}
const stageNotify = {
  key: 'announce',
  title: 'Anunciar',
  kind: 'notify' as const,
  timeoutMinutes: 5,
  message: 'Pronto.',
}
const makeWorkflow = (id: string, name: string, over: Partial<Workflow> = {}): Workflow => ({
  id,
  projectId,
  name,
  sessionId: 's1',
  createdBy: owner,
  enabled: true,
  revision: 1,
  maxConcurrentRuns: 2,
  maxAttemptsPerStage: 3,
  maxTokensPerRun: null,
  stages: [stageAgent, stageApproval, stageNotify],
  createdAt: at,
  updatedAt: at,
  ...over,
})
const makeRun = (id: string, workflowId: string, over: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id,
  projectId,
  workflowId,
  status: 'queued',
  stageIndex: 0,
  attempt: 0,
  input: null,
  lastOutput: null,
  lastVerdict: null,
  tokens: 0,
  reason: null,
  queuedAt: at,
  stageStartedAt: at,
  stageDeadlineAt: null,
  endedAt: null,
  createdAt: at,
  updatedAt: at,
  ...over,
})
const w1 = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const w2 = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const runWaiting = '111111111111111111111111'
const runDone = '222222222222222222222222'
const runFailed = '333333333333333333333333'
const runPaused = '444444444444444444444444'
const runActive = '666666666666666666666666'
let workflows: Workflow[] = []
let runs: WorkflowRun[] = []

function reset() {
  ops.length = 0
  messages.length = 0
  opened.length = 0
  failures = {}
  workflows = [
    makeWorkflow(w1, 'Corrigir PR'),
    makeWorkflow(w2, 'Incidente', { enabled: false, stages: [stageAgent, stageNotify] }),
  ]
  runs = [
    makeRun(runDone, w1, {
      status: 'completed',
      stageIndex: 2,
      lastOutput: 'Tudo certo',
      endedAt: at,
    }),
    makeRun(runWaiting, w1, {
      status: 'waiting_approval',
      stageIndex: 1,
      lastOutput: 'Código pronto',
      lastVerdict: {
        recordedAt: at,
        parse: 'ok',
        outcome: 'OPEN',
        items: [{ item: 'PR-1', state: 'OPEN', reason: 'checks verdes' }],
        changes: [],
      },
    }),
    makeRun(runFailed, w2, { status: 'failed', stageIndex: 0, reason: 'timeout' }),
    makeRun(runPaused, w2, { status: 'paused', stageIndex: 0 }),
    makeRun(runActive, w1, { status: 'queued', stageIndex: 0 }),
  ]
}
reset()

const runStatusAfter = (kind: 'pauseWorkflowRun' | 'resumeWorkflowRun' | 'cancelWorkflowRun') => {
  if (kind === 'pauseWorkflowRun') return 'paused'
  if (kind === 'resumeWorkflowRun') return 'running'

  return 'cancelled'
}

const errorResponse = (status: number, code: string, message: string): ProjectResponse => ({
  ok: false,
  status,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})
const templates = {
  templates: [
    {
      id: 'triage-fix-approve-pr',
      title: 'Triage, fix and approve a PR',
      stages: [
        { key: 'triage', title: 'Triage', kind: 'agent_step', timeoutMinutes: 60 },
        { key: 'fix', title: 'Fix', kind: 'agent_step', timeoutMinutes: 120 },
        { key: 'approve', title: 'Approve', kind: 'human_approval', timeoutMinutes: 1440 },
        { key: 'announce', title: 'Announce', kind: 'notify', timeoutMinutes: 5 },
      ],
    },
  ],
}
const conversations = [
  {
    sessionId: 's1',
    title: 'Ana',
    mexericaProjectId: projectId,
    agentRuntime: 'claude-code',
    lastActiveAt: at,
    createdAt: at,
  },
]

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({ conversations, nextCursor: null }),
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      if (raw.kind === 'capabilities')
        return {
          ok: true,
          value: { projects: 1, area: 1, deliverables: 1, projectWorkflows: 1 },
        }
      if (raw.kind === 'list') return { ok: true, value: { projects: [project] } }
      const op = raw as WorkflowsOperation

      ops.push(op)
      const failure = failures[op.kind]

      if (failure) {
        failures = {}

        return errorResponse(failure.status, failure.code, failure.message)
      }
      if (op.kind === 'workflows') return { ok: true, value: { workflows, runs } }
      if (op.kind === 'workflowTemplates') return { ok: true, value: templates }
      if (op.kind === 'setWorkflowEnabled') {
        const found = workflows.find((item) => item.id === op.workflowId)

        assert.ok(found)
        found.enabled = op.enabled

        return { ok: true, value: found }
      }
      if (op.kind === 'startWorkflowRun') {
        const started = makeRun('555555555555555555555555', op.workflowId)

        runs.unshift(started)

        return { ok: true, value: started }
      }
      if (op.kind === 'decideWorkflowRun') {
        const found = runs.find((item) => item.id === op.runId)

        assert.ok(found)
        found.status = op.decision === 'approve' ? 'completed' : 'failed'
        found.lastOutput = op.decision === 'approve' ? 'Aprovado' : 'Mudanças pedidas'

        return { ok: true, value: found }
      }
      if (
        op.kind === 'pauseWorkflowRun' ||
        op.kind === 'resumeWorkflowRun' ||
        op.kind === 'cancelWorkflowRun'
      ) {
        const found = runs.find((item) => item.id === op.runId)

        assert.ok(found)
        found.status = runStatusAfter(op.kind)

        return { ok: true, value: found }
      }
      if (op.kind === 'removeWorkflow') {
        workflows = workflows.filter((item) => item.id !== op.workflowId)
        runs = runs.filter((item) => item.workflowId !== op.workflowId)

        return { ok: true, value: {} }
      }

      return { ok: true, value: {} }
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
  toast: {
    success: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
    apiError: (title: string) => messages.push(title),
  },
}))
mock.module('../../../components/ui/alert-dialog', () => ({
  AppAlertDialog: (props: {
    open: boolean
    title: string
    description: string
    confirmLabel?: string
    cancelLabel?: string
    onConfirm: () => void | Promise<void>
    onClose: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { 'data-alert': true },
          createElement('h2', null, props.title),
          createElement('p', null, props.description),
          createElement('button', { type: 'button', onClick: props.onClose }, props.cancelLabel),
          createElement(
            'button',
            {
              type: 'button',
              onClick: () => {
                void Promise.resolve(props.onConfirm()).then(() => props.onClose())
              },
            },
            props.confirmLabel,
          ),
        )
      : null,
}))
mock.module('../../../components/ui/menu', () => ({
  Menu: (props: { children: unknown }) => createElement('div', null, props.children as never),
  MenuTrigger: (props: { render?: { props?: Record<string, unknown> }; children: unknown }) =>
    createElement(
      'button',
      { type: 'button', 'aria-label': props.render?.props?.['aria-label'] },
      props.children as never,
    ),
  MenuContent: (props: { children: unknown }) =>
    createElement('div', null, props.children as never),
  MenuItem: (props: { children: unknown; onClick?: () => void }) =>
    createElement('button', { type: 'button', onClick: props.onClick }, props.children as never),
}))
mock.module('../../../components/Modal', () => ({
  Modal: (props: { open: boolean; title: string; children: unknown; footer?: unknown }) =>
    props.open
      ? createElement(
          'div',
          { 'data-modal': true },
          createElement('h2', null, props.title),
          props.children as never,
          props.footer as never,
        )
      : null,
}))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { WorkflowsPage } = await import('./WorkflowsPage')

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container as never)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(createElement(WorkflowsPage, { teamId: team, projectId })))

  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}
const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label)
const click = async (target: Element | undefined) => {
  assert.ok(target, 'Missing button')
  await act(async () => {
    ;(target as HTMLElement).click()
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

beforeEach(() => {
  queryClient.clear()
  reset()
})
afterEach(() => {
  queryClient.clear()
})

test('lists workflows, conversation names, open runs before ended and run details', async () => {
  const view = await mount()

  try {
    await settle(() => view.container.textContent?.includes('Corrigir PR') === true, 'workflows')
    const articles = [...view.container.querySelectorAll('article')]

    assert.equal(articles.length, 2)
    const [firstArticle, secondArticle] = articles

    assert.ok(firstArticle && secondArticle)
    assert.match(firstArticle.textContent ?? '', /Conversa com Bot: Ana/)
    assert.equal(button(firstArticle, 'Iniciar execução')?.hasAttribute('disabled'), false)
    assert.equal(button(secondArticle, 'Iniciar execução')?.hasAttribute('disabled'), true)
    const first = firstArticle.textContent ?? ''

    assert.ok(first.indexOf('Aguardando sua aprovação') < first.indexOf('Concluído'))
    assert.ok(first.indexOf('Pausado') === -1)
    assert.match(first, /Aprovar o deploy\?/)
    assert.match(first, /Última saída/)
    assert.match(first, /Código pronto/)
    assert.match(first, /PR-1 OPEN · checks verdes/)
    assert.match(secondArticle.textContent ?? '', /Pausado/)
    assert.match(secondArticle.textContent ?? '', /Falhou/)
    assert.ok(button(view.container, 'Aprovar'))
    assert.ok(button(view.container, 'Pedir alterações'))
  } finally {
    await view.close()
  }
})

test('approves, asks for changes, pauses, resumes, starts and cancels runs', async () => {
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Aprovar') !== undefined, 'the approval')
    await click(button(view.container, 'Aprovar'))
    await settle(
      () => ops.some((op) => op.kind === 'decideWorkflowRun' && op.decision === 'approve'),
      'approve request',
    )
    await settle(() => view.container.textContent?.includes('Aprovado') === true, 'approval result')

    const rejectOp = ops.find((op) => op.kind === 'decideWorkflowRun')

    assert.equal(rejectOp?.decision, 'approve')
  } finally {
    await view.close()
  }

  queryClient.clear()
  reset()
  const second = await mount()

  try {
    await settle(() => button(second.container, 'Pedir alterações') !== undefined, 'reject button')
    await click(button(second.container, 'Pedir alterações'))
    await settle(
      () => ops.some((op) => op.kind === 'decideWorkflowRun' && op.decision === 'reject'),
      'reject request',
    )
    await settle(
      () => second.container.textContent?.includes('Mudanças pedidas') === true,
      'reject result',
    )
    await click(button(second.container, 'Pausar'))
    await settle(() => ops.some((op) => op.kind === 'pauseWorkflowRun'), 'pause request')
    await settle(() => button(second.container, 'Retomar') !== undefined, 'resume button')
    await click(button(second.container, 'Retomar'))
    await settle(() => ops.some((op) => op.kind === 'resumeWorkflowRun'), 'resume request')
    await click(button(second.container, 'Cancelar'))
    await settle(() => second.container.querySelector('[data-alert]') !== null, 'cancel dialog')
    assert.match(second.container.textContent ?? '', /Cancelar esta execução\?/)
    assert.match(
      second.container.textContent ?? '',
      /As próximas etapas não vão começar, mas um Bot que já esteja trabalhando ainda pode terminar a dele\./,
    )
    await click(button(second.container, 'Cancelar execução'))
    await settle(() => ops.some((op) => op.kind === 'cancelWorkflowRun'), 'cancel request')
    await settle(() => second.container.querySelector('[data-alert]') === null, 'dialog closed')
    const startButton = [...second.container.querySelectorAll('button')].find(
      (entry) => entry.textContent?.trim() === 'Iniciar execução',
    )

    await click(startButton)
    await settle(() => ops.some((op) => op.kind === 'startWorkflowRun'), 'start request')
  } finally {
    await second.close()
  }
})

test('a cancelled run names the step that may still finish, then its result and usage', async () => {
  const active = runs.find((item) => item.id === runActive)

  assert.ok(active)
  Object.assign(active, { status: 'cancelled', cancelledStage: 'may_finish', endedAt: at })
  const sentence = 'Ainda pode terminar'
  const view = await mount()
  const shows = (text: string) => (view.container.textContent ?? '').includes(text)

  try {
    await settle(() => shows(sentence), 'the step still under way')
    Object.assign(active, { cancelledStage: 'finished', tokens: 1200, lastOutput: 'Relato final' })
    await queryClient.invalidateQueries()
    await settle(() => !shows(sentence), 'the finished step')
    assert.ok(shows('Terminou depois do cancelamento'))
    assert.ok(shows('Relato final'))
    assert.match(view.container.textContent ?? '', /1,2\s+mil tokens/)
  } finally {
    await view.close()
  }
})

test('removes a workflow after confirmation and explains open runs', async () => {
  const view = await mount()

  try {
    await settle(() => view.container.querySelectorAll('article').length === 2, 'workflows')
    failures.removeWorkflow = {
      status: 409,
      code: 'workflow_has_open_runs',
      message: 'Workflow still has open runs',
    }
    await click(button(view.container, 'Remover'))
    await settle(() => view.container.querySelector('[data-alert]') !== null, 'remove dialog')
    assert.match(view.container.textContent ?? '', /Remover “Corrigir PR”\?/)
    await click(button(view.container, 'Remover fluxo de trabalho'))
    await settle(
      () =>
        messages.includes(
          'Este fluxo de trabalho ainda tem execuções abertas. Finalize ou cancele-as primeiro.',
        ),
      'open runs toast',
    )
    assert.equal(view.container.querySelectorAll('article').length, 2)
    await click(button(view.container, 'Remover'))
    await settle(() => view.container.querySelector('[data-alert]') !== null, 'remove dialog again')
    await click(button(view.container, 'Remover fluxo de trabalho'))
    await settle(() => view.container.querySelectorAll('article').length === 1, 'workflow removed')
  } finally {
    await view.close()
  }
})

test('maps start and toggle errors to hand-written toasts', async () => {
  const view = await mount()

  try {
    await settle(() => view.container.querySelectorAll('article').length === 2, 'workflows')
    failures.startWorkflowRun = { status: 409, code: 'too_many_runs', message: 'Too many runs' }
    await click(button(view.container, 'Iniciar execução'))
    await settle(
      () =>
        messages.includes(
          'Este fluxo de trabalho já tem execuções abertas demais. Finalize ou cancele uma primeiro.',
        ),
      'too many runs toast',
    )
    failures.startWorkflowRun = { status: 409, code: 'workflow_disabled', message: 'Disabled' }
    await click(button(view.container, 'Iniciar execução'))
    await settle(
      () =>
        messages.includes(
          'Este fluxo de trabalho está desativado. Ative-o para iniciar uma execução.',
        ),
      'disabled toast',
    )
    const switchButtons = [...view.container.querySelectorAll('[role="switch"]')]

    await click(switchButtons[1])
    await settle(
      () => ops.some((op) => op.kind === 'setWorkflowEnabled' && op.workflowId === w2),
      'toggle',
    )
    await settle(() => {
      const secondArticle = view.container.querySelectorAll('article')[1]

      return (
        secondArticle !== undefined &&
        button(secondArticle, 'Iniciar execução')?.hasAttribute('disabled') === false
      )
    }, 'enabled workflow')
    assert.ok(ops.some((op) => op.kind === 'startWorkflowRun'))
  } finally {
    await view.close()
  }
})

test('first use shows an empty state whose action opens New workflow', async () => {
  workflows = []
  runs = []
  const view = await mount()

  try {
    await settle(
      () =>
        view.container.textContent?.includes('Ainda não há fluxos de trabalho neste projeto.') ===
        true,
      'empty state',
    )
    await click(button(view.container, 'Novo fluxo de trabalho'))
    await settle(() => view.container.querySelector('[data-modal]') !== null, 'new workflow modal')
    assert.match(view.container.textContent ?? '', /Novo fluxo de trabalho/)
  } finally {
    await view.close()
  }
})
