// A kept answer as the app and `use_saved_answer` show it, all of it read from the server's own rows.
import { agentConversations } from '@/lib/agent/db/shared'
import { getTeamMembers } from '@/lib/identity'

import { accessTo } from './access'
import { placeOf } from './store'

import type { Access, Person } from './access'
import type { SavedAnswer } from './store'

/** For one request: the team is read once, and access and the Agent once per place. */
export function viewsFor({ userId, teamId }: Person) {
  const person = { userId, teamId }
  let members: ReturnType<typeof getTeamMembers> | undefined
  const places = new Map<string, Promise<{ access: Access; agent: object }>>()

  async function read(row: SavedAnswer) {
    const [access, agent] = await Promise.all([
      accessTo(person, placeOf(row)),
      row.conversationObjectId
        ? agentConversations().findOne(
            { _id: row.conversationObjectId, ...person },
            { projection: { sessionId: 1, title: 1 } },
          )
        : undefined,
    ])

    return {
      access,
      agent: agent ? { agentSessionId: agent.sessionId, agentName: agent.title } : {},
    }
  }
  const placeRead = (row: SavedAnswer) => {
    const known = places.get(row.target) ?? read(row)

    places.set(row.target, known)

    return known
  }

  return {
    sees: async (row: SavedAnswer) => (await placeRead(row)).access.see,
    async view(row: SavedAnswer) {
      members ??= getTeamMembers(teamId)
      const [{ access, agent }, team] = await Promise.all([placeRead(row), members])
      const who = (userId: string) => {
        const name = team.find((member) => member.id === userId)?.name

        return { userId, ...(name ? { name } : {}) }
      }

      return {
        id: row._id,
        question: row.question,
        ...(row.body ? { body: row.body } : {}),
        options: row.options,
        multiSelect: row.multiSelect,
        answer: row.answer,
        scope: row.scope,
        ...(row.projectId ? { projectId: row.projectId } : {}),
        ...agent,
        keptBy: who(row.authorId),
        ...(row.editorId === undefined ? {} : { editedBy: who(row.editorId) }),
        version: row.version,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        canManage: access.write,
      }
    },
  }
}

export type SavedAnswerView = Awaited<ReturnType<ReturnType<typeof viewsFor>['view']>> & {
  agentSessionId?: string
  agentName?: string
}
