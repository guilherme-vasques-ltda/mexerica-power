// The one conversation of a shared project (MEP-2716): what was said in it, and one run for each
// (message, sender, Agent). It lives apart from the app's chats, so the project's routes are the
// only way in and who sees the project is the only access rule.
import { db } from '@/lib/db'

export const TALK_MESSAGES_COLLECTION = 'mexerica_project_talk_messages'
export const TALK_RUNS_COLLECTION = 'mexerica_project_talk_runs'

/** The project's own Agent, which each person has a private seat of. */
export const PROJECT_SEAT = 'project'

export type TalkMessageDoc = {
  /** `projectId:messageId`, and `projectId:messageId:userId:agentId` for an Agent's reply. */
  _id: string
  teamId: string
  projectId: string
  seq: number
  /** Who wrote it; for a reply, the person whose AI answered. */
  userId: string
  /** That person's name when it was written. */
  name: string
  text: string
  replyTo?: string
  agentId?: string
  agentName?: string
  /** Written by an Agent that had been shown what colleagues said. */
  suspect?: true
  createdAt: Date
}

export type TalkRunState =
  'running' | 'done' | 'failed' | 'no_ai' | 'no_computer' | 'unsupported_ai'

export type TalkRunDoc = {
  /** `projectId:messageId:userId:agentId` */
  _id: string
  teamId: string
  projectId: string
  userId: string
  messageId: string
  agentId: string
  state: TalkRunState
  /** Changes each time it is asked again, so a late answer of an earlier try is dropped. */
  attempt: string
  createdAt: Date
  updatedAt: Date
}

export const talkMessages = () => db().collection<TalkMessageDoc>(TALK_MESSAGES_COLLECTION)

export const talkRuns = () => db().collection<TalkRunDoc>(TALK_RUNS_COLLECTION)

export const talkMessageId = (projectId: string, messageId: string) => `${projectId}:${messageId}`

export const TALK_LIMITS = {
  /** Messages and answers a project's conversation keeps. */
  messages: 2000,
  /** What one person may ask in a minute: each Agent asked counts, and so does asking again. */
  perMinute: 30,
} as const

/** Longer than any answer may take: a run still marked running after this was cut short. */
export const STALE_MS = 10 * 60_000

let indexed: Promise<unknown> | undefined

export function setupTalkIndexes() {
  indexed ??= Promise.all([
    talkMessages().createIndex({ teamId: 1, projectId: 1, seq: -1 }),
    talkRuns().createIndex({ teamId: 1, projectId: 1, userId: 1, createdAt: -1 }),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

export async function removeProjectTalk(teamId: string, projectId: string) {
  await talkMessages().deleteMany({ teamId, projectId })
  await talkRuns().deleteMany({ teamId, projectId })
}
