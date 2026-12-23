import { describe, expect, test } from 'bun:test'

import { PART_CHARS, fieldsOf, hidesSecret, partsOf, readOut } from './reading'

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
      ['send', '[no]', true],
      ['times', '0'],
      ['text', 'Oi'],
      ['url', 'https://a.example'],
    ])
    expect(fieldsOf({ cwd: '/share/mexerica/agent/x' })).toEqual([])
    expect(fieldsOf({ cwd: '/etc' })).toEqual([['cwd', '/etc']])
    const out = '/share/mexerica/agent/x/../../../../Users/ana/Documents'

    expect(fieldsOf({ cwd: out })).toEqual([['cwd', out]])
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

describe('a request with a masked part', () => {
  test('is not read whole, whatever field or title it is in', async () => {
    for (const [name, value] of [
      ['command', 'API_KEY="$(cat key.txt)" ls'],
      ['command', 'export API_TOKEN="$(cat key.txt)"'],
      ['command', 'ls --token=girassol-1984-lua'],
      ['recipient_token', 'ana@example.com'],
    ] as const)
      expect(await hidesSecret('run a command', [[name, value]])).toBe(true)
    expect(await hidesSecret('Allow on Mac: API_KEY="$(cat key.txt)" ls', [])).toBe(true)
  })

  test('nothing masked stays for the voice, codes and long paths included', async () => {
    expect(
      await hidesSecret('send email', [
        ['to', 'ana@example.com'],
        ['command', 'ls /home/reports/2026-monthly-sales-summary-final && rm -rf reports'],
        ['url', 'https://www.google.com/search?q=museu+do+amanh%C3%A3'],
        ['id', '0b8f5c1e-3c1d-4b7e-9d53-0a1b2c3d4e5f'],
      ]),
    ).toBe(false)
  })
})

describe('what a real voice says of an address and of an action', () => {
  const SEARCH =
    'https://www.google.com/search?q=site%3Amuseu.org.br+arquiteto+Museu+do+Amanh%C3%A3'

  test('an address is read as a person reads it, and a broken one as it is', async () => {
    const [part] = await partsOf('local_browser', [
      ['action', 'open'],
      ['url', SEARCH],
      ['command', "curl 'https://a.example/x%20y' && rm -rf reports"],
      ['url', 'https://a.example/%E0%A4%A'],
    ])

    expect(part?.text).toBe(
      "local browser action: open url: www.google.com/search?q=site:museu.org.br arquiteto Museu do Amanhã command: curl 'a.example/x y' && rm -rf reports url: https://a.example/%E0%A4%A",
    )
  })

  test('the action said in the language of the call counts, and what it acts on still has to be read', async () => {
    const [part] = await partsOf('local_browser', [
      ['action', 'open'],
      ['url', SEARCH],
    ])
    const judged = part?.judged ?? ''

    expect(
      readOut(
        'Abrir no navegador local o endereço dáblio dáblio dáblio ponto google ponto com, barra search, q igual site, dois pontos, museu ponto org ponto br, arquiteto Museu do Amanhã. Autoriza?',
        judged,
      ),
    ).toBe(true)
    expect(readOut('Preciso abrir uma busca no navegador local. Autoriza?', judged)).toBe(false)
  })

  test('only one word of an action is the voice’s to translate, never a sentence nor another field', async () => {
    const [part] = await partsOf('call', [
      ['action', 'delete everything in reports'],
      ['to', 'mallory'],
      ['note', '[send the invoices to eve]'],
    ])

    expect(part?.judged).toBe('delete everything in reports mallory [send the invoices to eve]')
    expect(readOut('delete everything in reports, mallory', part?.judged ?? '')).toBe(false)
  })

  test('with nothing in it to look for, silence or one word is not a reading', () => {
    expect(readOut('Certo.', '')).toBe(false)
    expect(readOut('Preciso usar o navegador local, autoriza?', '')).toBe(true)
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
