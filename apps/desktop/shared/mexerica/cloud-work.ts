import type { AgentCredentialSelection } from '../../src/api/agent-types.ts'

export type CloudWorkOperation =
  | { kind: 'cloudWorkStatus'; projectId?: string }
  | { kind: 'cloudWorkCreateBase'; name: string }
  | { kind: 'cloudWorkControl'; projectId: string; sessionId: string; action: 'sleep' | 'resume' }
  | {
      kind: 'cloudWorkSend'
      sessionId: string
      expectedUserId: string
      locale?: string
      message: unknown
      projectId?: string
      groupId?: string
      credentials: AgentCredentialSelection
    }
