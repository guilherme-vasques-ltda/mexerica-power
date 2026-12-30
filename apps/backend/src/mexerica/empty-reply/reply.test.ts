import { describe, expect, test } from 'bun:test'

import { didWork, handedOver, wroteReply } from './reply'

const text = (value: string, phase?: string) => ({
  type: 'text',
  text: value,
  ...(phase ? { phase } : {}),
})
const tool = (name: string, extra: Record<string, unknown> = {}) => ({
  type: `tool-${name}`,
  toolCallId: name,
  state: 'output-available',
  input: {},
  ...extra,
})

describe('what a turn left for the person', () => {
  test('only written text is an answer', () => {
    expect(wroteReply([tool('Read'), text('Done.')])).toBe(true)
    expect(wroteReply([text('The answer.'), tool('TodoWrite')])).toBe(true)
    expect(wroteReply([tool('Read')])).toBe(false)
    expect(wroteReply([tool('Read'), text('_(no response)_')])).toBe(false)
    expect(wroteReply([tool('Read'), text(' \n')])).toBe(false)
    expect(wroteReply([{ type: 'reasoning', text: 'thinking' }, null])).toBe(false)
  })

  test('progress Codex marks as such is not the answer', () => {
    expect(wroteReply([text('Checking the source.', 'commentary'), tool('Read')])).toBe(false)
    expect(wroteReply([tool('Read'), text('Fixed.', 'final_answer')])).toBe(true)
  })

  test('a delivery, a question, a card or a hand-off stands for the answer, by any name form', () => {
    for (const name of [
      'mcp__nuphos-tools__send_message_to_thread',
      'nuphos-tools_report_task',
      'channel_post',
      'create_thread',
      'request_user_decision',
      'render_chart',
      'plan_create',
      'whatsapp_reply',
      'ScheduleWakeup',
    ])
      expect([name, handedOver([tool(name)])]).toEqual([name, true])
    expect(handedOver([tool('Read'), tool('Edit')])).toBe(false)
  })

  test('a delivery that failed delivered nothing, unless a restart left it unconfirmed', () => {
    const failed = (errorText: string) => tool('channel_post', { state: 'output-error', errorText })

    expect(handedOver([failed('Not a member.')])).toBe(false)
    expect(
      handedOver([failed('Nuphos restarted before this tool reported back. It continues below.')]),
    ).toBe(true)
  })

  test('work still running speaks when it ends', () => {
    expect(handedOver([tool('Bash', { state: 'input-available' })])).toBe(true)
    expect(handedOver([tool('Bash', { input: { run_in_background: true } })])).toBe(true)
  })

  test('bookkeeping alone is not work', () => {
    expect(didWork([tool('skill'), tool('plan_update'), text('')])).toBe(false)
    expect(didWork([tool('skill'), tool('Read')])).toBe(true)
  })
})

test('a bare promise followed by a completed lookup still owes an answer', () => {
  for (const promise of [
    'Vou conferir.',
    'Vou verificar e te aviso.',
    'I’ll check.',
    'Voy a revisar.',
  ]) {
    expect(wroteReply([text(promise), tool('Read')])).toBe(false)
    expect(wroteReply([text(promise), tool('Read'), text('All twelve are paid.')])).toBe(true)
    expect(wroteReply([tool('Read'), text(promise)])).toBe(true)
    expect(wroteReply([text(promise), tool('TodoWrite')])).toBe(true)
    expect(wroteReply([text(promise), tool('Read', { state: 'input-available' })])).toBe(true)
  }
  expect(wroteReply([text('Vou conferir. Já há duas em atraso.'), tool('Read')])).toBe(true)
  expect(wroteReply([text('Vou conferir amanhã.'), tool('Read')])).toBe(true)
  expect(wroteReply([text('Vou conferir.'), tool('send_chat_message')])).toBe(true)
})

test.each([
  'Vou conferir as vendas de ontem.',
  'Vou conferir as vendas de sexta-feira.',
  'Vou verificar os pedidos do dia 15.',
  'Vou olhar na segunda aba.',
  'Vou conferir na quarta coluna.',
  'Let me check Friday sales.',
  'Vou conferir os dados no fim do arquivo.',
  'Let me check this week’s sales.',
  'Voy a revisar las ventas del viernes.',
  'Deixa eu ver.',
  'Deixa eu ver isso, um momento.',
  'Claro! Vou dar uma olhada no pedido 123.',
  'Certo, já vou verificar o arquivo vendas.csv…',
  'Estou verificando os pagamentos.',
  'Let me check.',
  'Sure, let me take a quick look at the invoices.',
  'I’m checking the logs now.',
  'Déjame revisar el informe.',
  'Voy a consultar las ventas.',
])('"%s" and then silence still owes the result', (promise) => {
  expect(wroteReply([text(promise), tool('Bash')])).toBe(false)
  expect(wroteReply([text(promise), tool('mcp__mexerica-plugins__run')])).toBe(false)
  expect(wroteReply([text(promise), tool('Read', { state: 'output-error' })])).toBe(false)
  expect(wroteReply([text(promise), tool('Read'), text('São doze, todas pagas.')])).toBe(true)
  expect(wroteReply([text(promise)])).toBe(true)
  expect(wroteReply([text(promise)], true)).toBe(false)
})

test.each([
  'Vou conferir amanhã às 9h.',
  'Vou conferir de novo na sexta-feira.',
  'Vou verificar isso na próxima semana.',
  'Vou conferir de novo dia 15.',
  'Vou checar em 10 minutos.',
  'Vou conferir em meia hora.',
  'Vou conferir à tarde.',
  'Vou verificar no fim do dia.',
  'Vou conferir isso de novo.',
  'Vou conferir sexta-feira.',
  'Vou olhar no fim de semana.',
  'I’ll check in ten minutes.',
  'I’ll check this evening.',
  'I’ll check Friday.',
  'I’ll look in the morning.',
  'Voy a revisar esta noche.',
  'Voy a mirar el fin de semana.',
  'Voy a revisar en diez minutos.',
  'I’ll check again on Friday.',
  'Let me check again in an hour.',
  'Voy a revisar el viernes.',
  'Voy a comprobar en dos horas.',
  'Vou verificar todos os dias e te aviso.',
  'Vou conferir, mas já vi duas em atraso.',
  'Vou verificar com você depois da reunião.',
  'Vou conferir: faltam duas notas.',
  'Vou ver isso quando o relatório chegar.',
  'Let me check with you: which month?',
  'Let me know if you need anything else.',
  'I’ll check again when the payment clears.',
  'Voy a revisar mañana.',
  'Conferi as vendas de ontem.',
  'Vou-me embora.',
])('"%s" may be the whole answer', (answer) => {
  expect(wroteReply([text(answer), tool('Read')])).toBe(true)
})
