import { bool, optional } from './env'

export function mexericaModerationConfig() {
  const operator = optional('MEXERICA_MODERATION_OPERATOR')
  const reports = bool('MEXERICA_MODERATION_REPORTS', false)
  const publicationReview = bool('MEXERICA_PUBLICATION_REVIEW', false)

  return {
    reports,
    publicationReview,
    privateMode: reports || Boolean(operator),
    operator: operator && /^[a-f0-9]{24}$/u.test(operator) ? operator : undefined,
    linear: {
      apiKey: optional('MEXERICA_MODERATION_LINEAR_API_KEY'),
      teamId: optional('MEXERICA_MODERATION_LINEAR_TEAM_ID'),
    },
  }
}
