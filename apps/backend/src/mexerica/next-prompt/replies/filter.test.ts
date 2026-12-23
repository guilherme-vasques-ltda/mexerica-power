import { expect, test } from 'bun:test'

import { usableReplies } from './filter'
import { REPLY_SYSTEM_PROMPT, replyPrompt } from './prompt'

const from = (...replies: unknown[]) => usableReplies(JSON.stringify(replies))

test('keeps up to three concrete replies, whatever the AI wrote around the list', () => {
  const good = [
    'Qual fica pronto primeiro?',
    'Prefiro a segunda opção',
    'Mostre um exemplo',
    'E o prazo?',
  ]

  expect(from(...good)).toEqual(good.slice(0, 3))
  expect(usableReplies('Here:\n```json\n["Use the blue one"]\n```')).toEqual(['Use the blue one'])
})

test('an empty or broken answer shows nothing', () => {
  for (const answer of [undefined, '', '[]', 'no idea', '["cut', '{"a":1}', '[1,null,{}]'])
    expect(usableReplies(answer)).toEqual([])
})

test('drops generic replies in every kind of writing', () => {
  expect(
    from(
      'Continue.',
      'Obrigado!',
      'Não',
      '¡Gracias!',
      'Merci',
      'Спасибо',
      '続けて',
      '谢谢',
      'شکریہ',
    ),
  ).toEqual([])
})

test('drops the assistant’s own voice', () => {
  expect(
    from(
      'Quer que eu faça a lista?',
      'Would you like me to start?',
      '¿Quieres que siga?',
      '需要我继续吗',
    ),
  ).toEqual([])
})

test('never offers to approve, pay, delete or publish', () => {
  expect(
    from(
      'Aprovado, pode seguir',
      'Pague a fatura de maio',
      'Delete the old folder',
      'Publica el anuncio hoy',
      'Supprime ce dossier',
      'Удали старые файлы',
      '古いファイルを削除して',
      '删除旧文件',
    ),
  ).toEqual([])
})

test('drops long replies, links, commands, several lines and secrets', () => {
  expect(
    from(
      'a'.repeat(101),
      'Veja https://example.test',
      '/clear tudo',
      'uma linha\noutra linha',
      'use sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD',
    ),
  ).toEqual([])
})

test('drops repeats and what the chat already says', () => {
  expect(
    usableReplies(JSON.stringify(['Qual o prazo?', 'qual o prazo', 'Mostre o custo']), [
      'Mostre o custo!',
    ]),
  ).toEqual(['Qual o prazo?'])
})

test('drops a date, a time or an amount the chat never said', () => {
  const said = ['O plano B custa R$ 40 e a reunião é às 15h.', 'Falta o endereço.']

  expect(
    usableReplies(
      JSON.stringify([
        'O endereço é na Rua da Paz, 20',
        'Pode ser às 10h?',
        'O que inclui o de R$ 40?',
      ]),
      said,
    ),
  ).toEqual(['O que inclui o de R$ 40?'])
  expect(REPLY_SYSTEM_PROMPT).toContain('Never make up or assume an address, date, time, amount')
})

test('the AI reads six short messages as data, with secrets hidden before the cut', () => {
  const sample = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD'
  const lines = Array.from({ length: 9 }, (_, i) => ({
    from: i % 2 ? ('person' as const) : ('bot' as const),
    text: `message ${String(i)}`,
  }))
  const sent = replyPrompt([...lines, { from: 'bot', text: `${'x'.repeat(1190)} ${sample}` }])
  const quoted = JSON.parse(sent.slice(sent.indexOf('\n') + 1)) as { from: string; text: string }[]

  expect(quoted).toHaveLength(6)
  expect(quoted[0]).toEqual({ from: 'assistant', text: 'message 4' })
  expect(quoted.at(-1)!.text.length).toBeLessThanOrEqual(1200)
  expect(sent).not.toContain('sk-proj')
})
