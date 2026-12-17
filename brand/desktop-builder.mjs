// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { chmodSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

import { macUsageDescriptions } from './mac-usage-descriptions.mjs'

const installerArt = (file) =>
  fileURLToPath(new URL(`./assets/instalador/${file}`, import.meta.url))
const publisher = { name: identity.profileName, email: 'support@mexerica.app' }
const includeWorkspace = process.env.MEXERICA_WORKSPACE_TEST_BUILD === '1'
const includeEditor = includeWorkspace
const includeTerminal = includeWorkspace && process.env.MEXERICA_TERMINAL_TEST_BUILD === '1'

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
  async afterPack({ electronPlatformName, packager, appOutDir, arch }) {
    const { checkDesktopEngine } =
      await import('../apps/desktop/local-runtime/mexerica/engine/mac.mjs')

    const resources = packager.getResourcesDir(appOutDir)

    checkDesktopEngine(resources, electronPlatformName)
    if (electronPlatformName === 'darwin') {
      for (const file of engineResource.filter)
        chmodSync(join(resources, engineResource.to, file), 0o644)
    }
    if (includeWorkspace) {
      const { packageWorkspace } =
        await import('../apps/desktop/local-runtime/mexerica/engine/workspace-package.mjs')
      await packageWorkspace(
        resources,
        electronPlatformName,
        arch,
        `${packager.projectDir}/build/local-runtime/.cache/search-inputs`,
        includeEditor,
        includeTerminal,
      )
      if (electronPlatformName === 'linux') {
        const { verifyInstalled } =
          await import('../apps/desktop/local-runtime/mexerica/engine/verify-installed.mjs')

        await verifyInstalled({
          resources,
          archives: `${packager.projectDir}/build/local-runtime/.cache/search-inputs`,
          editor: includeEditor,
          terminal: includeTerminal,
        })
      }
    }
  },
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
  dmg: {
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
  linux: {
    extraResources: [engineResource],
    executableName: identity.diskSlug,
    maintainer: `${publisher.name} <${publisher.email}>`,
    vendor: publisher.name,
    synopsis: `${identity.profileName} desktop app`,
  },
}
