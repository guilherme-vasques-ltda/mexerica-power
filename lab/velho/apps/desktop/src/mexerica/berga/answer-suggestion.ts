import { clockLabel } from '../clock-format/preference.ts'

import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'

/** The day an earlier answer was given, always with its date, also when it was today. */
export const saidOn = (at: string) =>
  clockLabel(new Date(at), { day: 'numeric', month: 'short', year: 'numeric' })

/** A plain preference is all the server ever suggests an answer to; it has the last word. */
export const maySuggestAnswer = (request: AgentInputRequest, conversation: AgentConversation) =>
  request.category === 'preference' &&
  !request.mexericaConnect &&
  !request.mexericaSettings &&
  !conversation.readOnly &&
  typeof window.api?.agentAnswerSuggestion === 'function'
