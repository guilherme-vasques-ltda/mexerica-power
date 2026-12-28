import { normalizeSectionOrder } from '../../views/settings/sectionOrderPresentation.ts'

// A Session id never has a colon, so neither of these can be one.
export const CAPY_BLOCK = 'capy:captains'
export const MINE_BLOCK = 'bots:mine'

export const isSessionBlock = (id: string) => id !== CAPY_BLOCK && id !== MINE_BLOCK

export const defaultBlocks = (sessionIds: readonly string[]) => [
  CAPY_BLOCK,
  ...sessionIds,
  MINE_BLOCK,
]

/**
 * The Bots list's sections as shown. The saved order says where Capy Captains and My Bots sit;
 * the Sessions fill the other places in the order the server keeps, so one reordered on another
 * device shows here too.
 */
export function arrangeBlocks(saved: readonly string[], sessionIds: readonly string[]): string[] {
  let next = 0

  return normalizeSectionOrder(saved, defaultBlocks(sessionIds)).map((id) =>
    isSessionBlock(id) ? sessionIds[next++] : id,
  )
}
