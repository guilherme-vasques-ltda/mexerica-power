export type ElicitationMode = 'form' | 'url'

export type ElicitationOption = {
  value: string
  label: string
}

export type SanitizedStringField = {
  key: string
  type: 'string'
  label: string
  description: string
  required: boolean
  format?: 'email' | 'uri' | 'date' | 'date-time'
  minLength?: number
  maxLength?: number
  options?: ElicitationOption[]
  defaultValue?: string
}

export type SanitizedNumberField = {
  key: string
  type: 'number' | 'integer'
  label: string
  description: string
  required: boolean
  minimum?: number
  maximum?: number
  defaultValue?: number
}

export type SanitizedBooleanField = {
  key: string
  type: 'boolean'
  label: string
  description: string
  required: boolean
  defaultValue?: boolean
}

export type SanitizedArrayField = {
  key: string
  type: 'array'
  label: string
  description: string
  required: boolean
  options: ElicitationOption[]
  minItems?: number
  maxItems?: number
  defaultValue?: string[]
}

export type SanitizedFormField =
  SanitizedStringField | SanitizedNumberField | SanitizedBooleanField | SanitizedArrayField

export type SanitizedFormSchema = {
  fields: SanitizedFormField[]
}

export type ElicitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'

export type ElicitationAction = 'accept' | 'decline' | 'cancel'

export type ElicitationCardView =
  | {
      id: string
      version: 1
      mode: 'form'
      serverId: string
      serverName: string
      toolName?: string
      message: string
      fields: SanitizedFormField[]
      revision: number
      createdAt: string
      expiresAt: string
    }
  | {
      id: string
      version: 1
      mode: 'url'
      serverId: string
      serverName: string
      toolName?: string
      message: string
      url: string
      host: string
      remoteElicitationId?: string
      revision: number
      createdAt: string
      expiresAt: string
    }

export type ElicitationRecord = {
  _id: string
  version: 1
  teamId: string
  sessionId: string
  actorUserId: string
  conversationOwnerUserId: string
  serverId: string
  serverName: string
  toolName?: string
  mode: ElicitationMode
  message: string
  fields?: SanitizedFormField[]
  url?: string
  host?: string
  remoteElicitationId?: string
  status: ElicitationStatus
  action?: ElicitationAction
  content?: Record<string, unknown>
  completedByServer?: boolean
  revision: number
  createdAt: Date
  expiresAt: Date
  decidedAt?: Date
}

export type ElicitationDecision = {
  action: ElicitationAction
  content?: Record<string, unknown>
  completedByServer?: boolean
}

export type McpPromptArgument = {
  name: string
  title?: string
  description?: string
  required: boolean
}

export type McpPromptDescriptor = {
  serverId: string
  serverName: string
  name: string
  title?: string
  description?: string
  arguments: McpPromptArgument[]
}

export type ExpandedMcpPrompt = {
  text: string
  description?: string
  omitted: number
  truncated: boolean
}
