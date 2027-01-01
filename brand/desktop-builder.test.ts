// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import { test } from 'node:test'

import { UPDATE_FEED_URL } from '../apps/desktop/electron/mexerica/signed-update-feed.ts'
import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

import desktop from './desktop-builder.mjs'

const root = new URL('../', import.meta.url)
const build = JSON.parse(readFileSync(new URL('apps/desktop/package.json', root), 'utf8')).build

test('Windows and Linux packages carry the Mexerica identity and update only from its own feed', () => {
  assert.equal(build.extends, '../../brand/desktop-builder.mjs')
  assert.equal(build.appId, 'computer.mexerica.desktop')
  assert.equal(build.productName, identity.profileName)
  assert.deepEqual(build.publish, {
    provider: 'generic',
    url: UPDATE_FEED_URL,
  })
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

// The app's language codes Chromium names another way; Guarani has no Chromium strings.
const CHROMIUM_LOCALE: Record<string, string | null> = { en: 'en-US', 'es-AR': 'es-419', gn: null }

test("Chromium's own strings ship in the languages the app offers, with English for the rest", () => {
  const offered = [
    ...readFileSync(new URL('apps/desktop/src/i18n/languages.ts', root), 'utf8').matchAll(
      /code: '([^']+)'/gu,
    ),
  ].flatMap(([, code]) => {
    const chromium = code in CHROMIUM_LOCALE ? CHROMIUM_LOCALE[code] : code

    return chromium ? [chromium] : []
  })

  assert.ok(offered.length >= 20)
  assert.deepEqual([...desktop.electronLanguages].sort(), offered.sort())
})

test('the speech engine ships only in a build made with its switch', async () => {
  const excludes = async (on: string) => {
    process.env.MEXERICA_LOCAL_DICTATION = on
    const builder = await import(`./desktop-builder.mjs?speech=${on}`)

    return (builder.default.files as string[])
      .filter((pattern) => pattern.includes('sherpa-onnx'))
      .map((pattern) => pattern.slice(1).replaceAll('${arch}', 'arm64'))
  }
  const before = process.env.MEXERICA_LOCAL_DICTATION
  const packages = ['node', 'darwin-arm64', 'win-x64']
  const left = async (on: string) => {
    const patterns = await excludes(on)

    return packages.filter(
      (name) =>
        !patterns.some((pattern) =>
          matchesGlob(`node_modules/sherpa-onnx-${name}/index.js`, pattern),
        ),
    )
  }

  try {
    assert.deepEqual(await left(''), [])
    assert.deepEqual(await left('1'), ['node', 'darwin-arm64'])
  } finally {
    if (before === undefined) delete process.env.MEXERICA_LOCAL_DICTATION
    else process.env.MEXERICA_LOCAL_DICTATION = before
  }
})

test('the app leaves out of its node_modules only files it never loads', () => {
  const targets = {
    'darwin-arm64': 'keyring-darwin-arm64',
    'darwin-x64': 'keyring-darwin-x64',
    'win32-x64': 'keyring-win32-x64-msvc',
    'linux-x64': 'keyring-linux-x64-gnu',
  }
  const pty = 'node_modules/node-pty'

  for (const [target, keyring] of Object.entries(targets)) {
    const [platform, arch] = target.split('-')
    const excludes = desktop.files.map((pattern: string) =>
      pattern.slice(1).replaceAll('${platform}', platform).replaceAll('${arch}', arch),
    )
    const dropped = (file: string) => excludes.some((glob: string) => matchesGlob(file, glob))
    const other = Object.keys(targets).find((name) => name !== target)

    assert.ok(desktop.files.every((pattern: string) => pattern.startsWith('!')))
    for (const file of [
      `${pty}/lib/index.js`,
      `${pty}/package.json`,
      `${pty}/LICENSE`,
      `${pty}/build/Release/pty.node`,
      `${pty}/build/Release/spawn-helper`,
      `${pty}/build/Release/conpty.node`,
      `${pty}/build/Release/conpty_console_list.node`,
      `${pty}/build/Release/winpty-agent.exe`,
      `${pty}/build/Release/winpty.dll`,
      `${pty}/prebuilds/${target}/pty.node`,
      'node_modules/@napi-rs/keyring/index.js',
      `node_modules/@napi-rs/${keyring}/package.json`,
      `node_modules/@napi-rs/${keyring}/${keyring.replace('keyring-', 'keyring.')}.node`,
      'node_modules/@kubernetes/client-node/dist/index.js',
      'node_modules/@kubernetes/client-node/LICENSE',
      'node_modules/undici/README.js',
    ])
      assert.equal(dropped(file), false, `${target} keeps ${file}`)
    for (const file of [
      'node_modules/@kubernetes/client-node/dist/index.js.map',
      'node_modules/@kubernetes/client-node/dist/index.d.ts',
      'node_modules/undici/README.md',
      'node_modules/tldts/CHANGELOG.md',
      `${pty}/src/unix/pty.cc`,
      `${pty}/deps/winpty/src/agent/Agent.cc`,
      `${pty}/third_party/conpty/1.23.251008001/win10-x64/conpty.dll`,
      `${pty}/build/Release/pty.iobj`,
      `${pty}/build/Release/winpty.ipdb`,
      `${pty}/build/Release/pty.lib`,
      `${pty}/build/Release/obj/pty/pty.tlog/CL.read.1.tlog`,
      `${pty}/build/Release/obj.target/pty/src/unix/pty.o`,
      `${pty}/build/deps/winpty/src/winpty-agent.vcxproj`,
      `${pty}/build/pty.vcxproj.filters`,
      `${pty}/build/Makefile`,
      `${pty}/prebuilds/${other}/pty.node`,
      `node_modules/@napi-rs/${targets[other as keyof typeof targets]}/package.json`,
    ])
      assert.equal(dropped(file), true, `${target} leaves out ${file}`)
  }
})
