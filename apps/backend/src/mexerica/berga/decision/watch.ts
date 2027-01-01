import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'
import { sameBoundary } from '../../reserved-bots/boundary'
import { silencedUntilOf } from '../../silence/store'
import { mayInterrupt } from '../brief-policy'
import { readPreferences } from '../brief-store'
import { actionUnavailable } from '../council/policy'
import { accessCouncilDocument } from '../council/access'
import { councils, documentKey, scopeOf } from '../council/store'
import { inFocus, stillVisible } from '../director-gate'
import { readDirector } from '../director-store'
import { towerRows } from '../tower'

import { validWatch, watchDue } from './policy'

import type { Change, Watch } from './policy'
import type { CouncilDocument, CouncilScope } from '../council/types'

export async function taskFor(doc: CouncilDocument, sessionId: string) {
  const scope = scopeOf(doc)

  if (
    !(await stillVisible(scope, [sessionId])).has(sessionId) ||
    !(await sameBoundary(doc.originSessionId, sessionId, { reading: true }))
  )
    return null

  return agentConversations().findOne({ ...scope, sessionId })
}

export async function watchChoices(scope: CouncilScope) {
  const director = await readDirector(scope)
  const { rows } = await towerRows(scope, undefined, true)

  return {
    minutes:
      config.mexericaBergaAutopilot.directorEnabled && director && director.settings.mode !== 'off'
        ? director.settings.intervalMinutes
        : null,
    tasks: rows
      .filter((row) => row.userId === scope.userId)
      .map((row) => ({
        id: row.sessionId,
        title: row.title,
        date: row.lastActiveAt.toISOString(),
        eligible: director ? inFocus(row, director.settings.focus) : false,
      })),
  }
}

export async function schedule(
  doc: CouncilDocument,
  change: Change<'watch'>,
  now: Date,
): Promise<Watch> {
  const director = await readDirector(scopeOf(doc))

  if (
    !validWatch(change, now) ||
    !config.mexericaBergaAutopilot.directorEnabled ||
    !director ||
    director.settings.mode === 'off' ||
    change.minutes !== director.settings.intervalMinutes
  )
    throw actionUnavailable()
  const { condition, minutes, until } = change

  if (condition.kind === 'task') {
    const row = await taskFor(doc, condition.sessionId)

    if (!row || !inFocus(row, director.settings.focus)) throw actionUnavailable()
  }

  return { condition, minutes, since: now, until: new Date(until) }
}

export async function watchState(doc: CouncilDocument, now: Date) {
  const journal = doc.journal
  const watch = journal?.watch

  if (!watch || journal.history[0]?.version !== doc.current.version) return
  if (now >= watch.until) return 'expired'
  if (watch.unavailable) return 'unavailable'
  const scope = scopeOf(doc)
  const director = await readDirector(scope)

  if (
    !config.mexericaBergaAutopilot.directorEnabled ||
    !director ||
    director.settings.mode === 'off' ||
    director.settings.intervalMinutes !== watch.minutes
  )
    return 'paused'
  const { preferences } = await readPreferences(scope)

  if (!mayInterrupt(preferences, now, await silencedUntilOf(scope.userId, now))) return 'paused'

  const row = watch.condition.kind === 'task' ? await taskFor(doc, watch.condition.sessionId) : null

  if (watch.condition.kind === 'task' && !row) {
    // Access is gone. A later re-grant must not reactivate an old reminder.
    await councils().updateOne(
      { ...documentKey(doc), 'journal.sequence': journal.sequence },
      { $set: { 'journal.watch.unavailable': true }, $inc: { 'journal.sequence': 1 } },
    )

    return 'unavailable'
  }
  if (row && !inFocus(row, director.settings.focus)) return 'paused'

  return watch.seenAt || watchDue(watch, now, row?.taskReport) ? 'ready' : 'waiting'
}

// The reminder is one field on the private card. Two devices cannot create two notices.
// The Director checks it on its existing wake, never on a separate timer or model call.
export async function checkDecisionWatches(scope: CouncilScope, now: Date) {
  const active = councils().find(
    {
      ...scope,
      'journal.watch.until': { $gt: now },
      'journal.watch.unavailable': { $ne: true },
      'journal.watch.seenAt': { $exists: false },
    },
    { projection: { _id: 1 } },
  )

  for await (const { _id } of active) {
    try {
      const doc = await accessCouncilDocument(scope, _id)

      if (!doc.journal || (await watchState(doc, now)) !== 'ready') continue
      await councils().updateOne(
        {
          ...documentKey(doc),
          'journal.sequence': doc.journal.sequence,
          'journal.watch.seenAt': { $exists: false },
        },
        { $set: { 'journal.watch.seenAt': now }, $inc: { 'journal.sequence': 1 } },
      )
    } catch {
      logError('mexerica.berga.decision_check_failed', new Error('Decision check unavailable'))
    }
  }
}
