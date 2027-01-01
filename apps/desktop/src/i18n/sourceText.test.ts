// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

// The locale is read once at load, so pick Japanese before the first import.
Object.assign(globalThis, {
  window: { addEventListener() {} },
  localStorage: { getItem: () => 'ja' },
})
const { sourceText, t } = await import('./index.ts')

test('the English text is found from the translation', () => {
  const shown = t('Failed to remove {name}', { name: 'Alex' })

  assert.notEqual(shown, 'Failed to remove Alex')
  assert.equal(sourceText(shown), 'Failed to remove Alex')
  assert.equal(sourceText('backend said no'), 'backend said no')
})

test('the error inside a repeated-failure message survives', () => {
  const key =
    "{error} (This has failed {count} times in a row — retrying the same way won't help. If it persists, reopen this task or continue in a new one.)"
  const shown = t(key, { error: 'socket closed', count: 3 })

  assert.equal(
    sourceText(shown),
    "socket closed (This has failed 3 times in a row — retrying the same way won't help. If it persists, reopen this job or continue in a new one.)",
  )
})

test('translated text inside another message comes back in English too', () => {
  const shown = t('{action}: {n} failed', { action: t('Restart pods'), n: 2 })

  assert.equal(sourceText(shown), 'Restart pods: 2 failed')
})
