export const TASK_COMPLETION_ACTIONS = ['undo', 'never', 'allow'] as const

export type TaskCompletionAction = (typeof TASK_COMPLETION_ACTIONS)[number]
