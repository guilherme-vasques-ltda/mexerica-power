// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

import desktop from './desktop-builder.mjs'

const root = new URL('../', import.meta.url)
const build = JSON.parse(readFileSync(new URL('apps/desktop/package.json', root), 'utf8')).build

test('Windows and Linux packages carry the Mexerica identity and never a release feed', () => {
  assert.equal(build.extends, '../../brand/desktop-builder.mjs')
  assert.equal(build.appId, 'computer.mexerica.desktop')
  assert.equal(build.productName, identity.profileName)
  assert.equal(build.publish, null)
  assert.equal(desktop.extraMetadata.name, identity.diskSlug)
  assert.equal(desktop.linux.executableName, identity.diskSlug)
  assert.equal(desktop.extraMetadata.desktopName, `${identity.diskSlug}.desktop`)
  assert.match(desktop.linux.maintainer, /@mexerica\.app>$/u)
  assert.match(desktop.extraMetadata.homepage, /^https:\/\/mexerica\.app$/u)
  assert.deepEqual([...build.linux.target].sort(), ['AppImage', 'deb'])
})

test('no public package field names the origin', () => {
  const text = JSON.stringify({
    appId: build.appId,
    productName: build.productName,
    publish: build.publish,
    extraMetadata: desktop.extraMetadata,
    linux: desktop.linux,
    protocols: desktop.protocols,
  })

  assert.doesNotMatch(text, /nuphos/iu)
})
