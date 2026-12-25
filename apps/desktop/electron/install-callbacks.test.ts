// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { appLink } from '../../backend/src/mexerica/app-link.ts'

mock.module('electron', { defaultExport: {}, namedExports: { shell: {} } })
mock.module('./atlas.ts', { namedExports: {} })

const installs = {
  asana: await import('./asana-install.ts'),
  cloudflare: await import('./cloudflare-install.ts'),
  discord: await import('./discord-install.ts'),
  github: await import('./github-install.ts'),
  gitlab: await import('./gitlab-install.ts'),
  jira: await import('./jira-install.ts'),
  linear: await import('./linear-install.ts'),
  plaud: await import('./plaud-install.ts'),
  posthog: await import('./posthog-install.ts'),
  sentry: await import('./sentry-install.ts'),
  slack: await import('./slack-install.ts'),
}

for (const [name, install] of Object.entries(installs)) {
  test(`${name} answers only its own app link and never logs a link`, async (t) => {
    const warn = t.mock.method(console, 'warn', () => {})
    const query = '?state=s&code=one-time'
    const own = appLink(`${name}-callback`)

    assert.equal(install.isCallbackUrl(own + query), true)
    assert.equal(install.isCallbackUrl(`https://${name}-callback${query}`), false)
    assert.equal(install.isCallbackUrl(appLink('other-callback') + query), false)

    await install.handleCallback(`not a link${query}`)
    for (const call of warn.mock.calls) assert.doesNotMatch(call.arguments.join(' '), /one-time/)
  })
}
