// Which refs a person may file in their layout of a project (MEP-620, MEP-625): a task they read
// in it, or a conversation of a Capy connection of theirs linked to it.
import { agentConversations } from '@/lib/agent/db'
import { readableConversationScope } from '@/lib/agent/db/access'

import { threadId } from '../plugins/contract'
import { mongoStore as pluginStore } from '../plugins/store'

import { PROJECT_ID } from './schema'

/** Whose layout, of which project. */
export type AreaOwner = { teamId: string; userId: string; projectId: string }

/** Asks the service whether a conversation is of the project its connection points to. */
export type OwnsThread = (
  scope: { teamId: string; userId: string },
  connection: string,
  thread: string,
) => Promise<boolean>

export const TASK_REF = /^task:([A-Za-z0-9_-]{1,128})$/u
export const CAPY_REF = /^capy:([a-f0-9-]{36}):([^:]+)$/u

export function isCapyRef(value: string) {
  const match = CAPY_REF.exec(value)

  return Boolean(match && PROJECT_ID.test(match[1] ?? '') && threadId.safeParse(match[2]).success)
}

/** The refs the person may still file here: a task they read in this project, or a linked Capy. */
export async function stillFiled(owner: AreaOwner, refs: string[]): Promise<Set<string>> {
  const sessions = refs.flatMap((at) => TASK_REF.exec(at)?.[1] ?? [])
  const readable = sessions.length
    ? await agentConversations()
        .find(
          readableConversationScope(
            { sessionId: { $in: sessions }, mexericaProjectId: owner.projectId },
            owner.userId,
            owner.teamId,
          ),
          { projection: { sessionId: 1 } },
        )
        .toArray()
    : []
  const tasks = new Set(readable.map((row) => `task:${row.sessionId}`))
  const linked = refs.some((at) => CAPY_REF.test(at))
    ? new Set(
        (await pluginStore.connections(owner))
          .filter((c) => c.target.provider === 'capy' && c.mexericaProjectId === owner.projectId)
          .map((c) => c.id),
      )
    : new Set<string>()

  return new Set(refs.filter((at) => tasks.has(at) || linked.has(CAPY_REF.exec(at)?.[1] ?? '')))
}

/** Whether the person may file this ref in this project: a task of theirs in it, or a linked Capy. */
export async function canFile(owner: AreaOwner, at: string, owns?: OwnsThread) {
  const task = TASK_REF.exec(at)

  if (task)
    return Boolean(
      await agentConversations().findOne(
        readableConversationScope(
          { sessionId: task[1], mexericaProjectId: owner.projectId },
          owner.userId,
          owner.teamId,
        ),
        { projection: { _id: 1 } },
      ),
    )
  const capy = CAPY_REF.exec(at)

  if (!capy) return false
  const connections = await pluginStore.connections(owner)

  const linked = connections.some(
    (connection) =>
      connection.id === capy[1] &&
      connection.target.provider === 'capy' &&
      connection.mexericaProjectId === owner.projectId,
  )

  // Filing into a group also asks the service that the conversation is of that project.
  return linked && (!owns || (await owns(owner, capy[1] ?? '', capy[2] ?? '')))
}
