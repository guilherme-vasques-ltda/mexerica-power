import { expect, test } from 'bun:test'

import { usableReplies } from './filter'
import { replyPrompt } from './prompt'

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

test('allows concrete follow-ups without reversing roles or deciding for the person', () => {
  const good = ['Me mostre o comprovante', 'Qual é o público-alvo?', 'Essa versão é exclusiva?']

  expect(from(...good)).toEqual(good)
  expect(
    from(
      'Qual das correções você gostaria de implementar primeiro?',
      'Publique para o público-alvo',
      'Compre e envie o comprovante',
    ),
  ).toEqual([])
  const request = 'Implemente as 3 melhorias e rode os testes'

  expect(usableReplies(JSON.stringify([request]), ['Encontrei 3 melhorias.'])).toEqual([request])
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

test('a question about what the Bot says it does not know is not handed back to it', () => {
  const left = (message: string, ...replies: string[]) =>
    usableReplies(JSON.stringify(replies), ['Escreva o convite da festa.', message])
  const invite =
    'Escrevi um convite de seis linhas. Deixei em branco o endereço e o horário, porque não encontrei essas informações.'

  expect(left(invite, 'Quais são o endereço e o horário da festa?')).toEqual([])
  expect(left(invite, 'O convite ficou formal?', 'Que horário você sugere?')).toHaveLength(2)
  // Telling the Bot what it lacks is a good reply.
  expect(left(invite, 'Vou te passar o endereço agora')).toHaveLength(1)
  for (const [message, reply] of [
    [
      'I left out the security section because I could not find the current rules.',
      'Where can I find the current security rules?',
    ],
    ['No encontré la dirección del local.', '¿Cuál es la dirección del local?'],
    ['Ich habe die Adresse nicht gefunden.', 'Wie lautet die Adresse?'],
    ['Я не нашёл адрес склада.', 'Какой адрес склада?'],
    ['会場の住所は見つかりませんでした。', '会場の住所はどこですか？'],
    ['没有找到会议地址。', '会议地址在哪里？'],
  ] as const)
    expect(left(message, reply)).toEqual([])
  expect(left('The studio has no kitchen.', 'Does the room have a kitchen?')).toHaveLength(1)
})

test('the longest message a Bot may write, and many drafts, are read in no time', () => {
  const start = performance.now()

  for (const chars of [20_000, 1200]) {
    const end = ' nao sei zzzz.'
    const message = 'a.'.repeat((chars - end.length) / 2) + end

    usableReplies(JSON.stringify(Array.from({ length: 249 }, () => 'zzzz?')), [message])
  }
  expect(performance.now() - start).toBeLessThan(2000)
})

test('preserves the request across an acknowledgement and many Bot posts, including a late missing fact', () => {
  const request = 'Só analise o pedido 957.'
  const context = [
    { from: 'person' as const, text: request },
    { from: 'person' as const, text: 'ok' },
    ...Array.from({ length: 7 }, () => ({ from: 'bot' as const, text: 'Em análise.' })),
    { from: 'bot' as const, text: 'A'.repeat(1500) + ' Não tenho o endereço.' },
  ]
  const sent = replyPrompt(context)

  expect(sent).toContain(request)
  expect(sent).toContain('Não tenho o endereço.')
  expect(usableReplies('["Qual é o endereço?"]', [context.at(-1)!.text])).toEqual([])
})

test('skips speaker labels and repeated questions without blocking ordinary restrictions', () => {
  expect(
    usableReplies(
      '["user","assistant","Qual versão?","Não apague nada","Qual compromisso vem primeiro?"]',
      ['Pronto. Qual versão?'],
    ),
  ).toEqual(['Não apague nada', 'Qual compromisso vem primeiro?'])
})
