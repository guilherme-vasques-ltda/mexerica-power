import { expect, test } from 'bun:test'

import { memoryPassage } from './memory-passage'

const paragraph =
  ' Os contratos são recebidos pelo comitê regional no último dia do mês. A resposta deve ser enviada no próximo expediente.'

test('keeps exceptions before, between and after redundant passages', () => {
  const start = 'Exceção externa.'
  const middle = ' A partir de março só vale acima de R$ 200.'
  const finish = ' Suspenso em dezembro, inclusive dia 31.'

  expect(
    memoryPassage(start + paragraph.repeat(5) + middle + paragraph.repeat(4) + finish),
  ).toEqual({
    text: start + paragraph + ' [×5]' + middle + paragraph + ' [×4]' + finish,
    repetitionsFolded: 7,
  })
})

test('retains distinct conditions, case and punctuation verbatim', () => {
  const text = paragraph + paragraph.toUpperCase() + paragraph.replace('deve', 'não deve')

  expect(memoryPassage(text)).toEqual({ text })
})

test('never collapses a number, short instructions, code or an ordered list', () => {
  for (const text of [
    '1. '.repeat(150),
    'Pague agora. '.repeat(50),
    '<div>' + paragraph.repeat(4),
    '\n1) ' + paragraph.repeat(4),
    'F'.repeat(70_000),
  ])
    expect(memoryPassage(text)).toEqual({ text })
})

test('retains the first and last non-duplicate in a long line', () => {
  const text = 'Selo de trânsito.' + paragraph.repeat(20) + ' Último registro em 2019.'
  const result = memoryPassage(text)

  expect(result.text).toContain('Selo de trânsito.')
  expect(result.text).toEndWith('Último registro em 2019.')
  expect(result.text.length).toBeLessThan(text.length / 4)
})

const lead = 'A'.repeat(159) + '.'

test.each([2, 3, 7])('counts exactly %i matching sentences from byte zero', (copies) => {
  const block = Array.from({ length: copies }, () => lead).join(' ')

  expect(memoryPassage(block)).toEqual({
    text: lead + ` [×${copies}]`,
    repetitionsFolded: copies - 1,
  })
})

test('keeps a corrected start and exact multi-sentence counts and separators', () => {
  const correction = 'Correção vigente no primeiro dia do mês.'
  const exception = ' Exceto feriados e o último dia.'
  const pair = lead + ' O aviso deve preceder o lançamento.'

  expect(memoryPassage(pair + ' ' + pair + exception)).toEqual({
    text: pair + ' [×2]' + exception,
    repetitionsFolded: 1,
  })
  const altered = correction + ' ' + lead + ' ' + lead + exception

  expect(memoryPassage(altered)).toEqual({
    text: correction + ' ' + lead + ' [×2]' + exception,
    repetitionsFolded: 1,
  })
  for (const sep of ['  ', '\t', '\n', '\r\n']) {
    const text = lead + sep + lead

    expect(memoryPassage(text)).toEqual({ text })
  }
})

test('keeps code, tables, lists and existing repeat markers verbatim, including byte zero', () => {
  const clone = Array(4).fill(lead).join(' ')

  for (const marker of [
    '1. ',
    '2) ',
    '- ',
    '+ ',
    '* ',
    '• ',
    'a) ',
    '(2) ',
    '•\t',
    '### ',
    '\t',
    '    ',
    '# ',
    '// ',
    '~~~js\n',
    'const s = "',
    'SELECT x FROM y WHERE ',
    'x = ',
    '>> ',
    '[ ] ',
    '| key | value | ',
    'A.\n  + ',
    '[×2] ',
  ]) {
    const text = marker + clone

    expect(memoryPassage(text)).toEqual({ text })
  }
})
