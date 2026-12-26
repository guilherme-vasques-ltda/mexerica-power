// The Director's lessons: listed, taught, edited and removed by the owner, in the window or by
// talking to Berga in the private chat. Every change is logged; edits and removals keep the
// previous text in the answer so the owner sees what changed.
import { randomUUID } from 'node:crypto'

import { preferenceLabel, preferenceOf } from './director-preference'
import { AppError } from '@/lib/errors'

import {
  applyLessonEdit,
  lessonView,
  MAX_LESSONS,
  parseLessonDraft,
  parseLessonEdit,
} from './director-lessons-policy'
import {
  appendDirectorLog,
  directorKey,
  directorLog,
  directors,
  ensureDirector,
} from './director-store'

import type { DirectorLesson } from './director-store'
import type { Scope } from './proposal-store'

type Via = DirectorLesson['via']

const notFound = () => new AppError(404, 'not_found', 'Lesson not found.')

const note = (action: string, lesson: DirectorLesson) => {
  const tags = [
    lesson.scope,
    ...(lesson.confidence ? [lesson.confidence] : []),
    ...(lesson.confounded ? ['confounded'] : []),
  ].join(', ')

  return `${action} [${tags}]`
}

const invalidate = { $inc: { revision: 1 }, $unset: { wakeLeaseId: '' as const } }

// Old versions recorded whole lessons without an id. Scrub only their free text for this owner.
const redactOldNotes = (scope: Scope) =>
  directorLog().updateMany(
    { ...directorKey(scope), kind: 'lesson', note: { $regex: '"' } },
    { $set: { note: '[…]' } },
  )

export async function listDirectorLessons(scope: Scope, now = new Date()) {
  const doc = await ensureDirector(scope, now)

  return { lessons: (doc.lessons ?? []).map(lessonView) }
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
    { ...invalidate, $push: { lessons: lesson }, $set: { updatedAt: now } },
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
) {
  const edit = parseLessonEdit(input)
  const doc = await ensureDirector(scope, now)
  const before = doc.lessons?.find((lesson) => lesson.id === id)

  if (!before) throw notFound()
  if (before.preference && edit.meaning && preferenceOf(edit.meaning))
    edit.meaning = preferenceLabel(edit.meaning)
  const lesson = applyLessonEdit(before, edit, now)

  if (before.preference) {
    const choice = preferenceOf(lesson.meaning)

    if (
      choice?.key === before.preference.key &&
      lesson.scope === before.scope &&
      lesson.projectId === before.projectId
    )
      lesson.preference = { ...before.preference, value: choice.value }
    else delete lesson.preference
  }
  const updated = await directors().updateOne(
    { ...directorKey(scope), lessons: { $elemMatch: { id, updatedAt: before.updatedAt } } },
    { ...invalidate, $set: { 'lessons.$': lesson, updatedAt: now } },
  )

  if (!updated.modifiedCount) throw notFound()
  await redactOldNotes(scope)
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

export async function removeDirectorLesson(scope: Scope, id: string, via: Via, now = new Date()) {
  const doc = await ensureDirector(scope, now)
  const before = doc.lessons?.find((lesson) => lesson.id === id)

  if (!before) throw notFound()
  const removed = await directors().updateOne(
    { ...directorKey(scope), lessons: { $elemMatch: { id, updatedAt: before.updatedAt } } },
    { ...invalidate, $pull: { lessons: { id } }, $set: { updatedAt: now } },
  )

  if (!removed.modifiedCount) throw notFound()
  await redactOldNotes(scope)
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
