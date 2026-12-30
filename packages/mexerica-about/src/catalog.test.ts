import assert from 'node:assert/strict'
import test from 'node:test'

import { getAboutLinks } from './catalog.ts'

const destinations = [
  ['en', 'en', ''],
  ['pt-BR', 'pt-br', '/pt'],
  ['es', 'es-ar', '/es'],
  ['fr', 'fr', ''],
  ['id', 'en', ''],
  ['ja', 'en', ''],
  ['ko', 'en', ''],
  ['th', 'en', ''],
  ['zh-CN', 'en', ''],
  ['zh-TW', 'en', ''],
  ['hi', 'hi', ''],
  ['pt-PT', 'pt-pt', '/pt'],
  ['it', 'it', ''],
  ['bn', 'bn', ''],
  ['ru', 'ru', ''],
  ['ur', 'ur', ''],
  ['gn', 'gn', ''],
  ['es-AR', 'es-ar', '/es'],
  ['de', 'de', ''],
  ['pl', 'pl', ''],
  ['uk', 'uk', ''],
] as const

for (const [locale, docs, prefix] of destinations) {
  test(`${locale} has the official pages and only public download options`, () => {
    const rows = getAboutLinks(locale)
    const byId = Object.fromEntries(rows.map(({ id, href }) => [id, href]))
    const site = 'https://mexerica.app'
    const source = 'https://github.com/guilherme-vasques-ltda/mexerica-power/blob/main'
    const legal =
      prefix === '/pt'
        ? ['/termos/', '/privacidade/', '/seguranca/', '/subprocessadores/']
        : ['terms', 'privacy', 'security', 'subprocessors'].map((path) => `${prefix}/${path}/`)

    assert.deepEqual(byId, {
      documentation: `https://docs.mexerica.app/${docs}/introduction`,
      website: `${site}${prefix}/`,
      support: site + (prefix === '/pt' ? '/suporte/' : `${prefix}/support/`),
      terms: site + legal[0],
      privacy: site + legal[1],
      security: site + legal[2],
      subprocessors: site + legal[3],
      license: `${source}/LICENSE`,
      notices: `${source}/NOTICE`,
      artLicense: `${source}/brand/LICENCA-DA-ARTE.md`,
      desktopDownload: `${site}${prefix}/download/`,
      iosBeta: `${site}${prefix}/download/#iphone`,
      chromeStore: 'https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf',
    })
    assert.deepEqual(
      rows.filter(({ group }) => group === 'downloads').map(({ id }) => id),
      ['desktopDownload', 'iosBeta', 'chromeStore'],
    )
    assert.equal(rows.find(({ id }) => id === 'privacy')?.group, 'legal')
    assert.equal(new Set(rows.map(({ id }) => id)).size, rows.length)
    for (const { href } of rows) {
      const parsed = new URL(href)
      assert.equal(parsed.protocol, 'https:')
      assert.equal(parsed.username + parsed.password + parsed.search, '')
    }
  })
}

test('OS locale tags normalize; unrecognized locales cannot change the host or path', () => {
  for (const [tag, expected] of [
    ['PT_pt', 'pt-PT'],
    ['es-MX', 'es'],
    ['fr_CA', 'fr'],
    ['fr/../evil', 'en'],
    ['', 'en'],
    ['toString', 'en'],
    ['zh-Hant', 'en'],
  ]) {
    assert.deepEqual(getAboutLinks(tag), getAboutLinks(expected))
  }
})
