import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

import {
  decisionsDraft,
  digestDraft,
  gitDraft,
  mailDraft,
  meetingDraft,
  sourceDraft,
} from './brief-cards'
import { briefView, briefWords } from './brief-copy'
import copy from './brief-copy.json'
import { DEFAULT_PREFERENCES } from './brief-policy'
import { directorDraft } from './director-brief'

import type { BriefWords } from './brief-copy'
import type { BriefSignal } from './brief-store'
import type { BergaBriefItem, Draft } from './brief-types'
import type { DirectorDoc } from './director-store'
import type { SupportedLanguage } from '@/mexerica/error-copy'

const now = new Date('2099-03-10T17:00:00Z')
const minutes = (n: number) => new Date(now.getTime() + n * 60_000)
const signal = (fields: Partial<BriefSignal>) =>
  ({ _id: new ObjectId(), receivedAt: now, ...fields }) as BriefSignal
const check = (status: 'ok' | 'paused') => ({
  status,
  name: 'Caixa',
  configRevision: 0,
  filter: '',
})
const counts = { waiting: 1, blocked: 2, failed: 3, ready: 4, done: 5 }
const line = (verdict: string, reason: string) => ({ sessionId: 's', title: 'T', verdict, reason })
const director = {
  settings: { mode: 'on' },
  summary: {
    id: 'director.1',
    at: now,
    notice: false,
    lines: [
      line('waiting', 'decision'),
      line('waiting', 'failed'),
      line('unblocked', 'rule'),
      line('waiting', 'stalled'),
      line('finished', 'finished'),
    ],
  },
} as unknown as DirectorDoc

const CARDS: Record<BergaBriefItem['kind'], (words: BriefWords) => (Draft | null)[]> = {
  meeting: (words) =>
    [undefined, minutes(3), minutes(30)].map((startsAt) =>
      meetingDraft(
        signal({ kind: 'meeting', leads: [30, 10], ...(startsAt ? { startsAt } : {}) }),
        check('paused'),
        DEFAULT_PREFERENCES,
        now,
        words,
        { bullets: ['Nota'], sourceNoteIds: ['n'], truncated: false },
      ),
    ),
  meeting_changed: (words) => [
    meetingDraft(signal({ kind: 'meeting_changed' }), check('ok'), DEFAULT_PREFERENCES, now, words),
  ],
  mail: (words) => [
    mailDraft(signal({ kind: 'mail', count: 1 }), check('ok'), words),
    mailDraft(signal({ kind: 'mail', count: 5, category: 'invoice' }), check('paused'), words),
  ],
  git_blocked: (words) =>
    (['checks_failed', 'changes_requested', 'conflict'] as const).map((health) =>
      gitDraft(signal({ kind: 'git' }), { title: 'PR', state: 'open', health }, words),
    ),
  git_recovered: (words) =>
    ['merged', 'closed', 'open'].map((state) =>
      gitDraft(signal({ kind: 'git', blocked: true }), { title: 'PR', state }, words),
    ),
  digest: (words) => [
    digestDraft('2099-03-10', counts, now, words, [{ title: 'Guardado' }]),
    ...[2, 4, 7].map((next) =>
      digestDraft('2099-03-10', counts, now, words, [], { everyDays: 1, next }),
    ),
    digestDraft('2099-03-10', counts, now, words, [], { everyDays: 7, next: 7 }),
    digestDraft(
      '2099-03-10',
      { ...counts, waiting: 0, blocked: 0, failed: 0, ready: 0, done: 0 },
      now,
      words,
      [{ title: 'Guardado' }],
    ),
  ],
  decisions: (words) => [1, 2, 5].map((count) => decisionsDraft({ count, latest: now }, words)),
  source_limit: (words) => [
    sourceDraft('calendar', 'no_trigger', now, words),
    sourceDraft('email', 'no_trigger', now, words),
    sourceDraft('email', 'paused', now, words),
    sourceDraft('git', 'no_links', now, words),
  ],
  director: (words) => [directorDraft(director, now, words)],
}

const texts = (card: Draft) => [
  card.title,
  card.detail,
  ...card.verified,
  ...card.unverified,
  ...(card.suggestion ? [card.suggestion] : []),
]
const names = (text: string) =>
  [...text.matchAll(/\{\w+\}/gu)].map(([name]) => name).sort((a, b) => a.localeCompare(b))

describe.each([...SUPPORTED_LANGUAGES])('notices in %s', (language: SupportedLanguage) => {
  const entries: Record<string, string | Record<string, string>> = copy[language]

  test('has every text, with the same blanks as English', () => {
    expect(Object.keys(entries).sort((a, b) => a.localeCompare(b))).toEqual(
      Object.keys(copy.en).sort((a, b) => a.localeCompare(b)),
    )
    for (const [key, english] of Object.entries(copy.en)) {
      const all = (entry: string | Record<string, string>) =>
        typeof entry === 'string' ? [entry] : Object.values(entry)

      for (const text of all(entries[key]!)) {
        expect(text.trim()).toBe(text)
        expect(text).not.toBe('')
        expect(names(text)).toEqual(names(all(english)[0]!))
      }
    }
  })

  test('has the plural forms its numbers need, and no other', () => {
    const needed = new Intl.PluralRules(language === 'gn' ? 'es-PY' : language)
    const forms = new Set([0, 1, 2, 5, 11, 21, 22, 25, 100, 1.5].map((n) => needed.select(n)))

    for (const entry of Object.values(entries))
      if (typeof entry !== 'string')
        for (const form of forms)
          if (form !== 'many' || 'many' in entries) expect(entry).toHaveProperty(form)
  })

  test.each(Object.entries(CARDS))('writes the %s notice', (kind, build) => {
    for (const card of build(briefWords(language))) {
      expect(card?.kind).toBe(kind as Draft['kind'])
      for (const text of texts(card!)) {
        expect(text).not.toBe('')
        expect(text).not.toMatch(/\{\w+\}|undefined/u)
      }
    }
  })
})

test('singular and plural follow the language', () => {
  const title = (language: SupportedLanguage, n: number) =>
    briefWords(language).say('decisionsTitle', { n })

  expect([1, 2, 5, 21].map((n) => title('ru', n))).toEqual([
    '1 решение ждёт вас',
    '2 решения ждут вас',
    '5 решений ждут вас',
    '21 решение ждёт вас',
  ])
  expect([1, 2].map((n) => title('pt-BR', n))).toEqual([
    '1 decisão aguarda você',
    '2 decisões aguardam você',
  ])
})

test('the time follows the app, else the language', () => {
  const zone = 'America/Sao_Paulo'
  const time = (language: SupportedLanguage, clock?: '12h' | '24h') =>
    briefWords(language, clock).time(now, zone).replace(/\s/gu, ' ')

  expect(time('pt-BR')).toBe('14:00')
  expect(time('en')).toBe('2:00 PM')
  expect(time('en', '24h')).toBe('14:00')
  expect(time('de', '12h')).toMatch(/^2:00 /u)
})

test('what the app says in the address, and an app that says nothing', () => {
  expect(briefView({ lang: 'zh-TW', clock: '24h' })).toEqual({ language: 'zh-Hant', clock: '24h' })
  expect(briefView({ lang: 'xx', clock: 'later' })).toEqual({ language: null })
  expect(briefView({})).toEqual({ language: null })
})

test('the filter word stays the one the person wrote', () => {
  const card = mailDraft(
    signal({ kind: 'mail', count: 1, category: 'invoice' }),
    check('ok'),
    briefWords('en'),
  )

  expect(card?.detail).toContain('“fatura”')
})
