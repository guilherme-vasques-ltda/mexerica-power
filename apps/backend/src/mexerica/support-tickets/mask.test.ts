import { describe, expect, test } from 'bun:test'

import { REDACTION_CASES, caseLeaks } from '../../../../../packages/redaction/src/cases.ts'

import { maskReport, maskReportText } from './mask'

const KEY = 'Zx9Qw7Lm3Np5Rt8Vb2Kd6Hj4Fg1Sa0Ty'

describe('maskReportText', () => {
  test.each([
    ['write to ana.souza@example.com today', 'ana.souza@example.com'],
    ['call me at +55 11 98765-4321', '98765-4321'],
    ['my CPF is 123.456.789-09', '123.456.789-09'],
    ['company 12.345.678/0001-90', '12.345.678/0001-90'],
    ['card 4111 1111 1111 1111 failed', '4111 1111 1111 1111'],
    ['the server at 10.20.30.40 answered', '10.20.30.40'],
    ['open https://user:hunter2@example.com/x', 'hunter2'],
    ['callback https://example.com/cb?token=abc123def&x=1', 'abc123def'],
    [`key sk-ant-api03-${KEY} leaked`, KEY],
    ['minha senha é abacaxi123', 'abacaxi123'],
    ['senha: abacaxi', 'abacaxi'],
    ['A senha do wifi: abacaxi123', 'abacaxi123'],
    ['My password is pine4pple', 'pine4pple'],
    ['Mein Passwort ist ananas#1', 'ananas#1'],
    ['Authorization: Bearer ' + 'b'.repeat(40), 'b'.repeat(40)],
  ])('hides what %p holds', (input, hidden) => {
    expect(maskReportText(input)).not.toContain(hidden)
  })

  test('keeps a sentence about a password that holds none', () => {
    for (const text of ['My password is not accepted', 'A senha é pedida toda hora'])
      expect(maskReportText(text)).toBe(text)
  })

  test('keeps the ordinary words, versions and steps readable', () => {
    const text = 'Version 0.172.0 on macOS 15.2: 1. open the chat 2. click Send. It froze for 30s.'

    expect(maskReportText(text)).toBe(text)
  })

  test.each(REDACTION_CASES.map((c) => [c.name, c] as const))(
    'hides the shared case %s',
    (_name, c) => {
      expect(caseLeaks(c, maskReportText(c.input))).toEqual([])
    },
  )

  test.each(REDACTION_CASES.map((c) => [c.name, c] as const))(
    'cleaning the shared case %s again changes nothing',
    (_name, c) => {
      const once = maskReportText(c.input)

      expect(maskReportText(once)).toBe(once)
    },
  )
})

describe('maskReport', () => {
  test('cleans the title, the description and the steps, and keeps the rest', () => {
    const report = {
      id: 'r1',
      title: 'Crash in /Users/maria/app',
      description: 'Authorization: Bearer abcdefgh12345678',
      steps: 'open /home/maria/x',
    }

    expect(maskReport(report)).toEqual({
      id: 'r1',
      title: 'Crash in /Users/[•••]/app',
      description: 'Authorization: [•••]',
      steps: 'open /home/[•••]/x',
    })
  })
})
