// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { redactSecrets } from '@/lib/secrets/scan'

import { externalLinks, privateAppTask } from '../internal-audience'
import { digest, preferences } from '../memory-control/settings'
import { entries, indexes, terms } from '../notebooks/store'
import { isQuoteAdherentToOriginal } from '../quote/text-adherence'
import { carriesOutsideSpans } from '../stored-message-text'

import { canCreateProject } from './access'
import { subjectKey } from './decision'
import { NOTE_LIMITS, noteTarget, projectNoteHash } from './notes'
import { PROJECT_LIMITS } from './schema'
import { createProject } from './service'
import { prepareProjectStore } from './store'

import type { ProjectDoc } from './schema'
import type { ProjectActor, ProjectDeps } from './service'

const id = z.string().min(1).max(256)
const excerpt = z
  .object({
    messageId: id,
    excerpt: z.string().trim().min(1).max(4_000),
    decision: z.string().trim().min(1).max(NOTE_LIMITS.decision),
  })
  .strict()
export const selectedProjectSchema = z
  .object({
    attemptId: z.uuid(),
    sessionId: id,
    name: z.string().trim().min(1).max(PROJECT_LIMITS.name),
    objective: z.string().trim().min(1).max(PROJECT_LIMITS.instructions),
    selections: z.array(excerpt).min(1).max(8),
  })
  .strict()

type Selection = z.infer<typeof selectedProjectSchema>
const unavailable = () => new AppError(404, 'not_found', 'Selection unavailable')
const conflict = () => new AppError(409, 'conflict', 'Selection already used')

function confirmedDecisions(input: Selection) {
  const byText = new Map(
    input.selections.map(
      ({ decision }) => [projectNoteHash(input.attemptId, decision), decision] as const,
    ),
  )
  const subjects = new Set<string>()

  return [...byText].map(([hash, text]) => {
    const label = [...text.split('\n')[0]!.trim()].slice(0, 90).join('')
    let subject = label

    for (let suffix = 2; subjects.has(subjectKey(subject)); suffix++)
      subject = `${label} (${String(suffix)})`
    const decisionSubject = subjectKey(subject)

    subjects.add(decisionSubject)

    return {
      hash,
      text,
      decisionSubject,
      decision: { subject, summary: text, conditions: [] },
    }
  })
}

const sources = {
  room: (actor: ProjectActor, sessionId: string) =>
    agentConversations().findOne({ teamId: actor.teamId, sessionId, userId: actor.userId }),
  links: (sessionId: string) => externalLinks([sessionId]),
  preferences,
  membership: getTeamMembership,
  message: (actor: ProjectActor, sessionId: string, messageId: string) =>
    agentMessages().findOne({
      userId: actor.userId,
      sessionId,
      messageId,
      moderationRemovedAt: { $exists: false },
    }),
}

export async function verifySelection(actor: ProjectActor, input: Selection, deps = sources) {
  const { sessionId, name, objective, selections } = input
  const [room, links, settings, membership] = await Promise.all([
    deps.room(actor, sessionId),
    deps.links(sessionId),
    deps.preferences(actor),
    deps.membership(actor.userId, actor.teamId),
  ])

  if (
    !room ||
    !membership ||
    !canCreateProject(membership.role) ||
    !privateAppTask(room, { ...actor, sessionId }, links) ||
    settings.temporaryTasks.includes(sessionId) ||
    settings.ignoredSources.includes(sessionId)
  )
    throw unavailable()

  const texts = [name, objective, ...selections.flatMap((item) => [item.excerpt, item.decision])]
  if ((await redactSecrets(texts.join('\n'))).matches.length)
    throw new AppError(400, 'invalid_request', 'Remove credentials from the selections')

  const posts = await Promise.all(
    selections.map(async (item) => {
      const post = await deps.message(actor, sessionId, item.messageId)
      const text = post?.parts?.filter(
        (part) => part && typeof part === 'object' && 'type' in part && part.type === 'text',
      )

      if (
        !post ||
        post.metadata?.guest ||
        (post.metadata?.source && post.metadata.source !== 'nuphos') ||
        post.signedInPostId ||
        post.origin ||
        post.turnKind ||
        carriesOutsideSpans(post.metadata) ||
        !isQuoteAdherentToOriginal(item.excerpt, text)
      )
        throw unavailable()

      return [item.messageId, post.updatedAt] as const
    }),
  )

  return digest(room._id, posts)
}

async function priorProject(
  deps: ProjectDeps,
  actor: ProjectActor,
  input: Selection,
  receipt: string,
) {
  const prior = await deps.store.get(actor.teamId, input.attemptId)

  if (!prior) return
  if (
    prior.createdBy !== actor.userId ||
    prior.selectionReceipt !== receipt ||
    prior.visibility !== 'private'
  )
    throw conflict()

  return prior
}

/** The project and the explicitly reviewed decisions commit together. */
export async function createSelectedProject(
  deps: ProjectDeps,
  actor: ProjectActor,
  input: Selection,
) {
  const confirmedAt = await verifySelection(actor, input)
  const receipt = digest(
    actor.userId,
    input.sessionId,
    input.name,
    input.objective,
    input.selections,
  )
  const prior = await priorProject(deps, actor, input, receipt)

  if (prior) return prior
  const decisions = confirmedDecisions(input)

  await Promise.all([prepareProjectStore(), indexes()])
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let result: ProjectDoc | undefined

      await withTransaction(async (session) => {
        result = await priorProject(deps, actor, input, receipt)
        if (result) return
        const project = await createProject(
          deps,
          actor,
          {
            name: input.name,
            instructions: input.objective,
            visibility: 'private',
            memberIds: [],
            repos: [],
          },
          { id: input.attemptId, receipt, session },
        )
        const now = deps.now()

        await entries().insertMany(
          decisions.map(({ hash, text, decisionSubject, decision }) => ({
            _id: randomUUID(),
            teamId: actor.teamId,
            projectId: project._id,
            target: noteTarget(project._id),
            audience: 'project',
            kind: 'decision',
            decisionSubject,
            decision,
            authorId: actor.userId,
            editorId: actor.userId,
            origin: 'human',
            readers: [],
            invited: [],
            publicEpoch: 0,
            hashes: [hash],
            text,
            words: terms(text),
            version: 1,
            createdAt: now,
            updatedAt: now,
            expiresAt: null,
            forgottenAt: null,
          })),
          { session },
        )
        if (confirmedAt !== (await verifySelection(actor, input))) throw unavailable()
        result = project
      })
      if (result) return result
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error
      const saved = await priorProject(deps, actor, input, receipt)

      if (saved) return saved
    }
  }

  throw conflict()
}
