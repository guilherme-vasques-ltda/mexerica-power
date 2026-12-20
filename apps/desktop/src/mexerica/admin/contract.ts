import { accountsPath, parseAccounts } from './accounts-contract.ts'
import { parseFinops } from './finops-contract.ts'
import { parseMetering } from './metering-contract.ts'
import { list, MONTH, num, record, str } from './parse.ts'
import { parseTickets, ticketsPath } from './tickets-contract.ts'
import { parseXBot } from './x-bot-contract.ts'

import type { AccountsPage, AccountsQuery } from './accounts-contract.ts'
import type { FinopsSummary } from './finops-contract.ts'
import type { MeteringReport } from './metering-contract.ts'
import type { TicketsPage, TicketStatus } from './tickets-contract.ts'
import type { XBotState } from './x-bot-contract.ts'

export type { CostRow, KeySource, MeteringReport } from './metering-contract.ts'
export * from './accounts-contract.ts'
export * from './tickets-contract.ts'
export * from './finops-contract.ts'
export * from './x-bot-contract.ts'

/**
 * What the management panel reads from the server's admin routes, and the one way the renderer
 * asks for it. Every read is a GET under `/admin`; a field an older or newer server leaves out
 * reads as zero or empty, never as an error.
 */

export const FINOPS_RANGES = ['7d', '30d', 'last-month'] as const
export type FinopsRange = (typeof FINOPS_RANGES)[number]

export type AdminOp =
  | { kind: 'session' }
  | { kind: 'summary' }
  | { kind: 'overview' }
  | { kind: 'usage'; month?: string }
  | { kind: 'metering'; month?: string }
  | { kind: 'finops'; range: FinopsRange }
  | { kind: 'audit'; before?: string }
  | { kind: 'person'; userId: string }
  | ({ kind: 'accounts' } & AccountsQuery)
  | { kind: 'tickets'; status?: TicketStatus; before?: string }
  | { kind: 'xBot' }

export type Windows = { today: number; last7d: number; last30d: number }

export type AdminSummary = {
  people: { day: number; week: number; month: number }
  bots: { total: number; public: number; active7d: number; active30d: number; created30d: number }
}

export type AdminOverview = {
  users: Windows & { total: number }
  workspaces: Windows & { total: number }
  firstAgentUsers: Windows
  activeWorkspaces: { last24h: number; last7d: number; last30d: number }
}

export type PersonUsage = {
  userId: string
  teamName: string | null
  aiRequests: number
  aiTokens: number
  aiCostUsd: number
  transcriptionMinutes: number
  translationChars: number
}

export type MonthUsage = {
  month: string
  months: string[]
  ai: {
    requests: number
    failed: number
    promptTokens: number
    completionTokens: number
    costUsd: number
    people: number
    byPlan: { plan: string; requests: number; costUsd: number }[]
  }
  transcription: { minutes: number; chars: number; people: number }
  topPeople: PersonUsage[]
}

export type AuditEntry = {
  id: string
  at: string
  adminUserId: string
  method: string
  path: string
  status: number
}

/** The person's record, opened on purpose: the one place the panel shows an e-mail. */
export type PersonRecord = {
  id: string
  name: string
  email: string
  createdAt: string
  teams: { id: string; name: string }[]
}

export type AdminResults = {
  session: boolean
  summary: AdminSummary
  overview: AdminOverview
  usage: MonthUsage
  metering: MeteringReport
  finops: FinopsSummary
  audit: AuditEntry[]
  person: PersonRecord
  accounts: AccountsPage
  tickets: TicketsPage
  xBot: XBotState
}

const ID = /^[a-f0-9]{24}$/

function monthPath(path: string, month: string | undefined): string {
  if (month === undefined) return path
  if (!MONTH.test(month)) throw new Error('Invalid month')

  return `${path}?month=${month}`
}

/** The admin route an op reads; anything that is not one of these never leaves the app. */
export function adminPath(op: AdminOp): string {
  switch (op.kind) {
    case 'session':
      return '/admin/session'
    case 'summary':
      return '/admin/mexerica/summary'
    case 'overview':
      return '/admin/overview'
    case 'usage':
    case 'metering':
      return monthPath(`/admin/mexerica/${op.kind}`, op.month)
    case 'finops':
      if (!FINOPS_RANGES.includes(op.range)) throw new Error('Invalid range')

      return `/admin/finops/summary?range=${op.range}`
    case 'audit':
      if (op.before !== undefined && !ID.test(op.before)) throw new Error('Invalid page')

      return op.before ? `/admin/mexerica/audit?before=${op.before}` : '/admin/mexerica/audit'
    case 'person':
      if (!ID.test(op.userId)) throw new Error('Invalid person')

      return `/admin/directory/users/${op.userId}`
    case 'accounts':
      return accountsPath(op)
    case 'tickets':
      return ticketsPath(op)
    case 'xBot':
      return '/admin/mexerica/x-bot'
    default:
      throw new Error('Unknown admin read')
  }
}

const windows = (value: unknown): Windows => {
  const body = record(value)

  return { today: num(body.today), last7d: num(body.last7d), last30d: num(body.last30d) }
}

export function parseSummary(value: unknown): AdminSummary {
  const people = record(record(value).people)
  const bots = record(record(value).bots)

  return {
    people: { day: num(people.day), week: num(people.week), month: num(people.month) },
    bots: {
      total: num(bots.total),
      public: num(bots.public),
      active7d: num(bots.active7d),
      active30d: num(bots.active30d),
      created30d: num(bots.created30d),
    },
  }
}

export function parseOverview(value: unknown): AdminOverview {
  const body = record(value)
  const active = record(body.activeAgentWorkspaces)

  return {
    users: { ...windows(body.users), total: num(record(body.users).total) },
    workspaces: { ...windows(body.workspaces), total: num(record(body.workspaces).total) },
    firstAgentUsers: windows(body.firstAgentUsers),
    activeWorkspaces: {
      last24h: num(active.last24h),
      last7d: num(active.last7d),
      last30d: num(active.last30d),
    },
  }
}

export function parseUsage(value: unknown): MonthUsage {
  const body = record(value)
  const ai = record(body.ai)
  const transcription = record(body.transcription)

  return {
    month: str(body.month),
    months: list(body.months).filter((m): m is string => typeof m === 'string' && MONTH.test(m)),
    ai: {
      requests: num(ai.requests),
      failed: num(ai.failed),
      promptTokens: num(ai.promptTokens),
      completionTokens: num(ai.completionTokens),
      costUsd: num(ai.costUsd),
      people: num(ai.people),
      byPlan: list(ai.byPlan).map((row) => {
        const plan = record(row)

        return {
          plan: str(plan.plan) || 'none',
          requests: num(plan.requests),
          costUsd: num(plan.costUsd),
        }
      }),
    },
    transcription: {
      minutes: num(transcription.minutes),
      chars: num(transcription.chars),
      people: num(transcription.people),
    },
    topPeople: list(body.topPeople)
      .map(record)
      .filter((row) => typeof row.userId === 'string')
      .map((row) => ({
        userId: str(row.userId),
        teamName: typeof row.teamName === 'string' ? row.teamName : null,
        aiRequests: num(row.aiRequests),
        aiTokens: num(row.aiTokens),
        aiCostUsd: num(row.aiCostUsd),
        transcriptionMinutes: num(row.transcriptionMinutes),
        translationChars: num(row.translationChars),
      })),
  }
}

export function parseAudit(value: unknown): AuditEntry[] {
  return list(record(value).entries)
    .map(record)
    .filter((row) => typeof row.id === 'string')
    .map((row) => ({
      id: str(row.id),
      at: str(row.at),
      adminUserId: str(row.adminUserId),
      method: str(row.method),
      path: str(row.path),
      status: num(row.status),
    }))
}

export function parsePerson(value: unknown): PersonRecord {
  const body = record(value)
  const user = record(body.user)

  return {
    id: str(user.id),
    name: str(user.name),
    email: str(user.email),
    createdAt: str(user.createdAt),
    teams: list(body.teams)
      .map(record)
      .map((team) => ({ id: str(team.id), name: str(team.name) })),
  }
}

export const ADMIN_PARSERS: {
  [K in Exclude<AdminOp['kind'], 'session'>]: (value: unknown) => AdminResults[K]
} = {
  summary: parseSummary,
  overview: parseOverview,
  usage: parseUsage,
  metering: parseMetering,
  finops: parseFinops,
  audit: parseAudit,
  person: parsePerson,
  accounts: parseAccounts,
  tickets: parseTickets,
  xBot: parseXBot,
}
