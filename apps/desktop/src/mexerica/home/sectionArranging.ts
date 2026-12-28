import { createContext, useContext } from 'react'

export type SectionPlace = {
  canMoveUp: boolean
  canMoveDown: boolean
  move: (step: -1 | 1) => void
}

/** Where a section of the Bots list sits; null while there is nothing to reorder it among. */
export const SectionPlaceContext = createContext<SectionPlace | null>(null)

export const useSectionPlace = () => useContext(SectionPlaceContext)

/** Put on a section's title row: the whole section is dragged by it. */
export function useSectionHandle() {
  return useSectionPlace() ? { draggable: true, 'data-section-handle': '' } : {}
}
