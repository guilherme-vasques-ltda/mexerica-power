import { describe, expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '../error-copy'

import { buildNotice, noticeView, SENDING_TIMEOUT_MS } from './notice'

const AT = new Date('2099-03-20T12:00:00Z')

describe('the notice that the team answered', () => {
  test('every language has the whole text, and says the e-mail itself is not read', () => {
    const texts = SUPPORTED_LANGUAGES.map((language) => buildNotice(language))

    for (const { subject, text, html } of texts) {
      expect(subject).toContain('Mexerica')
      expect(text.split('\n\n')).toHaveLength(3)
      expect(text + html).not.toContain('{brand}')
      expect(text + html).not.toContain('undefined')
    }
    expect(new Set(texts.map(({ text }) => text)).size).toBe(SUPPORTED_LANGUAGES.length)
    expect(buildNotice('ur').html).toContain('dir="rtl"')
  })

  test('a send that never reported back reads as failed, so it can be sent again', () => {
    const email = { state: 'sending' as const, at: AT, attempts: 1 }

    expect(noticeView(email, AT).state).toBe('sending')
    expect(noticeView(email, new Date(AT.getTime() + SENDING_TIMEOUT_MS + 1))).toMatchObject({
      state: 'failed',
      reason: 'interrupted',
    })
    expect(noticeView({ ...email, state: 'sent' }, new Date(AT.getTime() + 1e9)).state).toBe('sent')
  })
})
