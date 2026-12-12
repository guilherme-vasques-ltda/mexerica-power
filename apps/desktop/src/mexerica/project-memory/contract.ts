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
}

export type ProjectCommand =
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
