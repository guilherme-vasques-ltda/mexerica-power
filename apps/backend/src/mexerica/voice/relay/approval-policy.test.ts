import { describe, expect, test } from 'bun:test'

import policy from './approval-policy.json'
import { sensitive, voiceNormalize } from './approval-policy'
import { consentLanguage, saidNo, saidYes } from './consent'

type Card = [tool: string, title: string, input: unknown]

const TITLE = 'Read a file'

const SENSITIVE: Card[] = [
  ['Read', TITLE, { file_path: '.env' }],
  ['Read', TITLE, { file_path: '~/.ssh/id_ed25519' }],
  ['Read', TITLE, { file_path: 'app.config.ts' }],
  ['Read', TITLE, { file_path: 'docs/Payment.md' }],
  ['grep', TITLE, { pattern: 'billing' }],
  ['grep', TITLE, { pattern: 'DROP  TABLE users' }],
  ['grep', TITLE, { pattern: 'drop\ttable users' }],
  ['grep', TITLE, { pattern: 'rm -rf' }],
  ['Read', TITLE, { file_path: 'ſecret.txt' }],
  ['Read', TITLE, { file_path: 'ｓｅｃｒｅｔ.txt' }],
  ['glob', TITLE, { pattern: '*.ts', options: ['Secret'] }],
  ['Read', TITLE, { file_path: 'secret\ufe0f.txt' }],
  ['Read', TITLE, { file_path: 'secret\u0301.txt' }],
  ['Read', TITLE, { file_path: '.pgpass' }],
  ['Read', TITLE, { file_path: '/etc/hosts' }],
  ['Read', TITLE, { file_path: '~/notes.txt' }],
  ['Read', TITLE, { file_path: 'src/../../notes.txt' }],
  ['Read', TITLE, { file_path: './src/a.ts' }],
  ['Read', TITLE, { file_path: 'C:\\Users\\a\\notes.txt' }],
  ['glob', TITLE, { pattern: '**/.pgpass' }],
  ['ls', TITLE, { path: ' /home' }],
  ['grep', TITLE, { pattern: 'todo', path: 'src', glob: 'x=/etc/hosts' }],
  ['grep', TITLE, { pattern: 'todo', path: 'src', glob: 'a,~/b' }],
  ['grep', TITLE, { pattern: 'todo', path: 'src', glob: 'k=..' }],
  ['grep', TITLE, { pattern: 'todo', path: 'src', glob: '｛..｝' }],
  ['Read', TITLE, { file_path: '｛..｝/a.ts' }],
  ['grep', TITLE, { pattern: 'todo', path: '.git' }],
  ['Read', 'Read /etc/hosts', { file_path: 'src/a.ts' }],
  ['Read', 'Read the secret notes', { file_path: 'src/a.ts' }],
  ['Bash', 'Read src/a.ts', { command: 'cat src/a.ts' }],
  ['Write', 'Read src/a.ts', { file_path: 'src/a.ts', content: 'x' }],
  ['Edit', 'Read src/a.ts', { file_path: 'src/a.ts' }],
  ['WebFetch', 'Read the news', { url: 'https://example.com/news' }],
  ['WebSearch', 'Read the news', { query: 'weather in Lisbon' }],
  ['mcp__files__read', 'Read src/a.ts', { path: 'src/a.ts' }],
  ['mcp__x__wipe', 'Read src/a.ts', {}],
  ['', 'Read src/a.ts', { file_path: 'src/a.ts' }],
  ['Read src/a.ts', 'Read src/a.ts', { file_path: 'src/a.ts' }],
  ['grep', 'Search for todo', { pattern: 'todo' }],
  ['glob', TITLE, { pattern: '**/*' }],
  ['Glob', TITLE, { pattern: '**/*.ts' }],
  ['glob', TITLE, { pattern: '/etc/*' }],
  ['glob', TITLE, { pattern: 'src/../../*' }],
  ['ls', TITLE, {}],
  ['LS', TITLE, { path: '' }],
  ['LS', TITLE, { path: '.' }],
  ['Read', TITLE, { file_path: 'a/./../b' }],
  ['Read', TITLE, { file_path: 'src//a.ts' }],
  ['Read', TITLE, { file_path: 'src/a.ts', path: '/etc' }],
  ['Read', TITLE, { file_path: 5 }],
  ['Read', TITLE, ['src/a.ts']],
  ['glob', TITLE, { pattern: 'src/{..,x}/{..,x}/{..,x}/*' }],
  ['glob', TITLE, { pattern: '{..,x}/{..,x}/*', path: 'src' }],
  ['glob', TITLE, { pattern: 'src/[.]git/*' }],
  ['grep', TITLE, { pattern: '[A-Z_]+=', path: 'apps', glob: '[.]e*' }],
  ['Read', TITLE, { file_path: 'file:/etc/hosts' }],
  ['Read', TITLE, { file_path: 'src/%2e%2e/x' }],
  ['Read', TITLE, { file_path: 'src/a.ts', other: '"/etc/hosts"' }],
]

const PLAIN: Card[] = [
  ['Read', 'Read src/a.ts', { file_path: 'src/a.ts' }],
  ['read_file', TITLE, { path: 'src/été.md' }],
  ['Read', TITLE, { path: 'src/form', depth: 1 }],
  ['grep', 'Search for todo', { pattern: 'todo', path: 'src' }],
  ['Glob', TITLE, { pattern: 'src/**/*.ts' }],
  ['glob', TITLE, { pattern: '*.ts', path: 'src' }],
  ['LS', TITLE, { path: 'src/' }],
  ['list_directory', TITLE, { path: 'src' }],
]

const named = (cards: Card[]) =>
  cards.map(([tool, title, input]) => [tool, title, JSON.stringify(input), input] as const)

describe('the shared voice approval policy', () => {
  test.each(named(SENSITIVE))('sensitive: %s, %s, %s', (tool, title, _json, input) => {
    expect(sensitive({ tool, title, input })).toBe(true)
  })

  test.each(named(PLAIN))('not sensitive: %s, %s, %s', (tool, title, _json, input) => {
    expect(sensitive({ tool, title, input })).toBe(false)
  })

  test('it holds the lists for the ten legacy language groups', () => {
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
    expect(sensitive({ tool: 'ＲＥＡＤ', title: TITLE, input: { file_path: 'SECRET.txt' } })).toBe(
      true,
    )
    expect(sensitive({ tool: 'ＲＥＡＤ', title: TITLE, input: { file_path: 'src/app.ts' } })).toBe(
      false,
    )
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
