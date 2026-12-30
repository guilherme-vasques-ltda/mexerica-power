import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deliveryMessages } from './chat-deliveries.ts'
import { requestDeliveries, requestStepPriority } from './delivery-model.ts'
import { parseRequest } from './parse-request.ts'

import type { Message } from '../../components/agent/panel/model.ts'
import type { BergaRequest } from './types.ts'

const step = (
  title: string,
  status: string,
  delivery?: { id: string; name?: string; part?: string },
) => ({ title, status, delivery, botId: 'bot' })
const request = (steps: BergaRequest['steps']): BergaRequest => ({
  steps,
  id: 'qualquer',
  title: 'Três vídeos',
  status: 'failed',
  canStop: false,
  originSessionId: 'berga',
  createdAt: '',
})

test('separa três entregas por id, conserva etapas avulsas e usa o último trabalho da mesma parte', () => {
  const groups = requestDeliveries(
    request([
      step('Capa anterior', 'done', { id: 'a', name: 'Abertura', part: 'capa' }),
      step('Roteiro B', 'done', { id: 'b', name: 'Abertura' }),
      step('Edição C', 'done', { id: 'c' }),
      step('Capa final', 'cancelled', { id: 'a', part: 'capa' }),
      step('Edição A', 'done', { id: 'a' }),
      step('Revisão geral', 'skipped'),
    ]),
  )

  assert.deepEqual(
    groups.map((group) => [group.name, group.state, group.done]),
    [
      ['Abertura', 'incomplete', 1],
      ['Abertura', 'done', 1],
      [undefined, 'done', 1],
      ['Revisão geral', 'incomplete', 0],
    ],
  )
  assert.deepEqual(
    groups[0]?.current.map(({ index }) => index),
    [3, 4],
  )
  assert.deepEqual(
    groups[0]?.previous.map(({ index }) => index),
    [0],
  )
})

test('reserva um relatório retido para revisão e ignora a espera sem pergunta', () => {
  const steps = [
    { ...step('Aguardando nova prova', 'ready'), reasonCode: 'missing_outcome' as const },
    step('Aguardando um Bot', 'waiting'),
    { ...step('Roteiro recebido', 'done'), held: true, summary: 'Texto anterior' },
    step('Escolher capa', 'attention'),
    { ...step('Edição entregue', 'done'), summary: 'Vídeo pronto' },
  ]
  const order = requestStepPriority(steps.map((step, index) => ({ step, index })))

  assert.deepEqual(
    order.pending.map(({ index }) => index),
    [3, 2],
  )
  assert.equal(order.result?.index, 4)
  assert.deepEqual(requestDeliveries(request(steps)), [])
})

test('mantém perguntas e relatórios retidos visíveis quando uma revisão aguarda a tentativa anterior', () => {
  const delivery = { id: 'a', part: 'capa' }

  for (const older of [
    step('Escolher a capa', 'attention', delivery),
    { ...step('Conferir nova resposta', 'done', delivery), held: true },
  ]) {
    const revised = { ...step('Ajustar capa', 'pending', delivery), index: 1, blockedBy: [0] }
    const [group] = requestDeliveries({
      ...request([{ ...older, index: 0 }, revised]),
      status: 'running',
      canStop: true,
    })

    assert.equal(group?.state, older.status === 'attention' ? 'attention' : 'review')
    assert.equal(group?.done, 0)
    assert.equal(group?.current.length, 1)
    assert.deepEqual(
      group?.actionable.map(({ index }) => index),
      [0],
    )
    assert.deepEqual(group?.previous, [])
    assert.equal(
      requestStepPriority([...group!.current, ...group!.actionable]).pending[0]?.index,
      0,
    )
  }
})

test('só um recibo confirmado do turno em seu chat pode abrir o cartão', () => {
  const id = 'a'.repeat(64)
  const receipt = {
    id,
    originSessionId: 'berga',
    steps: [{ delivery: { id: 'a', name: 'Vídeo' } }],
  }
  const reply = (messageId: string, output: unknown, toolName = 'berga_delegate'): Message => ({
    id: messageId,
    role: 'assistant',
    parts: [{ type: 'tool', toolName, state: 'output-available', output, toolCallId: messageId }],
  })
  const original = reply(
    '1',
    { content: [{ type: 'text', text: JSON.stringify(receipt) }] },
    'mcp__nuphos-tools__berga_delegate',
  )

  assert.deepEqual(
    [...deliveryMessages([original, reply('retry', receipt)], 'berga')],
    [['1', [id]]],
  )
  assert.equal(deliveryMessages([original], 'different-chat').size, 0)
  assert.equal(deliveryMessages([reply('legacy', { ...receipt, steps: [{}] })], 'berga').size, 0)
  assert.equal(
    deliveryMessages([reply('error', { isError: true, structuredContent: receipt })], 'berga').size,
    0,
  )
  assert.equal(deliveryMessages([reply('fake', receipt, 'another_tool')], 'berga').size, 0)
})

test('o contrato preserva pedidos antigos e descarta vínculos inválidos', () => {
  const parsed = parseRequest(
    {
      id: 'a',
      steps: [
        { delivery: { id: 'bad id', name: 'Nome' } },
        { delivery: { id: 'id', name: '<texto>' } },
        { delivery: { id: 'valido', part: 'roteiro' } },
        { title: 'Etapa antiga' },
      ],
    },
    false,
  )
  assert.deepEqual(
    parsed?.steps.map((step) => step.delivery),
    [undefined, undefined, { id: 'valido', part: 'roteiro' }, undefined],
  )
  assert.equal(parsed?.focusPending, undefined)
})
