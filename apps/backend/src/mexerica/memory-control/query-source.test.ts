import { expect, test } from 'bun:test'

import { onlyOwnWords } from './query-source'

test('a search with a word the person did not send stays on the server', () => {
  const typed = ['Onde prefiro anotar os projetos da Aurora?', 'Obrigado, Órion']

  expect(onlyOwnWords('onde prefiro anotar projetos da aurora', typed)).toBe(true)
  expect(onlyOwnWords('projetos orion', typed)).toBe(true)
  expect(onlyOwnWords('onde prefiro anotar projetos da Marina', typed)).toBe(false)
  expect(onlyOwnWords('onde prefiro anotar', [])).toBe(false)
  expect(onlyOwnWords('?', typed)).toBe(false)
  expect(onlyOwnWords('दाल', ['दिल'])).toBe(false)
  expect(onlyOwnWords('दिल', ['दिल'])).toBe(true)
})
