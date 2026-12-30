export type BergaLoopControlOperation = 'pause' | 'resume' | 'cancel'

export type BergaLoopControlSummary = {
  reason: string
  status: string
  checks: number
  maxChecks: number
  nextCheckAt: string | null
  deadlineAt: string
}

export type BergaProposal = {
  id: string
  /** The Bot suggested (a new one, or the one a handoff goes to) or the loop's reason. */
  name: string
  /** What it would do, or what the handoff asks. */
  role: string
  summary?: string
  avatar?: string
  createdAt: string
  kind?: 'bot' | 'handoff' | 'loop_control'
  botId?: string
  originSessionId?: string
  originChannelId?: string
  operation?: BergaLoopControlOperation
  loopId?: string
  loopSummary?: BergaLoopControlSummary
}
