import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../../projects/contract'
import type { WorkflowsOperation } from './contract'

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
let failures: Partial<
  Record<WorkflowsOperation['kind'], { status: number; code: string; message: string }>
> = {}
let conversations: Record<string, unknown>[] = []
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
    {
      id: 'confirmation-wait',
      title: 'Wait for a confirmation',
      stages: [
        {
          key: 'confirmation',
          title: 'Wait for confirmation',
          kind: 'confirmation_wait',
          timeoutMinutes: 60,
        },
        { key: 'announce', title: 'Announce', kind: 'notify', timeoutMinutes: 5 },
      ],
    },
    {
      id: 'incident-triage',
      title: 'Triage an incident',
      stages: [
        { key: 'triage', title: 'Triage', kind: 'agent_step', timeoutMinutes: 60 },
        { key: 'approve', title: 'Approve', kind: 'human_approval', timeoutMinutes: 1440 },
        { key: 'announce', title: 'Announce', kind: 'notify', timeoutMinutes: 5 },
      ],
    },
  ],
}
const conversation = (sessionId: string, title: string, over: Record<string, unknown> = {}) => ({
  sessionId,
  title,
  mexericaProjectId: projectId,
  agentRuntime: 'claude-code',
  lastActiveAt: at,
  createdAt: at,
  ...over,
})
const created = {
  id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  projectId,
  name: 'Triar um incidente',
  sessionId: 's1',
  createdBy: owner,
  enabled: true,
  revision: 1,
  maxConcurrentRuns: 4,
  maxAttemptsPerStage: 3,
  maxTokensPerRun: null,
  stages: [
    {
      key: 'triage',
      title: 'Triagem',
      kind: 'agent_step',
      timeoutMinutes: 60,
      instructions:
        'Faça a etapa “Triagem” deste fluxo de trabalho. Use o contexto do projeto e da conversa e depois informe o resultado.',
    },
    {
      key: 'approve',
      title: 'Aprovar',
      kind: 'human_approval',
      timeoutMinutes: 1440,
      prompt: 'Aprovar “Aprovar” para continuar este fluxo de trabalho?',
    },
    {
      key: 'announce',
      title: 'Anunciar',
      kind: 'notify',
      timeoutMinutes: 5,
      message: '“Anunciar” terminou.',
    },
  ],
  createdAt: at,
  updatedAt: at,
}

const localizedStage = (stage: (typeof created.stages)[number]) => {
  const { title, ...rest } = stage

  if ('instructions' in rest)
    return {
      ...rest,
      title,
      instructions: `Faça a etapa “${title}” deste fluxo de trabalho. Use o contexto do projeto e da conversa e depois informe o resultado.`,
    }
  if ('prompt' in rest)
    return {
      ...rest,
      title,
      prompt: `Aprovar “${title}” para continuar este fluxo de trabalho?`,
    }

  return { ...rest, title, message: `“${title}” terminou.` }
}

const errorResponse = (status: number, code: string, message: string): ProjectResponse => ({
  ok: false,
  status,
  message: `__ATLAS_API_ERROR__${JSON.stringify({ message, code })}`,
})

Object.assign(dom, {
  api: {
    agentListConversations: async () => ({ conversations, nextCursor: null }),
    mexericaProjects: async (_teamId: string, raw: ProjectOperation): Promise<ProjectResponse> => {
      const op = raw as WorkflowsOperation

      ops.push(op)
      if (op.kind === 'workflowTemplates') return { ok: true, value: templates }
      if (op.kind === 'workflows') return { ok: true, value: { workflows: [], runs: [] } }
      const failure = failures[op.kind]

      if (failure) {
        failures = {}

        return errorResponse(failure.status, failure.code, failure.message)
      }
      if (op.kind === 'createWorkflow') return { ok: true, value: created }

      return { ok: true, value: {} }
    },
  },
})

mock.module('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: owner }) }))
mock.module('../../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    placeholder?: string
    disabled?: boolean
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        disabled: props.disabled,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      [
        props.placeholder && props.value === ''
          ? createElement('option', { key: '__placeholder', value: '' }, props.placeholder)
          : null,
        ...props.options.map((option) =>
          createElement('option', { key: option.value, value: option.value }, option.label),
        ),
      ],
    ),
}))
mock.module('../../../components/ui/toast', () => ({
  toast: {
    success: (text: string) => messages.push(`success:${text}`),
    error: (text: string) => messages.push(`error:${text}`),
    apiError: (title: string) => messages.push(`api:${title}`),
  },
}))
mock.module('../../../components/Modal', () => ({
  Modal: (props: {
    open: boolean
    title: string
    description?: string
    children: unknown
    footer?: unknown
  }) =>
    props.open
      ? createElement(
          'div',
          { 'data-modal': true },
          createElement('h2', null, props.title),
          props.description && createElement('p', null, props.description),
          props.children as never,
          props.footer as never,
        )
      : null,
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { NewWorkflowModal } = await import('./NewWorkflowModal')

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
async function mount() {
  const container = dom.document.createElement('div')
  const closed: number[] = []

  dom.document.body.append(container as never)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(NewWorkflowModal, {
        teamId: team,
        userId: owner,
        projectId,
        onClose: () => closed.push(1),
      }),
    ),
  )

  return {
    container,
    closed,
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

async function setValue(target: Element | null, value: string, eventName = 'change') {
  assert.ok(target, 'Missing field')
  await act(async () => {
    const proto =
      target instanceof dom.HTMLSelectElement
        ? dom.HTMLSelectElement.prototype
        : dom.HTMLInputElement.prototype
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')

    assert.ok(descriptor?.set)
    descriptor.set.call(target, value)
    target.dispatchEvent(new dom.Event(eventName, { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
}

beforeEach(() => {
  queryClient.clear()
  ops.length = 0
  messages.length = 0
  failures = {}
  conversations = [
    conversation('s1', 'Ana'),
    conversation('s2', 'Canal', { kind: 'channel' }),
    conversation('s3', 'Outro projeto', {
      mexericaProjectId: '00000000-0000-4000-8000-000000000002',
    }),
    conversation('s4', 'Outra pessoa', { owner: { id: 'someone-else' } }),
    conversation('s5', 'Antigo', { agentRuntime: 'mexerica-engine' }),
  ]
})
afterEach(() => {
  queryClient.clear()
})

test('prefills the template, filters Bot conversations and sends localized stages', async () => {
  const view = await mount()

  try {
    await settle(
      () =>
        (view.container.querySelector('select[aria-label="Modelo"]') as HTMLSelectElement | null)
          ?.disabled === false,
      'template select',
    )
    const nameInput = view.container.querySelector(
      'input:not([type="number"])',
    ) as HTMLInputElement | null
    const maxInput = view.container.querySelector('input[type="number"]') as HTMLInputElement | null
    const templateSelect = view.container.querySelector(
      'select[aria-label="Modelo"]',
    ) as HTMLSelectElement | null
    const sessionSelect = view.container.querySelector(
      'select[aria-label="Conversa com Agente"]',
    ) as HTMLSelectElement | null

    assert.ok(nameInput && maxInput && templateSelect && sessionSelect)
    assert.equal(nameInput.value, 'Triar, corrigir e aprovar um PR')
    assert.equal(maxInput.value, '2')
    assert.match(view.container.textContent ?? '', /Triagem · Corrigir · Aprovar · Anunciar/)
    assert.match(view.container.textContent ?? '', /Leia o problema ou o pull request/)
    assert.match(view.container.textContent ?? '', /Escolha uma conversa para criar/)
    assert.deepEqual(
      [...sessionSelect.options].map((option) => option.value),
      ['', 's1'],
    )
    assert.equal(button(view.container, 'Criar fluxo de trabalho')?.hasAttribute('disabled'), true)
    await setValue(sessionSelect, 's1')
    assert.ok(!(view.container.textContent ?? '').includes('Escolha uma conversa para criar'))
    await setValue(maxInput, '11', 'input')
    assert.match(view.container.textContent ?? '', /Informe um número de 1 a 10/)
    assert.equal(button(view.container, 'Criar fluxo de trabalho')?.hasAttribute('disabled'), true)
    await setValue(maxInput, '4', 'input')
    await setValue(templateSelect, 'incident-triage')
    assert.equal(nameInput.value, 'Triar um incidente')
    assert.match(view.container.textContent ?? '', /Triagem · Aprovar · Anunciar/)
    await setValue(nameInput, '', 'input')
    assert.match(view.container.textContent ?? '', /Preencha o nome para criar/)
    await setValue(nameInput, 'Fluxo da loja', 'input')
    const createButton = button(view.container, 'Criar fluxo de trabalho')

    assert.equal(createButton?.hasAttribute('disabled'), false)
    await click(createButton)
    await settle(() => ops.some((op) => op.kind === 'createWorkflow'), 'create request')
    const createOp = ops.find((op) => op.kind === 'createWorkflow')

    assert.deepEqual(createOp, {
      kind: 'createWorkflow',
      projectId,
      draft: {
        name: 'Fluxo da loja',
        sessionId: 's1',
        maxConcurrentRuns: 4,
        stages: created.stages.map(localizedStage),
      },
    })
    await settle(() => messages.includes('success:Fluxo de trabalho criado'), 'success toast')
    assert.deepEqual(view.closed, [1])
  } finally {
    await view.close()
  }
})

test('explains when the project has no Bot conversation to choose', async () => {
  conversations = []
  const view = await mount()

  try {
    await settle(
      () =>
        (view.container.textContent ?? '').includes(
          'Abra uma conversa com Agente neste projeto primeiro.',
        ),
      'conversation hint',
    )
    const sessionSelect = view.container.querySelector(
      'select[aria-label="Conversa com Agente"]',
    ) as HTMLSelectElement | null

    assert.equal(sessionSelect?.disabled, true)
    assert.equal(button(view.container, 'Criar fluxo de trabalho')?.hasAttribute('disabled'), true)
    await setValue(
      view.container.querySelector('input:not([type="number"])') ?? null,
      'Meu fluxo',
      'input',
    )
    assert.match(view.container.textContent ?? '', /Escolha uma conversa para criar/)
  } finally {
    await view.close()
  }
})

test('maps invalid_session and unexpected create errors to toasts and keeps the modal open', async () => {
  const view = await mount()

  try {
    await settle(
      () =>
        (
          view.container.querySelector(
            'select[aria-label="Conversa com Agente"]',
          ) as HTMLSelectElement | null
        )?.options.length === 2,
      'conversation options',
    )
    await setValue(
      view.container.querySelector('select[aria-label="Conversa com Agente"]') ?? null,
      's1',
    )
    failures.createWorkflow = { status: 400, code: 'invalid_session', message: 'Bad session' }
    await click(button(view.container, 'Criar fluxo de trabalho'))
    await settle(
      () => messages.includes('error:Escolha uma das suas conversas com Agente neste projeto.'),
      'invalid session toast',
    )
    assert.deepEqual(view.closed, [])
    failures.createWorkflow = { status: 500, code: 'boom', message: 'Unexpected' }
    await click(button(view.container, 'Criar fluxo de trabalho'))
    await settle(
      () => messages.includes('api:Não foi possível criar o fluxo de trabalho'),
      'fallback toast',
    )
    assert.deepEqual(view.closed, [])
  } finally {
    await view.close()
  }
})

test.each([true, false])(
  'the instruction field follows what the server announces (%s)',
  async (follow) => {
    const announced = templates.templates[1] as { follow?: true }

    if (follow) announced.follow = true
    const view = await mount()

    try {
      const template = () => view.container.querySelector('select[aria-label="Modelo"]')
      const input = (label: string) =>
        [...view.container.querySelectorAll('label')]
          .find((field) => field.textContent?.trim() === label)
          ?.querySelector('input') ?? null

      await settle(
        () => Boolean(template()?.querySelector('[value="confirmation-wait"]')),
        'template',
      )
      await setValue(template(), 'confirmation-wait')
      const field = input('O que você precisa fazer (opcional)')

      assert.equal(Boolean(field), follow)
      await setValue(view.container.querySelector('select[aria-label="Conversa com Agente"]'), 's1')
      await setValue(input('Referência do webhook assinado'), 'abcdefabcdefabcdefabcdef', 'input')
      await setValue(input('Evento'), 'request.confirmed', 'input')
      if (field) await setValue(field, '  Assine o pedido  ', 'input')
      await click(button(view.container, 'Criar fluxo de trabalho'))
      const operation = ops.find((record) => record.kind === 'createWorkflow')
      const stage = operation?.draft.stages[0] as { instruction?: string }

      assert.equal(stage.instruction, follow ? 'Assine o pedido' : undefined)
    } finally {
      delete announced.follow
      await view.close()
    }
  },
)

test('the confirmation template requires a source and event, with a bounded default deadline', async () => {
  const view = await mount()

  try {
    const template = () => view.container.querySelector('select[aria-label="Modelo"]')

    await settle(
      () => Boolean(template()?.querySelector('[value="confirmation-wait"]')),
      'template',
    )
    const input = (label: string) =>
      [...view.container.querySelectorAll('label')]
        .find((field) => field.textContent?.trim() === label)
        ?.querySelector('input') ?? null
    const create = () => button(view.container, 'Criar fluxo de trabalho')

    assert.equal(input('Referência do webhook assinado'), null)
    await setValue(template(), 'confirmation-wait')
    await setValue(view.container.querySelector('select[aria-label="Conversa com Agente"]'), 's1')
    assert.ok(create()?.hasAttribute('disabled'))
    const source = 'abcdefabcdefabcdefabcdef'

    await setValue(input('Referência do webhook assinado'), source, 'input')
    await setValue(input('Evento'), 'request confirmed', 'input')
    assert.ok(create()?.hasAttribute('disabled'))
    await setValue(input('Evento'), 'request.confirmed', 'input')
    await setValue(input('Prazo da confirmação (minutos)'), '1441', 'input')
    assert.ok(create()?.hasAttribute('disabled'))
    await setValue(input('Prazo da confirmação (minutos)'), '', 'input')
    assert.equal(create()?.hasAttribute('disabled'), false)
    await click(create())
    const operation = ops.find((record) => record.kind === 'createWorkflow')

    assert.deepEqual(operation?.draft.stages[0], {
      kind: 'confirmation_wait',
      key: 'confirmation',
      title: 'Aguardar confirmação',
      timeoutMinutes: 60,
      triggerId: source,
      event: 'request.confirmed',
    })
  } finally {
    await view.close()
  }
})
