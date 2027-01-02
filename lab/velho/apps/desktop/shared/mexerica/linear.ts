/**
 * The person's Linear accounts (MEP-1327), as the server lists them under `/teams/:teamId/linear`.
 * A pasted key goes from main to the server once and never comes back: the app only sees its last
 * 4 characters. OAuth and workspace accounts keep using the routes the app already had.
 */
import { oneOf, record, strings, text, textOrNull } from './json-shape.ts'
import { officialMcpMissing } from './official-mcp.ts'

export const LINEAR_VERBS = ['read', 'create', 'edit', 'comment'] as const
export type LinearVerb = (typeof LINEAR_VERBS)[number]

export const LINEAR_SOURCES = ['key', 'oauth', 'workspace'] as const
export type LinearSource = (typeof LINEAR_SOURCES)[number]

export type LinearOrganization = { name: string; urlKey: string | null }

export type LinearBotGrant = { botId: string; verbs: LinearVerb[] }

export type LinearAccountView = {
  id: string
  source: LinearSource
  name: string
  linearUser: string | null
  organization: LinearOrganization | null
  tokenTail: string | null
  status: 'active' | 'reconnect'
  canManage: boolean
  bots: LinearBotGrant[]
  newBots: LinearVerb[]
  createdAt: string
}

export type LinearCapabilities = {
  accounts: boolean
  keys: boolean
  oauth: boolean
  workspace: boolean
  grants: boolean
  tools: boolean
  projectLinks: boolean
  links: boolean
  linkedTask?: 1
}

export type LinearStatus = {
  version: 1
  enabled: boolean
  capabilities: LinearCapabilities
  accounts: LinearAccountView[]
}

export const LINEAR_NAME_MAX = 64
export const LINEAR_MAX_ACCOUNTS = 10
export const LINEAR_KEY_PREFIX = 'lin_api_'
/** Where the person creates a personal key in Linear. */
export const LINEAR_KEYS_URL = 'https://linear.app/settings/account/security'

const CAPABILITY_KEYS = [
  'accounts',
  'keys',
  'oauth',
  'workspace',
  'grants',
  'tools',
  'projectLinks',
  'links',
] as const

const parseVerbs = (value: unknown): LinearVerb[] | null => {
  const list = strings(value)

  if (!list) return null
  const known = list.filter((verb): verb is LinearVerb => oneOf(verb, LINEAR_VERBS))

  return known.length === list.length ? known : null
}

const parseOrganization = (value: unknown): LinearOrganization | null | undefined => {
  if (value === null) return null
  const row = record(value)

  if (!row || !text(row.name) || !textOrNull(row.urlKey)) return undefined

  return { name: row.name, urlKey: row.urlKey }
}

function parseGrant(value: unknown): LinearBotGrant | null {
  const row = record(value)
  const verbs = parseVerbs(row?.verbs)

  if (!row || !text(row.botId) || !verbs) return null

  return { botId: row.botId, verbs }
}

const parseGrants = (value: unknown): LinearBotGrant[] | null => {
  if (!Array.isArray(value)) return null
  const grants = value.map(parseGrant)

  return grants.every((grant) => grant !== null) ? grants : null
}

function parseTail(value: unknown): string | null | undefined {
  if (value === null) return null

  return text(value) ? value : undefined
}

export function parseLinearAccount(value: unknown): LinearAccountView | null {
  const row = record(value)

  if (!row) return null
  const organization = parseOrganization(row.organization)
  const bots = parseGrants(row.bots)
  const newBots = parseVerbs(row.newBots)
  const tokenTail = parseTail(row.tokenTail)

  if (
    !text(row.id) ||
    !oneOf(row.source, LINEAR_SOURCES) ||
    !text(row.name) ||
    !textOrNull(row.linearUser) ||
    organization === undefined ||
    tokenTail === undefined ||
    !oneOf(row.status, ['active', 'reconnect'] as const) ||
    typeof row.canManage !== 'boolean' ||
    !bots ||
    !newBots ||
    !text(row.createdAt)
  ) {
    return null
  }
  if (row.source === 'key' ? !tokenTail : tokenTail !== null) return null
  const prefix = `${row.source}:`

  if (!row.id.startsWith(prefix) || row.id.length === prefix.length) return null
  if (row.source === 'key' && !/^[a-f0-9]{24}$/u.test(row.id.slice(prefix.length))) return null

  return {
    id: row.id,
    source: row.source,
    name: row.name,
    linearUser: row.linearUser,
    organization,
    tokenTail,
    status: row.status,
    canManage: row.canManage,
    bots,
    newBots,
    createdAt: row.createdAt,
  }
}

export function parseLinearCapabilities(value: unknown): LinearCapabilities | null {
  const row = record(value)

  if (!row) return null
  const result = {} as LinearCapabilities

  for (const key of CAPABILITY_KEYS) {
    const flag = row[key]

    if (typeof flag !== 'boolean') return null
    result[key] = flag
  }
  if (row.linkedTask === 1) result.linkedTask = 1

  return result
}

export function parseLinearStatus(value: unknown): LinearStatus | null {
  const row = record(value)

  if (!row) return null
  if (row.version !== 1 || typeof row.enabled !== 'boolean' || !Array.isArray(row.accounts)) {
    return null
  }
  const capabilities = parseLinearCapabilities(row.capabilities)
  const accounts = row.accounts.map(parseLinearAccount)

  if (
    !capabilities ||
    !accounts.every((account): account is LinearAccountView => account !== null)
  ) {
    return null
  }

  return { version: 1, enabled: row.enabled, capabilities, accounts }
}

/** A server from before the Linear page answers `GET /linear` with "not found". */
export const linearMissing = officialMcpMissing

export type LinearError =
  | 'disabled'
  | 'key_invalid'
  | 'unavailable'
  | 'too_many'
  | 'not_found'
  | 'bot_invalid'
  | 'not_allowed'
  | 'reconnect'
  | 'rate_limited'
  | 'failed'

const ERRORS: Record<string, LinearError> = {
  linear_disabled: 'disabled',
  linear_key_invalid: 'key_invalid',
  linear_unavailable: 'unavailable',
  linear_too_many: 'too_many',
  linear_not_found: 'not_found',
  linear_bot_invalid: 'bot_invalid',
  linear_not_allowed: 'not_allowed',
  linear_reconnect: 'reconnect',
  linear_rate_limited: 'rate_limited',
  linear_failed: 'failed',
}

export const linearError = (code: string | undefined): LinearError =>
  code && Object.hasOwn(ERRORS, code) ? ERRORS[code] : 'failed'

export const linearKeyId = (accountId: string): string =>
  accountId.startsWith('key:') ? accountId.slice('key:'.length) : accountId

export const linearKeyValid = (key: string): boolean => key.startsWith(LINEAR_KEY_PREFIX)
