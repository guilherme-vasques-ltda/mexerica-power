// Which connector a call used and by which way it left, from fixed lists only. What is not on them
// is never guessed: a name someone typed becomes `custom`, and the rest `unknown`.

export const CONNECTOR_ORIGINS = ['plugins', 'native', 'mcp', 'unknown'] as const

/**
 * `plugins`: the call went through Mexerica Plugins, whatever badge its card shows. `native`: our own
 * integration. `mcp`: an official or registered MCP server.
 */
export type ConnectorOrigin = (typeof CONNECTOR_ORIGINS)[number]

/** A connector people name themselves; its name and address never leave the team's own records. */
export const CUSTOM_CONNECTOR = 'custom'
export const UNKNOWN_CONNECTOR = 'unknown'

const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/u

/** The same service under the catalog's name and under ours. */
const ALIASES: Record<string, string> = {
  googledrive: 'google-drive',
  googlecalendar: 'google-calendar',
  one_drive: 'onedrive',
  microsoft_teams: 'microsoft-teams',
}

export const originOf = (value: unknown): ConnectorOrigin =>
  CONNECTOR_ORIGINS.find((origin) => origin === value) ?? 'unknown'

export function connectorOf(value: unknown): string {
  if (typeof value !== 'string') return UNKNOWN_CONNECTOR
  const slug = value.toLowerCase()

  if (slug.startsWith('custom_')) return CUSTOM_CONNECTOR
  if (!SLUG.test(slug)) return UNKNOWN_CONNECTOR

  return Object.hasOwn(ALIASES, slug) ? ALIASES[slug]! : slug
}

const NATIVE_TOOL = /^(linear|calendly|todoist|otto|calendar|slack|lark)_/u

/** These only show what is connected: a connection, not a use of it. */
const LISTS_CONNECTIONS = new Set([
  'linear_accounts',
  'calendly_accounts',
  'otto_accounts',
  'calendar_sources',
  'slack_list_destinations',
  'lark_list_destinations',
])

/** The connector one of our own tools reaches; null for a tool that reaches none. */
export function nativeToolConnector(tool: string): string | null {
  const prefix = NATIVE_TOOL.exec(tool)?.[1]

  if (!prefix || LISTS_CONNECTIONS.has(tool)) return null

  return prefix === 'calendar' ? 'google-calendar' : prefix
}
