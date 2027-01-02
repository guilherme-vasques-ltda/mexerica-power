/**
 * The team's own accounts with computer providers (MEP-1413), as the server lists them under
 * `/teams/:teamId/box-accounts`. The provider's key goes to the server once, when an administrator
 * pastes it, and never comes back: the app only sees each account's name and limits.
 */
import { oneOf, record, strings, text } from './json-shape.ts'
import { officialMcpMissing } from './official-mcp.ts'

export type BoxAccountLimits = {
  maxRunning: number
  /** The sizes the Bot may pick; empty allows any. */
  sizes: string[]
  autoStopHours: number
  createsPerDay: number
  usdPerDay?: number
  routing?: { automatic?: boolean; hourlyUsd?: number; latencyMs?: number; priority?: number }
}

export type BoxAccount = {
  id: string
  provider: string
  label: string
  limits: BoxAccountLimits
  createdAt: string
  /** The provider stopped taking the key; an administrator pastes a new one. */
  keyRejected: boolean
}

export type BoxAccountProvider = {
  id: string
  costNotice: 'auto_recharge' | null
  usdCap: boolean
}

export type BoxAccountsState = { providers: BoxAccountProvider[]; accounts: BoxAccount[] }

/** What the app sends to connect an account; the key travels only here. */
export type BoxAccountBind = {
  provider: string
  label: string
  apiKey: string
  limits: BoxAccountLimits
}

export type BoxAccountChange = { label?: string; apiKey?: string; limits?: BoxAccountLimits }

export const boxAccountsMissing = officialMcpMissing

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

function parseLimits(value: unknown): BoxAccountLimits | null {
  const row = record(value)
  const sizes = strings(row?.sizes)
  const routing = record(row?.routing)

  if (
    !row ||
    !count(row.maxRunning) ||
    !sizes ||
    !count(row.autoStopHours) ||
    !count(row.createsPerDay) ||
    (row.usdPerDay !== undefined && (typeof row.usdPerDay !== 'number' || row.usdPerDay <= 0))
  ) {
    return null
  }

  return {
    ...(routing
      ? {
          routing: {
            automatic: routing.automatic === true,
            ...(typeof routing.hourlyUsd === 'number' ? { hourlyUsd: routing.hourlyUsd } : {}),
            ...(typeof routing.priority === 'number' ? { priority: routing.priority } : {}),
            ...(typeof routing.latencyMs === 'number' ? { latencyMs: routing.latencyMs } : {}),
          },
        }
      : {}),
    maxRunning: row.maxRunning,
    sizes,
    autoStopHours: row.autoStopHours,
    createsPerDay: row.createsPerDay,
    ...(typeof row.usdPerDay === 'number' ? { usdPerDay: row.usdPerDay } : {}),
  }
}

export function parseBoxAccount(value: unknown): BoxAccount | null {
  const row = record(value)
  const limits = parseLimits(row?.limits)

  if (!row || !text(row.id) || !text(row.provider) || !text(row.label) || !limits) return null
  if (!text(row.createdAt)) return null

  return {
    id: row.id,
    provider: row.provider,
    label: row.label,
    limits,
    createdAt: row.createdAt,
    keyRejected: text(row.keyRejectedAt),
  }
}

/** A provider this app cannot read is left out, so the server may add fields without breaking it. */
function parseProvider(value: unknown): BoxAccountProvider[] {
  const row = record(value)

  if (!row || !text(row.id) || row.id === '') return []

  return [
    {
      id: row.id,
      costNotice: oneOf(row.costNotice, ['auto_recharge'] as const) ? row.costNotice : null,
      usdCap: row.usdCap === true,
    },
  ]
}

/** Null when the server speaks another version or sent something broken, which hides the card. */
export function parseBoxAccountsState(value: unknown): BoxAccountsState | null {
  const row = record(value)

  if (row?.version !== 1 || !Array.isArray(row.providers) || !Array.isArray(row.accounts)) {
    return null
  }
  const accounts = row.accounts.map(parseBoxAccount)

  if (accounts.includes(null)) return null

  return { providers: row.providers.flatMap(parseProvider), accounts: accounts as BoxAccount[] }
}
