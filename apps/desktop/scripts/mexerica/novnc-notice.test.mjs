import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')

test('the installed app carries the notice for the noVNC copy it changes', () => {
  const manifest = JSON.parse(read('../../package.json'))
  const notice = read('../../../../NOTICE').replace(/\s+/g, ' ')

  assert.ok(manifest.build.extraResources.some((entry) => entry.from === '../../NOTICE'))
  for (const patch of Object.values(manifest.pnpm.patchedDependencies).filter((file) =>
    file.includes('novnc'),
  )) {
    assert.ok(notice.includes(`apps/desktop/${patch}`), patch)
  }
  assert.ok(
    notice.includes(
      `noVNC ${{ ...manifest.dependencies, ...manifest.devDependencies }['@novnc/novnc']}`,
    ),
  )
  assert.ok(notice.includes('https://mozilla.org/MPL/2.0/'))
  assert.ok(notice.includes('https://github.com/novnc/noVNC/tree/v1.7.0'))
})

test('the installed app carries its license and the notices of the code inside noVNC', () => {
  const manifest = JSON.parse(read('../../package.json'))
  const plain = (text) => text.replace(/^ \*/gm, '').replace(/\s+/g, ' ').trim()
  const notice = plain(read('../../../../NOTICE'))
  const novnc = '../../node_modules/@novnc/novnc'
  const des = read(`${novnc}/core/crypto/des.js`)

  assert.ok(manifest.build.extraResources.some((entry) => entry.from === '../../LICENSE'))
  assert.ok(notice.includes(plain(read(`${novnc}/vendor/pako/LICENSE`))))
  assert.ok(notice.includes(plain(des.slice(des.indexOf('/*') + 2, des.indexOf('*/')))))
})
