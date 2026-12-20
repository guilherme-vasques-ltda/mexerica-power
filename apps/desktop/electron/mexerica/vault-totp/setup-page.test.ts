import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('../../main/i18n.ts', { namedExports: { t: (text: string) => text } })

const { setupPage } = await import('./setup-page.ts')
const { SETUP_PAGE_PREFIX } = await import('./setup.ts')

const html = (title = 'Example', origins = ['https://login.example.com']) => {
  const url = setupPage(title, origins)

  assert.ok(url.startsWith(SETUP_PAGE_PREFIX))

  return decodeURIComponent(url.slice(SETUP_PAGE_PREFIX.length))
}

test('says the three things to know before the link field and the save button', () => {
  const page = html()
  const field = page.indexOf('id="uri"')

  for (const line of [
    'Your authenticator app is still needed: keep using it to get each code.',
    'The setup key is saved only on this computer, with no backup in the cloud. The app does not sync it or send it to Bots, but any program or terminal running under your account on this computer can read the credentials saved on it.',
    'In this version, neither the Vault nor Bots generate or enter the code.',
  ]) {
    const at = page.indexOf(line)

    assert.ok(at > 0 && at < field, line)
  }
  assert.ok(page.indexOf('type="submit"') > field)
})

test('a static page: no script, nothing loaded, a password field, escaped title and sites', () => {
  const page = html('<img src=x onerror=alert(1)>', ['https://a.example.com', '"><script>'])

  assert.ok(!/<script/iu.test(page))
  const tags = page
    .split('<')
    .slice(1)
    .map((part) => part.slice(0, part.indexOf('>')))

  assert.ok(tags.length > 10)
  assert.ok(!tags.some((tag) => /\son\w+=/u.test(tag)))
  assert.match(
    page,
    /default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'/u,
  )
  assert.match(page, /<input id="uri" type="password"/u)
  assert.ok(page.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(page.includes('https://a.example.com\n&quot;&gt;&lt;script&gt;'))
})
