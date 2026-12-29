import { expect, test } from 'bun:test'

import { messagePassages } from './conversation-excerpts'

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
