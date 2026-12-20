export type AutomaticTaskCompletion = {
  completedAt: string | null
  never: boolean
}

export const TASK_COMPLETION_ACTIONS = ['undo', 'never', 'allow'] as const

export type TaskCompletionAction = (typeof TASK_COMPLETION_ACTIONS)[number]

export type TaskCompletionPreference = { automaticTaskCompletion: boolean }
