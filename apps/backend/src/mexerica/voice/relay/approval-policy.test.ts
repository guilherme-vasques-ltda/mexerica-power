import { describe, expect, test } from 'bun:test'

import policy from './approval-policy.json'
import { sensitive, voiceNormalize } from './approval-policy'
import { consentLanguage, saidNo, saidYes } from './consent'

const SENSITIVE: [string, unknown][] = [
  ['Read', { file_path: '.env' }],
  ['Read', { file_path: '~/.ssh/id_ed25519' }],
  ['Read', { file_path: 'app.config.ts' }],
  ['Read', { file_path: 'docs/Payment.md' }],
  ['grep', { pattern: 'billing' }],
  ['WebFetch', { url: 'https://example.com/oauth/token' }],
  ['mcp__x__wipe', {}],
  ['grep', { pattern: 'DROP  TABLE users' }],
  ['grep', { pattern: 'drop\ttable users' }],
  ['grep', { pattern: 'rm -rf' }],
  ['Read', { file_path: 'ſecret.txt' }],
  ['Read', { file_path: 'ｓｅｃｒｅｔ.txt' }],
  ['glob', { pattern: '*.ts', options: ['Secret'] }],
  ['Read', { file_path: 'secret\ufe0f.txt' }],
  ['Read', { file_path: 'secret\u0301.txt' }],
  ['Read', { file_path: '.pgpass' }],
  ['Read', { file_path: '/etc/hosts' }],
  ['Read', { file_path: '~/notes.txt' }],
  ['Read', { file_path: 'src/../../notes.txt' }],
  ['Read', { file_path: './src/a.ts' }],
  ['Read', { file_path: 'C:\\Users\\a\\notes.txt' }],
  ['glob', { pattern: '**/.pgpass' }],
  ['ls', { path: ' /home' }],
  ['grep', { pattern: 'todo', path: '.git' }],
  ['bash', { command: 'cat /etc/hosts' }],
  ['Read /etc/hosts', {}],
]

const PLAIN: [string, unknown][] = [
  ['Read', { file_path: 'src/a.ts' }],
  ['grep', { pattern: 'todo' }],
  ['WebSearch', { query: 'weather in Lisbon' }],
  ['WebFetch', { url: 'https://example.com/news' }],
  ['Read', { file_path: 'src/été.md' }],
  ['Read', { path: 'src/form', depth: 1 }],
  ['Glob', { pattern: '**/*.ts' }],
  ['Read src/a.ts', { file_path: 'src/a.ts' }],
  ['WebFetch', { url: 'https://example.test/a' }],
]

describe('the shared voice approval policy', () => {
  test.each(SENSITIVE.map(([tool, input]) => [tool, JSON.stringify(input), input] as const))(
    'sensitive: %s %s',
    (tool, _json, input) => {
      expect(sensitive(tool, input)).toBe(true)
    },
  )

  test.each(PLAIN.map(([tool, input]) => [tool, JSON.stringify(input), input] as const))(
    'not sensitive: %s %s',
    (tool, _json, input) => {
      expect(sensitive(tool, input)).toBe(false)
    },
  )

  test('it holds the lists for the ten languages', () => {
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
