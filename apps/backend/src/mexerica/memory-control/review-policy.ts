type ReviewRestrictions = {
  paused: boolean
  temporaryTasks: string[]
  ignoredSources: string[]
}

export type { ReviewRestrictions }

export function allows(p: ReviewRestrictions, id: string) {
  return !p.paused && !p.temporaryTasks.includes(id) && !p.ignoredSources.includes(id)
}

export const canonicalReviewText = (text: string) =>
  text.trim().replace(/\s+/gu, ' ').toLowerCase().replace(/[.!]$/u, '')
