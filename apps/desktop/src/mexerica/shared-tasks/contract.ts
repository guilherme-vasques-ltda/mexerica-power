import type { QuestionField } from '../../../shared/mexerica/project-workflows/person-question'

export type { QuestionField }

export const SHARED_TASKS_PAGE = 'team.shared-tasks'

export type TaskSide = 'sent' | 'received'
export type TaskStatus = 'todo' | 'doing' | 'done' | 'cancelled'
export type TaskAction = 'edit' | 'start' | 'complete' | 'cancel' | 'answer'
export type TaskText = { title: string; description: string }
export type Recipient = { id: string; name: string; joinedAt: string }
export type SharedTask = TaskText & {
  id: string
  side: TaskSide
  sender: string | null
  assignee: string | null
  status: TaskStatus
  revision: number
  updatedAt: string
  unseen: boolean
  question?: { field: QuestionField; answer: number | null }
  history: {
    type: TaskAction | 'create' | 'participant_unavailable'
    by: 'sender' | 'assignee' | 'system'
    at: string
  }[]
}
export type TaskScope = { userId: string; teamId: string; epoch: number }
export type TaskOperation =
  | { kind: 'capability' }
  | { kind: 'recipients' }
  | { kind: 'list' }
  | { kind: 'create'; body: TaskText & { assigneeId: string; joinedAt: string; key: string } }
  | {
      kind: 'change'
      id: string
      body: { action: TaskAction; revision: number; key: string; text?: TaskText; answer?: number }
    }
  | { kind: 'seen'; id: string; body: { version: number } }
export type TaskResult = { ok: true; value: unknown } | { ok: false; status: number }
