// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileURLToPath } from 'node:url'

import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

import { macUsageDescriptions } from './mac-usage-descriptions.mjs'

const installerArt = (file) =>
  fileURLToPath(new URL(`./assets/instalador/${file}`, import.meta.url))
const publisher = { name: identity.profileName, email: 'support@mexerica.app' }

export default {
  async beforePack({ electronPlatformName, arch, packager }) {
    if (electronPlatformName !== 'darwin') return
    const { prepareMacApp } = await import('../apps/desktop/local-runtime/mexerica/engine/mac.mjs')

    await prepareMacApp(packager.projectDir, arch)
  },
  async afterPack({ electronPlatformName, packager, appOutDir }) {
    if (electronPlatformName !== 'darwin') return
    const { checkMacEngine } = await import('../apps/desktop/local-runtime/mexerica/engine/mac.mjs')

    checkMacEngine(packager.getResourcesDir(appOutDir))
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
      {
        from: 'build/local-runtime/.cache/mexerica-engine',
        to: 'mexerica-engine',
        filter: ['core.mjs', 'THIRD-PARTY-NOTICES.txt'],
      },
      {
        from: fileURLToPath(new URL('./mac-info-plist', import.meta.url)),
        to: '.',
        filter: ['**/InfoPlist.strings'],
      },
    ],
  },
  linux: {
    executableName: identity.diskSlug,
    maintainer: `${publisher.name} <${publisher.email}>`,
    vendor: publisher.name,
    synopsis: `${identity.profileName} desktop app`,
  },
}
