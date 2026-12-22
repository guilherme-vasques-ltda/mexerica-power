/** A way of working a Bot offered to keep, waiting for the person's answer. */
export type MethodProposal = {
  id: string
  revision: number
  /** Offered in the conversation, or by a review of finished work. */
  origin: 'chat' | 'review'
  title: string
  summary: string
  rules: string[]
}

export type MethodProposalCommand =
  | { kind: 'open'; sessionId: string }
  | { kind: 'answer'; id: string; revision: number; accept: boolean }

export type MethodProposalResult<C extends MethodProposalCommand> = C extends { kind: 'open' }
  ? /** Null: this server does not offer proposals, so the app stops asking. */
    { proposal: MethodProposal | null } | null
  : { state: 'applied' | 'dismissed' }
