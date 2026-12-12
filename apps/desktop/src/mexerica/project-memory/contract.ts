// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type MemoryProject = {
  id: string
  revision: string
  name: string
  folders: string[]
  enabled: boolean
  note: string
  decisions?: { sessionId: string; messageId: string; text: string; observedAt: number }[]
  wikiId: string
  personalId: string
  sharedId?: string
}

export type ProjectCommand =
  | { kind: 'sync'; request: SharedCommand }
  | { kind: 'list' }
  | { kind: 'pick' }
  | {
      kind: 'remember'
      id: string
      revision: string
      text: string
      sessionId: string
      messageId: string
    }
  | { kind: 'save'; project: MemoryProject }
  | { kind: 'remove' | 'inspect'; id: string; revision: string }

export type ProjectResult = {
  projects: MemoryProject[]
  picked?: string[]
  directory?: SharedDirectory
  shared?: SharedProject
  conflict?: boolean
  sensitive?: boolean
  sources?: {
    folder: string
    branch: string | null
    files: string[]
    limited: boolean
    summary: string
  }[]
}

export type RecallMode = 'off' | 'profile' | 'relevant'

export type SharedGrant = { id: string; role: 'reader' | 'editor' }
export type SharedSummary = { id: string; name: string; role: 'owner' | SharedGrant['role'] }
export type SharedDirectory = { items: SharedSummary[]; people: { id: string; name: string }[] }
export type SharedContent = { name: string; note: string; decisions: string[] }
export type SharedProject = SharedSummary &
  SharedContent & { revision: number; grants?: SharedGrant[] }
export type SharedCommand =
  | { action: 'list' }
  | { action: 'read'; id: string }
  | { action: 'create'; content: SharedContent; grants: SharedGrant[] }
  | { action: 'edit'; id: string; revision: number; content: SharedContent }
  | { action: 'access'; id: string; revision: number; grants: SharedGrant[] }
  | { action: 'remove'; id: string; revision: number }
