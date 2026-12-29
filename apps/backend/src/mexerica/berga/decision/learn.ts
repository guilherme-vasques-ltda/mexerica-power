import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { memoryAllowed } from '../../memory-control/settings'
import { actionUnavailable } from '../council/policy'
import { accessCouncilDocument } from '../council/service'
import { scopeOf } from '../council/store'
import { MAX_LESSONS, parseLessonDraft } from '../director-lessons-policy'
import { directors } from '../director-store'

import { checkedProject } from './share'
import { taskFor } from './watch'

import type { Change } from './policy'
import type { CouncilDocument, CouncilScope } from '../council/types'
import type { DirectorLesson } from '../director-store'
import type { ClientSession } from 'mongodb'

export async function learn(
  doc: CouncilDocument,
  change: Change<'learn'>,
  now: Date,
  session: ClientSession,
) {
  const { words, meaning, observed, factors, target } = change
  const scope = scopeOf(doc)
  const decision = doc.journal?.history[0]

  if (!config.mexericaBergaAutopilot.directorEnabled || !decision?.expected)
    throw actionUnavailable()
  if ('projectId' in target) await checkedProject(scope, target.projectId, target.revision)
  else if (!(await taskFor(doc, target.sessionId))) throw actionUnavailable()

  const evidence = [observed, factors].filter(Boolean).join('\n')
  const draft = parseLessonDraft({
    ...('projectId' in target
      ? { scope: 'project', projectId: target.projectId }
      : { scope: 'task', sessionId: target.sessionId }),
    words,
    meaning,
    evidence,
    confidence: factors ? 'low' : 'medium',
    confounded: Boolean(factors),
  })
  const lesson: DirectorLesson = {
    ...draft,
    id: randomUUID(),
    via: 'window',
    createdAt: now,
    updatedAt: now,
    councilSource: { id: doc._id, version: doc.current.version, recordedAt: decision.recordedAt },
  }
  const result = await directors().updateOne(
    {
      ...scope,
      'settings.mode': { $ne: 'off' },
      [`lessons.${String(MAX_LESSONS - 1)}`]: { $exists: false },
      lessons: {
        $not: {
          $elemMatch: {
            'councilSource.id': doc._id,
            'councilSource.recordedAt': decision.recordedAt,
          },
        },
      },
    },
    { $push: { lessons: lesson }, $set: { updatedAt: now } },
    { session },
  )

  if (!result.modifiedCount) {
    const director = await directors().findOne(scope, { session })

    if ((director?.lessons?.length ?? 0) >= MAX_LESSONS)
      throw new AppError(
        409,
        'berga_director_lessons_full',
        'Review existing Director lessons first.',
      )
    throw actionUnavailable()
  }
}

// Never pass a Council lesson to the Director after its source was superseded or revoked.
async function active(scope: CouncilScope, lesson: DirectorLesson) {
  const source = lesson.councilSource

  if (!source) return true
  try {
    const doc = await accessCouncilDocument(scope, source.id)

    if (
      doc.current.version !== source.version ||
      doc.journal?.history[0]?.recordedAt.getTime() !== source.recordedAt.getTime() ||
      !(await memoryAllowed(scope.userId, scope.teamId, doc.originSessionId))
    )
      return false

    if (lesson.scope === 'task' && lesson.sessionId)
      return Boolean(await taskFor(doc, lesson.sessionId))
    if (lesson.scope === 'project' && lesson.projectId)
      return Boolean(await checkedProject(scope, lesson.projectId))
  } catch {
    return false
  }

  return false
}

export async function activeLessons(scope: CouncilScope, lessons: DirectorLesson[]) {
  const allowed = await Promise.all(lessons.map((lesson) => active(scope, lesson)))

  return lessons.filter((_, index) => allowed[index])
}
