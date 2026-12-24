// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// The WhatsApp bridge as a separate component (MEP-397, license option A): the GPL-3.0
// program is not in this app's installer or bundle. It is a component downloaded on this
// computer (plugin-components.ts, MEP-980): its newest version is named by a feed signed with
// the release key, and the version below is the one this app knows by checksum, installed
// while the site has no signed feed yet. Each version is kept beside its license and source
// note, and a file that does not match is refused, never run.
import { homedir } from 'node:os'
import path from 'node:path'

import { ComponentStore } from './plugin-components.ts'

import type { ComponentDeps, ComponentSpec } from './plugin-components.ts'

export const WHATSAPP_BRIDGE_VERSION = '0.1.0'
export const WHATSAPP_BRIDGE_HOST_SHA256 =
  'c0551c6b6733f55a8160e7b631c06d9489802ebe3dcbcdf3ac81f37bcb4c0762'
export const WHATSAPP_BRIDGE_HOST_SIZE = 7_516_096
export const WHATSAPP_BRIDGE_LICENSE_SHA256 =
  '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986'
export const WHATSAPP_BRIDGE_LICENSE_SIZE = 35_149
export const WHATSAPP_BRIDGE_SOURCE =
  'https://github.com/guilherme-vasques-ltda/mexerica-power/tree/main/apps/whatsapp-bridge'

export const WHATSAPP_BRIDGE_SPEC: ComponentSpec = {
  id: 'whatsapp-bridge',
  path: 'desktop/stable/whatsapp-bridge',
  entry: 'host.mjs',
  maxFileBytes: 32 * 1024 * 1024,
  bundled: {
    version: WHATSAPP_BRIDGE_VERSION,
    files: [
      { name: 'host.mjs', sha256: WHATSAPP_BRIDGE_HOST_SHA256, size: WHATSAPP_BRIDGE_HOST_SIZE },
      {
        name: 'LICENSE',
        sha256: WHATSAPP_BRIDGE_LICENSE_SHA256,
        size: WHATSAPP_BRIDGE_LICENSE_SIZE,
      },
    ],
  },
  extras: (release) => ({
    'SOURCE.txt': [
      `Mexerica WhatsApp bridge ${release.version} (GPL-3.0-only).`,
      `Source code: ${WHATSAPP_BRIDGE_SOURCE}`,
      'The full license text is in LICENSE beside this file.',
      '',
    ].join('\n'),
  }),
}

export const whatsappBridgeRoot = (home = homedir()) =>
  path.join(home, '.mexerica-teste', 'whatsapp-bridge')

/** The folder that holds every installed version of the bridge and the state naming one. */
export const whatsappComponentDir = (root = path.join(whatsappBridgeRoot(), 'component')) => root

export const whatsappBridgeStore = (dir = whatsappComponentDir(), deps: ComponentDeps = {}) =>
  new ComponentStore(WHATSAPP_BRIDGE_SPEC, dir, deps)

/**
 * The bridge program on this computer, installed now when it is missing, and checked against
 * its checksums each time. Rejects, and runs nothing, when a download or a check fails.
 */
export async function ensureWhatsappBridgeComponent(
  dir = whatsappComponentDir(),
  deps: ComponentDeps = {},
): Promise<string> {
  return whatsappBridgeStore(dir, deps).ensure()
}
