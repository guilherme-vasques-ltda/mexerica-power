// The Director's lessons: listed, taught, edited and removed by the owner, in the window or by
// talking to Berga in the private chat. Every change is logged; edits and removals keep the
// previous text in the answer so the owner sees what changed.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'

import {
  applyLessonEdit,
  lessonView,
  MAX_LESSONS,
  parseLessonDraft,
  parseLessonEdit,
} from './director-lessons-policy'
import { appendDirectorLog, directorKey, directors, ensureDirector } from './director-store'

import type { DirectorLesson } from './director-store'
import type { Scope } from './proposal-store'

type Via = DirectorLesson['via']

const notFound = () => new AppError(404, 'not_found', 'Lesson not found.')

const note = (action: string, lesson: DirectorLesson) => {
  if (lesson.councilSource) return `${action} [${lesson.scope}] Council`
  const tags = [
    lesson.scope,
    ...(lesson.confidence ? [lesson.confidence] : []),
    ...(lesson.confounded ? ['confounded'] : []),
  ].join(', ')

  return `${action} [${tags}] "${lesson.words}" → ${lesson.meaning}`
}

export async function listDirectorLessons(scope: Scope, now = new Date(), via: Via = 'window') {
  const doc = await ensureDirector(scope, now)

  return {
    lessons: (doc.lessons ?? [])
      .filter((item) => via === 'window' || !item.councilSource)
      .map(lessonView),
  }
}

export async function teachDirectorLesson(
  scope: Scope,
  input: unknown,
  via: Via,
  now = new Date(),
) {
  const { evidence, confidence, confounded, ...rest } = parseLessonDraft(input)

  await ensureDirector(scope, now)
  const lesson: DirectorLesson = {
    id: randomUUID(),
    ...rest,
    ...(evidence ? { evidence } : {}),
    ...(confidence ? { confidence } : {}),
    ...(confounded ? { confounded: true } : {}),
    createdAt: now,
    updatedAt: now,
    via,
  }
  const updated = await directors().updateOne(
    { ...directorKey(scope), [`lessons.${String(MAX_LESSONS - 1)}`]: { $exists: false } },
    { $push: { lessons: lesson }, $set: { updatedAt: now } },
  )

  if (!updated.modifiedCount)
    throw new AppError(409, 'berga_director_lessons_full', `Up to ${String(MAX_LESSONS)} lessons.`)
  await appendDirectorLog(scope, {
    at: now,
    kind: 'lesson',
    via,
    looked: 0,
    items: [],
    note: note('+', lesson),
  })

  return { lesson: lessonView(lesson) }
}

export async function editDirectorLesson(
  scope: Scope,
  id: string,
  input: unknown,
  via: Via,
  now = new Date(),
  expected?: string,
) {
  const edit = parseLessonEdit(input)
  const doc = await ensureDirector(scope, now)
  const before = doc.lessons?.find((lesson) => lesson.id === id)

  if (!before) throw notFound()
  if (expected && expected !== before.updatedAt.toISOString()) throw notFound()
  const lesson = applyLessonEdit(before, edit, new Date(Math.max(+now, +before.updatedAt + 1)))

  if (
    before.councilSource &&
    (lesson.scope !== before.scope ||
      lesson.projectId !== before.projectId ||
      lesson.sessionId !== before.sessionId ||
      via !== 'window')
  )
    throw notFound()
  const updated = await directors().updateOne(
    { ...directorKey(scope), lessons: { $elemMatch: { id, updatedAt: before.updatedAt } } },
    { $set: { 'lessons.$': lesson, updatedAt: now } },
  )

  if (!updated.modifiedCount) throw notFound()
  await appendDirectorLog(scope, {
    at: now,
    kind: 'lesson',
    via,
    looked: 0,
    items: [],
    note: `${note('-', before)}\n${note('+', lesson)}`,
  })

  return { lesson: lessonView(lesson), before: lessonView(before) }
}

export async function removeDirectorLesson(
  scope: Scope,
  id: string,
  via: Via,
  now = new Date(),
  expected?: string,
) {
  const doc = await ensureDirector(scope, now)
  const before = doc.lessons?.find((lesson) => lesson.id === id)

  if (!before) throw notFound()
  if (expected && expected !== before.updatedAt.toISOString()) throw notFound()
  const removed = await directors().updateOne(
    { ...directorKey(scope), lessons: { $elemMatch: { id, updatedAt: before.updatedAt } } },
    {
      $pull: { lessons: { id } },
      $set: { updatedAt: now },
    },
  )

  if (!removed.modifiedCount) throw notFound()
  await appendDirectorLog(scope, {
    at: now,
    kind: 'lesson',
    via,
    looked: 0,
    items: [],
    note: note('-', before),
  })

  return { removed: lessonView(before) }
}
