import { homedir } from 'node:os'
import path from 'node:path'

import identity from '../apps/backend/src/mexerica/identity.json' with { type: 'json' }

export function configRoot(
  platform = process.platform,
  env = process.env,
  home = homedir(),
): string {
  if (platform === 'win32') {
    const appData = env.APPDATA
    const roaming =
      appData && path.win32.isAbsolute(appData) && path.win32.parse(appData).root.length > 1
        ? appData
        : path.win32.join(home, 'AppData', 'Roaming')

    return path.win32.join(roaming, identity.profileName, 'config')
  }
  const xdg = env.XDG_CONFIG_HOME

  return path.posix.join(
    xdg && path.posix.isAbsolute(xdg) ? xdg : path.posix.join(home, '.config'),
    identity.diskSlug,
  )
}

export function devProfileName(suffix: string | undefined): string {
  const sanitized = suffix?.replace(/[/\\]/g, '-') ?? ''

  return sanitized ? `${identity.profileName} Dev (${sanitized})` : `${identity.profileName} Dev`
}
