// Other Agents in a project's conversation (MEP-2961): who was added to a project, and one record
// for each time the project's person cited one of them in a message. The record's id is the project,
// the message and the Agent, so a resend, a second server or a restart answers once.
import { db } from '@/lib/db'

export const PROJECT_AGENTS_COLLECTION = 'mexerica_project_agents'
export const PROJECT_CITED_COLLECTION = 'mexerica_project_cited'

export type ProjectAgentDoc = {
  /** `projectId:agentId` */
  _id: string
  teamId: string
  userId: string
  projectId: string
  agentId: string
  addedAt: Date
}

export type CitedState = 'running' | 'copying' | 'done' | 'failed'

export type CitedDoc = {
  /** `projectId:messageId:agentId` */
  _id: string
  teamId: string
  userId: string
  projectId: string
  messageId: string
  agentId: string
  /** The conversation of the project's own Agent, where the reply is copied. */
  botId: string
  /** The cited Agent's side conversation for this project. */
  visitId: string
  state: CitedState
  /** What the conversation said before this message, taken once for everyone it cites. */
  history: string
  /** The project's own Agent was cited in the same message. */
  alsoBot: boolean
  /** The side conversation was held for something it read when the reply left it. */
  held?: boolean
  /** The project's own Agent has been told of the reply. */
  told?: boolean
  createdAt: Date
  updatedAt: Date
}

export const projectAgents = () => db().collection<ProjectAgentDoc>(PROJECT_AGENTS_COLLECTION)

export const projectCited = () => db().collection<CitedDoc>(PROJECT_CITED_COLLECTION)

export const citedMessageId = (messageId: string) => `cited-${messageId}`

let indexed: Promise<unknown> | undefined

export function setupCitedIndexes() {
  indexed ??= Promise.all([
    projectAgents().createIndex({ teamId: 1, projectId: 1 }),
    projectCited().createIndex({ visitId: 1, state: 1 }),
    projectCited().createIndex({ teamId: 1, projectId: 1, createdAt: -1 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

export async function removeProjectAgentData(teamId: string, projectId: string) {
  await projectAgents().deleteMany({ teamId, projectId })
  await projectCited().deleteMany({ teamId, projectId })
}
