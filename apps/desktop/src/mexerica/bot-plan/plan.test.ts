import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PLAN_ITEM_LIMIT, PLAN_TEXT_LIMIT, planProgress, readPlan } from './plan.ts'

const normalizePlan = (input: unknown) => readPlan(input)?.items ?? null

const todo = (content: string, status: string) => ({ content, status, activeForm: `${content}…` })

test('a to-do write is read step by step with its status', () => {
  assert.deepEqual(
    normalizePlan({
      todos: [todo('Ler o pedido', 'completed'), todo('Rodar os testes', 'in_progress')],
    }),
    [
      { text: 'Ler o pedido', status: 'completed' },
      { text: 'Rodar os testes', status: 'in_progress' },
    ],
  )
})

test('a plan update is read from its steps', () => {
  assert.deepEqual(
    normalizePlan({
      explanation: 'Vou em duas partes',
      plan: [
        { step: 'Escrever o texto', status: 'completed' },
        { step: 'Revisar', status: 'pending' },
      ],
    }),
    [
      { text: 'Escrever o texto', status: 'completed' },
      { text: 'Revisar', status: 'pending' },
    ],
  )
})

test('a to-do list item reads its done flag', () => {
  assert.deepEqual(
    normalizePlan({
      items: [
        { text: 'Abrir a planilha', completed: true },
        { text: 'Somar a coluna', completed: false },
      ],
    }),
    [
      { text: 'Abrir a planilha', status: 'completed' },
      { text: 'Somar a coluna', status: 'pending' },
    ],
  )
})

test('cancelled and skipped steps are dropped', () => {
  const items = normalizePlan({
    todos: [todo('A', 'cancelled'), todo('B', 'Skipped'), todo('C', 'in-progress')],
  })

  assert.deepEqual(
    items?.map((item) => item.status),
    ['dropped', 'dropped', 'in_progress'],
  )
})

test('anything that is not a well-formed list is not a plan', () => {
  for (const input of [
    undefined,
    null,
    'texto',
    42,
    [],
    {},
    { todos: 'x' },
    { plan: { step: 'a', status: 'pending' } },
    { todos: [todo('A', 'finished')] },
    { todos: [{ content: 'A' }] },
    { todos: [todo('A', 'completed'), 'B'] },
    { todos: [todo('A', 'completed'), null] },
    { action: 'add', title: 'Pagar a conta' },
  ])
    assert.equal(normalizePlan(input), null, JSON.stringify(input))
})

test('an empty list is a cleared checklist and a blank step is left out', () => {
  assert.deepEqual(normalizePlan({ todos: [] }), [])
  assert.deepEqual(normalizePlan({ todos: [todo('  ', 'pending'), todo('Real', 'pending')] }), [
    { text: 'Real', status: 'pending' },
  ])
})

test('step text is one clean line, cut at the limit', () => {
  const [item] = normalizePlan({
    todos: [todo('Primeira\n\tlinha\u0007 com   espaços\u200b', 'pending')],
  }) ?? [{ text: '' }]

  assert.equal(item.text, 'Primeira linha com espaços')
  const [long] = normalizePlan({ todos: [todo('á'.repeat(500), 'pending')] }) ?? [{ text: '' }]

  assert.equal([...long.text].length, PLAN_TEXT_LIMIT)
  assert.ok(long.text.endsWith('…'))
})

test('a secret or a home folder written in a step is hidden', () => {
  const [item] = normalizePlan({
    todos: [todo('Ler /Users/maria/projeto e usar Bearer abcdefghijklmnop1234', 'pending')],
  }) ?? [{ text: '' }]

  assert.doesNotMatch(item.text, /maria|abcdefghijklmnop/)
})

test('a step that names a credential and seems to carry it is hidden, an ordinary one is not', () => {
  const shown = (content: string) =>
    normalizePlan({ todos: [todo(content, 'pending')] })?.[0].text ?? ''

  for (const secret of [
    'Entrar com a senha Marmelada123',
    'Usar o token: xyz',
    'A senha é laranja',
    'Set password=hunter2 in the form',
    'Guardar a API key sk_live_abc',
  ])
    assert.equal(shown(secret), '[•••]', secret)
  for (const plain of ['Trocar a senha do roteador', 'Ler o contrato', 'Gerar token de acesso'])
    assert.equal(shown(plain), plain, plain)
})

test('a status named like an object property is not a status', () => {
  for (const status of ['constructor', '__proto__', 'toString', 'hasOwnProperty'])
    assert.equal(normalizePlan({ todos: [todo('Um', status)] }), null, status)
})

test('a list beyond the display limit marks that some steps are missing', () => {
  const plan = readPlan({
    todos: Array.from({ length: PLAN_ITEM_LIMIT + 10 }, (_, i) =>
      todo(`Passo ${String(i)}`, 'completed'),
    ),
  })

  assert.equal(plan?.items.length, PLAN_ITEM_LIMIT)
  assert.equal(plan.items[0].text, 'Passo 0')
  assert.equal(plan.partial, true)
  assert.equal(planProgress(plan.items, plan.partial).finished, false)
})

const steps = (...statuses: string[]) =>
  statuses.map((status, i) => ({
    text: `Passo ${String(i + 1)}`,
    status: status as 'pending' | 'in_progress' | 'completed' | 'dropped',
  }))

test('progress names the step in progress and the next one', () => {
  assert.deepEqual(
    planProgress(steps('completed', 'in_progress', 'pending', 'pending', 'pending')),
    {
      total: 5,
      done: 1,
      step: 2,
      next: 'Passo 3',
      finished: false,
    },
  )
})

test('with no step in progress the first pending one is the current', () => {
  const progress = planProgress(steps('completed', 'pending', 'pending'))

  assert.equal(progress.step, 2)
  assert.equal(progress.next, 'Passo 3')
})

test('dropped steps are not counted and never shown as next', () => {
  const progress = planProgress(steps('completed', 'dropped', 'in_progress', 'dropped', 'pending'))

  assert.equal(progress.total, 3)
  assert.equal(progress.step, 2)
  assert.equal(progress.next, 'Passo 5')
})

test('a single step has no next, and a finished list has no current step', () => {
  assert.equal(planProgress(steps('in_progress')).next, null)
  assert.deepEqual(planProgress(steps('completed', 'completed')), {
    total: 2,
    done: 2,
    step: null,
    next: null,
    finished: true,
  })
})

test('a list with nothing that counts is empty', () => {
  assert.equal(planProgress(steps('dropped')).total, 0)
  assert.equal(planProgress([]).finished, false)
})
