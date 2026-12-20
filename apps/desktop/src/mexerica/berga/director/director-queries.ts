import { queryOptions } from '@tanstack/react-query'

import { bergaKeys } from '../queries'

import { readDirector, readDirectorLessons, readDirectorLog } from './director-client'

export const directorKeys = {
  view: (teamId: string, userId: string) => [...bergaKeys.all(teamId, userId), 'director'] as const,
  log: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'director', 'log'] as const,
  lessons: (teamId: string, userId: string) =>
    [...bergaKeys.all(teamId, userId), 'director', 'lessons'] as const,
}

export const directorQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: directorKeys.view(teamId, userId),
    queryFn: () => readDirector(teamId),
    refetchInterval: 60_000,
    retry: false,
  })

export const directorLogQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: directorKeys.log(teamId, userId),
    queryFn: () => readDirectorLog(teamId),
    refetchInterval: 60_000,
    retry: false,
  })

export const directorLessonsQuery = (teamId: string, userId: string) =>
  queryOptions({
    queryKey: directorKeys.lessons(teamId, userId),
    queryFn: () => readDirectorLessons(teamId),
    retry: false,
  })
