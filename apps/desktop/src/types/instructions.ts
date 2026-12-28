// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ResponseStyle } from '../../shared/mexerica/response-style'

export type InstructionScope = 'team' | 'personal'

export type Instruction = {
  id: string
  scope: InstructionScope
  title: string
  content: string
  enabled: boolean
  createdAt: string
  updatedAt: string
  createdBy: string
  updatedBy: string
}

export type InstructionLimits = {
  titleChars: number
  contentChars: number
  snippetsPerScope: number
  totalContentCharsPerScope: number
}

export type InstructionListing = {
  team: Instruction[]
  personal: Instruction[]
  canManageTeam: boolean
  limits: InstructionLimits
  /** Absent when the server predates the team response style. */
  responseStyle?: ResponseStyle
}

export type CreateInstructionInput = {
  scope: InstructionScope
  title: string
  content: string
  enabled?: boolean
}

export type UpdateInstructionInput = {
  title?: string
  content?: string
  enabled?: boolean
}

export type InstructionContext = {
  sessionId: string
  scope: 'group' | 'berga'
  title: string
  text: string
}

export type InstructionContextEdit = Omit<InstructionContext, 'title'> & { previous: string }

export type ContextPolicy = {
  memory: boolean
  teamInstructions: boolean
  personalInstructions: boolean
}
export type ContextChange = { field: keyof ContextPolicy; enabled: boolean }
