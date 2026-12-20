// The Linear contract (version 1) shared by the app and the server. A Bot reads, creates, edits
// and comments; it never deletes or archives anything.
export type LinearVerb = 'read' | 'create' | 'edit' | 'comment'

export type LinearSource = 'key' | 'oauth' | 'workspace'

export const LINEAR_VERBS: readonly LinearVerb[] = ['read', 'create', 'edit', 'comment']

export const DEFAULT_LINEAR_VERBS: readonly LinearVerb[] = LINEAR_VERBS

export type LinearAccountView = {
  /** 'key:<hex24>' | 'oauth:<personalCredentialId>' | 'workspace:<bindingId>'. */
  id: string
  source: LinearSource
  name: string
  linearUser: string | null
  organization: { name: string; urlKey: string | null } | null
  /** Only a pasted key has one: its last 4 characters. */
  tokenTail: string | null
  status: 'active' | 'reconnect'
  canManage: boolean
  bots: { botId: string; verbs: LinearVerb[] }[]
  newBots: LinearVerb[]
  createdAt: string
}

export type LinearCapabilities = {
  accounts: boolean
  keys: boolean
  oauth: boolean
  workspace: boolean
  grants: boolean
  tools: boolean
  projectLinks: false
  links: boolean
  linkedTask?: 1
}

export type LinearStatus = {
  version: 1
  enabled: boolean
  capabilities: LinearCapabilities
  accounts: LinearAccountView[]
}
