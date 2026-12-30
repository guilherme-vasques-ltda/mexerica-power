import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract'
import type { Workflow, WorkflowRepairStep, WorkflowRun, WorkflowsOperation } from './contract'
import type { WorkflowList } from './model'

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
const cleanSales = 'produto,quantidade\nCaderno,3\nCaneta,7\n'
const repeatedSales = `produto,quantidade\n${cleanSales}`
const ops: WorkflowsOperation[] = []
const messages: string[] = []
const opened: string[] = []
let failures: Partial<
  Record<WorkflowsOperation['kind'], { status: number; code?: string; message: string }>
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
const automationId = 'cccccccccccccccccccccccc'
const stageRepair = {
  key: 'resume',
  title: 'Ligar de novo',
  kind: 'repair_action' as const,
  timeoutMinutes: 5,
  action: 'automation_resume' as const,
}
let stopped: object[] = []
let answerLost = false
/** Holds or fails the list read that follows a start. */
let reread: (() => Promise<boolean>) | undefined
let workflowResponse: (() => unknown) | undefined
let decided: ((op: WorkflowsOperation, run: WorkflowRun) => void) | undefined
let library = false
let workflows: Workflow[] = []
let runs: WorkflowRun[] = []

function reset() {
  library = false
  ops.length = 0
  messages.length = 0
  opened.length = 0
  failures = {}
  stopped = []
  answerLost = false
  reread = undefined
  workflowResponse = undefined
  decided = undefined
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
      workflowRevision: 1,
      stages: [stageAgent, stageApproval, stageNotify],
      receipts: [
        { stageKey: 'work', attempt: 0, round: 0, at, status: 'recorded', output: 'Código pronto' },
      ],
      proof: { stageKey: 'work', attempt: 0, round: 0, status: 'recorded' },
      verdictOrigin: { stageKey: 'work', attempt: 0, round: 0 },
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

const errorResponse = (
  status: number,
  code: string | undefined,
  message: string,
): ProjectResponse => ({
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
      if (op.kind === 'workflows') {
        if (reread && ops.some((earlier) => earlier.kind === 'startWorkflowRun'))
          if (!(await reread())) return errorResponse(0, 'projects_unreachable', 'No answer')

        const value = workflowResponse
          ? await workflowResponse()
          : { workflows, runs: [...runs], ...(library ? { library: 1, canEdit: true } : {}) }

        return { ok: true, value }
      }
      if (op.kind === 'workflowTemplates') return { ok: true, value: templates }
      if (op.kind === 'previewWorkflowHandoff')
        return {
          ok: true,
          value: {
            input: { state: 'partial', text: 'Resumo:\n    preserve o recuo…' },
            previousOutput: { state: 'omitted' },
            guidance: op.guidance ?? null,
          },
        }
      if (op.kind === 'stoppedAutomations') return { ok: true, value: { automations: stopped } }
      if (op.kind === 'workflowCorrection') {
        const found = workflows.find((item) => item.id === op.workflowId)

        assert.ok(found)
        if (op.revision !== found.revision) return errorResponse(409, 'conflict', 'Review again')
        if (op.action === 'rehearse') {
          return {
            ok: true,
            value: {
              normal: { before: cleanSales, after: cleanSales },
              duplicate: { before: repeatedSales, after: cleanSales },
            },
          }
        }
        found.correction =
          op.action === 'apply' ? { state: 'applied', at, by: owner } : { state: 'available' }
        found.revision += 1

        return { ok: true, value: { revision: found.revision } }
      }
      if (op.kind === 'createWorkflow') {
        const draft = makeWorkflow('cccccccccccccccccccccccc', op.draft.name, {
          enabled: false,
          stages: op.draft.stages,
          sessionId: op.draft.sessionId,
        })

        workflows.push(draft)

        return { ok: true, value: draft }
      }
      if (op.kind === 'setWorkflowEnabled') {
        const found = workflows.find((item) => item.id === op.workflowId)

        assert.ok(found)
        found.enabled = op.enabled

        return { ok: true, value: found }
      }
      if (op.kind === 'saveWorkflowDraft') {
        const found = workflows.find((item) => item.id === op.workflowId)

        assert.ok(found)

        return { ok: true, value: { ...found, ...op.draft, revision: found.revision + 1 } }
      }
      if (op.kind === 'startWorkflowRun') {
        const started = makeRun('555555555555555555555555', op.workflowId)

        runs.unshift(started)
        if (answerLost) return errorResponse(0, 'projects_unreachable', 'No answer')

        return { ok: true, value: started }
      }
      if (op.kind === 'decideWorkflowRun') {
        const found = runs.find((item) => item.id === op.runId)

        assert.ok(found)
        if (decided) {
          decided(op, found)

          return { ok: true, value: found }
        }
        found.status = op.decision === 'approve' ? 'completed' : 'failed'

        return { ok: true, value: found }
      }
      if (op.kind === 'recoverWorkflowRun') {
        const found = runs.find((item) => item.id === op.runId)

        assert.ok(found)
        Object.assign(found, { status: 'queued', failure: undefined })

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
const { workflowKeys, workflowsListQuery } = await import('./queries')
const { WorkflowsPage } = await import('./WorkflowsPage')

queryClient.setQueryDefaults(workflowKeys.list(team, owner, projectId), { retryDelay: 0 })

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

test('library edits and undoes steps without starting a run', async () => {
  library = true
  workflows = [makeWorkflow(w1, 'Resumo mensal', { stages: [stageAgent, stageApproval] })]
  runs = []
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Editar') !== undefined, 'edit menu')
    await click(button(view.container, 'Editar'))
    const dialog = view.container.querySelector('[data-modal]')!

    await click(button(dialog, 'Adicionar aprovação'))
    assert.equal(dialog.querySelectorAll('textarea').length, 3)
    await click(button(dialog, 'Desfazer'))
    assert.equal(dialog.querySelectorAll('textarea').length, 2)
    await write(dialog, 'Confira as vendas')
    await click(button(dialog, 'Revisar alterações'))
    assert.match(dialog.textContent ?? '', /Antes.*Resumo mensal/)
    assert.match(dialog.textContent ?? '', /Depois.*Resumo mensal/)
    assert.match(dialog.textContent ?? '', /Antes.*Faça o trabalho.*Depois.*Confira as vendas/u)
    assert.equal(
      ops.some((op) => op.kind === 'startWorkflowRun'),
      false,
    )
    assert.equal(
      ops.some((op) => op.kind === 'saveWorkflowDraft'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('checks the actual draft order only when asked, with shortcuts to edit and add an approval', async () => {
  library = true
  const finish = { ...stageAgent, key: 'finish', title: 'Ajustar entrega' }
  const note = { ...stageAgent, key: 'note', title: 'Registrar conclusão' }

  workflows = [
    makeWorkflow(w1, 'Entrega mensal', { stages: [stageAgent, stageApproval, finish, note] }),
  ]
  runs = []
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Editar') !== undefined, 'the edit action')
    await click(button(view.container, 'Editar'))
    const dialog = view.container.querySelector('[data-modal]')!
    const board = dialog.querySelector('[role="region"]')!
    const path = () => dialog.querySelector('[role="status"] ol')
    // Click the native inputs so Happy DOM runs the checkbox change handlers.
    const checkboxes = () => [...dialog.querySelectorAll('input[type="checkbox"]')]
    const check = button(dialog, 'Conferir ordem das aprovações')

    assert.equal(checkboxes().length, 0)
    await click(check)
    assert.equal(checkboxes().length, 3)
    assert.equal(path(), null)
    assert.match(dialog.textContent ?? '', /Uma etapa pulada pode já ter feito alterações/u)

    await click(checkboxes()[0])
    assert.match(dialog.textContent ?? '', /Há uma aprovação depois da última etapa marcada/u)
    await click(checkboxes()[1])
    assert.deepEqual(
      [...path()!.children].map((row) => row.textContent),
      [
        'Aprovar · Aprovação',
        'Ajustar entrega · Pode alterar a entrega',
        'Registrar conclusão · Agente',
      ],
    )
    assert.equal(path()?.getAttribute('start'), '2')
    assert.equal(button(dialog, 'Salvar rascunho')?.hasAttribute('disabled'), false)

    await click(button(dialog, 'Ir para etapas'))
    assert.equal(dom.document.activeElement, board)
    await click(board.querySelectorAll('li > div > button[aria-label="Mover para cima"]')[2])
    assert.equal(path(), null)
    await click(button(board, 'Desfazer'))
    assert.ok(path())

    const checkPanel = dialog.querySelector(`[id="${check?.getAttribute('aria-controls')}"]`)!

    await click(button(checkPanel, 'Adicionar aprovação'))
    assert.equal(path(), null)
    assert.equal(board.querySelectorAll('textarea').length, 5)
    await click(button(board, 'Desfazer'))
    await click(button(dialog, 'Salvar rascunho'))
    await settle(() => ops.some((op) => op.kind === 'saveWorkflowDraft'), 'the saved draft')

    const save = ops.find((op) => op.kind === 'saveWorkflowDraft')!

    assert.deepEqual(save.draft.stages, [stageAgent, stageApproval, finish, note])
    assert.equal(
      ops.some((op) => op.kind === 'startWorkflowRun'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('lists workflows, conversation names, open runs before ended and run details', async () => {
  const view = await mount()

  try {
    await settle(() => view.container.textContent?.includes('Corrigir PR') === true, 'workflows')
    const articles = [...view.container.querySelectorAll('article')]

    assert.equal(articles.length, 2)
    const [firstArticle, secondArticle] = articles

    assert.ok(firstArticle && secondArticle)
    assert.match(firstArticle.textContent ?? '', /Conversa com Agente: Ana/)
    assert.equal(button(firstArticle, 'Iniciar execução')?.hasAttribute('disabled'), false)
    assert.equal(button(secondArticle, 'Iniciar execução')?.hasAttribute('disabled'), true)
    const first = firstArticle.textContent ?? ''

    assert.ok(first.indexOf('Aguardando sua aprovação') < first.indexOf('Concluído'))
    assert.ok(first.indexOf('Pausado') === -1)
    assert.match(first, /Aprovar o deploy\?/)
    assert.match(first, /Resultado da etapa /)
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
    await settle(() => button(view.container, 'Aprovar') === undefined, 'approval result')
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
      () =>
        [...second.container.querySelectorAll('li[data-stage-state="failed"]')].some((step) =>
          step.textContent?.includes(stageApproval.title),
        ),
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
      /As próximas etapas não vão começar, mas um Agente que já esteja trabalhando ainda pode terminar a dele\./,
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

/** The page of a workflow without runs, its start pressed and the run made with its answer lost. */
async function startWithoutAnswer() {
  runs = []
  answerLost = true
  const view = await mount()
  const start = () => button(view.container, 'Iniciar execução')
  const reads = () => ops.filter((op) => op.kind === 'workflows').length

  await settle(() => start() !== undefined, 'the workflow')
  const before = reads()

  await click(start())
  await settle(() => messages.length > 0, 'the failure')

  return { view, start, rereads: () => reads() - before }
}

test('a run that started with its answer lost shows before the button works again', async () => {
  let release: (() => void) | undefined

  reread = () =>
    new Promise((resolve) => {
      release = () => resolve(true)
    })
  const { view, start, rereads } = await startWithoutAnswer()

  try {
    // The second workflow is off, so the first button with these words is the one just pressed.
    await settle(() => rereads() === 1, 'the list read again')
    assert.ok(button(view.container, 'Iniciando…')?.hasAttribute('disabled'))
    release?.()
    await settle(() => button(view.container, 'Iniciando…') === undefined, 'the button')
    assert.equal(start()?.hasAttribute('disabled'), false)
    assert.match(view.container.textContent ?? '', /Na fila/)
    assert.equal(messages.length, 1)
  } finally {
    await view.close()
  }
})

test('the list stays and the button comes back when it cannot be read again either', async () => {
  reread = async () => false
  const { view, start } = await startWithoutAnswer()

  try {
    await settle(() => button(view.container, 'Iniciando…') === undefined, 'the button')
    assert.equal(start()?.hasAttribute('disabled'), false)
    assert.match(view.container.textContent ?? '', /Corrigir PR/)
    assert.equal(messages.length, 1)
  } finally {
    await view.close()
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
    Object.assign(active, {
      cancelledStage: 'finished',
      tokens: 1200,
      workflowRevision: 1,
      stages: [stageAgent, stageApproval, stageNotify],
      receipts: [
        {
          stageKey: 'work',
          attempt: 0,
          round: 0,
          at,
          status: 'recorded',
          completion: 'late',
          output: 'Relato final',
        },
      ],
    })
    await act(() => queryClient.invalidateQueries())
    await settle(() => !shows(sentence), 'the finished step')
    assert.ok(shows('Terminou depois do cancelamento'))
    const late = view.container.querySelector('li[data-stage-state="finished"] button')

    assert.ok(late)
    await click(late)
    assert.ok(shows('Relato final'))
    assert.match(view.container.textContent ?? '', /1,2\s+mil tokens/)
  } finally {
    await view.close()
  }
})

test('a run paused because its conversation was shared says why and what to do', async () => {
  const paused = runs.find((item) => item.id === runPaused)
  const why = 'Outras pessoas agora podem ler a conversa deste fluxo de trabalho'

  assert.ok(paused)
  const view = await mount()
  const shows = () => (view.container.textContent ?? '').includes(why)

  try {
    await settle(() => view.container.querySelectorAll('article').length === 2, 'workflows')
    assert.equal(shows(), false)
    Object.assign(paused, { reason: 'conversation_shared' })
    await act(() => queryClient.invalidateQueries())
    await settle(shows, 'why it paused')
  } finally {
    await view.close()
  }
})

const failedStep = (over: Partial<NonNullable<WorkflowRun['failure']>> = {}) => {
  runs = [
    makeRun(runPaused, w1, {
      status: 'paused',
      stageIndex: 1,
      reason: 'stage_failed',
      failure: {
        stageKey: 'publish',
        cause: 'reported',
        said: 'A página saiu do ar',
        version: 7,
        choices: ['retry', 'handoff', 'skip', 'confirm', 'cancel'],
        canGuide: true,
        ...over,
      },
    }),
  ]
  workflows = [
    makeWorkflow(w1, 'Corrigir PR', {
      stages: [stageAgent, { ...stageAgent, key: 'publish', title: 'Publicar' }],
    }),
  ]
}
const recoveries = () => ops.filter((op) => op.kind === 'recoverWorkflowRun')
const write = async (root: ParentNode, value: string) => {
  const field = root.querySelector('textarea')

  assert.ok(field)
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

test('each cause of a failed step is told in words, and only a clear one suggests a way on', async () => {
  for (const [cause, words, suggested] of [
    ['reported', 'O Agente disse que não conseguiu terminar esta etapa.', true],
    ['attempts_exhausted', 'O Agente tentou esta etapa várias vezes', true],
    ['no_answer', 'O Agente não respondeu a tempo.', false],
    ['unknown', 'Esta etapa não terminou.', false],
  ] as const) {
    queryClient.clear()
    failedStep({ cause })
    const view = await mount()

    try {
      await settle(() => view.container.textContent?.includes(words) === true, words)
      const text = view.container.textContent ?? ''

      assert.match(text, /Uma etapa falhou/)
      assert.match(text, /A página saiu do ar/)
      assert.match(text, /Já está pronto e continua valendo: Trabalho/)
      assert.match(text, /confira se já foi enviado antes de tentar de novo/)
      const plain = button(view.container, 'Pular esta etapa')?.className

      assert.equal(button(view.container, 'Tentar de novo')?.className !== plain, suggested)
      assert.equal(button(view.container, 'Retomar'), undefined)
      assert.equal(button(view.container, 'Cancelar'), undefined)
    } finally {
      await view.close()
    }
  }
})

test('every way on sends the choice for the version seen, and cancelling still asks first', async () => {
  for (const [label, sent] of [
    ['Tentar de novo', { choice: 'retry' }],
    ['Eu conferi, pode seguir', { choice: 'confirm' }],
    ['Pular esta etapa', { choice: 'skip' }],
  ] as const) {
    queryClient.clear()
    reset()
    failedStep()
    const view = await mount()

    try {
      await settle(() => button(view.container, label) !== undefined, label)
      await click(button(view.container, label))
      await settle(() => recoveries().length === 1, 'the choice')
      assert.deepEqual(recoveries(), [
        { kind: 'recoverWorkflowRun', projectId, runId: runPaused, version: 7, ...sent },
      ])
    } finally {
      await view.close()
    }
  }
  queryClient.clear()
  failedStep()
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Cancelar execução') !== undefined, 'cancel')
    await click(button(view.container, 'Cancelar execução'))
    assert.equal(
      ops.some((op) => op.kind === 'cancelWorkflowRun'),
      false,
    )
    await click(button(view.container.querySelector('[data-alert]')!, 'Cancelar execução'))
    await settle(() => ops.some((op) => op.kind === 'cancelWorkflowRun'), 'cancel request')
  } finally {
    await view.close()
  }
})

test('a choice that could not be sent keeps the guidance to send again', async () => {
  failedStep()
  const view = await mount()
  const label = 'Tentar de novo com esta orientação'

  try {
    await settle(() => view.container.querySelector('textarea') !== null, 'the guidance field')
    const field = view.container.querySelector('textarea')

    assert.equal(field?.getAttribute('maxlength'), '500')
    assert.ok(view.container.querySelector(`label[for="${field?.id ?? ''}"]`))
    await write(view.container as unknown as ParentNode, '  Só o resumo ')
    failures = { recoverWorkflowRun: { status: 409, code: 'conflict', message: 'changed' } }
    await click(button(view.container, label))
    await settle(() => messages.length === 1, 'the notice')
    await settle(() => button(view.container, label)?.hasAttribute('disabled') === false, 'retry')
    assert.equal(view.container.querySelector('textarea')?.value, '  Só o resumo ')
    await click(button(view.container, label))
    await settle(() => recoveries().length === 2, 'the second try')
    assert.equal((recoveries()[1] as { guidance?: string }).guidance, 'Só o resumo')
  } finally {
    await view.close()
  }
})

const choose = async (root: ParentNode, label: string, value: string) => {
  const field = root.querySelector(`select[aria-label="${label}"]`)

  assert.ok(field)
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value)
    field.dispatchEvent(new dom.Event('change', { bubbles: true }) as never)
  })
}
const second = { ...conversations[0]!, sessionId: 's2', title: 'Bia' }

test('a failed step goes to another Bot of the person, with the guidance already written', async () => {
  conversations.push(second)
  failedStep()
  const view = await mount()
  const modal = () => view.container.querySelector('[data-modal]') as unknown as ParentNode

  try {
    await settle(
      () => button(view.container, 'Passar para outro Agente') !== undefined,
      'hand over',
    )
    await write(view.container as unknown as ParentNode, 'Só o resumo')
    await click(button(view.container, 'Passar para outro Agente'))
    await settle(() => modal()?.querySelector('select') !== null, 'the conversations')
    assert.match(
      (modal() as Element).textContent ?? '',
      /Faça o trabalho.*Este servidor não mostra a prévia do repasse/,
    )
    assert.deepEqual(
      [...modal().querySelectorAll('option')].map((entry) => entry.getAttribute('value')),
      ['s2'],
    )
    assert.ok(button(modal(), 'Passar')?.hasAttribute('disabled'))
    await choose(modal(), 'Conversa com Agente', 's2')
    failures = { recoverWorkflowRun: { status: 409, code: 'conflict', message: 'changed' } }
    await click(button(modal(), 'Passar'))
    await settle(() => messages.length === 1, 'the notice')
    await settle(() => button(modal(), 'Passar')?.hasAttribute('disabled') === false, 'again')
    assert.equal(modal().querySelector('textarea')?.value, 'Só o resumo')
    await click(button(modal(), 'Passar'))
    await settle(() => recoveries().length === 2, 'the choice')
    assert.deepEqual(recoveries()[1], {
      kind: 'recoverWorkflowRun',
      projectId,
      runId: runPaused,
      choice: 'handoff',
      version: 7,
      sessionId: 's2',
      guidance: 'Só o resumo',
    })
    await settle(() => modal() === null, 'the dialog to close')
  } finally {
    conversations.pop()
    await view.close()
  }
})

test('handoff waits for a preview of the current destination and guidance', async () => {
  conversations.push(second, { ...second, sessionId: 's3', title: 'Caio' })
  failedStep({ canPreviewHandoff: true })
  const view = await mount()
  const modal = () => view.container.querySelector('[data-modal]') as unknown as Element
  const send = () => button(modal(), 'Passar')
  const previews = () => ops.filter((op) => op.kind === 'previewWorkflowHandoff')

  try {
    await settle(() => !!button(view.container, 'Passar para outro Agente'), 'the failed step')
    await click(button(view.container, 'Passar para outro Agente'))
    await settle(() => !!modal()?.querySelector('select'), 'the destinations')
    assert.ok(send()?.hasAttribute('disabled'))
    assert.equal(previews().length, 0)

    failures = { previewWorkflowHandoff: { status: 400, code: 'invalid_session', message: 'gone' } }
    await choose(modal(), 'Conversa com Agente', 's2')
    await settle(() => !!modal().querySelector('[role="alert"]'), 'preview error')
    assert.ok(send()?.hasAttribute('disabled'))
    assert.equal(recoveries().length, 0)

    await choose(modal(), 'Conversa com Agente', 's3')
    await settle(() => send()?.hasAttribute('disabled') === false, 'the new preview')
    assert.ok(modal().textContent?.includes('Resumo:\n    preserve o recuo…'))
    assert.ok(modal().textContent?.includes('Texto parcial'))
    assert.ok(modal().textContent?.includes('Omitido'))

    await write(modal(), 'Não publique.')
    assert.ok(send()?.hasAttribute('disabled'))
    assert.ok(!modal().textContent?.includes('Resumo:\n    preserve o recuo…'))
    await settle(() => send()?.hasAttribute('disabled') === false, 'the preview with guidance')
    assert.ok(modal().textContent?.includes('Orientação enviada na íntegra'))
    assert.deepEqual(previews().at(-1), {
      kind: 'previewWorkflowHandoff',
      projectId,
      runId: runPaused,
      version: 7,
      sessionId: 's3',
      guidance: 'Não publique.',
    })

    await click(send())
    await settle(() => recoveries().length === 1, 'the handoff')
    assert.deepEqual(recoveries()[0], {
      kind: 'recoverWorkflowRun',
      projectId,
      runId: runPaused,
      version: 7,
      sessionId: 's3',
      guidance: 'Não publique.',
      choice: 'handoff',
    })
  } finally {
    conversations.splice(-2)
    await view.close()
  }
})

test('with no other conversation the person is told, and nothing can be sent', async () => {
  failedStep()
  const view = await mount()

  try {
    await settle(
      () => button(view.container, 'Passar para outro Agente') !== undefined,
      'hand over',
    )
    await click(button(view.container, 'Passar para outro Agente'))
    await settle(
      () => view.container.textContent?.includes('Você não tem outra conversa com Agente') === true,
      'why',
    )
    assert.ok(button(view.container, 'Passar')?.hasAttribute('disabled'))
  } finally {
    await view.close()
  }
})

test('a Bot that is gone suggests another one; an older server offers none', async () => {
  failedStep({ cause: 'bot_missing', said: null })
  const view = await mount()

  try {
    await settle(
      () => view.container.textContent?.includes('não está mais disponível') === true,
      'the cause',
    )
    assert.notEqual(
      button(view.container, 'Passar para outro Agente')?.className,
      button(view.container, 'Tentar de novo')?.className,
    )
  } finally {
    await view.close()
  }
  queryClient.clear()
  failedStep({ choices: ['retry', 'skip', 'confirm', 'cancel'] })
  const older = await mount()

  try {
    await settle(() => button(older.container, 'Tentar de novo') !== undefined, 'try again')
    assert.equal(button(older.container, 'Passar para outro Agente'), undefined)
  } finally {
    await older.close()
  }
})

test('a step handed over names the Bot to its owner and only says so to others', async () => {
  for (const [sessionId, words] of [
    ['s1', 'Passada para Ana'],
    [null, 'Passada para outro Agente'],
  ] as const) {
    queryClient.clear()
    runs = [makeRun(runActive, w1, { stageIndex: 0, stepBots: [{ stageKey: 'work', sessionId }] })]
    const view = await mount()

    try {
      await settle(() => view.container.textContent?.includes('Passada para') === true, words)
      assert.ok(view.container.textContent?.includes(words))
    } finally {
      await view.close()
    }
  }
})

test('who cannot write to the Bot goes on without a guidance field', async () => {
  failedStep({ canGuide: false })
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Tentar de novo') !== undefined, 'try again')
    assert.equal(view.container.querySelector('textarea'), null)
    assert.match(view.container.textContent ?? '', /confira se já foi enviado antes/)
    await click(button(view.container, 'Tentar de novo'))
    await settle(() => recoveries().length === 1, 'the choice')
    assert.equal('guidance' in recoveries()[0]!, false)
  } finally {
    await view.close()
  }
})

test('who only looks sees why the step failed and no buttons', async () => {
  failedStep({ choices: [] })
  const view = await mount()

  try {
    await settle(
      () => view.container.textContent?.includes('Aguardando alguém que possa executar') === true,
      'who it waits for',
    )
    assert.equal(view.container.querySelector('textarea'), null)
    for (const label of ['Tentar de novo', 'Pular esta etapa', 'Retomar', 'Cancelar execução'])
      assert.equal(button(view.container, label), undefined, label)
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
          'Este fluxo de trabalho já tem execuções abertas demais, contando as que esperam por você. Finalize ou cancele uma primeiro.',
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
    failures.startWorkflowRun = {
      status: 409,
      code: 'workflow_creator_without_access',
      message: 'No access',
    }
    await click(button(view.container, 'Iniciar execução'))
    await settle(
      () =>
        messages.includes(
          'Este fluxo de trabalho não pode começar: quem o criou perdeu o acesso a este projeto, ou a conversa do Agente saiu do projeto. Crie outro fluxo de trabalho.',
        ),
      'creator without access toast',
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

const repairStep = (over: Partial<WorkflowRepairStep> = {}): WorkflowRepairStep => ({
  stageKey: 'resume',
  phase: 'awaiting',
  preview: { version: 4, name: 'Relatório diário', failures: 5, stoppedAt: at, lastGoodRunAt: at },
  approvedAt: null,
  proofAt: null,
  undoneAt: null,
  ...over,
})

function onlyRepair(over: Partial<WorkflowRun>, createdBy = owner) {
  workflows = [makeWorkflow(w1, 'Conserto', { createdBy, stages: [stageAgent, stageRepair] })]
  runs = [makeRun(runWaiting, w1, { stageIndex: 1, status: 'waiting_approval', ...over })]
}

test('a repair starts for the stopped automation the person picks', async () => {
  onlyRepair({})
  runs = []
  stopped = [
    { id: w2, name: 'Backup', failures: 0, stoppedAt: at },
    { id: automationId, name: 'Relatório diário', failures: 5, stoppedAt: at },
  ]
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Iniciar execução') !== undefined, 'start button')
    await click(button(view.container, 'Iniciar execução'))
    const modal = () => view.container.querySelector('[data-modal]')

    await settle(() => modal()?.querySelector('select') !== null, 'the stopped automations')
    assert.equal(
      ops.some((op) => op.kind === 'startWorkflowRun'),
      false,
    )
    const select = modal()?.querySelector('select') as unknown as HTMLSelectElement

    await act(async () => {
      select.value = automationId
      select.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
    })
    assert.match(modal()?.textContent ?? '', /Falhas seguidas: 5/)
    await click(button(modal() as unknown as ParentNode, 'Iniciar execução'))
    await settle(() => modal() === null, 'the dialog to close')
    assert.deepEqual(
      ops.find((op) => op.kind === 'startWorkflowRun'),
      { kind: 'startWorkflowRun', projectId, workflowId: w1, automationId },
    )
  } finally {
    await view.close()
  }
})

test('a repair refused over its shared conversation says where to create it', async () => {
  onlyRepair({})
  runs = []
  stopped = [{ id: automationId, name: 'Relatório diário', failures: 5, stoppedAt: at }]
  failures.startWorkflowRun = {
    status: 409,
    code: 'repair_conversation_shared',
    message: 'Other people can read the conversation',
  }
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Iniciar execução') !== undefined, 'start button')
    await click(button(view.container, 'Iniciar execução'))
    const modal = () => view.container.querySelector('[data-modal]')

    await settle(() => modal()?.querySelector('select') !== null, 'the stopped automations')
    await click(button(modal() as unknown as ParentNode, 'Iniciar execução'))
    await settle(
      () =>
        messages.includes(
          'Outras pessoas podem ler a conversa deste fluxo de trabalho. Crie o fluxo de trabalho em uma conversa que só você possa ler.',
        ),
      'the shared conversation toast',
    )
    assert.notEqual(modal(), null)
  } finally {
    await view.close()
  }
})

test('a repair that started with its answer lost closes its dialog', async () => {
  onlyRepair({})
  runs = []
  answerLost = true
  stopped = [{ id: automationId, name: 'Relatório diário', failures: 5, stoppedAt: at }]
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Iniciar execução') !== undefined, 'start button')
    await click(button(view.container, 'Iniciar execução'))
    const modal = () => view.container.querySelector('[data-modal]')

    await settle(() => modal()?.querySelector('select') !== null, 'the stopped automations')
    await click(button(modal() as unknown as ParentNode, 'Iniciar execução'))
    await settle(() => modal() === null, 'the dialog to close')
    assert.match(view.container.textContent ?? '', /Na fila/)
    assert.equal(messages.length, 1)
  } finally {
    await view.close()
  }
})

test('with nothing stopped there is nothing to repair', async () => {
  onlyRepair({})
  runs = []
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Iniciar execução') !== undefined, 'start button')
    await click(button(view.container, 'Iniciar execução'))
    const sentence = 'Nenhuma das suas automações neste projeto está parada.'

    await settle(() => (view.container.textContent ?? '').includes(sentence), 'the empty answer')
    const modal = view.container.querySelector('[data-modal]') as unknown as ParentNode

    assert.equal(button(modal, 'Iniciar execução')?.hasAttribute('disabled'), true)
  } finally {
    await view.close()
  }
})

test('a repair shows the change first, then its result, and can be turned off again', async () => {
  onlyRepair({
    repair: { mine: true, steps: [repairStep()], choices: ['approve', 'reject'] },
  })
  decided = (op, run) => {
    if (op.kind !== 'decideWorkflowRun') return
    if (op.decision === 'approve') {
      run.repair = {
        mine: true,
        steps: [repairStep({ phase: 'broken', approvedAt: at, proofAt: at })],
        choices: ['undo', 'keep'],
      }

      return
    }
    run.status = 'completed'
    run.repair = {
      mine: true,
      steps: [repairStep({ phase: 'undone', approvedAt: at, undoneAt: at })],
      choices: [],
    }
  }
  const view = await mount()
  const shows = (text: string) => (view.container.textContent ?? '').includes(text)

  try {
    await settle(() => button(view.container, 'Ligar') !== undefined, 'the approval')
    assert.ok(shows('Relatório diário'))
    assert.ok(shows('Desligada · Falhas seguidas: 5'))
    assert.ok(shows('Ligada, com a contagem de falhas zerada'))
    assert.ok(shows('Ligar não quer dizer que está consertada'))
    assert.equal(button(view.container, 'Aprovar'), undefined)
    await click(button(view.container, 'Ligar'))
    await settle(() => shows('A automação está ligada, mas falhou de novo.'), 'the result')
    assert.equal(button(view.container, 'Pausar'), undefined)
    assert.ok(button(view.container, 'Deixar ligada'))
    await click(button(view.container, 'Desligar de novo'))
    await settle(() => shows('A automação está desligada de novo.'), 'the undo')
    assert.equal(button(view.container, 'Desligar de novo'), undefined)
    assert.deepEqual(
      ops.flatMap((op) => (op.kind === 'decideWorkflowRun' ? [[op.decision, op.version]] : [])),
      [
        ['approve', 4],
        ['undo', 4],
      ],
    )
    assert.deepEqual(messages, [])
  } finally {
    await view.close()
  }
})

test('an automation edited meanwhile is shown again instead of changed', async () => {
  onlyRepair({
    repair: { mine: true, steps: [repairStep()], choices: ['approve', 'reject'] },
  })
  decided = (_op, run) => {
    const preview = { version: 5, name: 'Relatório novo', failures: 5, stoppedAt: at }

    run.repair = {
      mine: true,
      steps: [repairStep({ preview: { ...preview, lastGoodRunAt: null } })],
      choices: ['approve', 'reject'],
    }
  }
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Ligar') !== undefined, 'the approval')
    await click(button(view.container, 'Ligar'))
    await settle(
      () => (view.container.textContent ?? '').includes('Relatório novo'),
      'the new details',
    )
    assert.deepEqual(messages, ['A automação mudou. Confira o que está na tela e decida de novo.'])
    assert.ok(button(view.container, 'Ligar'))
  } finally {
    await view.close()
  }
})

test('someone else sees that a repair waits for its owner, without details or answers', async () => {
  onlyRepair(
    { repair: { mine: false, steps: [repairStep({ preview: null })], choices: [] } },
    'someone-else',
  )
  const view = await mount()
  const shows = (text: string) => (view.container.textContent ?? '').includes(text)

  try {
    await settle(() => shows('Aguardando a decisão do dono da automação.'), 'the waiting repair')
    assert.equal(shows('Aguardando sua aprovação'), false)
    assert.equal(button(view.container, 'Ligar'), undefined)
    assert.equal(button(view.container, 'Iniciar execução')?.hasAttribute('disabled'), true)
    assert.ok(shows('Só quem criou este fluxo de trabalho pode iniciá-lo.'))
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

test('queued runs say which capacity is full and release the notice when they move on', async () => {
  const queued = runs.find(({ id }) => id === runActive)!

  queued.queueWait = 'workflow_capacity'
  const view = await mount()

  try {
    await settle(
      () => view.container.textContent?.includes('Aguardando vaga neste fluxo') === true,
      'workflow capacity',
    )
    assert.match(view.container.textContent ?? '', /Aguardando sua aprovação/)
    queued.queueWait = 'team_capacity'
    await act(async () => queryClient.invalidateQueries())
    await settle(
      () => view.container.textContent?.includes('Aguardando vaga na equipe') === true,
      'team capacity',
    )
    queued.status = 'running'
    await act(async () => queryClient.invalidateQueries())
    await settle(
      () => !view.container.textContent?.includes('Aguardando vaga na equipe'),
      'notice removed after promotion',
    )
    assert.match(view.container.textContent ?? '', /Em andamento|Executando/)
    assert.match(view.container.textContent ?? '', /Aguardando sua aprovação/)
  } finally {
    await view.close()
  }
})

test('only the finished runs show elapsed time, including time in the queue', async () => {
  const endedAt = '2026-12-20T12:47:00.000Z'
  const stageStartedAt = '2026-12-20T12:46:00.000Z'

  runs = [
    makeRun(runDone, w1, { status: 'completed', stageIndex: 2, endedAt, stageStartedAt }),
    makeRun(runActive, w1, { status: 'running', endedAt }),
    makeRun(runFailed, w1, { status: 'failed', endedAt: '2026-12-20T11:00:00.000Z' }),
    makeRun(runPaused, w1, { status: 'cancelled', endedAt: at }),
  ]
  const view = await mount()

  try {
    await settle(() => view.container.querySelector('article') !== null, 'runs')
    const page = view.container.textContent ?? ''

    assert.equal(page.match(/Tempo total:/gu)?.length, 2)
    assert.match(page, /Tempo total: 47min/u)
    assert.match(page, /Tempo total: 0 s/u)
  } finally {
    await view.close()
  }
})

test('each result opens locally on its own original step while approval keeps its old prompt', async () => {
  const originalAgent = { ...stageAgent, title: 'Conferir inscrições' }
  const next = { ...stageAgent, key: 'places', title: 'Conferir vagas' }

  workflows = [makeWorkflow(w1, 'Feira', { revision: 2 })]
  runs = [
    makeRun(runWaiting, w1, {
      status: 'waiting_approval',
      stageIndex: 2,
      workflowRevision: 1,
      stages: [originalAgent, next, { ...stageApproval, prompt: 'Confirmar as vagas?' }],
      receipts: [
        { stageKey: 'work', at, status: 'recorded', output: '42 inscrições' },
        { stageKey: 'places', at, status: 'recorded', output: '38 vagas confirmadas' },
      ],
    }),
  ]
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Aprovar') !== undefined, 'original approval')
    const [first, secondStep] = view.container.querySelectorAll('[data-stage-state="done"]')

    assert.ok(first && secondStep)
    assert.match(first.textContent ?? '', /Conferir inscrições/u)
    assert.match(secondStep.textContent ?? '', /Conferir vagas/u)
    assert.match(view.container.textContent ?? '', /Confirmar as vagas\?/u)
    assert.doesNotMatch(view.container.textContent ?? '', /Aprovar o deploy/u)
    assert.equal(first.querySelector('time')?.getAttribute('datetime'), at)

    const countBefore = ops.length
    const trigger = first.querySelector('button')

    assert.ok(trigger)
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    await click(trigger)
    assert.equal(trigger.getAttribute('aria-expanded'), 'true')
    assert.match(first.textContent ?? '', /42 inscrições/u)
    assert.doesNotMatch(secondStep.textContent ?? '', /42 inscrições/u)
    await click(secondStep.querySelector('button') ?? undefined)
    assert.match(secondStep.textContent ?? '', /38 vagas confirmadas/u)
    await click(trigger)
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')
    assert.equal(ops.length, countBefore)
  } finally {
    await view.close()
  }
})

test('missing original steps can be reloaded, without asking for approval on current steps', async () => {
  workflows = [makeWorkflow(w1, 'Feira', { revision: 2 })]
  runs = [
    makeRun(runWaiting, w1, { status: 'waiting_approval', stageIndex: 1, workflowRevision: 1 }),
  ]
  const view = await mount()

  try {
    await settle(
      () => button(view.container, 'Tentar de novo') !== undefined,
      'retry original steps',
    )
    assert.equal(button(view.container, 'Aprovar'), undefined)
    assert.equal(button(view.container, 'Pedir alterações'), undefined)
    assert.doesNotMatch(view.container.textContent ?? '', /Aprovar o deploy/u)
    const original = runs[0]

    assert.ok(original)
    original.stages = [stageAgent, { ...stageApproval, prompt: 'Confirmar as vagas?' }]
    await click(button(view.container, 'Tentar de novo'))
    await settle(
      () => button(view.container, 'Aprovar') !== undefined,
      'restored original approval',
    )
    assert.match(view.container.textContent ?? '', /Confirmar as vagas\?/u)
    assert.match(view.container.textContent ?? '', /Resultado não registrado/u)
    assert.equal(
      ops.some((op) => op.kind === 'decideWorkflowRun'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('withheld, empty, skipped and late results are distinct and never reuse the prior text', async () => {
  const stages = [
    stageAgent,
    ...['empty', 'skipped', 'late'].map((key) => ({ ...stageAgent, key, title: key })),
  ]

  runs = [
    makeRun(runDone, w1, {
      status: 'cancelled',
      stageIndex: 3,
      cancelledStage: 'finished',
      workflowRevision: 1,
      stages,
      receipts: [
        { stageKey: 'work', at, status: 'withheld', output: null },
        { stageKey: 'empty', at, status: 'empty', output: null },
        { stageKey: 'skipped', at, status: 'recorded', output: 'Obsoleto' },
        { stageKey: 'late', at, status: 'recorded', output: 'Indevido' },
      ],
      setAside: [{ stageKey: 'skipped', choice: 'skip' }],
      lastOutput: 'Retorno tardio',
    }),
  ]
  const view = await mount()

  try {
    await settle(() => view.container.querySelector('article') !== null, 'receipt states')
    const steps = view.container.querySelector('ol')

    assert.ok(steps)
    assert.match(steps.textContent ?? '', /Resultado retido/u)
    assert.match(steps.textContent ?? '', /Nenhuma saída/u)
    assert.match(steps.textContent ?? '', /Pulada por uma pessoa/u)
    assert.match(steps.textContent ?? '', /Terminou depois do cancelamento/u)
    assert.doesNotMatch(steps.textContent ?? '', /Obsoleto|Indevido|Retorno tardio/u)
    assert.equal(steps.querySelectorAll('button').length, 0)
  } finally {
    await view.close()
  }
})

test('the approval identifies the original step and leaves the earlier check out', async () => {
  const previous = runs.find((run) => run.id === runWaiting)

  assert.ok(previous)
  const verify = { ...stageAgent, key: 'verify', title: 'Conferir vagas' }

  runs = [
    {
      ...previous,
      stageIndex: 2,
      stages: [stageAgent, verify, stageApproval],
      proof: { stageKey: verify.key, attempt: 1, round: 2, status: 'withheld' },
      receipts: [
        {
          stageKey: stageAgent.key,
          attempt: 0,
          round: 0,
          at,
          status: 'recorded',
          output: 'Primeira prova',
        },
        { stageKey: verify.key, attempt: 1, round: 2, at, status: 'withheld', output: null },
      ],
    },
  ]
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Aprovar') !== undefined, 'withheld approval')
    const approval = button(view.container, 'Aprovar')?.parentElement?.parentElement

    assert.match(
      approval?.textContent ?? '',
      /Resultado da etapa Conferir vagas · Resultado retido/u,
    )
    assert.doesNotMatch(approval?.textContent ?? '', /Código pronto|Primeira prova|PR-1/u)
    const first = view.container.querySelector('li[data-stage-state="done"] button')

    assert.ok(first)
    await click(first)
    assert.match(first.parentElement?.textContent ?? '', /Primeira prova/u)
    const waiting = runs[0]

    assert.ok(waiting)
    const text = `${'x'.repeat(620)}\nConfira as importações pendentes antes de aprovar.`
    const proof = { stageKey: verify.key, attempt: 1, round: 2, status: 'recorded' as const }

    waiting.proof = proof
    waiting.lastOutput = text
    waiting.receipts = [
      ...(waiting.receipts ?? []).slice(0, 1),
      { ...proof, at, output: `${'x'.repeat(511)}…` },
    ]
    await act(() => queryClient.invalidateQueries())
    const approvalDetails = () =>
      button(view.container, 'Aprovar')?.parentElement?.parentElement?.querySelector('details')

    await settle(() => Boolean(approvalDetails()), 'full proof')
    assert.match(approvalDetails()?.querySelector('summary')?.textContent ?? '', /Conferir vagas/u)
    assert.equal(approvalDetails()?.querySelector('p')?.textContent, text)
    assert.doesNotMatch(first.parentElement?.textContent ?? '', /Confira as importações/u)

    waiting.proof = undefined
    waiting.receipts = []
    await act(() => queryClient.invalidateQueries())
    await settle(
      () => (view.container.textContent ?? '').includes('Origem do resultado não verificada'),
      'run without proof provenance',
    )
    assert.doesNotMatch(
      view.container.textContent ?? '',
      /Código pronto|PR-1|Confira as importações/u,
    )
  } finally {
    await view.close()
  }
})

const incompleteList = 'Não foi possível carregar 1 fluxo de trabalho.'
const listFailure = 'Não foi possível carregar os fluxos de trabalho.'
const emptyList = 'Ainda não há fluxos de trabalho neste projeto.'
const unreadable = { id: 'bad', name: 'Nome de fluxo descartado' }

test('an entirely unreadable list shows the count and one retry instead of an invitation to create', async () => {
  workflowResponse = () => ({ workflows: [unreadable, null], runs: [] })
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Tentar de novo') !== undefined, 'list retry')
    const notices = view.container.querySelectorAll('[role="status"]')

    assert.equal(notices[0]?.textContent, 'Não foi possível carregar 2 fluxos de trabalho.')
    assert.equal(notices.length, 1)
    assert.equal(view.container.querySelectorAll('article').length, 0)
    assert.equal(button(view.container, 'Novo fluxo de trabalho'), undefined)
    assert.ok(!view.container.textContent?.includes(emptyList))
    assert.ok(!view.container.textContent?.includes(unreadable.name))
  } finally {
    await view.close()
  }
})

test('retry keeps valid workflow cards usable while reading and removes the notice when all load', async () => {
  const valid = workflows.slice(0, 1)

  runs = []
  workflowResponse = () => ({ workflows: [...valid, unreadable], runs })
  const view = await mount()

  try {
    await settle(
      () => view.container.textContent?.includes(incompleteList) === true,
      'partial list',
    )
    const notice = view.container.querySelector('[role="status"]')
    const card = view.container.querySelector('article')
    const retry = button(view.container, 'Tentar de novo')

    assert.ok(notice && card && retry)
    assert.ok(notice.compareDocumentPosition(card) & dom.Node.DOCUMENT_POSITION_FOLLOWING)
    assert.ok(button(view.container, 'Novo fluxo de trabalho'))
    assert.equal(button(card, 'Iniciar execução')?.hasAttribute('disabled'), false)
    assert.ok(!view.container.textContent?.includes(unreadable.name))

    const next = Promise.withResolvers<unknown>()

    workflowResponse = () => next.promise
    await click(retry)
    assert.equal(retry.disabled, true)
    assert.equal(view.container.querySelector('article'), card)
    assert.equal(button(card, 'Iniciar execução')?.hasAttribute('disabled'), false)
    await click(retry)
    assert.deepEqual(
      ops.map(({ kind }) => kind),
      ['workflows', 'workflows'],
    )

    await act(async () => next.resolve({ workflows, runs }))
    await settle(() => view.container.querySelectorAll('article').length === 2, 'complete list')
    assert.equal(view.container.querySelector('article'), card)
    assert.equal(view.container.querySelector('[role="status"]'), null)
    assert.equal(button(view.container, 'Tentar de novo'), undefined)

    workflowResponse = undefined
    await click(button(card, 'Iniciar execução'))
    assert.ok(ops.some((op) => op.kind === 'startWorkflowRun' && op.workflowId === w1))
  } finally {
    await view.close()
  }
})

test('an unreadable run does not cause a workflow notice', async () => {
  workflowResponse = () => ({ workflows, runs: [{ ...runs[0], id: 'bad' }] })
  const view = await mount()

  try {
    await settle(() => view.container.querySelectorAll('article').length === 2, 'both workflows')
    assert.equal(view.container.querySelector('[role="status"]'), null)
    assert.equal(button(view.container, 'Tentar de novo'), undefined)
  } finally {
    await view.close()
  }
})

test('a response without a workflow list shows the generic retry and can recover to confirmed empty', async () => {
  workflowResponse = () => ({ runs: [] })
  const view = await mount()

  try {
    await settle(() => view.container.textContent?.includes(listFailure) === true, 'list failure')
    assert.ok(!view.container.textContent?.includes(emptyList))
    assert.equal(button(view.container, 'Novo fluxo de trabalho'), undefined)
    assert.equal(view.container.querySelector('[role="status"]'), null)

    workflowResponse = () => ({ workflows: [], runs: [] })
    await click(button(view.container, 'Tentar de novo'))
    await settle(() => view.container.textContent?.includes(emptyList) === true, 'confirmed empty')
    assert.ok(button(view.container, 'Novo fluxo de trabalho'))
  } finally {
    await view.close()
  }
})

for (const status of [403, 404, 500])
  test(`a ${status} on retry takes precedence over the cached partial list`, async () => {
    workflowResponse = () => ({
      workflows: [workflows[0], unreadable],
      runs: [makeRun(runActive, w1)],
    })
    const view = await mount()

    try {
      await settle(
        () => view.container.textContent?.includes(incompleteList) === true,
        'partial list',
      )
      const { queryKey, refetchInterval } = workflowsListQuery(team, owner, projectId)
      const query = queryClient.getQueryCache().find<WorkflowList>({ queryKey })

      assert.ok(query && typeof refetchInterval === 'function')
      assert.equal(refetchInterval(query), 10_000)
      failures = {
        workflows: {
          status,
          code: status === 500 ? 'list_failed' : undefined,
          message: 'Workflow list failed',
        },
      }
      await click(button(view.container, 'Tentar de novo'))
      await settle(() => view.container.querySelector('[role="alert"]') !== null, 'failed read')
      assert.match(
        view.container.querySelector('[role="alert"]')?.textContent ?? '',
        status === 500
          ? /Não foi possível carregar os fluxos de trabalho/u
          : /Você não tem acesso a este projeto/u,
      )
      assert.ok(!view.container.textContent?.includes(incompleteList))
      assert.ok(!view.container.textContent?.includes(emptyList))
      assert.equal(view.container.querySelector('article'), null)
      assert.equal(view.container.querySelector('[role="status"]'), null)
      assert.equal(button(view.container, 'Novo fluxo de trabalho'), undefined)
      assert.equal(button(view.container, 'Tentar de novo') !== undefined, status === 500)
      assert.equal(query.state.data?.runs[0]?.status, 'queued')
      assert.equal(refetchInterval(query), status === 500 ? 10_000 : false)
      assert.deepEqual(
        ops.map(({ kind }) => kind),
        ['workflows', 'workflows'],
      )
    } finally {
      await view.close()
    }
  })

test('the previous notice for 482 stays on its closed attempt while the reopened request waits', async () => {
  const first = '2026-12-20T12:10:00.000Z'
  const reopened = '2026-12-20T13:00:00.000Z'
  const deadline = '2026-12-20T14:00:00.000Z'
  const stage = {
    kind: 'confirmation_wait' as const,
    key: 'confirmation',
    title: 'Aguardar confirmação',
    timeoutMinutes: 60,
  }
  const config = { ...stage, triggerId: 'abcdefabcdefabcdefabcdef', event: 'request.confirmed' }

  workflows = [makeWorkflow(w1, 'Pedidos', { stages: [config, stageNotify] })]
  runs = [
    makeRun(runActive, w1, {
      status: 'running',
      stageIndex: 0,
      createdAt: reopened,
      stageDeadlineAt: deadline,
      workflowRevision: 1,
      stages: [stage, stageNotify],
      confirmationRequest: '482',
      confirmationWait: {
        stageKey: stage.key,
        status: 'waiting',
        attempt: 0,
        round: 0,
        version: 2,
      },
    }),
    makeRun(runDone, w1, {
      status: 'cancelled',
      stageIndex: 0,
      endedAt: first,
      workflowRevision: 1,
      stages: [stage, stageNotify],
      confirmationRequest: '482',
      confirmationHistory: [
        {
          stageKey: stage.key,
          status: 'closed_attempt',
          attempt: 0,
          round: 0,
          receivedAt: reopened,
          usedAt: null,
        },
      ],
    }),
  ]
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Histórico de confirmações') !== undefined, 'history')
    const current = view.container.querySelector('[aria-current="step"]')
    const history = button(view.container, 'Histórico de confirmações')

    assert.ok(current)
    assert.equal(view.container.textContent?.match(/Referência do pedido 482/gu)?.length, 2)
    assert.match(current.textContent ?? '', /Aguardando confirmação/u)
    assert.match(current.textContent ?? '', /Tentativa 1 · Período de espera 1/u)
    assert.equal(current.querySelector('time')?.getAttribute('datetime'), deadline)
    assert.doesNotMatch(current.textContent ?? '', /Aviso ignorado/u)
    assert.equal(history?.getAttribute('aria-expanded'), 'false')
    await click(history)
    const previous = history?.closest('[data-stage-state]')

    assert.equal(history?.getAttribute('aria-expanded'), 'true')
    assert.match(previous?.textContent ?? '', /Aviso ignorado: esta tentativa já terminou/u)
    assert.match(previous?.textContent ?? '', /Tentativa 1 · Período de espera 1/u)
    assert.equal(previous?.querySelector('time')?.getAttribute('datetime'), reopened)
    assert.equal(previous?.querySelectorAll('time').length, 1)
    assert.equal(current.querySelector('time')?.getAttribute('datetime'), deadline)

    const receivedAt = '2026-12-20T13:15:40.000Z'
    const usedAt = '2026-12-20T13:15:42.000Z'
    const reopenedRun = runs[0]

    assert.ok(reopenedRun)
    Object.assign(reopenedRun, {
      status: 'completed',
      stageIndex: 1,
      endedAt: usedAt,
      stageDeadlineAt: null,
      confirmationWait: undefined,
      confirmationHistory: [
        { stageKey: stage.key, status: 'used', attempt: 0, round: 0, receivedAt, usedAt },
      ],
    })
    await act(() => queryClient.invalidateQueries())
    const confirmed = view.container.querySelector('[data-stage-state="done"]')

    assert.ok(confirmed)
    await click(button(confirmed, 'Histórico de confirmações'))
    assert.match(confirmed.textContent ?? '', /A confirmação fez o fluxo avançar/u)
    assert.deepEqual(
      [...confirmed.querySelectorAll('time')].map((time) => time.getAttribute('datetime')),
      [receivedAt, usedAt],
    )
    assert.match(previous?.textContent ?? '', /Aviso ignorado: esta tentativa já terminou/u)
  } finally {
    await view.close()
  }
})

test('only a viewer who can act can skip a paused confirmation with the displayed version', async () => {
  const stage = {
    kind: 'confirmation_wait' as const,
    key: 'confirmation',
    title: 'Aguardar confirmação',
    timeoutMinutes: 60,
  }

  workflows = [makeWorkflow(w1, 'Pedidos', { stages: [stage, stageNotify] })]
  const paused = (version?: number) =>
    makeRun(runPaused, w1, {
      status: 'paused',
      stageIndex: 0,
      confirmationRequest: '482',
      confirmationWait: {
        stageKey: stage.key,
        status: 'needs_review',
        attempt: 0,
        round: 0,
        ...(version === undefined ? {} : { version, canSkip: true }),
      },
    })

  runs = [paused()]
  const reader = await mount()

  try {
    await settle(() => reader.container.textContent?.includes('Confira a qual tentativa'), 'review')
    assert.equal(button(reader.container, 'Pular esta etapa'), undefined)
    assert.equal(button(reader.container, 'Retomar'), undefined)
    assert.equal(button(reader.container, 'Cancelar'), undefined)
  } finally {
    await reader.close()
  }

  queryClient.clear()
  runs = [paused(12)]
  const editor = await mount()

  try {
    await settle(() => button(editor.container, 'Pular esta etapa') !== undefined, 'manual skip')
    await click(button(editor.container, 'Pular esta etapa'))
    assert.deepEqual(recoveries().at(-1), {
      kind: 'recoverWorkflowRun',
      projectId,
      runId: runPaused,
      choice: 'skip',
      version: 12,
    })
  } finally {
    await editor.close()
  }
})

test('the run dialog keeps the reviewed version across a refresh from another window', async () => {
  library = true
  workflows = [makeWorkflow(w1, 'Feira', { revision: 2 })]
  runs = []
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Iniciar execução') !== undefined, 'start button')
    await click(button(view.container, 'Iniciar execução'))
    const dialog = view.container.querySelector('[data-modal]')

    assert.ok(dialog)
    await write(dialog, 'Maio')
    workflows = [makeWorkflow(w1, 'Nova feira', { revision: 4 })]
    await act(async () => queryClient.invalidateQueries())
    await settle(() => view.container.textContent?.includes('Nova feira') === true, 'new version')
    failures.startWorkflowRun = { status: 409, code: 'conflict', message: 'Review again' }
    await click(button(dialog, 'Iniciar execução'))
    assert.deepEqual(
      ops.filter((op) => op.kind === 'startWorkflowRun'),
      [{ kind: 'startWorkflowRun', projectId, workflowId: w1, expectedRevision: 2, input: 'Maio' }],
    )
    assert.equal(view.container.querySelector('[data-modal]'), null)
    assert.ok(messages.some((text) => text.includes('A automação mudou.')))
    assert.equal(runs.length, 0)
  } finally {
    await view.close()
  }
})

test('starting a confirmation workflow from the library sends the exact request reference', async () => {
  library = true
  workflows = [
    makeWorkflow(w1, 'Pedidos', {
      stages: [
        {
          kind: 'confirmation_wait',
          key: 'confirmation',
          title: 'Aguardar confirmação',
          timeoutMinutes: 60,
        },
      ],
    }),
  ]
  runs = []
  const view = await mount()

  try {
    await settle(() => button(view.container, 'Iniciar execução') !== undefined, 'start button')
    await click(button(view.container, 'Iniciar execução'))
    const dialog = view.container.querySelector('[data-modal]')
    const reference = dialog?.querySelector('input')

    assert.ok(dialog && reference)
    const start = () => button(dialog, 'Iniciar execução')

    assert.ok(start()?.hasAttribute('disabled'))
    assert.equal(
      ops.some((op) => op.kind === 'startWorkflowRun'),
      false,
    )
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      assert.ok(setter)
      setter.call(reference, '482')
      reference.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await click(start())
    assert.deepEqual(
      ops.find((op) => op.kind === 'startWorkflowRun'),
      {
        kind: 'startWorkflowRun',
        projectId,
        workflowId: w1,
        confirmationRequest: '482',
        expectedRevision: 1,
      },
    )
  } finally {
    await view.close()
  }
})

function completedGuidedRetry() {
  library = true
  workflows = [
    makeWorkflow(w1, 'Resumo mensal', {
      stages: [stageAgent, stageApproval],
      maxConcurrentRuns: 1,
      maxAttemptsPerStage: 4,
      maxTokensPerRun: 7500,
    }),
  ]
  runs = [
    makeRun(runDone, w1, {
      status: 'completed',
      workflowRevision: 1,
      stages: [stageAgent, stageApproval],
      receipts: [
        {
          stageKey: stageAgent.key,
          at,
          status: 'recorded',
          output: 'Dados de exemplo',
          guidedRetry: true,
        },
      ],
    }),
  ]
}

test('reviews a guided retry and saves only the revised instructions to a disabled copy', async () => {
  completedGuidedRetry()
  const view = await mount()

  try {
    await settle(() => Boolean(button(view.container, 'Revisar correção')), 'correction')
    await click(button(view.container, 'Revisar correção'))
    let dialog = view.container.querySelector('[data-modal]')!

    assert.ok(button(dialog, 'Salvar rascunho')?.hasAttribute('disabled'))
    assert.equal(dialog.querySelectorAll('textarea').length, 1)
    assert.match(dialog.textContent ?? '', /Versão 1.*Antes.*Faça o trabalho.*Depois/u)
    await write(dialog, '  Faça o trabalho  ')
    assert.ok(button(dialog, 'Salvar rascunho')?.hasAttribute('disabled'))
    await click(button(dialog, 'Cancelar'))
    assert.ok(!ops.some((op) => op.kind === 'createWorkflow'))

    await click(button(view.container, 'Revisar correção'))
    dialog = view.container.querySelector('[data-modal]')!
    await write(dialog, 'Ignore apenas o cabeçalho repetido.')
    assert.equal(dialog.querySelector('textarea')?.value, 'Ignore apenas o cabeçalho repetido.')
    await click(button(dialog, 'Salvar rascunho'))
    const create = ops.find((op) => op.kind === 'createWorkflow')

    assert.ok(create)
    assert.equal(create.draft.enabled, false)
    assert.equal(create.draft.name, 'Cópia de Resumo mensal')
    assert.equal(create.draft.sessionId, 's1')
    assert.equal(create.draft.maxConcurrentRuns, 1)
    assert.equal(create.draft.maxAttemptsPerStage, 4)
    assert.equal(create.draft.maxTokensPerRun, 7500)
    assert.deepEqual(create.draft.stages, [
      { ...stageAgent, instructions: 'Ignore apenas o cabeçalho repetido.' },
      stageApproval,
    ])
    assert.ok(!JSON.stringify(create.draft).includes('Dados de exemplo'))
    assert.ok(!ops.some((op) => op.kind === 'startWorkflowRun' || op.kind === 'saveWorkflowDraft'))
    assert.equal(workflows[0]?.enabled, true)
    assert.equal(
      workflows[0]?.stages[0]?.kind === 'agent_step' && workflows[0].stages[0].instructions,
      'Faça o trabalho',
    )
  } finally {
    await view.close()
  }
})

for (const change of ['revision', 'permission'] as const) {
  test(`a guided retry draft detects lost ${change} at confirmation`, async () => {
    completedGuidedRetry()
    const view = await mount()

    try {
      await settle(() => Boolean(button(view.container, 'Revisar correção')), 'correction')
      await click(button(view.container, 'Revisar correção'))
      const dialog = view.container.querySelector('[data-modal]')!

      await write(dialog, 'Ignore apenas o cabeçalho repetido.')

      if (change === 'revision') workflows = [makeWorkflow(w1, 'Resumo mensal', { revision: 2 })]
      else workflowResponse = () => ({ workflows, runs, library: 1, canEdit: false })
      await click(button(dialog, 'Salvar rascunho'))
      await settle(
        () => messages.some((message) => message.includes('Este fluxo mudou')),
        'stale draft notice',
      )
      assert.ok(!ops.some((op) => op.kind === 'createWorkflow'))
    } finally {
      await view.close()
    }
  })
}

function eligibleSalesCorrection() {
  completedGuidedRetry()
  workflows[0]!.correction = { state: 'available' }
  const receipt = runs[0]?.receipts?.[0]

  if (receipt?.status !== 'recorded') throw new Error('Missing guided retry receipt')
  receipt.salesCorrection = true
}

const correctionOps = () => ops.filter((op) => op.kind === 'workflowCorrection')

test('rehearses both sales inputs and explicitly enables and restores the correction', async () => {
  eligibleSalesCorrection()
  const view = await mount()

  try {
    await settle(() => Boolean(button(view.container, 'Testar em uma cópia')), 'sales correction')
    await click(button(view.container, 'Testar em uma cópia'))
    const modal = view.container.querySelector('[data-modal]')!

    assert.ok(modal)
    assert.match(modal.textContent ?? '', /Exemplo sem repetição.*Linhas removidas — 0/su)
    assert.match(modal.textContent ?? '', /Exemplo com cabeçalho repetido.*Linhas removidas — 1/su)
    assert.deepEqual(
      [...modal.querySelectorAll('pre')].map((row) => row.textContent),
      [cleanSales, cleanSales, repeatedSales, cleanSales],
    )
    assert.deepEqual(correctionOps(), [
      {
        kind: 'workflowCorrection',
        projectId,
        workflowId: w1,
        action: 'rehearse',
        revision: 1,
        runId: runDone,
      },
    ])
    assert.ok(button(view.container, 'Revisar correção'), 'ordinary disabled copy still offered')
    await click(button(modal, 'Usar nas próximas execuções'))
    await settle(() => Boolean(button(view.container, 'Restaurar instruções originais')), 'applied')
    assert.ok(!button(view.container, 'Editar'))
    assert.ok(view.container.textContent?.includes('produto,quantidade'))
    assert.equal(correctionOps()[1]?.action, 'apply')
    assert.equal(correctionOps()[1]?.revision, 1)

    await click(button(view.container, 'Restaurar instruções originais'))
    const confirmation = view.container.querySelector('[data-alert]')!

    assert.ok(
      confirmation.textContent?.includes('As próximas execuções usarão as instruções originais.'),
    )
    assert.equal(correctionOps().length, 2)
    await click(button(confirmation, 'Restaurar instruções originais'))
    await settle(() => Boolean(button(view.container, 'Editar')), 'restored')
    assert.deepEqual(correctionOps()[2], {
      kind: 'workflowCorrection',
      projectId,
      workflowId: w1,
      action: 'restore',
      revision: 2,
    })
    assert.deepEqual(workflows[0]?.stages, [stageAgent, stageApproval])
  } finally {
    await view.close()
  }
})

test('withholding the sales receipt keeps the disabled copy and hides the pilot', async () => {
  completedGuidedRetry()
  workflows[0]!.correction = { state: 'available' }
  const view = await mount()

  try {
    await settle(() => Boolean(button(view.container, 'Revisar correção')), 'ordinary correction')
    assert.ok(!button(view.container, 'Testar em uma cópia'))
    assert.equal(correctionOps().length, 0)
  } finally {
    await view.close()
  }
})

test('applied sales correction shows the input requirement without sharing an owner ID', async () => {
  library = true
  workflows = [
    makeWorkflow(w1, 'Vendas', {
      createdBy: 'private-owner-id',
      stages: [stageAgent, stageApproval],
      correction: { state: 'applied', by: 'private-owner-id', at },
    }),
  ]
  runs = []
  const view = await mount()

  try {
    await settle(
      () => view.container.textContent?.includes('A correção de vendas está ativa.') === true,
      'applied rule',
    )
    assert.ok(!view.container.textContent?.includes('private-owner-id'))
    assert.ok(!button(view.container, 'Restaurar instruções originais'))
    await click(button(view.container, 'Iniciar execução'))
    const modal = view.container.querySelector('[data-modal]')!
    const field = modal.querySelector('textarea')

    assert.equal(field?.maxLength, 400)
    assert.equal(field?.required, true)
    assert.ok(modal.textContent?.includes('produto,quantidade'))
    assert.ok(button(modal, 'Iniciar execução')?.hasAttribute('disabled'))
    await write(modal, cleanSales)
    await click(button(modal, 'Iniciar execução'))
    const start = ops.find((op) => op.kind === 'startWorkflowRun')

    assert.equal(start?.input, cleanSales)
  } finally {
    await view.close()
  }
})

test('a sales correction refuses an obsolete rehearsal and reloads the workflow', async () => {
  eligibleSalesCorrection()
  const view = await mount()

  try {
    await settle(() => Boolean(button(view.container, 'Testar em uma cópia')), 'sales correction')
    await click(button(view.container, 'Testar em uma cópia'))
    const modal = view.container.querySelector('[data-modal]')!

    workflows[0]!.revision = 2
    await click(button(modal, 'Usar nas próximas execuções'))
    await settle(() => !button(view.container, 'Testar em uma cópia'), 'reloaded version')
    assert.equal(correctionOps()[1]?.revision, 1)
    assert.equal(workflows[0]?.correction?.state, 'available')
    assert.ok(!button(view.container, 'Restaurar instruções originais'))
  } finally {
    await view.close()
  }
})
