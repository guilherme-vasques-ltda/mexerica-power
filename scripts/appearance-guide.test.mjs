import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (name) => readFileSync(new URL('../apps/' + name, import.meta.url), 'utf8')

test('the guide matches the mounted Desktop controls and all shipped translations', () => {
  const labels = JSON.parse(read('backend/src/mexerica/berga/appearance.json'))
  const source = (name) => read('desktop/src/mexerica/' + name)
  const page = source('settings/AppearanceParts.tsx')

  for (const component of [
    'TimeFormatPreference',
    'ActivityDetailPreference',
    'WaitingTipsPreference',
  ]) {
    assert.ok(page.includes('<' + component))
  }
  const controls = [
    'settings/TimeFormatPreference.tsx',
    'settings/ActivityDetailPreference.tsx',
    'settings/WaitingTipsPreference.tsx',
    'activity-detail/labels.ts',
  ]
    .map(source)
    .join('\n')

  for (const key of labels.en.slice(2)) assert.ok(controls.includes("t('" + key + "')"), key)
  assert.equal(Object.keys(labels).length, 21)
  for (const [lang, words] of Object.entries(labels)) {
    if (lang === 'en') continue
    const dict = JSON.parse(read('desktop/src/i18n/locales/' + lang + '.json'))

    assert.deepEqual(
      words,
      labels.en.map((name) => dict[name]),
      lang,
    )
  }
})
