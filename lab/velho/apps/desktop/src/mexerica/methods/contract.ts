// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
type Selection = { id: string; revision: string }
export type MethodCommand =
  | { kind: 'list' }
  | (Selection & { kind: 'confirm'; taskId: string; recordId: string; attested: true })
  | (Selection & { kind: 'approve' | 'reject' | 'promote' | 'withdraw' | 'remove' })

export type Method = Selection & {
  source: 'playbook' | 'personal'
  sourceRevision: number
  text: string
  /** Set on a way of working the person kept from a proposal. */
  title?: string
  origin?: 'chat' | 'review'
  eligible: string[]
  confirmed: string[]
  rejectedAt?: string
  approved: boolean
  skill?: string
  unavailable: boolean
}

export type MethodResult = {
  items: Method[]
  tasks: { id: string; title: string; completedAt: string; recordId: string }[]
  paused: boolean
}
