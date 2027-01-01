// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the name of a thing to open stands for: an installed app, a site known by name or an address.
import { validateInstantUrl } from '../instant.ts'
import { knownSite } from '../open-names.ts'

import { cleanUrl } from './secrets.ts'

import type { desktopApps } from '../windows-apps.ts'
import type { Target } from './phrases.ts'

export function createTarget(apps: Pick<ReturnType<typeof desktopApps>, 'resolve'>): Target {
  return async (name) => {
    const app = await apps.resolve(name).catch(() => null)

    if (app === 'ambiguous' || app?.sensitive || app?.ownApp) return null
    if (app) return { action: 'open_app', app: app.name }
    const address = knownSite(name) ?? (name.includes('.') ? validateInstantUrl(name) : null)
    const url = typeof address === 'string' ? address : address?.ok ? cleanUrl(address.url) : null

    return url ? { action: 'open_url', url } : null
  }
}
