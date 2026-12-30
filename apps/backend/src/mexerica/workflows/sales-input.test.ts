import { expect, test } from 'bun:test'

import { correctedInput, rehearseSales, salesInput } from './sales-input'

test('the rehearsal uses the same rule on normal and duplicated copies', () => {
  const { normal, duplicate } = rehearseSales()

  expect<string>(normal.after).toBe(normal.before)
  expect<string>(duplicate.after).toBe(normal.before)
  expect(duplicate.before.split('\n').slice(1).join('\n')).toBe(duplicate.after)
})

test('preserves line endings, duplicate data rows and final line', () => {
  for (const sep of ['\n', '\r\n']) {
    for (const end of ['', sep]) {
      const title = `produto,quantidade${sep}`
      const data = `Pão,0${sep}Pão,0${end}`

      expect(correctedInput(title + title + data)).toBe(title + data)
      expect(correctedInput(title + data)).toBe(title + data)
    }
  }
})

test('ambiguous and incompatible input never reaches a Bot', () => {
  const h = 'produto,quantidade\n'

  for (const value of [
    undefined,
    '',
    h,
    h + h,
    `${h + h + h}A,2`,
    `${h}A,2\n${h}`,
    `${h}"A",2`,
    `${h}=A,1`,
    `${h}A,2,3`,
    `${h}A,-1`,
    `${h}A,2\r\n`,
    `${h + 'A'.repeat(400)},2`,
  ]) {
    expect(salesInput(value)).toBeNull()
    expect(() => correctedInput(value)).toThrow()
  }
})
