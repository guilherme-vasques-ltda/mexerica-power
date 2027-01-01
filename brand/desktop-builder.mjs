// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

import { macUsageDescriptions } from './mac-usage-descriptions.mjs'

const installerArt = (file) =>
  fileURLToPath(new URL(`./assets/instalador/${file}`, import.meta.url))
const publisher = { name: identity.profileName, email: 'support@mexerica.app' }

// Chromium's own UI strings (context menus, dialogs) in the languages the app offers
// (apps/desktop/src/i18n/languages.ts), by Chromium's names (es-AR is es-419); Guarani has
// none, and it and any other system language fall back to English.
const appLanguages = [
  'en-US',
  'zh-TW',
  'zh-CN',
  'ja',
  'ko',
  'th',
  'id',
  'es',
  'es-419',
  'pt-BR',
  'pt-PT',
  'fr',
  'hi',
  'it',
  'bn',
  'ru',
  'ur',
  'de',
  'pl',
  'uk',
]

// What the app's node_modules carry that it never loads: source maps, type declarations,
// release notes, node-pty's C sources and build leftovers, and native binaries built for
// another system or architecture. node-pty loads from build/Release, then prebuilds/<platform>-<arch>.
const unusedModuleFiles = [
  '!**/node_modules/**/*.{map,d.ts,d.mts,d.cts}',
  '!**/node_modules/**/{README,readme,Readme,CHANGELOG,changelog,HISTORY,History}{,.md,.markdown,.txt}',
  '!**/node_modules/node-pty/{src,deps,scripts,third_party,typings}{,/**}',
  '!**/node_modules/node-pty/build/{deps,node_gyp_bins,Release/obj,Release/obj.target,Release/.deps}{,/**}',
  '!**/node_modules/node-pty/build/{,Release/}*.{iobj,ipdb,pdb,ilk,lib,exp,tlog,vcxproj,filters,sln,mk,gypi,a,o,d}',
  '!**/node_modules/node-pty/build/Makefile',
  '!**/node_modules/node-pty/prebuilds/!(${platform}-${arch}){,/**}',
  '!**/node_modules/@napi-rs/keyring-!(${platform}-${arch}*){,/**}',
  // Dictation on this computer is off: its engine ships only in a build made with the switch.
  process.env.MEXERICA_LOCAL_DICTATION === '1'
    ? '!**/node_modules/sherpa-onnx-!(node|*-${arch}){,/**}'
    : '!**/node_modules/sherpa-onnx-*{,/**}',
]

const engineResource = {
  from: 'build/local-runtime/.cache/mexerica-engine',
  to: 'mexerica-engine',
  filter: ['core.mjs', 'THIRD-PARTY-NOTICES.txt'],
}

export default {
  async beforePack({ electronPlatformName, arch, packager }) {
    const { prepareDesktopApp } =
      await import('../apps/desktop/local-runtime/mexerica/engine/mac.mjs')

    await prepareDesktopApp(packager.projectDir, electronPlatformName, arch)
  },
  async afterPack({ electronPlatformName, arch, packager, appOutDir }) {
    const { checkDesktopEngine } =
      await import('../apps/desktop/local-runtime/mexerica/engine/mac.mjs')

    const resources = packager.getResourcesDir(appOutDir)

    checkDesktopEngine(resources, electronPlatformName)
    if (electronPlatformName === 'win32') {
      const { addWindowsRuntime } =
        await import('../apps/desktop/local-runtime/mexerica/windows-runtime.mjs')

      addWindowsRuntime(resources, arch)
    }
    if (electronPlatformName === 'darwin') {
      for (const file of engineResource.filter)
        chmodSync(join(resources, engineResource.to, file), 0o644)
    }
  },
  // Proof branch only, never merged: on the Windows test build, prove the installed app with Pi.
  async afterAllArtifactBuild() {
    if (process.platform !== 'win32' || !process.env.CI) return []
    const { execFileSync } = await import('node:child_process')
    const cwd = fileURLToPath(new URL('..', import.meta.url))
    const release = join(cwd, 'apps', 'desktop', 'release')
    const out = join(release, 'evidence')

    try {
      execFileSync(process.execPath, ['scripts/e2e/pi-installed-ci.mjs', '--out', out, '--switch'], {
        cwd,
        stdio: 'inherit',
      })
    } finally {
      // The only paths the workflow uploads are installers and logs, so the proof goes as one.
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${out}\\*' -DestinationPath '${release}\\zz-evidence.zip' -Force; Move-Item '${release}\\zz-evidence.zip' '${release}\\zz-evidence.exe' -Force`,
      ])
    }

    return []
  },
  electronLanguages: appLanguages,
  // The installed app ignores Node's --inspect flags and the signal that opens the inspector.
  // RunAsNode stays on: the app runs its own helpers with it.
  electronFuses: { enableNodeCliInspectArguments: false, resetAdHocDarwinSignature: true },
  files: [...unusedModuleFiles, '!test-fixtures/galeria{,/**}'],
  protocols: [{ name: identity.profileName, schemes: [identity.publicScheme] }],
  extraMetadata: {
    name: identity.diskSlug,
    productName: identity.profileName,
    description: `${identity.profileName} desktop app`,
    author: publisher,
    homepage: 'https://mexerica.app',
    license: 'Apache-2.0',
    desktopName: `${identity.diskSlug}.desktop`,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    installerHeader: installerArt('cabecalho-windows.bmp'),
    installerSidebar: installerArt('lateral-windows.bmp'),
    uninstallerSidebar: installerArt('lateral-windows.bmp'),
    include: installerArt('atualizacao.nsh'),
  },
  // LZFSE disk image (macOS 10.11+): smaller download, decompressed as fast as the default.
  dmg: {
    format: 'ULFO',
    background: installerArt('dmg-fundo.png'),
    window: { width: 660, height: 400 },
    contents: [
      { x: 170, y: 190, type: 'file' },
      { x: 490, y: 190, type: 'link', path: '/Applications' },
    ],
  },
  // Merged into package.json's mac block: the device-apps helper, signed with the app, and why the
  // app asks for Calendar, Reminders and Contacts. Apple Events keeps its package.json entry.
  mac: {
    binaries: ['Contents/Resources/local-runtime/device-apps-helper'],
    extendInfo: {
      NSCalendarsFullAccessUsageDescription:
        macUsageDescriptions.en.NSCalendarsFullAccessUsageDescription,
      NSRemindersFullAccessUsageDescription:
        macUsageDescriptions.en.NSRemindersFullAccessUsageDescription,
      NSContactsUsageDescription: macUsageDescriptions.en.NSContactsUsageDescription,
    },
    extraResources: [
      engineResource,
      {
        from: fileURLToPath(new URL('./mac-info-plist', import.meta.url)),
        to: '.',
        filter: ['**/InfoPlist.strings'],
      },
    ],
  },
  win: { extraResources: [engineResource] },
  // xz at its highest level: a smaller .deb that installs just as fast.
  deb: { fpm: ['--deb-compression-level', '9'] },
  linux: {
    extraResources: [engineResource],
    executableName: identity.diskSlug,
    maintainer: `${publisher.name} <${publisher.email}>`,
    vendor: publisher.name,
    synopsis: `${identity.profileName} desktop app`,
  },
}
