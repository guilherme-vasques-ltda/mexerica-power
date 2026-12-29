import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { desktopCallbackPage, githubInstallConfirmPage } from '@/lib/desktop-callback-page'
import { inviteLandingPage } from '@/routes/invite-landing'
import { registerOauthAuthorizeRoutes } from '@/routes/oauth/authorize'
import { consentPage, mfaPage, oneClickConsentPage } from '@/routes/oauth/consent-pages'

const serverOrigin = 'https://workspace.example.test'
const redirectUri = 'https://client.example.test/callback'
const resource = `${serverOrigin}/mcp`
const params = {
  clientId: 'client',
  redirectUri,
  state: 'state',
  scope: 'mcp',
  codeChallenge: 'challenge',
  resource,
}

describe('browser page branding', () => {
  test.each<[string, string, string[]]>([
    ['connector return', desktopCallbackPage('nuphos://slack-callback'), []],
    [
      'GitHub confirmation',
      githubInstallConfirmPage({
        accountLogin: 'org',
        teamName: 'Equipe',
        action: `${serverOrigin}/integrations/github-app/confirm`,
        state: 'state',
      }),
      ['action'],
    ],
    ['team invitation', inviteLandingPage('Equipe'), []],
    ['generic invitation', inviteLandingPage(null), []],
    ['OAuth email consent', consentPage(params, { clientName: null }), ['resource']],
    [
      'OAuth session consent',
      oneClickConsentPage(params, {
        clientName: 'Client',
        email: 'member@example.test',
        consentToken: 'consent',
      }),
      ['resource'],
    ],
  ])('%s is in pt-BR with no external resources', (_name, html: string, ownFields: string[]) => {
    expect(html).toContain('<html lang="pt-BR">')
    expect(html).toMatch(/<title>[^<]*Mexerica[^<]*<\/title>/)
    expect(html.replaceAll('nuphos://', '')).not.toMatch(/nuphos/i)

    const withoutRedirectMetadata = html.replace(
      `<input type="hidden" name="redirect_uri" value="${redirectUri}" />`,
      '',
    )

    for (const url of withoutRedirectMetadata.matchAll(/https?:\/\/[^"'\s<>]+/gi)) {
      expect(new URL(url[0]).origin).toBe(serverOrigin)
    }
    expect(withoutRedirectMetadata).not.toMatch(/(?:href|src|action)=["']\/\//i)
    for (const field of ownFields) {
      const attribute = field === 'action' ? 'action=' : `name="${field}" value=`

      expect(html).toContain(`${attribute}"${serverOrigin}/`)
    }
  })

  test.each(['GET', 'POST'])('invalid OAuth %s stays on the server in pt-BR', async (method) => {
    const app = new Hono()

    registerOauthAuthorizeRoutes(app)
    const response = await app.request('/authorize', { method })
    const html = await response.text()

    expect(response.status).toBe(400)
    expect(response.headers.get('location')).toBeNull()
    expect(html).toContain('<html lang="pt-BR">')
    expect(html).toContain('<title>Autorizar · Mexerica</title>')
    expect(html).not.toMatch(/nuphos|https?:\/\//i)
  })

  test('embeds the repository favicon without requesting an asset', async () => {
    const image = await Bun.file(
      new URL('../../../../brand/assets/logo/06-web-e-redes/favicon-16.png', import.meta.url),
    ).bytes()
    const expected = `href="data:image/png;base64,${Buffer.from(image).toString('base64')}"`

    expect(desktopCallbackPage('nuphos://open')).toContain(expected)
    expect(inviteLandingPage(null)).toContain(expected)
  })

  test('GitHub confirmation still escapes fields and keeps the form', () => {
    const html = githubInstallConfirmPage({
      accountLogin: 'A&B',
      teamName: '<Equipe>',
      action: '/github/confirm?x=a&y=b',
      state: 'a"b',
    })

    expect(html).toContain('<strong>A&amp;B</strong>')
    expect(html).toContain('<strong>&lt;Equipe&gt;</strong>')
    expect(html).toContain('<form method="post" action="/github/confirm?x=a&amp;y=b">')
    expect(html).toContain('name="state" value="a&quot;b"')
  })
})

test('all MCP consent screens explain delegated decisions before approval', () => {
  const opts = { clientName: 'App' }

  for (const html of [
    consentPage(params, opts),
    mfaPage(params, { ...opts, mfaToken: 'code' }),
    oneClickConsentPage(params, { ...opts, email: 'me@example.test', consentToken: 'code' }),
  ]) {
    expect(html).toContain('aprovar ações em seu nome')
    expect(html).toContain('sem pedir confirmação')
  }
})
