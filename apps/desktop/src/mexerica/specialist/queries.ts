import { queryOptions } from '@tanstack/react-query'

import { locale } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { BergaError, request } from '../berga/client'

import type { SpecialistChoice, SpecialistSuggestion, SpecialistView } from './contract'

function isSuggestion(value: unknown): value is SpecialistSuggestion {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<SpecialistSuggestion>

  return (
    typeof item.id === 'string' &&
    typeof item.botId === 'string' &&
    typeof item.name === 'string' &&
    typeof item.excerpt === 'string' &&
    typeof item.consultationAvailable === 'boolean' &&
    (item.reason === 'sales' || item.reason === 'scheduling' || item.reason === 'billing')
  )
}

async function readSpecialist(teamId: string, sessionId: string): Promise<SpecialistView> {
  try {
    const value = (await request(teamId, {
      kind: 'specialistView',
      sessionId,
      locale,
    })) as SpecialistView

    return {
      ...(isSuggestion(value?.suggestion) ? { suggestion: value.suggestion } : {}),
      ...(typeof value?.origin?.sessionId === 'string' && typeof value.origin.name === 'string'
        ? { origin: value.origin }
        : {}),
      ...(typeof value?.destinationId === 'string' ? { destinationId: value.destinationId } : {}),
    }
  } catch (error) {
    if (error instanceof BergaError && error.status === 404) return {}
    throw error
  }
}

export function specialistQuery(
  teamId: string,
  userId: string,
  sessionId: string,
  revision: string,
) {
  return queryOptions({
    queryKey: [...queryKeys.team(teamId), 'specialist', userId, sessionId, revision],
    queryFn: () => readSpecialist(teamId, sessionId),
  })
}

export async function answerSpecialist(
  teamId: string,
  sessionId: string,
  choice: SpecialistChoice,
) {
  const result = (await request(teamId, {
    kind: 'specialistAnswer',
    sessionId,
    locale,
    choice,
  })) as SpecialistView

  return typeof result?.destinationId === 'string' ? result.destinationId : undefined
}
