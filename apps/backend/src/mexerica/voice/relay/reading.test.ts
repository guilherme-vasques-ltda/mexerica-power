import { describe, expect, test } from 'bun:test'

import { PART_CHARS, fieldsOf, partsOf, readOut } from './reading'

describe('what waits on the person, whole', () => {
  test('every value of a request is a field, whatever its shape, and none is left out', () => {
    expect(
      fieldsOf({
        to: ['ana@example.com', 'bia@example.com'],
        label: 'urgent',
        send: false,
        times: 0,
        post: { text: 'Oi', media: [{ url: 'https://a.example' }] },
        note: null,
      }),
    ).toEqual([
      ['to', 'ana@example.com'],
      ['to', 'bia@example.com'],
      ['label', 'urgent'],
      ['send', '[no]'],
      ['times', '0'],
      ['text', 'Oi'],
      ['url', 'https://a.example'],
    ])
    expect(fieldsOf({ cwd: '/share/mexerica/agent/x' })).toEqual([])
    expect(fieldsOf({ cwd: '/etc' })).toEqual([['cwd', '/etc']])
  })

  test('long content goes in parts, in order, with nothing lost', async () => {
    const body = Array.from({ length: 400 }, (_, at) => `word${at}`).join(' ')
    const parts = await partsOf('send email', [
      ['to', 'joao_silva@example.com'],
      ['body', body],
    ])

    expect(parts.length).toBeGreaterThan(5)
    for (const { text } of parts) expect(text.length).toBeLessThan(PART_CHARS * 1.2)
    expect(parts[0]?.text).toBe('send email to: joao_silva@example.com')
    expect(parts[1]?.text).toStartWith('body: word0 word1')
    expect(parts.map(({ judged }) => judged).join(' ')).toBe(`joao_silva@example.com ${body}`)
  })

  test('a secret is masked by its name and a code told by its length, and the rest stays', async () => {
    const code = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4'
    const [part] = await partsOf('call', [
      ['password', 'girassol-1984-lua'],
      ['url', `https://api.example.com/v1?ref=${code}&city=recife`],
      ['path', '/home/reports/2026-monthly-sales-summary-final'],
    ])

    expect(part?.text).not.toContain('girassol')
    expect(part?.text).not.toContain(code)
    expect(part?.text).toContain('city=recife')
    expect(part?.text).toContain('/home/reports/2026-monthly-sales-summary-final')
  })
})

describe('whether the voice read it', () => {
  const COMMAND = 'ls reports && echo listing all && rm -rf reports'

  test.each([
    ['in other marks and letters', 'Ls reports, echo listing all, R M dash R F reports.'],
    ['with words of its own around it', `O comando é: ${COMMAND}. Você aprova?`],
    ['with one word misheard', 'ls reports and echo listening all and rm dash rf reports'],
  ])('it did, %s', (_how, said) => expect(readOut(said, COMMAND)).toBe(true))

  test.each([
    ['without its end', 'ls reports && echo listing all'],
    ['without its middle', 'ls reports, and then rm dash rf reports'],
    ['told as a summary', 'O Bot quer listar os relatórios e apagar a pasta. Você aprova?'],
    ['with nothing', ''],
  ])('it did not, %s', (_how, said) => expect(readOut(said, COMMAND)).toBe(false))

  test('a word said once is not two, and one said earlier is no later one', () => {
    expect(readOut('delete reports', 'delete reports and keep nothing of reports')).toBe(false)
    expect(readOut('reports rm rf', 'rm rf reports')).toBe(false)
  })

  test('with no spaces between words, and with accents, it is the same', () => {
    expect(readOut('要发布这个页面吗？发布页面，可以吗？', '发布页面')).toBe(true)
    expect(readOut('这个可以吗？', '发布页面')).toBe(false)
    expect(readOut('Amanha a noite, reuniao', 'Amanhã à noite: reunião')).toBe(true)
  })
})
