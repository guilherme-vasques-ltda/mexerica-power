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
