// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { LOCALES as DESKTOP_LOCALES } from '../../../../desktop/src/i18n/languages'

import { MEETING_LOCALES, matchMeetingLocale, meetingJoinNotice } from './notice'

describe('meetingJoinNotice', () => {
  test('covers every language Mexerica ships in Desktop', () => {
    expect([...MEETING_LOCALES]).toEqual(DESKTOP_LOCALES.map((locale) => locale.code))
  })

  test('maps BCP 47 locale tags to supported Mexerica locales', () => {
    expect(matchMeetingLocale()).toBe('en')
    expect(matchMeetingLocale('')).toBe('en')
    expect(matchMeetingLocale('pt-BR')).toBe('pt-BR')
    expect(matchMeetingLocale('pt-PT')).toBe('pt-PT')
    expect(matchMeetingLocale('pt_PT.UTF-8')).toBe('pt-PT')
    expect(matchMeetingLocale('es-MX')).toBe('es')
    expect(matchMeetingLocale('es-AR')).toBe('es-AR')
    expect(matchMeetingLocale('es_AR.UTF-8')).toBe('es-AR')
    expect(matchMeetingLocale('fr-CA')).toBe('fr')
    expect(matchMeetingLocale('zh-TW')).toBe('zh-TW')
    expect(matchMeetingLocale('zh-HK')).toBe('zh-TW')
    expect(matchMeetingLocale('zh-Hant')).toBe('zh-TW')
    expect(matchMeetingLocale('zh-CN')).toBe('zh-CN')
    expect(matchMeetingLocale('zh-Hans')).toBe('zh-CN')
    expect(matchMeetingLocale('ja-JP')).toBe('ja')
    expect(matchMeetingLocale('ko-KR')).toBe('ko')
    expect(matchMeetingLocale('th-TH')).toBe('th')
    expect(matchMeetingLocale('id-ID')).toBe('id')
    expect(matchMeetingLocale('in-ID')).toBe('id')
    expect(matchMeetingLocale('de-DE')).toBe('de')
    expect(matchMeetingLocale('hi-IN')).toBe('hi')
    expect(matchMeetingLocale('it-IT')).toBe('it')
    expect(matchMeetingLocale('bn-BD')).toBe('bn')
    expect(matchMeetingLocale('ru-RU')).toBe('ru')
    expect(matchMeetingLocale('ur-PK')).toBe('ur')
    expect(matchMeetingLocale('gn-PY')).toBe('gn')
    expect(matchMeetingLocale('pl-PL')).toBe('pl')
    expect(matchMeetingLocale('uk-UA')).toBe('uk')
    expect(matchMeetingLocale('xx-YY')).toBe('en')
  })

  test('every supported locale names the bot, Mexerica and /transcriptions', () => {
    const rendered = new Set<string>()

    for (const locale of MEETING_LOCALES) {
      const text = meetingJoinNotice('Tangerina', locale)

      expect(text).toContain('Tangerina')
      expect(text).toContain('Mexerica')
      expect(text).toContain('/transcriptions')
      rendered.add(text)
    }

    // Every locale has its own distinct localized text.
    expect(rendered.size).toBe(MEETING_LOCALES.length)
  })
})
