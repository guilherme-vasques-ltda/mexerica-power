// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { describe, expect, test } from 'bun:test'

import { inviteLandingPage } from './invite-landing'

describe('inviteLandingPage', () => {
  test('names the team, keeps the open action and explains how to get the installer', () => {
    const html = inviteLandingPage('Acme')

    expect(html).toContain('Entre na equipe <b>Acme</b> no Mexerica')
    expect(html).toContain('href="mexerica://open"')
    expect(html).toContain('peça o instalador a quem enviou o convite')
    expect(html).not.toContain('https://nuphos.ai/download')
    // The auto-launch script fires the same deep link the button offers.
    expect(html).toContain('location.href = "mexerica://open"')
  })

  test('falls back to a generic heading without a team name', () => {
    for (const value of [null, '', '   ']) {
      expect(inviteLandingPage(value)).toContain('Entre na sua equipe no Mexerica')
    }
  })

  test('escapes HTML in the team name', () => {
    const html = inviteLandingPage('<script>alert(1)</script>')

    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})
