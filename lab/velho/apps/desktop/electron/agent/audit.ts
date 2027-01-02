// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson, teamQuery } from './http'

import type {
  AgentAuditConversationsPage,
  AgentAuditEventsPage,
  AgentAuditListArgs,
  AgentAuditUser,
  AgentJournalEvent,
  AgentJournalResponse,
  SkillAuditEvent,
} from '../../src/api/agent-audit-types.ts'

export type { AgentAuditListArgs } from '../../src/api/agent-audit-types.ts'

export async function getJournal(
  sessionId: string,
  teamId?: string,
): Promise<AgentJournalResponse> {
  return callJson<AgentJournalResponse>(
    'GET',
    `/agent-journal/${encodeURIComponent(sessionId)}${teamQuery(teamId)}`,
  )
}

export type AgentComplianceIntegrity = {
  chainOk: boolean
  contentDivergenceCount: number
  eventCount: number
  verifiedThroughSeq: number
  headHash: string | null
  sealedThrough: number
  lastAnchorAt: string | null
  level: 'violated' | 'live' | 'sealed' | 'anchored'
  violations: { seq: number; code: string; message: string }[]
  /** The last event past the server's retention period; absent when the chain starts at seq 1. */
  startsAfter?: { seq: number; entryHash: string }
  /** Links of events erased with their person. */
  erased?: { seq: number; prevHash: string; entryHash: string; erased: true }[]
}

export type AgentComplianceExportBundle = {
  schemaVersion: 1
  generatedAt: string
  generatedByUserId: string
  scope: 'mine' | 'team'
  teamId: string | null
  filters: { from: string | null; to: string | null; mutationsOnly: boolean }
  selection: {
    semantics: 'matching-sessions-complete-chains' | 'explicit-sessions-complete-chains'
    sessionCount: number
    agentEventCount: number
    resourceEventCount: number
  }
  sessions: {
    sessionId: string
    title: string
    ownerUserId: string | null
    actors: string[]
    firstEventAt: string | null
    lastEventAt: string | null
    integrity: AgentComplianceIntegrity
    events: AgentJournalEvent[]
  }[]
  resourceEvents: SkillAuditEvent[]
  users: Record<string, AgentAuditUser>
}

function auditQuery(view: 'conversations' | 'events', args: AgentAuditListArgs): string {
  const params = new URLSearchParams({ view })

  if (args.scope) params.set('scope', args.scope)
  if (args.teamId) params.set('teamId', args.teamId)
  if (args.userId) params.set('userId', args.userId)
  if (args.sessionId) params.set('sessionId', args.sessionId)
  if (args.sessionIds?.length) params.set('sessionIds', args.sessionIds.join(','))
  if (args.mutationsOnly) params.set('mutationsOnly', 'true')
  if (args.from) params.set('from', args.from)
  if (args.to) params.set('to', args.to)
  if (args.cursor) params.set('cursor', args.cursor)

  return `/agent-journal?${params.toString()}`
}

export async function listJournalConversations(
  args: AgentAuditListArgs,
): Promise<AgentAuditConversationsPage> {
  return callJson<AgentAuditConversationsPage>('GET', auditQuery('conversations', args))
}

export async function listJournalEvents(args: AgentAuditListArgs): Promise<AgentAuditEventsPage> {
  return callJson<AgentAuditEventsPage>('GET', auditQuery('events', args))
}

export async function getComplianceExport(
  args: AgentAuditListArgs,
): Promise<AgentComplianceExportBundle> {
  const query = auditQuery('events', args).replace('/agent-journal?', '/agent-journal/export?')

  return callJson<AgentComplianceExportBundle>('GET', query)
}
