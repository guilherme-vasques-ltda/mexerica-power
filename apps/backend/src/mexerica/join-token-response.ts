import { config } from '@/config'

import { publishedCliInstaller } from './join-command'

export const configuredCliInstallerUrl = () => config.agent.cliInstallUrl

export function joinTokenResponse(
  { token, expiresAt }: { token: string; expiresAt: Date },
  apiUrl: string | undefined,
  cliInstallUrl: string | undefined,
) {
  return {
    token,
    expiresAt: expiresAt.toISOString(),
    apiUrl: apiUrl ?? null,
    cliInstallUrl: publishedCliInstaller(cliInstallUrl),
  }
}
