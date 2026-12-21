import assert from 'node:assert/strict'
import test from 'node:test'

import { aboutVersion, copyAboutVersion } from './version.ts'

test('uses only actual installed versions and bounds length and syntax', () => {
  const max = `1.2.3-${'a'.repeat(58)}`
  for (const version of ['0.170.0', '1.0.0-rc.2', '1', '10.2.0.0', max]) {
    assert.equal(aboutVersion(version), version)
  }
  for (const missing of [
    null,
    undefined,
    {},
    123,
    'unknown',
    '1.2.3\n',
    ' 1.2.3',
    '1.2.3 person@example.invalid',
    '1.2.3.4.5',
    '1.2.3-',
    '1.2.3--dev',
    '1.2.3+metadata',
    '１.２',
    '0123456789',
    `${max}a`,
  ]) {
    assert.equal(aboutVersion(missing), null)
  }
})

test('copies the version alone, does not write missing data and reports permission failure', async () => {
  const writes: string[] = []
  const write = (value: string) => {
    writes.push(value)
  }
  assert.equal(await copyAboutVersion('1.2.3', write), 'done')
  assert.equal(await copyAboutVersion('missing', write), 'unavailable')
  assert.deepEqual(writes, ['1.2.3'])
  assert.equal(await copyAboutVersion('1.2.3', undefined), 'failed')
  assert.equal(await copyAboutVersion('1.2.3', () => Promise.reject(new Error('denied'))), 'failed')
})
