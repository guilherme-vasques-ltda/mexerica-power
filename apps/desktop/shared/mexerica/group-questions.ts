// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type ScheduledQuestionInput = {
  agentId: string
  text: string
  dueAt: string
  timeZone: string
  requestId: string
}

export type GroupQuestion = Omit<ScheduledQuestionInput, 'requestId'> & {
  id: string
  status: 'pending' | 'delivered' | 'failed' | 'cancelled'
  canCancel: boolean
  reason?: string
}

export type GroupQuestions = { enabled: boolean; questions: GroupQuestion[] }
