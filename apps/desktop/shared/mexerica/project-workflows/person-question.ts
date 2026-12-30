export type QuestionRecipient = { id: string; name: string; joinedAt: string }
export type QuestionField = { kind: 'number'; unit: string } | { kind: 'choice'; options: string[] }
export type WorkflowQuestion =
  | { status: 'available'; version: number; recipient: QuestionRecipient }
  | { status: 'waiting'; question?: string }
  | { status: 'unavailable' }
  | { status: 'answered'; version: number; question: string; answer: string }

export type PersonQuestionCommand =
  | {
      action: 'ask'
      version: number
      assigneeId: string
      joinedAt: string
      question: string
      field: QuestionField
    }
  | { action: 'continue'; version: number }

export type PersonQuestionOperation = {
  kind: 'changeWorkflowQuestion'
  projectId: string
  runId: string
  command: PersonQuestionCommand
}

export function parsePersonQuestion(value: unknown): WorkflowQuestion | undefined {
  if (typeof value !== 'object' || value === null) return
  const question = value as Partial<WorkflowQuestion>

  if (question.status === 'waiting')
    return typeof question.question === 'string'
      ? { status: 'waiting', question: question.question }
      : { status: 'waiting' }
  if (question.status === 'unavailable') return { status: 'unavailable' }
  if (
    !('version' in question) ||
    typeof question.version !== 'number' ||
    !Number.isSafeInteger(question.version) ||
    question.version <= 0
  )
    return
  if (
    question.status === 'answered' &&
    typeof question.question === 'string' &&
    typeof question.answer === 'string'
  )
    return {
      status: 'answered',
      version: question.version,
      question: question.question,
      answer: question.answer,
    }
  if (
    question.status === 'available' &&
    question.recipient &&
    typeof question.recipient.id === 'string' &&
    /^[a-f0-9]{24}$/u.test(question.recipient.id) &&
    typeof question.recipient.name === 'string' &&
    typeof question.recipient.joinedAt === 'string'
  )
    return { status: 'available', version: question.version, recipient: question.recipient }
}
