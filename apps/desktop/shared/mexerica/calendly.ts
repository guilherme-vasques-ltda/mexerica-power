/**
 * The person's Calendly accounts (MEP-1286), as the server lists them under
 * `/teams/:teamId/calendly`. The pasted key goes from main to the server once and never comes back:
 * the app only sees its last 4 characters.
 */
import { oneOf, record, strings, text } from './json-shape.ts'
import { officialMcpMissing } from './official-mcp.ts'

export const CALENDLY_EFFECTS = ['read', 'create', 'edit', 'delete'] as const
export type CalendlyEffect = (typeof CALENDLY_EFFECTS)[number]

export type CalendlyBotGrant = { botId: string; effects: CalendlyEffect[] }

export type CalendlyAccount = {
  id: string
  name: string
  calendlyName: string
  email: string
  tokenTail: string
  status: 'active' | 'reconnect'
  missingScopes: string[]
  orgAdmin: boolean | null
  bots: CalendlyBotGrant[]
  createdAt: string
}

export type CalendlyState = {
  available: boolean
  /** The permissions to tick when creating the key in Calendly. */
  scopes: string[]
  accounts: CalendlyAccount[]
}

export const CALENDLY_NAME_MAX = 64
/** Where the person creates a personal key in Calendly. */
export const CALENDLY_KEYS_URL = 'https://calendly.com/integrations/api_webhooks'

function parseGrant(value: unknown): CalendlyBotGrant | null {
  const row = record(value)
  const effects = strings(row?.effects)

  if (!row || !text(row.botId) || !effects) return null
  const known = effects.filter((effect): effect is CalendlyEffect =>
    oneOf(effect, CALENDLY_EFFECTS),
  )

  return known.length === effects.length ? { botId: row.botId, effects: known } : null
}

const parseGrants = (value: unknown): CalendlyBotGrant[] | null => {
  if (!Array.isArray(value)) return null
  const grants = value.map(parseGrant)

  return grants.every((grant) => grant !== null) ? grants : null
}

export function parseCalendlyAccount(value: unknown): CalendlyAccount | null {
  const row = record(value)
  const missing = strings(row?.missingScopes)
  const bots = parseGrants(row?.bots)

  if (
    !row ||
    !text(row.id) ||
    !text(row.name) ||
    !text(row.calendlyName) ||
    !text(row.email) ||
    !text(row.tokenTail) ||
    !oneOf(row.status, ['active', 'reconnect'] as const) ||
    !missing ||
    !(row.orgAdmin === null || typeof row.orgAdmin === 'boolean') ||
    !bots ||
    !text(row.createdAt)
  ) {
    return null
  }

  return {
    id: row.id,
    name: row.name,
    calendlyName: row.calendlyName,
    email: row.email,
    tokenTail: row.tokenTail,
    status: row.status,
    missingScopes: missing,
    orgAdmin: row.orgAdmin,
    bots,
    createdAt: row.createdAt,
  }
}

export function parseCalendlyState(value: unknown): CalendlyState | null {
  const row = record(value)
  const scopes = strings(row?.scopes)
  const accounts = Array.isArray(row?.accounts) ? row.accounts.map(parseCalendlyAccount) : []

  if (
    row?.version !== 1 ||
    typeof row.available !== 'boolean' ||
    !scopes ||
    !Array.isArray(row.accounts) ||
    !accounts.every((account) => account !== null)
  ) {
    return null
  }

  return { available: row.available, scopes, accounts }
}

/** A server from before Calendly answers these routes with "not found". */
export const calendlyMissing = officialMcpMissing

export type CalendlyError =
  'key_invalid' | 'missing_permission' | 'too_many' | 'unavailable' | 'reconnect' | 'failed'

const ERRORS: Record<string, CalendlyError> = {
  calendly_key_invalid: 'key_invalid',
  calendly_missing_permission: 'missing_permission',
  calendly_too_many: 'too_many',
  calendly_unavailable: 'unavailable',
  calendly_reconnect: 'reconnect',
}

export const calendlyError = (code: string | undefined): CalendlyError =>
  code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : 'failed'
