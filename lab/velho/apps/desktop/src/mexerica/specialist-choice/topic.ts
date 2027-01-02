import { queryOptions } from '@tanstack/react-query'

import { locale, t } from '../../i18n'
import { BergaError, request } from '../berga/client'
import { bergaKeys } from '../berga/queries'

import type { TopicChoice, TopicReason, TopicSuggestion, TopicView } from './topic-contract'

const reasons: Record<TopicReason, () => string> = {
  sales: () => t('Their role covers sales and negotiation.'),
  scheduling: () => t('Their role covers scheduling.'),
  billing: () => t('Their role covers billing.'),
}

export const topicReason = (reason: TopicReason) => reasons[reason]()

function isSuggestion(value: unknown): value is TopicSuggestion {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<TopicSuggestion>

  return (
    typeof item.id === 'string' &&
    typeof item.botId === 'string' &&
    typeof item.name === 'string' &&
    typeof item.excerpt === 'string' &&
    typeof item.consultationAvailable === 'boolean' &&
    typeof item.reason === 'string' &&
    Object.hasOwn(reasons, item.reason)
  )
}

async function readTopic(teamId: string, sessionId: string): Promise<TopicView> {
  try {
    const value = (await request(teamId, {
      kind: 'specialistView',
      sessionId,
      locale,
    })) as TopicView | null

    if (value?.answered === true) return { answered: true }

    return isSuggestion(value?.suggestion) ? { suggestion: value.suggestion } : {}
  } catch (error) {
    // An earlier server, or one with suggestions turned off.
    if (error instanceof BergaError && error.status === 404) return {}
    throw error
  }
}

export const topicQuery = (
  teamId: string,
  userId: string,
  sessionId: string,
  revision: string | undefined,
) =>
  queryOptions({
    queryKey: [...bergaKeys.all(teamId, userId), 'specialist', sessionId, revision ?? ''],
    queryFn: () => readTopic(teamId, sessionId),
    enabled: Boolean(revision),
    retry: false,
  })

export const answerTopic = (teamId: string, sessionId: string, choice: TopicChoice) =>
  request(teamId, { kind: 'specialistAnswer', sessionId, locale, choice })

export function suggestionError(code: string | undefined) {
  switch (code) {
    case 'specialist_suggestion_changed':
      return t('This suggestion is no longer available.')
    case 'specialist_excerpt_invalid':
      return t('Remove links, account details and passwords from the text.')
    case 'specialist_unconfirmed':
      return t('Keep the text as it is and try again. It will not be sent twice.')
    case 'berga_requests_limit':
      return t('You have too many requests in progress. Wait for one to finish or stop one.')
    case undefined:
    default:
      return t('Check your connection and try again.')
  }
}
