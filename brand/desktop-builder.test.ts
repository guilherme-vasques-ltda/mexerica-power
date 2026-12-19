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

const pngSize = (file: string) => {
  const head = readFileSync(file)

  return [head.readUInt32BE(16), head.readUInt32BE(20)]
}

const bmpFormat = (file: string) => {
  const bmp = readFileSync(file)

  return [
    bmp.toString('latin1', 0, 2),
    bmp.readInt32LE(18),
    bmp.readInt32LE(22),
    bmp.readUInt16LE(28),
  ]
}

test('the Windows installer images are 24-bit bottom-up BMPs of the sizes NSIS expects, in the assisted installer that shows them', () => {
  assert.deepEqual(bmpFormat(desktop.nsis.installerSidebar), ['BM', 164, 314, 24])
  assert.deepEqual(bmpFormat(desktop.nsis.installerHeader), ['BM', 150, 57, 24])
  assert.equal(desktop.nsis.uninstallerSidebar, desktop.nsis.installerSidebar)
  assert.equal(desktop.nsis.oneClick, false)
  assert.equal(desktop.nsis.perMachine, false)
})

test('the assisted installer keeps the install mode and restarts the app when it updates itself', () => {
  const script = readFileSync(desktop.nsis.include, 'utf8').replaceAll('\r\n', '\n')
  const updated = (hook: string) =>
    script.slice(
      script.indexOf(`!macro ${hook}\n`),
      script.indexOf('!macroend', script.indexOf(`!macro ${hook}\n`)),
    )

  assert.match(
    updated('customInstallMode'),
    /isUpdated[\s\S]*hasPerMachineInstallation == "1"[\s\S]*hasPerUserInstallation == "0"[\s\S]*isForceMachineInstall "1"[\s\S]*hasPerUserInstallation == "1"[\s\S]*hasPerMachineInstallation == "0"[\s\S]*isForceCurrentInstall "1"/u,
  )
  assert.match(updated('customInstall'), /isUpdated[\s\S]*SetAutoClose true/u)
  assert.match(updated('customFinishPage'), /isUpdated[\s\S]*Call StartApp[\s\S]*Abort/u)
  assert.doesNotMatch(updated('customFinishPage'), /launchLink/u)
  assert.match(
    updated('customFinishPage'),
    /Function StartApp[\s\S]*--updated[\s\S]*ExecShellAsUser\} \$0 "\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}"[\s\S]*FunctionEnd/u,
  )
})

test('installers use the stronger compression their oldest supported system opens', () => {
  // LZFSE (ULFO) disk images open on macOS 10.11 and later.
  assert.equal(desktop.dmg.format, 'ULFO')
  assert.ok(Number(build.mac.minimumSystemVersion.split('.')[0]) >= 11)
  assert.deepEqual(desktop.deb.fpm, ['--deb-compression-level', '9'])
})

test('the disk image background has a 660x400 image and a 1320x800 retina twin', () => {
  const background = desktop.dmg.background

  assert.deepEqual(pngSize(background), [660, 400])
  assert.deepEqual(pngSize(background.replace(/\.png$/u, '@2x.png')), [1320, 800])
  assert.deepEqual(desktop.dmg.window, { width: 660, height: 400 })
  assert.deepEqual(
    desktop.dmg.contents.map((item) => item.type),
    ['file', 'link'],
  )
  assert.equal(desktop.dmg.contents[1].path, '/Applications')
  for (const item of desktop.dmg.contents) {
    assert.ok(item.x > 0 && item.x < 660 && item.y > 0 && item.y < 400)
  }
})
