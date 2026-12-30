import { createContext } from 'react'

export const SpecialistDraft = createContext<
  ((sessionId: string, teamId: string, text: string) => void) | undefined
>(undefined)
