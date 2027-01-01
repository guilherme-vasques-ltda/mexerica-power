import { request } from '../client.ts'

import {
  parseDirectorLessonAnswer,
  parseDirectorLessons,
  parseDirectorLog,
  parseDirectorView,
} from './parse-director.ts'

import type {
  DirectorLessonInput,
  DirectorLessonPatch,
  DirectorSettingsPatch,
} from './director-types.ts'

export const readDirector = async (teamId: string) =>
  parseDirectorView(await request(teamId, { kind: 'director' }))

/** Saves with the revision the window shows; an older one comes back as 409. */
export const saveDirector = async (teamId: string, settings: DirectorSettingsPatch) =>
  parseDirectorView(await request(teamId, { kind: 'directorSetSettings', settings }))

export const wakeDirector = async (teamId: string, wake: 'now' | 'sweep', locale?: string) =>
  parseDirectorView(
    await request(teamId, { kind: 'directorWake', wake, ...(locale ? { locale } : {}) }),
  )

export const resetDirector = async (teamId: string) =>
  parseDirectorView(await request(teamId, { kind: 'directorReset' }))

export const readDirectorLog = async (teamId: string) =>
  parseDirectorLog(await request(teamId, { kind: 'directorLog' }))

export const readDirectorLessons = async (teamId: string) =>
  parseDirectorLessons(await request(teamId, { kind: 'directorLessons' }))

export const addDirectorLesson = async (teamId: string, lesson: DirectorLessonInput) =>
  parseDirectorLessonAnswer(await request(teamId, { kind: 'directorAddLesson', lesson }))

export const editDirectorLesson = async (
  teamId: string,
  id: string,
  lesson: DirectorLessonPatch,
  expected?: string,
) =>
  parseDirectorLessonAnswer(
    await request(teamId, { kind: 'directorEditLesson', id, lesson, expected }),
  )

export const removeDirectorLesson = (teamId: string, id: string, expected?: string) =>
  request(teamId, { kind: 'directorRemoveLesson', id, expected })
