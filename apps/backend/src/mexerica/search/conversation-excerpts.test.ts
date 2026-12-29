import { expect, test } from 'bun:test'

import { messagePassages } from './conversation-excerpts'
import { neighborPassages } from './conversation-excerpt-text'

test('nearby matches share one passage and distant matches retain accents and omissions in order', () => {
  const before = 'Cafe\u0301 e outro cafe\u0301.'
  const after = 'Corrigindo o cafe\u0301: está incluído.'
  const text = before + ' 🧑🏽‍💻 '.repeat(150) + after
  const passages = messagePassages(text, ['CAFÉ'], 35)

  expect(passages).toHaveLength(2)
  expect(passages[0]).toMatchObject({ omitted_before: false, omitted_after: true })
  expect(passages[1]).toMatchObject({ omitted_before: true, omitted_after: false })
  expect(passages[0]?.text).toContain(before)
  expect(passages[1]?.text).toContain(after)
  expect(passages[0]?.text.replaceAll('🧑🏽‍💻', '')).not.toMatch(
    /\p{Extended_Pictographic}|\p{Emoji_Modifier}/u,
  )
})

test('frequent early mentions do not hide the last one', () => {
  const early = 'frete '.repeat(45)
  const late = 'o frete agora está incluído'
  const passages = messagePassages(early + 'Entrega. '.repeat(500) + late, ['frete'], 30)

  expect(passages.at(-1)?.text).toContain(late)
  expect(passages.at(-1)?.omitted_after).toBe(false)
})

test('dense results and long adjacent messages report omissions within their excerpt budget', () => {
  const dense = 'frete '.repeat(10_000)
  const matches = messagePassages(dense, ['frete'], 55)
  const neighbors = neighborPassages(
    'Abertura. ' + '🧑🏽‍💻 '.repeat(1_000) + 'Somente no plano anual.',
    false,
  )

  expect(matches.length).toBeLessThanOrEqual(6)
  expect(matches.every((part) => part.text.length <= 220)).toBe(true)
  expect(neighbors.map((part) => [part.omitted_before, part.omitted_after])).toEqual([
    [false, true],
    [true, false],
  ])
  expect(neighbors[0]?.text).toStartWith('Abertura.')
  expect(neighbors[1]?.text).toEndWith('Somente no plano anual.')
  expect(neighbors.reduce((count, part) => count + part.text.length, 0)).toBeLessThanOrEqual(600)
})
