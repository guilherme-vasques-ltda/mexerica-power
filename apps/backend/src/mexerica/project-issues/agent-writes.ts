// Which items in Linear the automatic updates made. They go out with a person's own account, so
// only the ids the server derives for them tell the Agent's writes apart. Nothing is guessed.
import { taskLinks } from './sync-store'
import { syncId } from './sync-write'

import type { LinkPlace } from './link'

export type AgentWrites = {
  /** The comment or attachment with this id was written by an automatic update. */
  wrote: (id: string) => boolean
  /** The issue itself was created for a Task. */
  created: boolean
}

export async function agentWrites(place: LinkPlace, issueId: string): Promise<AgentWrites> {
  const tasks = await taskLinks().find(place).toArray()
  const ids = new Set(
    tasks.flatMap((task) =>
      task.facts
        .filter((fact) => fact.issueId === issueId && fact.status === 'sent')
        .map((fact) => syncId({ ...task, generation: fact.generation }, fact.key, issueId)),
    ),
  )

  return {
    wrote: (id) => ids.has(id),
    created: tasks.some((task) => syncId(task, 'issue', task.sessionId) === issueId),
  }
}
