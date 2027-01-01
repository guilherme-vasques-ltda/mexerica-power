// Who can answer in the chat of a project's own Agent (MEP-2961): itself, and the Agents cited with
// @. Empty in every other chat.
import { createContext, useContext } from 'react'

import type {
  CitedAnswer,
  CiteMessage,
  ProjectAgent,
} from '../../../shared/mexerica/project-agents'

export type ProjectCast = {
  /** The project's own Agent, as the chat names it. */
  own: ProjectAgent
  agents: ProjectAgent[]
  answers: CitedAnswer[]
  cite: (message: CiteMessage) => Promise<void>
  open: (sessionId: string) => void
}

export const ProjectCastContext = createContext<ProjectCast | null>(null)

export const useProjectCast = () => useContext(ProjectCastContext)
