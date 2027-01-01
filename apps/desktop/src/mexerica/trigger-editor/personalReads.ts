import { queryOptions } from '@tanstack/react-query'

import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys.ts'
import { askHome, HomeError } from '../home/client.ts'
import { toast } from '../../components/ui/toast'

import type {
  PersonalDelayMinutes,
  PersonalReadArea,
  PersonalReadOperation,
  PersonalReadScope,
} from './personalReadContract'

export const personalReadAreas = ['notes', 'people', 'tasks'] as const

export const areaLabel = (area: PersonalReadArea) =>
  ({
    notes: t('Notes'),
    people: t('People'),
    tasks: t('My tasks'),
  })[area]

export type PersonalReadContact = {
  id: string
  name: string
  duplicate?: number
  hint?: string
  createdRev: number
  dates: string[]
}
export type PersonalReadOptions = {
  categories: string[]
  lists: { id: string; name: string; createdRev: number | null }[]
  people: PersonalReadContact[]
}
export type PersonalReadHistory = {
  id: string
  at: string
  areas: PersonalReadArea[]
  hasResult?: boolean
  skippedForDelay?: true
  outcome: 'denied' | 'failed' | 'pending' | 'read'
}
export type PersonalReadView = {
  maxDelayMinutes?: PersonalDelayMinutes | null
  protectedMode: boolean
  editorRevision: number
  context: {
    model: string
    automation: string
    bot: string
    destination: string
    basis: string
    areas: PersonalReadArea[]
  } | null
  options: PersonalReadOptions | null
  grants: { area: PersonalReadArea; scope: PersonalReadScope; current: boolean }[]
  history: PersonalReadHistory[]
  limits: { rows: number; input: number; output: number }
}

export type PersonalReadManagement = {
  entries: {
    triggerId: string
    title: string
    grants: { area: PersonalReadArea; current: boolean }[]
  }[]
}

export const personalRead = (teamId: string, request: PersonalReadOperation['request']) =>
  askHome(teamId, { kind: 'personalRoutineReads', request })

export const personalReadKey = (teamId: string) =>
  [...queryKeys.team(teamId), 'personal-routine-reads'] as const

export const personalReadQuery = (teamId: string, triggerId: string) =>
  queryOptions({
    queryKey: [...personalReadKey(teamId), triggerId] as const,
    queryFn: async () => {
      try {
        const capabilities = (await askHome(teamId, { kind: 'capabilities' })) as {
          personalRoutineReads?: unknown
        } | null

        if (capabilities?.personalRoutineReads !== 1) return null

        return (await personalRead(teamId, { action: 'read', triggerId })) as PersonalReadView
      } catch (error) {
        if (error instanceof HomeError && error.status === 404) return null
        throw error
      }
    },
    gcTime: 0,
    retry: false,
  })

export const personalReadManagement = (teamId: string) =>
  queryOptions({
    queryKey: [...personalReadKey(teamId), 'management'] as const,
    queryFn: async () => (await personalRead(teamId, { action: 'list' })) as PersonalReadManagement,
    gcTime: 0,
  })

export function personalReadError(error: unknown) {
  if (error instanceof HomeError && error.status === 409) {
    toast.error(t('Access changed. Review it again.'))

    return
  }
  toast.apiError(t('Could not update read access'), error, {
    fallback: t('Check your connection and try again.'),
  })
}

export function contactLabel({ name, duplicate, hint }: PersonalReadContact) {
  if (!duplicate) return name
  const label = t('{name} · contact {number}', { name, number: duplicate })

  return hint ? `${label} · ${hint}` : label
}

export function scopeCaption(scope: PersonalReadScope, options: PersonalReadOptions | null) {
  if (scope.area === 'notes') {
    if (scope.category === null) return t('All categories')

    return scope.category || t('Uncategorized')
  }
  if (scope.area === 'tasks') {
    if (scope.listId === null) return t('All lists')
    const list = options?.lists.find(({ id }) => id === scope.listId)

    return list ? list.name || t('Inbox') : t('List')
  }
  if (scope.personId === null) return t('All contacts')
  const person = options?.people.find(({ id }) => id === scope.personId)

  return person ? contactLabel(person) : t('Contact')
}

export function fieldCaption(scope: PersonalReadScope) {
  if (scope.area === 'notes') return t('Title, category and full text')
  if (scope.area === 'tasks') return t('Title, due date, priority and list')

  return [
    scope.name && t('Name|person'),
    scope.dateLabel && `${scope.dateLabel} · ${t('Day and month')}`,
  ]
    .filter(Boolean)
    .join(' · ')
}
