// One timeline out of what Linear keeps and what the Tasks did. Nothing is made up: an entry
// with nothing to say is left out.
import type {
  Comment,
  HistoryEntry,
  IssueDetail,
  IssueTask,
  Person,
} from '../../../../shared/mexerica/project-issues/model'

export type Field =
  | 'title'
  | 'description'
  | 'status'
  | 'assignee'
  | 'priority'
  | 'due'
  | 'estimate'
  | 'cycle'
  | 'project'
  | 'labels'

export type Change =
  | { field: 'created' }
  | { field: 'title' | 'description' | 'estimate' }
  | { field: 'status'; from: string | null; to: string }
  | { field: 'assignee' | 'cycle' | 'project'; to: string | null }
  | { field: 'priority'; to: number }
  | { field: 'due'; to: string | null }
  | { field: 'labels'; added: string[]; removed: string[] }

export type Entry = { id: string; at: string } & (
  | { kind: 'change'; actor: Person | null; agent: boolean; changes: (Change & { at: string })[] }
  | { kind: 'comment'; comment: Comment; replies: Comment[] }
  | { kind: 'pull'; task: IssueTask; pull: IssueTask['pulls'][number] }
  | { kind: 'result'; task: IssueTask; summary: string }
)

export type Filter = 'all' | 'comments' | 'agent'

const changed = (from: unknown, to: unknown) => (from ?? null) !== (to ?? null)

function changesOf(entry: HistoryEntry): Change[] {
  const list: Change[] = []
  const moved = <T>(from: T, to: T) => changed(from, to) && (from !== null || to !== null)

  if (moved(entry.fromTitle, entry.toTitle)) list.push({ field: 'title' })
  if (entry.updatedDescription) list.push({ field: 'description' })
  if (entry.toState)
    list.push({ field: 'status', from: entry.fromState?.name ?? null, to: entry.toState.name })
  if (entry.fromAssignee || entry.toAssignee)
    list.push({ field: 'assignee', to: entry.toAssignee?.name ?? null })
  if (entry.toPriority !== null && moved(entry.fromPriority, entry.toPriority))
    list.push({ field: 'priority', to: entry.toPriority })
  if (moved(entry.fromDueDate, entry.toDueDate)) list.push({ field: 'due', to: entry.toDueDate })
  if (moved(entry.fromEstimate, entry.toEstimate)) list.push({ field: 'estimate' })
  if (entry.fromCycle || entry.toCycle)
    list.push({
      field: 'cycle',
      to: entry.toCycle ? (entry.toCycle.name ?? String(entry.toCycle.number)) : null,
    })
  if (entry.fromProject || entry.toProject)
    list.push({ field: 'project', to: entry.toProject?.name ?? null })
  const added = entry.addedLabels?.map((label) => label.name) ?? []
  const removed = entry.removedLabels?.map((label) => label.name) ?? []

  if (added.length || removed.length) list.push({ field: 'labels', added, removed })

  return list
}

function threads(comments: Comment[]): Entry[] {
  const ids = new Set(comments.map((each) => each.id))
  const under = (id: string) =>
    comments
      .filter((each) => each.parent?.id === id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  return comments
    .filter((each) => !each.parent || !ids.has(each.parent.id))
    .map((comment) => ({
      kind: 'comment' as const,
      id: comment.id,
      at: comment.createdAt,
      comment,
      replies: under(comment.id),
    }))
}

function fromTasks(tasks: IssueTask[]): Entry[] {
  return tasks.flatMap((task) => [
    ...task.pulls.flatMap((pull) =>
      pull.linkedAt
        ? [
            {
              kind: 'pull' as const,
              id: `${task.sessionId}:${pull.key}`,
              at: pull.linkedAt,
              task,
              pull,
            },
          ]
        : [],
    ),
    ...(task.report
      ? [
          {
            kind: 'result' as const,
            id: `${task.sessionId}:result`,
            at: task.report.at,
            task,
            summary: task.report.summary,
          },
        ]
      : []),
  ])
}

export type Activity = Pick<IssueDetail, 'issue' | 'agentCreated'> & {
  comments: Comment[]
  history: HistoryEntry[]
  tasks: IssueTask[]
  /** Older history is still to be read, so the creation is not yet next to what follows it. */
  more: boolean
}

function changeEntries({ issue, agentCreated, history, more }: Activity): Entry[] {
  const entries: Entry[] = history.flatMap((entry) => {
    const changes = changesOf(entry).map((change) => ({ ...change, at: entry.createdAt }))

    return changes.length
      ? [
          {
            kind: 'change' as const,
            id: entry.id,
            at: entry.createdAt,
            actor: entry.actor,
            agent: false,
            changes,
          },
        ]
      : []
  })

  if (issue.createdAt && !more)
    entries.push({
      kind: 'change',
      id: `${issue.id}:created`,
      at: issue.createdAt,
      actor: issue.creator ?? null,
      agent: Boolean(agentCreated),
      changes: [{ field: 'created', at: issue.createdAt }],
    })

  return entries
}

/** Changes that follow each other from the same person read as one line. */
function grouped(entries: Entry[]) {
  const list: Entry[] = []

  for (const entry of entries) {
    const last = list.at(-1)

    if (
      entry.kind === 'change' &&
      last?.kind === 'change' &&
      last.actor?.id === entry.actor?.id &&
      last.agent === entry.agent
    )
      list[list.length - 1] = {
        ...last,
        at: entry.at,
        changes: [...last.changes, ...entry.changes],
      }
    else list.push(entry)
  }

  return list
}

const byAgent = (entry: Entry) =>
  entry.kind === 'pull' ||
  entry.kind === 'result' ||
  (entry.kind === 'change' && entry.agent) ||
  (entry.kind === 'comment' && [entry.comment, ...entry.replies].some((each) => each.agent))

export function timeline(activity: Activity, filter: Filter): Entry[] {
  const all = [
    ...changeEntries(activity),
    ...threads(activity.comments),
    ...fromTasks(activity.tasks),
  ].sort((a, b) => a.at.localeCompare(b.at))
  const shown = all.filter((entry) =>
    filter === 'all' ? true : filter === 'comments' ? entry.kind === 'comment' : byAgent(entry),
  )

  return grouped(shown)
}
