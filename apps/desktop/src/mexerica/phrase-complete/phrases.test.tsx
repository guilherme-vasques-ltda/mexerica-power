import { expect, test } from 'bun:test'

import { completion, forget, learn, learnable, MAX_PHRASES, NO_PHRASES } from './phrases'

const sent = (...texts: string[]) =>
  texts.reduce((phrases, text, at) => learn(phrases, text, at), NO_PHRASES)
const twice = (...texts: string[]) => sent(...texts, ...texts)

test('a phrase enters the second time it is sent, and once leaves no text behind', () => {
  const once = sent('Me manda o resumo da semana')

  expect(once.known).toEqual([])
  expect(JSON.stringify(once)).not.toContain('resumo')
  expect(completion(once.known, 'me manda')).toBe('')
  expect(learn(once, 'me manda o resumo da semana', 5).known).toMatchObject([{ uses: 2, at: 5 }])
})

test('completes from the beginning only, whatever the capitals, accents or emoji', () => {
  const { known } = twice('Me manda o resumo da semana em tópicos', 'Revisão da página 🙂 agora')

  expect(completion(known, 'me manda o res')).toBe('umo da semana em tópicos')
  expect(completion(known, 'ME MANDA')).toBe(' o resumo da semana em tópicos')
  expect(completion(known, 'revisao da pagina 🙂')).toBe(' agora')
  expect(completion(known, 'Me\u00A0manda')).toBe(' o resumo da semana em tópicos')
  for (const typed of [
    '',
    'me',
    'manda o',
    'mmo',
    'me mande',
    'Me manda o resumo da semana em tópicos',
  ])
    expect(completion(known, typed)).toBe('')
  expect(completion(known, 'me manda\n')).toBe('')
})

test('the phrase used most comes first, then the newest', () => {
  const both = twice('Pode revisar o texto', 'Pode revisar a planilha')

  expect(completion(both.known, 'pode revisar')).toBe(' a planilha')
  expect(completion(learn(both, 'Pode revisar o texto', 9).known, 'pode revisar')).toBe(' o texto')
})

test('works in writing without spaces, and in right-to-left text', () => {
  const { known } = twice('今週のまとめを送ってください', 'اس ہفتے کا خلاصہ بھیج دیں')

  expect(completion(known, '今週の')).toBe('まとめを送ってください')
  expect(completion(known, 'اس ہفتے')).toBe(' کا خلاصہ بھیج دیں')
})

test('passwords, keys, cards, codes and anything with an address are never learned', () => {
  for (const text of [
    'minha senha é girassol amarelo',
    'the password is blue horse',
    'パスワードはひまわりです',
    'Correct-Horse-Battery',
    'usa a chave abc nova',
    'cartao 4111 1111 1111 1111',
    'cartao ４１１１ １１１１ dele',
    'o acesso novo é girassol9',
    'o acesso é XkQpLmZrTw agora',
    'use sk-ant-abcdefghijklmnopqrstuvwxyz0123',
    'veja https://exemplo.com hoje',
    'veja exemplo.com hoje cedo',
    'escreva para ana@exemplo.com hoje',
    '@Clara pode revisar',
    '/resumo da semana',
    'abra a pasta docs/planos',
    'uma linha\noutra linha',
    'curto',
    'longa '.repeat(30),
  ]) {
    expect(learnable(text)).toBeNull()
    expect(twice(text)).toEqual(NO_PHRASES)
  }
})

test('keeps 200 at most, dropping the least used, and forgets one', () => {
  const word = (i: number) => String.fromCharCode(97 + (i % 26), 97 + Math.floor(i / 26))
  let phrases = twice('Frase muito usada aqui')

  phrases = learn(phrases, 'Frase muito usada aqui', 1)
  for (let i = 0; i < 230; i++)
    for (const at of [2 + i, 3 + i]) phrases = learn(phrases, `Outra frase numero ${word(i)}`, at)
  expect(phrases.known).toHaveLength(MAX_PHRASES)
  expect(completion(phrases.known, 'frase muito')).toBe(' usada aqui')
  expect(phrases.known.at(-1)?.text).toBe(`Outra frase numero ${word(229)}`)
  expect(phrases.known.some(({ text }) => text.endsWith(word(0)))).toBe(false)
  expect(forget(phrases, 'Frase muito usada aqui').known).toHaveLength(MAX_PHRASES - 1)
  const start = performance.now()

  for (let i = 0; i < 100; i++) completion(phrases.known, 'Outra frase numero')
  expect((performance.now() - start) / 100).toBeLessThan(16)
})
