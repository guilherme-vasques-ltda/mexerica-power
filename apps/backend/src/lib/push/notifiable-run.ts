// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type NotifiableRun = {
  userId: string
  sessionId: string
  createdAt: number
  frames: readonly string[]
  abortController: { signal: { aborted: boolean } }
  awaitingAuthorization?: boolean
  awaitingDecision?: string
  approvalPushed?: boolean
  activityRecorded?: Promise<void | import('@/mexerica/push-read/signals').Reply>
  trace?: { userId: string; teamId?: string }
  channelWoken?: boolean // see AgentRun.channelWoken
  noNews?: string // see AgentRun.noNews
}
