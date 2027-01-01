/** My tasks: the contract shared by the Desktop window and its main process. */
export type TaskScope = { teamId: string; userId: string; server: string }
export type Priority = 'none' | 'low' | 'normal' | 'high'
export type DueInput =
  null | { date: string } | { date: string; time: string; zone: string; offset?: string }
export type Due =
  | null
  | { date: string }
  | { date: string; time: string; zone: string; offset: string; instant: string }
export type TaskType = 'task' | 'appointment'
export type Area = 'personal' | 'work'
export type RepeatInput = { every: 'day' | 'week' | 'month'; interval: number; until?: string }
export type Repeat = RepeatInput & { day?: number }
export type Feature =
  'details' | 'repeat' | 'archive' | 'weekPlan' | 'blocks' | 'completionNotices' | 'meetingTasks'
export type Fields = {
  title: string
  notes?: string
  listId: string
  priority: Priority
  due: DueInput
  type?: TaskType
  area?: Area | null
  repeat?: RepeatInput | null
}
export type Item = Omit<Fields, 'due' | 'repeat'> & {
  id: string
  rev: number
  due: Due
  repeat?: Repeat | null
  completedAt: string | null
  archivedAt?: string | null
  seriesId?: string
  occurrence?: string
}
export type List = { id: string; rev: number; name: string }
/** Time set aside in the Agenda for a task. It is a plan: it reminds no one and starts nothing. */
export type Block = {
  id: string
  rev: number
  taskId: string
  date: string
  time: string
  zone: string
  instant: string
  minutes: number
  status: 'open' | 'done' | 'skipped'
}
export type BlockTime = {
  start: { date: string; time: string; zone: string }
  minutes: number
}
/** `blocks` is absent when nothing was set aside or the server does not offer it. */
export type CompletionNotice = { taskId: string; completedAt?: string }
export type Snapshot = {
  revision: number
  items: Item[]
  lists: List[]
  blocks?: Block[]
  completionNotices?: CompletionNotice[]
}
export type BlockCommand =
  | ({ kind: 'block.create'; id: string; taskId: string } & BlockTime)
  | ({ kind: 'block.move'; id: string; baseRev: number } & BlockTime)
  | { kind: 'block.delete'; id: string; baseRev: number }
export type MeetingStep = { noteId: string; stepId: string; replaceTaskId?: string }
export type MeetingLink = { stepId: string; taskId: string; deleted: boolean }
export type Command =
  | BlockCommand
  | { kind: 'item.create'; id: string; fields: Fields; meetingStep?: MeetingStep }
  | { kind: 'item.edit'; id: string; baseRev: number; fields: Fields }
  | { kind: 'item.completion_notice'; id: string; baseRev: number; enabled: boolean }
  | {
      kind: 'item.complete' | 'item.reopen' | 'item.delete' | 'item.archive' | 'item.unarchive'
      id: string
      baseRev: number
    }
  | { kind: 'list.create'; id: string; name: string }
  | { kind: 'list.rename'; id: string; baseRev: number; name: string }
  | { kind: 'list.move'; id: string; baseRev: number; direction: 'up' | 'down' }
  | { kind: 'list.delete'; id: string; baseRev: number; moveToInbox: boolean }
export type Operation = Command & { opId: string }
export type WeekCause =
  | 'create'
  | 'edit'
  | 'restore'
  | 'complete'
  | 'reopen'
  | 'archive'
  | 'unarchive'
  | 'delete'
  | 'repeat'
export type WeekMovement = { taskId: string; cause: WeekCause; at: string }
/** `opening` is absent when the week is only partly recorded, from `since` on. */
export type Week = {
  start: string
  end: string
  since: string | null
  partial: boolean
  opening?: number
  current: number
  entries: WeekMovement[]
  exits: WeekMovement[]
}
/** `list` asks for the whole list as saved, next to the revision; an older server ignores it. */
export type Request =
  | { kind: 'capability' | 'snapshot' }
  | { kind: 'meeting-links'; noteId: string }
  | { kind: 'week'; zone: string; weekStart: number }
  | { kind: 'apply'; operation: Operation; list?: true }
export type Reply =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string; offsets?: string[] }

export type PersonalTasksWindowApi = {
  mexericaPersonalTasks(scope: TaskScope, request: Request): Promise<Reply>
}
