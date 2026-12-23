import { config } from '@/config'
import { externalMcpAvailable, externalMcpOfficial } from '@/config/mexerica-external-mcp'

export const RESOURCE_PATH = '/mexerica/mcp'
export const ISSUER_PATH = '/mexerica/oauth'
export const CONSENT_PATH = `${ISSUER_PATH}/consent`
export const SIGN_IN_PATH = `${ISSUER_PATH}/sign-in`
export const SIGN_OUT_PATH = `${ISSUER_PATH}/sign-out`
/** The person's own list of connected apps, in the browser. */
export const MANAGE_PATH = `${ISSUER_PATH}/manage`
/** Where a browser sign-in with Google or Apple sends its second factor. */
export const SECOND_FACTOR_PATH = '/auth/social/second-factor'
export const SCOPE = 'bots:list'
/** The only MCP revisions this resource speaks, newest first. */
export const PROTOCOL_VERSIONS = ['2026-07-28', '2025-11-25']
export const MAX_BOTS = 50

const HOUR = 60 * 60 * 1000

/** How long a person may let an app in, by the name the consent form sends. */
export const DURATIONS = {
  hour: HOUR,
  day: 24 * HOUR,
  week: 7 * 24 * HOUR,
  month: 30 * 24 * HOUR,
} as const
export type Duration = keyof typeof DURATIONS

export type ExternalMcpDeps = {
  /** The public origin of this server, without a trailing slash. */
  baseUrl: () => string
  /** New sign-ins, keys and reads. */
  available: () => boolean
  /** Seeing and ending connections, which outlives the switch above. */
  manageable: () => boolean
}

export const liveDeps: ExternalMcpDeps = {
  baseUrl: () => config.auth.publicBaseUrl,
  available: () => externalMcpAvailable(config.mexericaExternalMcp),
  manageable: () => externalMcpOfficial(config.mexericaExternalMcp),
}

export const resourceUrl = (deps: ExternalMcpDeps) => deps.baseUrl() + RESOURCE_PATH
export const issuerUrl = (deps: ExternalMcpDeps) => deps.baseUrl() + ISSUER_PATH
