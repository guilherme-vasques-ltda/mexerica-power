import { bool, optional } from './env'
import { isOfficialServer } from './mexerica-support-tickets'

/**
 * Other apps reading the name and state of a person's Bots over MCP (MEP-1600). On unless
 * `MEXERICA_EXTERNAL_MCP` is false, and only on the official Mexerica server: its sign-in is the one
 * identity accepted here.
 */
export function mexericaExternalMcpConfig() {
  return {
    enabled: bool('MEXERICA_EXTERNAL_MCP', true),
    publicUrl: optional('MEXERICA_PUBLIC_BACKEND_URL'),
  }
}

export type MexericaExternalMcpSettings = ReturnType<typeof mexericaExternalMcpConfig>

/** Whether connections can exist here at all; while true, a person can still see and end them. */
export const externalMcpOfficial = (settings: MexericaExternalMcpSettings) =>
  isOfficialServer(settings.publicUrl)

export const externalMcpAvailable = (settings: MexericaExternalMcpSettings) =>
  settings.enabled && externalMcpOfficial(settings)
