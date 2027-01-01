// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { externalLinks, privateAppTask } from '@/mexerica/internal-audience'
import { withTimeout } from '@/mexerica/scheduled-gate/reads/failure'

import { attributionEvents } from './attribution-db'
import { controls, preferences } from './controls'
import { resolveRecordsProvider } from './records-wire'

import type { ControlViewer, MemoryHistoryItem } from './types-records'

type Window = NonNullable<MemoryHistoryItem['consultationWindow']>
type Correction = Window & { revision: number }
type RecordedConsultation = {
  _id: { sessionId: string; revision: number }
  at: Date
  reviewed: boolean
}
type Consultation = { sessionId: string; title: string; at: string; reviewed: boolean }
const CONSULTATIONS_TIMEOUT_MS = 1500

function fetchSignal({ from, until }: Window) {
  return { signal: 'fetch_log' as const, at: { $gt: from, $lt: until } }
}

function evidence(viewer: ControlViewer) {
  return {
    v: 1 as const,
    provider: 'native',
    scope: 'personal' as const,
    teamId: viewer.teamId,
    userId: viewer.userId,
    memoryId: viewer.memoryId.toLowerCase(),
  }
}

async function privateConversations(viewer: ControlViewer, ids: string[]) {
  if (!ids.length) return new Map<string, string>()
  const links = await externalLinks(ids)
  const rooms = await agentConversations()
    .find(
      readableConversationScope(
        { sessionId: { $in: ids }, userId: viewer.userId, generalAccess: 'none' },
        viewer.userId,
        viewer.teamId,
      ),
      {
        projection: {
          sessionId: 1,
          title: 1,
          userId: 1,
          teamId: 1,
          kind: 1,
          avatar: 1,
          public: 1,
          archivedAt: 1,
          external: 1,
          webhookId: 1,
          guestAgentIds: 1,
          'metadata.source': 1,
          generalAccess: 1,
          participantIds: 1,
          botTopicOf: 1,
          parentSessionId: 1,
          delegation: 1,
          originChannelIds: 1,
        },
        maxTimeMS: 500,
      },
    )
    .toArray()

  return new Map(
    rooms
      .filter((room) => privateAppTask(room, { ...viewer, sessionId: room.sessionId }, links))
      .map((room) => [room.sessionId, (room.title || '').trim()]),
  )
}

async function recordedConsultations(
  viewer: ControlViewer,
  corrections: Correction[],
  excluded: string[],
) {
  // Only the fetch signal itself proves a consultation and supplies its recorded time.
  // A derived tier, last write, or other signal is insufficient.
  const rows = await attributionEvents()
    .aggregate<RecordedConsultation>(
      [
        {
          $match: {
            ...evidence(viewer),
            conversationId: { $nin: excluded },
            $or: corrections.map((window) => ({ signals: { $elemMatch: fetchSignal(window) } })),
          },
        },
        { $unwind: '$signals' },
        { $match: { 'signals.signal': 'fetch_log', 'signals.at': { $type: 'date' } } },
        {
          $set: {
            correction: {
              $switch: {
                branches: corrections.map(({ from, until, revision }) => ({
                  case: { $and: [{ $gt: ['$signals.at', from] }, { $lt: ['$signals.at', until] }] },
                  // eslint-disable-next-line unicorn/no-thenable -- MongoDB's $switch requires this key.
                  then: revision,
                })),
                default: null,
              },
            },
          },
        },
        { $match: { correction: { $ne: null } } },
        {
          $group: {
            _id: { sessionId: '$conversationId', revision: '$correction' },
            at: { $max: '$signals.at' },
            reviewed: { $max: { $in: ['$correction', { $ifNull: ['$reviewedCorrections', []] }] } },
          },
        },
        { $sort: { at: -1, '_id.sessionId': 1 } },
      ],
      { maxTimeMS: 500 },
    )
    .toArray()
  const titles = await privateConversations(viewer, [
    ...new Set(rows.map(({ _id }) => _id.sessionId)),
  ])
  const history = new Map<number, Consultation[]>()

  for (const {
    _id: { revision, sessionId },
    at,
    reviewed,
  } of rows) {
    const title = titles.get(sessionId)

    if (title === undefined) continue
    const list = history.get(revision) ?? []

    list.push({ sessionId, title, at: at.toISOString(), reviewed })
    history.set(revision, list)
  }

  return history
}

const usesNativeHistory = (viewer: ControlViewer) =>
  viewer.scope === 'personal' && resolveRecordsProvider()?.providerId === 'native'

export async function readCorrectionHistory(viewer: ControlViewer) {
  const versions = await controls().history(viewer)
  const history = versions.map(({ consultationWindow: _window, ...version }) => version)
  const corrections = versions.flatMap(({ consultationWindow, revision }) =>
    consultationWindow ? [{ ...consultationWindow, revision }] : [],
  )

  if (!usesNativeHistory(viewer) || !corrections.length) return { history }
  try {
    const matches = await withTimeout(
      preferences(viewer).then((settings) =>
        settings.paused
          ? new Map<number, Consultation[]>()
          : recordedConsultations(viewer, corrections, [
              ...settings.ignoredSources,
              ...settings.temporaryTasks,
            ]),
      ),
      CONSULTATIONS_TIMEOUT_MS,
    )

    return {
      history: history.map((version) => {
        const consultations = matches.get(version.revision)

        return consultations ? { ...version, consultations } : version
      }),
    }
  } catch (error) {
    logError('memory.correction_consultations_unavailable', error)

    return { history, consultationsUnavailable: true }
  }
}

const missingConsultation = () => new AppError(404, 'not_found', 'Consultation unavailable')

export async function reviewCorrectionConsultation(
  viewer: ControlViewer,
  revision: number,
  sessionId: string,
) {
  if (!usesNativeHistory(viewer)) throw missingConsultation()
  const versions = await controls().history(viewer)
  const window = versions.find((row) => row.revision === revision)?.consultationWindow

  if (!window) throw missingConsultation()
  const settings = await preferences(viewer)

  if (
    settings.paused ||
    settings.ignoredSources.includes(sessionId) ||
    settings.temporaryTasks.includes(sessionId) ||
    !(await privateConversations(viewer, [sessionId])).has(sessionId)
  )
    throw missingConsultation()
  const result = await attributionEvents().updateMany(
    {
      ...evidence(viewer),
      conversationId: sessionId,
      signals: { $elemMatch: fetchSignal(window) },
    },
    { $addToSet: { reviewedCorrections: revision } },
  )

  if (!result.matchedCount) throw missingConsultation()
}
