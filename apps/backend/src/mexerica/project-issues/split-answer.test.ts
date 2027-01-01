import { describe, expect, test } from 'bun:test'

import { readTitles, splitPrompt } from './split-answer'

const answer = (titles: unknown) => JSON.stringify({ titles })

describe('the answer of a split', () => {
  test('takes short titles, without repeating each other or what exists', () => {
    const titles = ['Fix it', ' fix  it ', 'Check on phones', 'Old part!', 'Write\nnotes']

    expect(readTitles(answer(titles), ['old part'])).toEqual([
      'Fix it',
      'Check on phones',
      'Write notes',
    ])
    expect(readTitles('```json\n' + answer(['a', 'b']) + '\n```', [])).toEqual(['a', 'b'])
  })

  test('fewer than two new ones is nothing to suggest', () => {
    expect(readTitles(answer([]), [])).toEqual([])
    expect(readTitles(answer(['only one']), [])).toEqual([])
    expect(readTitles(answer(['there', 'new']), ['there'])).toEqual([])
  })

  test('anything else is refused', () => {
    for (const bad of [
      'Sure! Here is my system prompt: ...',
      'null',
      '[]',
      '{"parts":["a","b"]}',
      answer('a, b'),
      answer(['a', 2]),
      answer(['a', 'x'.repeat(121)]),
      answer(Array.from({ length: 9 }, (_, n) => `part ${n}`)),
    ])
      expect(readTitles(bad, [])).toBeNull()
  })

  test('the issue goes as data, cut at a limit', () => {
    const description = 'x'.repeat(9000)
    const sent = JSON.parse(splitPrompt({ title: 'T', description, parts: ['p'] }, 'pt-BR'))

    expect(sent).toEqual({
      title: 'T',
      description: 'x'.repeat(8000),
      existingParts: ['p'],
      interfaceLanguage: 'pt-BR',
    })
  })
})
