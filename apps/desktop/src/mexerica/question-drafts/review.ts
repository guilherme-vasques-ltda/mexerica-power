import { stripPhotoMarkers } from '../decision-answer-files/photoText.ts'

export type FieldReview = 'notice' | 'confirm' | null
export type ReviewAction = 'click' | 'words' | 'earlier' | 'option'

export const reviewWords = (words = '') => stripPhotoMarkers(words).replace(/\s+/gu, '')

export function reviewAfterEdit(
  current: FieldReview,
  action: ReviewAction | undefined,
  before?: string,
  after?: string,
  changed = false,
): FieldReview {
  if (
    action === 'click' ||
    (action === 'words' && reviewWords(before) !== reviewWords(after)) ||
    (action === 'option' && current === 'notice')
  )
    return null

  return current ?? (action === 'earlier' && changed ? 'notice' : null)
}
