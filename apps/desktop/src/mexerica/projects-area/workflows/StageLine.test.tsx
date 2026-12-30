import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { WorkflowRepairPhase, WorkflowRun, WorkflowStage } from './model'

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

const stages: WorkflowStage[] = [
  { key: 'work', title: 'Trabalho', kind: 'agent_step', timeoutMinutes: 60, instructions: 'Work' },
  { key: 'approve', title: 'Aprovar', kind: 'human_approval', timeoutMinutes: 60, prompt: 'Ok?' },
  { key: 'announce', title: 'Anunciar', kind: 'notify', timeoutMinutes: 5, message: 'Done' },
]

const { createRoot } = await import('react-dom/client')
const { StageLine } = await import('./StageLine')
const { stageStates } = await import('./stage-state')
const { stageStateLabel } = await import('./labels')

const roots: { root: ReturnType<typeof createRoot>; container: HTMLElement }[] = []

async function mount(
  status: WorkflowRun['status'],
  stageIndex: number,
  cancelledStage?: WorkflowRun['cancelledStage'],
) {
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)

  await act(async () =>
    root.render(createElement(StageLine, { stages, run: { status, stageIndex, cancelledStage } })),
  )
  roots.push({ root, container })

  return container
}

afterEach(async () => {
  for (const { root, container } of roots.splice(0)) {
    await act(async () => root.unmount())
    container.remove()
  }
})

test('stage states follow the run status and current stage', () => {
  assert.deepEqual(stageStates(stages, { status: 'running', stageIndex: 1 }), [
    'done',
    'current',
    'pending',
  ])
  assert.deepEqual(stageStates(stages, { status: 'waiting_approval', stageIndex: 1 }), [
    'done',
    'waiting',
    'pending',
  ])
  assert.deepEqual(stageStates(stages, { status: 'paused', stageIndex: 1 }), [
    'done',
    'current',
    'pending',
  ])
  assert.deepEqual(stageStates(stages, { status: 'failed', stageIndex: 1 }), [
    'done',
    'failed',
    'pending',
  ])
  assert.deepEqual(stageStates(stages, { status: 'completed', stageIndex: 2 }), [
    'done',
    'done',
    'done',
  ])
  assert.deepEqual(stageStates(stages, { status: 'cancelled', stageIndex: 1 }), [
    'done',
    'stopped',
    'skipped',
  ])
  assert.deepEqual(
    stageStates(stages, { status: 'cancelled', stageIndex: 1, cancelledStage: 'may_finish' }),
    ['done', 'may_finish', 'skipped'],
  )
})

test('a failed step, a skipped one and one a person checked are told apart', () => {
  const failure = {
    stageKey: 'announce',
    cause: 'reported' as const,
    said: null,
    version: 1,
    choices: [],
    canGuide: false,
  }
  const setAside = [
    { stageKey: 'work', choice: 'skip' as const },
    { stageKey: 'approve', choice: 'confirm' as const },
  ]

  assert.deepEqual(stageStates(stages, { status: 'paused', stageIndex: 2, failure, setAside }), [
    'set_aside',
    'confirmed',
    'failed',
  ])
  assert.deepEqual(stageStates(stages, { status: 'completed', stageIndex: 2, setAside }), [
    'set_aside',
    'confirmed',
    'done',
  ])
  assert.equal(stageStateLabel('set_aside', false), 'Pulada por uma pessoa')
  assert.equal(stageStateLabel('confirmed', false), 'Conferida por uma pessoa')
  assert.equal(stageStateLabel('failed', true), 'Falhou')
})

test('a repair stage says how far the change got, never calling "on" fixed', () => {
  const line: WorkflowStage[] = [
    { key: 'look', title: 'Causa', kind: 'agent_step', timeoutMinutes: 60, instructions: 'Look' },
    {
      key: 'resume',
      title: 'Ligar',
      kind: 'repair_action',
      timeoutMinutes: 5,
      action: 'automation_resume',
    },
  ]
  const at = (status: WorkflowRun['status'], phase: WorkflowRepairPhase) =>
    stageStates(line, {
      status,
      stageIndex: 1,
      repair: {
        mine: true,
        choices: [],
        steps: [
          {
            stageKey: 'resume',
            phase,
            preview: null,
            approvedAt: null,
            proofAt: null,
            undoneAt: null,
          },
        ],
      },
    })[1]

  assert.equal(at('waiting_approval', 'awaiting'), 'repair_awaiting')
  assert.equal(at('running', 'watching'), 'repair_watching')
  assert.equal(at('completed', 'confirmed'), 'repair_confirmed')
  assert.equal(at('completed', 'undone'), 'repair_undone')
  assert.equal(at('cancelled', 'watching'), 'repair_unconfirmed')
  assert.equal(at('cancelled', 'awaiting'), 'stopped')
  assert.equal(at('paused', 'awaiting'), 'current')
  assert.equal(stageStateLabel('repair_watching', false), 'Ligada, aguardando a próxima execução')
  assert.equal(stageStateLabel('repair_confirmed', false), 'Consertada')
})

test('a cancelled run says which step may still finish and which ones will not start', async () => {
  const running = [...(await mount('cancelled', 0, 'may_finish')).querySelectorAll('li')]

  assert.equal(running[0]?.textContent, 'TrabalhoAinda pode terminar')
  assert.match(running[0]?.querySelector('svg')?.getAttribute('class') ?? '', /animate-spin/)
  assert.equal(running[0]?.getAttribute('aria-current'), null)
  assert.equal(running[1]?.textContent, 'AprovarNão vai começar')
  for (const [state, label] of [
    [undefined, 'Interrompida'],
    ['not_started', 'Não iniciou'],
    ['finished', 'Terminou depois do cancelamento'],
    ['no_answer', 'Sem resposta'],
  ] as const) {
    const first = (await mount('cancelled', 0, state)).querySelector('li')

    assert.equal(first?.textContent, `Trabalho${label}`)
    assert.equal(first?.querySelector('.animate-spin'), null)
  }
})

test('a stage waiting for a person says so in words and marks aria-current', async () => {
  const container = await mount('waiting_approval', 1)
  const items = [...container.querySelectorAll('li')]

  assert.equal(container.querySelector('ol')?.getAttribute('aria-label'), 'Etapas')
  assert.equal(items.length, 3)
  assert.equal(items[0]?.getAttribute('data-stage-state'), 'done')
  assert.equal(items[0]?.textContent, 'TrabalhoConcluído')
  assert.equal(items[1]?.getAttribute('data-stage-state'), 'waiting')
  assert.equal(items[1]?.getAttribute('aria-current'), 'step')
  assert.equal(items[1]?.textContent, 'AprovarAguardando aprovação de uma pessoa')
  assert.match(items[1]?.querySelector('svg')?.getAttribute('class') ?? '', /text-status-attention/)
  assert.equal(items[2]?.getAttribute('data-stage-state'), 'pending')
  assert.equal(items[2]?.textContent, 'AnunciarAinda não')
})

test('a failed or running stage is visible without relying on color alone', async () => {
  const failed = await mount('failed', 0)

  assert.equal(failed.querySelectorAll('li')[0]?.getAttribute('data-stage-state'), 'failed')
  assert.equal(failed.querySelectorAll('li')[0]?.getAttribute('aria-current'), null)
  assert.match(failed.querySelectorAll('li')[0]?.textContent ?? '', /Falhou/)
  assert.match(
    failed.querySelectorAll('li')[0]?.querySelector('svg')?.getAttribute('class') ?? '',
    /text-status-danger/,
  )
  const running = await mount('running', 0)

  assert.equal(running.querySelectorAll('li')[0]?.getAttribute('data-stage-state'), 'current')
  assert.equal(running.querySelectorAll('li')[0]?.getAttribute('aria-current'), 'step')
  assert.match(running.querySelectorAll('li')[0]?.textContent ?? '', /Em andamento/)
  assert.match(
    running.querySelectorAll('li')[0]?.querySelector('svg')?.getAttribute('class') ?? '',
    /animate-spin/,
  )
})

test('a queued step waits for a slot without suggesting that the Bot is working', async () => {
  const container = await mount('queued', 0)
  const step = container.querySelector('li')

  assert.equal(step?.getAttribute('aria-current'), 'step')
  assert.equal(step?.textContent, 'TrabalhoNa fila')
  assert.equal(step?.querySelector('.animate-spin'), null)
  assert.deepEqual(stageStates(stages, { status: 'queued', stageIndex: 1 }), [
    'done',
    'queued',
    'pending',
  ])
})
