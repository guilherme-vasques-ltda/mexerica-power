import { createContext } from 'react'

import type { ProjectWork } from './projectWork'

/** The project around a chat. */
export const StartedWorkContext = createContext<{
  teamId: string
  nodes: readonly ProjectWork[]
  onOpen: (id: string) => void
  /** Finds it in the tree, where the tree is in sight beside the chat. */
  onShow?: (id: string) => void
} | null>(null)
