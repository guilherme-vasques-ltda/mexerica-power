// The reads behind the BERGA brief, each checking its source again as the webhook or wake
// would now: Trigger, account and credential, the pull request's conversation and access, the
// Tasks and decisions the person can see.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { resolveConversationAccessList } from '@/lib/agent/devices/conversation-computer'
import { resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { db } from '@/lib/db'
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { personalAreaEnabled } from '@/mexerica/area-preferences/store'
import { personalNotesEnabled } from '@/mexerica/personal-notes/availability'
import { ownerKey } from '@/mexerica/personal-notes/store'
import { silencedUntilOf } from '@/mexerica/silence/store'
import { personalCredentials } from '@/models'

import {
  buildRecentMeetingNotesRecap,
  MAX_PAST_NOTES,
  MAX_SOURCE_LENGTH,
} from './brief-meeting-prep'
import { taskChangeKey, taskSetKey } from './brief-content'
import { DAY } from './brief-policy'
import { filterOf, readRuleTriggers } from './brief-rule-triggers'
import { readDirectorDraft } from './director-brief'

import type { PreMeetingPrep } from './brief-meeting-prep'
import type { BriefPreferences } from './brief-policy'
import type { BriefScope, BriefSignal } from './brief-store'
import type {
  BergaBrief,
  BriefDeps,
  BriefSourceState,
  Decisions,
  TaskCounts,
  TriggerCheck,
} from './brief-types'
import type { ComposioTriggerEvent } from '@/lib/composio-triggers'

const CALENDAR_SOON: ComposioTriggerEvent = 'google-calendar.event_starting_soon'
const MAIL_NEW: ComposioTriggerEvent = 'gmail.new_message'

const ownedConversation = (scope: BriefScope) => ({
  ...withoutHiddenSessions(),
  teamId: scope.teamId,
  userId: scope.userId,
  archivedAt: { $exists: false },
})

/**
 * Where a card may lead: the person's own active conversation in this team, private to the
 * workspace (no Slack record, no group chat).
 */
const privateTarget = (scope: BriefScope) => ({
  ...ownedConversation(scope),
  external: { $exists: false },
  kind: { $ne: 'channel' as const },
})

/** The Trigger that produced a card, as the webhook would check it now. */
async function checkTrigger(signal: BriefSignal, scope: BriefScope): Promise<TriggerCheck> {
  if (!signal.triggerId || !ObjectId.isValid(signal.triggerId)) return null
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(signal.triggerId),
    userId: scope.userId,
    teamId: scope.teamId,
    triggerType: 'composio',
  })
  const binding = trigger?.composio

  // The same account through the same credential: a reconnection does not revive old cards.
  if (
    !trigger ||
    !binding ||
    binding.connectedAccountId !== signal.connectedAccountId ||
    binding.credentialId !== signal.credentialId
  )
    return null
  const credential = ObjectId.isValid(binding.credentialId)
    ? await personalCredentials().findOne(
        {
          _id: new ObjectId(binding.credentialId),
          userId: scope.userId,
          teamId: scope.teamId,
          composioAccountId: binding.connectedAccountId,
        },
        { projection: { _id: 1 } },
      )
    : null

  if (!credential) return null

  return {
    status: trigger.enabled && binding.triggerInstanceId ? 'ok' : 'paused',
    name: trigger.name,
    configRevision: trigger.configRevision ?? 0,
    filter: filterOf(binding),
  }
}

/** The pull request a card is about, as its conversation's owner may still read it. */
async function readGitResource(signal: BriefSignal, scope: BriefScope) {
  if (!signal.sessionId || !signal.resourceKey) return null
  const conversation = await agentConversations().findOne({
    sessionId: signal.sessionId,
    ...privateTarget(scope),
  })
  const resource = conversation?.linkedResources?.find((entry) => entry.key === signal.resourceKey)

  if (!conversation || !resource || !(await resourceCredentialAllowed(conversation, resource)))
    return null

  return resource
}

async function readOwnSessions(scope: BriefScope, sessionIds: string[]) {
  if (sessionIds.length === 0) return new Set<string>()
  const found = await agentConversations()
    .find(
      { sessionId: { $in: sessionIds }, ...privateTarget(scope) },
      { projection: { sessionId: 1 } },
    )
    .toArray()

  return new Set(found.map((conversation) => conversation.sessionId))
}

/** Tasks the person can see in the team: their own and the ones they take part in. */
async function countTasks(scope: BriefScope, now: Date): Promise<TaskCounts> {
  const candidates = await agentConversations()
    .find({
      ...withoutHiddenSessions(),
      teamId: scope.teamId,
      archivedAt: { $exists: false },
      [`memberArchivedAt.${scope.userId}`]: { $exists: false },
      $or: [{ userId: scope.userId }, { participantIds: scope.userId }],
      'taskReport.at': { $gte: new Date(now.getTime() - 7 * DAY) },
    })
    .sort({ 'taskReport.at': -1 })
    .limit(200)
    .toArray()
  const access = await resolveConversationAccessList(candidates, scope.userId)
  const counts: TaskCounts = { waiting: 0, blocked: 0, failed: 0, ready: 0, done: 0 }
  const keys: string[] = []
  const recent = now.getTime() - DAY
  const rank = { blocked: 0, failed: 1, waiting: 2, ready: 3, done: 4 } as const
  let first: { sessionId: string; status: keyof typeof rank } | undefined

  // Newest first, so a tie in rank keeps the latest report.
  candidates.forEach((conversation, index) => {
    const report = conversation.taskReport

    if (!report || !access[index]) return
    if ((report.status === 'ready' || report.status === 'done') && report.at.getTime() < recent)
      return
    counts[report.status]++
    keys.push(taskChangeKey(conversation.sessionId, report))
    if (!first || rank[report.status] < rank[first.status])
      first = { sessionId: conversation.sessionId, status: report.status }
  })

  counts.changeKey = taskSetKey(keys)

  return first ? { ...counts, sessionId: first.sessionId } : counts
}

/** Open decision cards the owner has to answer, snoozed ones aside. Never cut by the cadence. */
async function countDecisions(scope: BriefScope, now: Date): Promise<Decisions> {
  const conversations = await agentConversations()
    .find(
      { ...ownedConversation(scope), 'inputRequests.0': { $exists: true } },
      { projection: { sessionId: 1, inputRequests: 1 } },
    )
    .limit(200)
    .toArray()
  let count = 0
  let oldest: { at: Date; sessionId: string } | undefined
  let latest: Date | undefined

  for (const conversation of conversations) {
    for (const request of conversation.inputRequests ?? []) {
      if (request.snoozedUntil && request.snoozedUntil > now) continue
      count++
      const at = new Date(request.askedAt)

      if (!oldest || at < oldest.at) oldest = { at, sessionId: conversation.sessionId }
      if (!latest || at > latest) latest = at
    }
  }

  return {
    count,
    ...(oldest ? { sessionId: oldest.sessionId } : {}),
    ...(latest ? { latest } : {}),
  }
}

async function triggerSourceState(
  scope: BriefScope,
  event: ComposioTriggerEvent,
): Promise<BriefSourceState> {
  const triggers = await agentTriggers()
    .find(
      {
        userId: scope.userId,
        teamId: scope.teamId,
        triggerType: 'composio',
        'composio.event': event,
      },
      { projection: { enabled: 1, 'composio.triggerInstanceId': 1 } },
    )
    .limit(50)
    .toArray()

  if (triggers.some((trigger) => trigger.enabled && trigger.composio?.triggerInstanceId))
    return 'watching'

  return triggers.length ? 'paused' : 'no_trigger'
}

async function readSources(
  scope: BriefScope,
  preferences: BriefPreferences,
): Promise<BergaBrief['sources']> {
  const triggered = async (on: boolean, event: ComposioTriggerEvent): Promise<BriefSourceState> =>
    on ? triggerSourceState(scope, event) : 'off'
  const linked = async (): Promise<BriefSourceState> => {
    if (!preferences.git) return 'off'
    const found = await agentConversations().findOne(
      { ...ownedConversation(scope), 'linkedResources.provider': 'github' },
      { projection: { _id: 1 } },
    )

    return found ? 'watching' : 'no_links'
  }
  const [calendar, email, git] = await Promise.all([
    triggered(preferences.calendar, CALENDAR_SOON),
    triggered(preferences.email, MAIL_NEW),
    linked(),
  ])

  return { calendar, email, git }
}

async function readMeetingPrep(scope: BriefScope, meetingTitle: string): Promise<PreMeetingPrep> {
  const server = config.auth.publicBaseUrl
  const allowed = async () =>
    personalNotesEnabled(scope) && (await personalAreaEnabled(scope, 'notes'))

  if (!server || !meetingTitle.trim() || !(await allowed())) return { bullets: [] }
  const owner = ownerKey({ server, teamId: scope.teamId, userId: scope.userId })
  const rows = await db()
    .collection<{
      noteId: string
      title: string
      body: string
      updatedAt: Date
    }>('mexerica_personal_notes_v1')
    .find(
      { owner, category: 'meetings', archived: { $ne: true } },
      { projection: { _id: 0, noteId: 1, title: 1, body: 1, updatedAt: 1 } },
    )
    .sort({ updatedAt: -1 })
    .limit(MAX_PAST_NOTES)
    .toArray()

  if (!(await allowed())) return { bullets: [] }

  return buildRecentMeetingNotesRecap(
    rows.map((row) => ({
      id: row.noteId,
      title: row.title,
      body: row.body.slice(0, MAX_SOURCE_LENGTH),
      updatedAt:
        row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
    })),
    meetingTitle,
  )
}

export const defaultDeps: BriefDeps = {
  trigger: checkTrigger,
  ruleTriggers: readRuleTriggers,
  gitResource: readGitResource,
  ownSessions: readOwnSessions,
  tasks: countTasks,
  decisions: countDecisions,
  sources: readSources,
  director: readDirectorDraft,
  silencedUntil: silencedUntilOf,
  meetingPrep: readMeetingPrep,
}
