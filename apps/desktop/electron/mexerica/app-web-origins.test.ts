// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-web-origins-'))

process.env.NUPHOS_CLI_CONFIG = path.join(dir, 'cli.test.yaml')
process.env.MEXERICA_API_URL = 'https://api.example.test'
process.env.MEXERICA_WEB_URL = 'https://portal.example.test/some/path'

const { appWebOrigins } = await import('./app-web-origins.ts')
const { isOwnSurface, isOwnWebPage, ownOrigins, registerOwnOrigins } =
  await import('./own-desktop.ts')
const { requestedPolicy } = await import('../main/mexerica/chrome-agent/pairing.ts')
const { allowedWebUrl } = await import('./cua-browser-policy.ts')

const portalPages = [
  'https://portal.example.test/passkey?state=1',
  'https://www.portal.example.test/account',
  'https://app.portal.example.test/teams/1',
  'https://web.mexerica.app/passkey',
  'https://api.example.test/auth/social/google/start',
  'https://api.mexerica.app/auth/social/google/start',
]

test('the app registers its API and its web portal, configured and shipped', () => {
  registerOwnOrigins(appWebOrigins)
  try {
    const origins = ownOrigins()

    for (const origin of [
      'https://api.example.test',
      'https://api.mexerica.app',
      'https://portal.example.test',
      'https://www.portal.example.test',
      'https://app.portal.example.test',
      'https://web.mexerica.app',
    ])
      assert.ok(origins.includes(origin), origin)
    for (const page of portalPages) assert.equal(isOwnWebPage(page), true, page)
    assert.equal(isOwnWebPage('https://news.example.org/'), false)
  } finally {
    registerOwnOrigins(() => [])
  }
})

test('a portal page in a browser window is the app, whatever the title', () => {
  registerOwnOrigins(appWebOrigins)
  try {
    const chrome = { appPid: 9, bundleId: 'com.google.Chrome', appName: 'Google Chrome' }

    for (const page of portalPages) assert.equal(isOwnSurface(chrome, page), true, page)
  } finally {
    registerOwnOrigins(() => [])
  }
})

test('the Chrome profile never pairs for, nor reaches, the portal', () => {
  registerOwnOrigins(appWebOrigins)
  try {
    assert.equal(requestedPolicy(['https://portal.example.test']), undefined)
    assert.equal(requestedPolicy(['https://web.mexerica.app']), undefined)
    const policy = requestedPolicy(['https://news.example.org'])

    assert.ok(policy)
    for (const page of portalPages) assert.equal(allowedWebUrl(policy, page), undefined, page)
  } finally {
    registerOwnOrigins(() => [])
  }
})

test("the main process registers these origins as the app's own", () => {
  const main = fs.readFileSync(path.join(import.meta.dirname, '../main.ts'), 'utf8')

  assert.match(main, /registerOwnOrigins\(appWebOrigins\)/)
})
