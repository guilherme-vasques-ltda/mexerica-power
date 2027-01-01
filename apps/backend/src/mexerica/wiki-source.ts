import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import { config } from '@/config'
import { carriesOutsideSpans } from '@/mexerica/stored-message-text'
import { conversationAccess, generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { redactSecrets } from '@/lib/secrets/scan'
import { internalGroup } from './drive/turn-audience'
import { externalLinks, internal } from './internal-audience'
import { preferences, digest, settings } from './memory-control/settings'
import { canSeeProject } from './projects/access'
import { mongoProjectStore } from './projects/store'
import { visibleText } from './quote/visible-text'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { ProjectDoc } from './projects/schema'
import type { Owner } from './memory-control/settings'

const id = z.string().min(1).max(256)

export const selectionSchema = z
  .object({ sessionId: id, messageId: id, text: z.string().trim().min(1).max(300000) })
  .strict()
export const captureSchema = z
  .object({
    post: z.string().regex(/^[0-9a-f]{24}$/u),
    nonce: z.guid(),
    expires: z.number().int().safe(),
    stamp: z.string().length(64),
    excerpt: z.string().length(64),
  })
  .strict()
export type Origin = { operation: string; post: string; fingerprint: string; edited: boolean }
export type Capture = z.infer<typeof captureSchema>
type Post = AgentMessage & { _id: ObjectId }

function unavailable(): never {
  throw new AppError(404, 'not_found', 'Selection unavailable')
}

export function covers(room: AgentConversation, project?: ProjectDoc) {
  if (project && (room.kind || room.projectVisit || room.mexericaProjectId !== project._id))
    return false
  if (generalAccessOf(room) !== 'none') return true
  if (!project || project.visibility === 'team') return false
  const readers =
    project.visibility === 'members'
      ? [project.createdBy, ...project.memberIds]
      : [project.createdBy]

  return readers.every((user) => Boolean(conversationAccess(room, user, false)))
}

const normalize = (text: string) => text.trim().replace(/\s+/gu, ' ')

type Resolved = {
  room: AgentConversation
  project: ProjectDoc
  links: Set<string>
  prefs: { temporaryTasks: string[]; ignoredSources: string[] }
}

export function canSelectMessage(post: AgentMessage): boolean {
  return !(
    post.metadata?.guest ||
    carriesOutsideSpans(post.metadata) ||
    (post.metadata?.source && post.metadata.source !== 'nuphos') ||
    post.origin ||
    post.signedInPostId ||
    post.turnKind
  )
}

async function inspect(who: Owner, post: Post, resolved?: Resolved) {
  if (!canSelectMessage(post)) return unavailable()
  const { teamId, userId } = who
  const sessionId = post.sessionId
  const room = resolved?.room ?? (await agentConversations().findOne({ teamId, sessionId }))

  if (
    !room ||
    isBot(room) ||
    room.botTopicOf ||
    room.projectBotId ||
    room.parentSessionId ||
    room.delegation ||
    room.originChannelIds?.length ||
    !conversationAccess(room, userId, false) ||
    !internal(room, teamId, resolved?.links ?? (await externalLinks([sessionId]))) ||
    (room.kind && !(await internalGroup(room, teamId)))
  )
    return unavailable()
  const [prefs, member] = resolved
    ? ([resolved.prefs, { role: 'VIEWER' }] as const)
    : await Promise.all([
        preferences({ teamId, userId: room.userId }),
        getTeamMembership(userId, teamId),
      ])

  if (
    !member ||
    prefs.temporaryTasks.includes(sessionId) ||
    prefs.ignoredSources.includes(sessionId)
  )
    return unavailable()
  const text = post.parts
    .flatMap((part) => {
      const p = part as { type?: string; text?: unknown }

      return p?.type === 'text' && typeof p.text === 'string' ? [p.text] : []
    })
    .join('\n')

  if (!text.trim() || (await redactSecrets(text)).matches.length) return unavailable()
  const project =
    config.projectNotes && room.mexericaProjectId
      ? (resolved?.project ?? (await mongoProjectStore.get(teamId, room.mexericaProjectId)))
      : null
  const allowed =
    project && canSeeProject(project, userId) && covers(room, project) ? project : null
  const company =
    config.mexericaBotStorage.enabled && config.mexericaBotStorage.shared && covers(room)
  const fingerprint = digest(teamId, room._id, post._id, post.messageId, text)
  const audience = digest(
    room.userId,
    room.generalAccess,
    room.participantIds,
    room.mexericaProjectId,
  )

  return { text, audience, allowed, company, fingerprint, writer: member.role !== 'VIEWER' }
}

function mark(
  who: Owner,
  data: { fingerprint: string; audience: string },
  receipt: Pick<Capture, 'excerpt' | 'nonce' | 'expires'>,
  project?: ProjectDoc,
) {
  return digest(
    who.userId,
    data.fingerprint,
    data.audience,
    receipt.excerpt,
    receipt.nonce,
    receipt.expires,
    project ? [project._id, project.revision] : 'personal',
  )
}

export async function preview(who: Owner, input: z.infer<typeof selectionSchema>) {
  const { sessionId, messageId, text } = input
  const post = await agentMessages().findOne({ sessionId, messageId })

  if (!post) return unavailable()
  const data = await inspect(who, post)

  const excerpt = normalize(text)

  // The screen shows the message without its Markdown marks. Only the message is read as Markdown:
  // the excerpt is kept as a quote, so its links, punctuation and digits must match as sent.
  if (
    !normalize(data.text).includes(excerpt) &&
    !normalize(visibleText(data.text)).includes(excerpt)
  )
    return unavailable()
  const receiptData = { excerpt: digest(text), expires: Date.now() + 600000, nonce: randomUUID() }
  const receipt = (project?: ProjectDoc) => ({
    post: post._id.toHexString(),
    ...receiptData,
    stamp: mark(who, data, receiptData, project),
  })

  return {
    ...(data.allowed && data.writer
      ? {
          project: {
            id: data.allowed._id,
            name: data.allowed.name,
            capture: receipt(data.allowed),
          },
        }
      : {}),
    ...(data.company ? { company: receipt() } : {}),
  }
}

export async function verifyCapture(
  who: Owner,
  capture: Capture,
  content: string,
  projectId?: string,
) {
  const post = await agentMessages().findOne({ _id: new ObjectId(capture.post) })

  if (!post) return unavailable()
  const data = await inspect(who, post)
  const project = projectId && data.writer && data.allowed ? data.allowed : undefined

  if (projectId ? !project || project._id !== projectId : !data.company) return unavailable()
  if (
    !config.wikiReferences ||
    capture.expires < Date.now() ||
    mark(who, data, capture, project) !== capture.stamp
  )
    return unavailable()

  return {
    operation: capture.stamp,
    post: capture.post,
    fingerprint: data.fingerprint,
    edited: digest(content) !== capture.excerpt,
  }
}

export async function recheckOrigin(who: Owner, origin: Origin, projectId?: string) {
  const post = await agentMessages().findOne({ _id: new ObjectId(origin.post) })

  if (!post) return unavailable()
  const data = await inspect(who, post)

  if (
    data.fingerprint !== origin.fingerprint ||
    (projectId ? data.allowed?._id !== projectId : !data.company)
  )
    return unavailable()

  return {
    sessionId: post.sessionId,
    messageId: post.messageId,
    messageIndex: post.index,
    edited: origin.edited,
  }
}

/** The same person and stamp always name the same document. */
export function copyId(who: Owner, receipt: Pick<Capture, 'stamp'>) {
  const hex = digest('wiki-copy', who.teamId, who.userId, receipt.stamp)

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '4' + hex.slice(13, 16),
    'a' + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-')
}

/** One batch per project list. Only live tasks of this project may resolve an origin.
 * The caller checks the reader's membership again after resolving the batch. */
export async function projectOrigins(who: Owner, project: ProjectDoc, origins: Origin[]) {
  const result = new Map<string, Awaited<ReturnType<typeof recheckOrigin>>>()

  if (!config.wikiReferences || !origins.length) return result
  const { teamId } = who
  const posts = await agentMessages()
    .find({ _id: { $in: origins.map((o) => new ObjectId(o.post)) } })
    .toArray()
  const ids = posts.map((p) => p.sessionId)
  const [tasks, links] = await Promise.all([
    agentConversations()
      .find({ teamId, sessionId: { $in: ids }, mexericaProjectId: project._id })
      .toArray(),
    externalLinks(ids),
  ])
  const controls = await settings()
    .find(
      { teamId, userId: { $in: tasks.map((t) => t.userId) } },
      { projection: { userId: 1, temporaryTasks: 1, ignoredSources: 1 } },
    )
    .toArray()

  for (const post of posts) {
    const room = tasks.find((task) => task.sessionId === post.sessionId)

    if (!room || room.kind) continue
    const owner = controls.find((c) => c.userId === room.userId)
    const prefs = {
      temporaryTasks: owner?.temporaryTasks ?? [],
      ignoredSources: owner?.ignoredSources ?? [],
    }
    const data = await inspect(who, post, { room, project, links, prefs }).catch(() => null)

    if (!data?.allowed) continue
    for (const origin of origins) {
      if (origin.fingerprint === data.fingerprint)
        result.set(origin.operation, {
          sessionId: post.sessionId,
          messageId: post.messageId,
          messageIndex: post.index,
          edited: origin.edited,
        })
    }
  }

  return result
}
