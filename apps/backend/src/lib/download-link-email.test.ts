// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { describe, expect, test } from 'bun:test'

import { buildDownloadLinkEmail } from './download-link-email'

describe('buildDownloadLinkEmail', () => {
  test('with no published download page, directs the reader to their team administrator', () => {
    const email = buildDownloadLinkEmail()

    expect(email.subject).toBe('Get Mexerica for desktop')
    for (const part of [email.text, email.html]) {
      expect(part).toContain('Ask your team administrator for the desktop app installer.')
      expect(part).not.toMatch(/https?:\/\/|href=/i)
    }
    for (const part of Object.values(email)) {
      expect(part).not.toMatch(/nuphos/i)
    }
  })

  test('the configured page is the first link in plain text and has an HTML action', () => {
    const url = 'https://example.com/download'
    const email = buildDownloadLinkEmail(url)

    expect(email.text.match(/https:\/\/\S+/)?.[0]).toBe(url)
    expect(email.html).toContain(`href="${url}"`)
    expect(email.html).toContain('Download Mexerica')
    for (const part of Object.values(email)) {
      expect(part).not.toMatch(/nuphos/i)
    }
  })
})
