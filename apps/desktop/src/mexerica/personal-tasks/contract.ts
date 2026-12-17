export const PERSONAL_TASKS_PAGE = 'team.personalTasks'
export const INBOX = 'inbox'

export type TaskScope = { teamId: string; userId: string; server: string }
export type Priority = 'none' | 'low' | 'normal' | 'high'
export type DueInput =
  null | { date: string } | { date: string; time: string; zone: string; offset?: string }
export type Due =
  | null
  | { date: string }
  | { date: string; time: string; zone: string; offset: string; instant: string }
export type Fields = {
  title: string
  notes?: string
  listId: string
  priority: Priority
  due: DueInput
}
export type Item = Omit<Fields, 'due'> & {
  id: string
  rev: number
  due: Due
  completedAt: string | null
}
export type List = { id: string; rev: number; name: string }
export type Snapshot = { revision: number; items: Item[]; lists: List[] }
export type Command =
  | { kind: 'item.create'; id: string; fields: Fields }
  | { kind: 'item.edit'; id: string; baseRev: number; fields: Fields }
  | { kind: 'item.complete' | 'item.reopen' | 'item.delete'; id: string; baseRev: number }
  | { kind: 'list.create'; id: string; name: string }
  | { kind: 'list.rename'; id: string; baseRev: number; name: string }
  | { kind: 'list.move'; id: string; baseRev: number; direction: 'up' | 'down' }
  | { kind: 'list.delete'; id: string; baseRev: number; moveToInbox: boolean }
export type Operation = Command & { opId: string }
export type Request = { kind: 'capability' | 'snapshot' } | { kind: 'apply'; operation: Operation }
export type Reply =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; offsets?: string[] }

export type PersonalTasksWindowApi = {
  mexericaPersonalTasks(scope: TaskScope, request: Request): Promise<Reply>
}
