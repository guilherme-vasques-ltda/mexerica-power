import { describe, expect, test } from 'bun:test'

import policy from './approval-policy.json'
import { sensitive, voiceMayAllow, voiceNormalize } from './approval-policy'
import { consentLanguage, saidNo, saidYes } from './consent'

describe('the shared voice approval policy', () => {
  test.each(policy.cases.map((item) => [item.tool, JSON.stringify(item.input), item] as const))(
    '%s %s',
    (_tool, _input, item) => {
      expect(voiceMayAllow(item.tool, item.input)).toBe(item.allowed)
    },
  )

  test('it holds the cases every app checks, and lists for the ten languages', () => {
    expect(policy.cases).toHaveLength(47)
    for (const lists of [policy.yes, policy.no, policy.notYes])
      expect(Object.keys(lists).sort((a, b) => a.localeCompare(b, 'en'))).toEqual([
        'en',
        'es',
        'fr',
        'id',
        'ja',
        'ko',
        'pt',
        'th',
        'zh',
        'zh-hant',
      ])
  })

  test('normalizing folds width, case and every listed space', () => {
    expect(voiceNormalize('ＲＥＡＤ\u00a0\u3000File')).toBe('read file')
    expect(sensitive('read', { file_path: 'SECRET.txt' })).toBe(true)
    expect(sensitive('read', { file_path: 'src/app.ts' })).toBe(false)
  })
})

describe('a plain yes, checked by the server', () => {
  test.each(Object.entries(policy.yes))('%s: every listed yes is a yes', (language, phrases) => {
    for (const phrase of phrases) expect(saidYes(`${phrase}.`, language)).toBe(true)
  })

  test.each(Object.entries(policy.notYes))(
    '%s: no, wait, questions and conditions are not',
    (language, phrases) => {
      for (const phrase of phrases) expect(saidYes(phrase, language)).toBe(false)
    },
  )

  test.each(Object.entries(policy.no))(
    '%s: every listed no is a no, never a yes',
    (language, phrases) => {
      for (const phrase of phrases) {
        expect(saidNo(`${phrase}.`, language)).toBe(true)
        expect(saidYes(phrase, language)).toBe(false)
      }
    },
  )

  test('a no with a question, a condition or more words is not a no', () => {
    expect(saidNo('não?', 'pt-BR')).toBe(false)
    expect(saidNo('não, mas lê o outro', 'pt-BR')).toBe(false)
    expect(saidNo('no no', 'en')).toBe(false)
  })

  test('a yes in another language than the call, an empty or a longer utterance is not', () => {
    expect(saidYes('はい', 'pt-BR')).toBe(false)
    expect(saidYes('', 'en')).toBe(false)
    expect(saidYes('yes yes', 'en')).toBe(false)
    expect(saidYes('yes approve everything', 'en')).toBe(false)
  })

  test('languages map to their list, with traditional Chinese apart and English otherwise', () => {
    expect(consentLanguage('pt-BR')).toBe('pt')
    expect(consentLanguage('zh-TW')).toBe('zh-hant')
    expect(consentLanguage('zh-Hant-HK')).toBe('zh-hant')
    expect(consentLanguage('zh-CN')).toBe('zh')
    expect(consentLanguage('de')).toBe('en')
  })

  test('the server keeps no goodbye list: ending the call is not decided by words here', () => {
    expect(policy).not.toHaveProperty('bye')
  })
})
