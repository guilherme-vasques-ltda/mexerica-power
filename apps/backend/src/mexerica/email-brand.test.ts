import { expect, test } from 'bun:test'

import { buildPanelAlertEmail } from '@/lib/dashboards/alert-service'
import { buildMfaEmail } from '@/lib/identity/mfa-notify'
import { conversationTitle } from '@/lib/push/turn-outcome'
import { SUPPORTED_LANGUAGES } from '@/mexerica/error-copy'

const mfaNotices = [
  [{ kind: 'enabled' }, 'Two-factor authentication turned on', 'was turned on'],
  [{ kind: 'disabled' }, 'Two-factor authentication turned off', 'was turned off'],
  [{ kind: 'reset' }, 'Two-factor authentication was reset', 'Mexerica support turned off'],
  [{ kind: 'recovery-code-used', remaining: 3 }, 'A recovery code was used', '3 remain.'],
] as const

for (const [notice, subject, detail] of mfaNotices) {
  test(`renders a branded security email: ${notice.kind}`, () => {
    const email = buildMfaEmail(notice)

    expect(email.subject).toBe(subject)
    for (const part of [email.text, email.html]) {
      expect(part).toContain(detail)
      expect(part).toContain('Open Mexerica')
    }
    for (const part of Object.values(email)) {
      expect(part).not.toMatch(/nuphos/i)
    }
  })
}

test('renders the security email in the account language', () => {
  const email = buildMfaEmail({ kind: 'recovery-code-used', remaining: 2 }, 'pt-BR')

  expect(email.subject).toBe('Um código de recuperação foi usado')
  for (const part of [email.text, email.html]) {
    expect(part).toContain('Códigos restantes: 2.')
    expect(part).toContain('Configurações → Conta → Dispositivos conectados')
    expect(part).not.toMatch(/nuphos|\{\w+\}/i)
  }
})

test('every language has every security email line', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    for (const notice of mfaNotices.map(([n]) => n)) {
      const email = buildMfaEmail(notice, language)

      expect(email.subject).not.toBe('')
      for (const part of Object.values(email)) {
        expect(part).not.toMatch(/nuphos|undefined|\{\w+\}/i)
      }
      expect(email.text).toContain('Mexerica')
    }
  }
})

for (const breached of [true, false]) {
  test(`renders a panel alert email (breached: ${String(breached)})`, () => {
    const email = buildPanelAlertEmail('Costs', breached, breached ? 8 : 3, {
      op: 'gt',
      threshold: 5,
    })

    expect(email.subject).toBe(`Panel alert ${breached ? 'triggered' : 'resolved'}: Costs`)
    for (const part of [email.text, email.html]) {
      expect(part).toContain(`Current value: ${breached ? '8' : '3'} (gt 5)`)
    }
    for (const part of Object.values(email)) {
      expect(part).not.toMatch(/nuphos/i)
    }
  })
}

test('uses the product name as a fallback push title only', () => {
  expect(conversationTitle(null)).toBe('Mexerica')
  expect(conversationTitle({ firstMessage: 'A message' })).toBe('A message')
  expect(conversationTitle({ title: 'A title' })).toBe('A title')
})

test('panel titles are plain text in the email HTML', () => {
  const email = buildPanelAlertEmail('Revenue <strong>today</strong>', true, 8, {
    op: 'gt',
    threshold: 5,
  })

  expect(email.subject).toBe('Panel alert triggered: Revenue <strong>today</strong>')
  expect(email.text).toStartWith(email.subject)
  expect(email.html).toContain('Revenue &lt;strong&gt;today&lt;/strong&gt;<br>')
  expect(email.html).not.toContain('<strong>')
})
