import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { bergaRequests, LIMITS, requestView } from './dispatch-store'

import type { BergaRequestView, BergaScope } from './dispatch-store'

type ConversationScope = BergaScope & { sessionId: string }
const OPEN_WORK_LIMIT = LIMITS.openRequests + LIMITS.parkedRequests

export async function assertMember(scope: BergaScope) {
  if (!(await getTeamMembership(scope.userId, scope.teamId)))
    throw new AppError(403, 'berga_forbidden', 'You are not a member of this team.')
}

/** The person's own requests in this team, newest first, without prompts or results. */
export async function listBergaRequests(
  scope: BergaScope,
  opts: { model?: boolean } = {},
): Promise<BergaRequestView[]> {
  await assertMember(scope)
  const docs = await bergaRequests()
    .find({ userId: scope.userId, teamId: scope.teamId })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return docs.map((doc) => requestView(doc, opts.model ? 'model' : 'person'))
}

function conversationWorkFilter({ userId, teamId, sessionId }: ConversationScope) {
  return {
    userId,
    teamId,
    $or: [
      { originSessionId: sessionId },
      {
        $or: [
          { originSessionId: '' },
          { originSessionId: { $exists: false } },
          { originSessionId: { $type: 'null' as const } },
        ],
        originChannelId: { $exists: false },
      },
    ],
  }
}

export async function listBergaOpenWork(scope: ConversationScope) {
  await assertMember(scope)
  const docs = await bergaRequests()
    .find(
      { ...conversationWorkFilter(scope), status: 'running' },
      {
        projection: {
          originSessionId: 1,
          status: 1,
          title: 1,
          pausedAt: 1,
          'steps.title': 1,
          'steps.status': 1,
        },
      },
    )
    .sort({ createdAt: -1, _id: -1 })
    .limit(OPEN_WORK_LIMIT + 1)
    .toArray()

  return {
    requests: docs.slice(0, OPEN_WORK_LIMIT).map((doc) => ({
      id: doc._id,
      originSessionId: doc.originSessionId,
      title: doc.title,
      status: doc.status,
      paused: Boolean(doc.pausedAt),
      steps: doc.steps.map(({ title, status }) => ({ title, status })),
    })),
    more: docs.length > OPEN_WORK_LIMIT,
  }
}

export async function listBergaOverviewRequests(scope: ConversationScope) {
  const open = await listBergaOpenWork(scope)
  const recent = await listBergaRequests(scope, { model: true })
  const current = new Map(recent.map((request) => [request.id, request]))
  const missing = open.requests.filter(({ id }) => !current.has(id)).map(({ id }) => id)

  if (missing.length) {
    const confirmed = await bergaRequests()
      .find({ ...conversationWorkFilter(scope), _id: { $in: missing } })
      .toArray()

    if (confirmed.length !== missing.length) {
      throw new AppError(
        409,
        'berga_overview_changed',
        'Could not confirm the request list. Check it again before retrying any work.',
      )
    }
    for (const doc of confirmed) current.set(doc._id, requestView(doc, 'model'))
  }
  const candidates = open.requests.flatMap(({ id }) => current.get(id) ?? [])
  const ordered = [
    ...candidates.filter(({ status }) => status === 'running'),
    ...candidates.filter(({ status }) => status !== 'running'),
    ...recent,
  ]
  const requests = [...new Map(ordered.map((request) => [request.id, request])).values()]

  return { requests, more: open.more }
}
