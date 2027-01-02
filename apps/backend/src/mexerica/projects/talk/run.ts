// One answer to one message of a project's conversation (MEP-2716): a session of its own on the
// sender's AI, with no tools, no history of its own, no connection and no memory. Only its final
// text comes back.
import { randomUUID } from 'node:crypto'

import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'
import { redactSecrets } from '@/lib/secrets/scan'
import { markSuspectTurn } from '@/mexerica/outside-check/suspect-turn'
import { ownAiAnswerLater } from '@/mexerica/own-ai-answer'

import { callableAgent } from '../agents/members'
import { reposForBots } from '../schema'

import { holdTalk, sharedProject } from './access'
import { senderAi, talkAiDeps } from './ai'
import { talkPrompt, talkSystem } from './context'
import { PROJECT_FILES_MARK, PROJECT_WRITES_MARK, projectFilesPermit } from './files'
import { PROJECT_SEAT, talkMessageId, talkMessages, talkRuns } from './store'

import type { TalkScope } from './access'
import type { TalkAiDeps } from './ai'
import type { TalkMessageDoc, TalkRunDoc, TalkRunState } from './store'
import type { ProjectDoc } from '../schema'
import type { AgentConversation } from '@/lib/agent/db/shared'

type Agent = AgentConversation | null

const ANSWER_MS = 4 * 60_000
const ANSWER_CHARS = 16_000
/** How often a running answer asks again whether it may go on. */
const WATCH_MS = 2000

export type TalkRunDeps = TalkAiDeps & {
  connect: NonNullable<Parameters<typeof ownAiAnswerLater>[1]>
  watchMs?: number
}

export const talkRunDeps: TalkRunDeps = {
  ...talkAiDeps,
  connect: (endpoint) =>
    OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: ANSWER_MS }),
}

/** The side conversation of one try, which nobody can write to and so nobody lifts its mark. */
export const talkSessionId = (run: Pick<TalkRunDoc, 'attempt'>) => `project-talk:${run.attempt}`

const withoutPaths = (text: string) =>
  text.replace(/(?:\/(?:home|Users|root|workspace)\/|[A-Za-z]:\\Users\\)[^\s"'`<>()[\]]*/gu, '…')

async function finish({ _id, attempt }: TalkRunDoc, state: TalkRunState) {
  await talkRuns().updateOne(
    { _id, attempt, state: 'running' },
    { $set: { state, updatedAt: new Date() } },
  )
}

/** An answer is everyone's to load, so a picture from outside stays a link. */
// The whole run of "!" goes: taking one of "!![" would leave an image behind.
const withoutImages = (text: string) =>
  text
    .split('[')
    .map((part, index, all) => {
      let end = part.length

      while (index < all.length - 1 && part[end - 1] === '!') end--

      return part.slice(0, end)
    })
    .join('[')

/** Only a project with repositories for its Agents has files to offer. */
async function filesFor(scope: TalkScope, run: TalkRunDoc, project: ProjectDoc, agent: Agent) {
  if (!reposForBots(project.repos).length) return

  const still = async () => (await standing(scope, run))?.project ?? null

  return {
    mark: PROJECT_FILES_MARK,
    key: `${scope.teamId}/${scope.projectId}`,
    system: await talkSystem(project, agent, 'read'),
    permit: projectFilesPermit(still),
    writes: {
      mark: PROJECT_WRITES_MARK,
      request: run.messageId,
      system: await talkSystem(project, agent, 'write'),
      permit: projectFilesPermit(still, true),
    },
  }
}

/** Whether this try may still go on, and the cited Agent as it stands now. */
async function standing(scope: TalkScope, run: TalkRunDoc) {
  const project = await sharedProject(scope)
  const agent = run.agentId === PROJECT_SEAT ? null : await callableAgent(run.agentId, scope)

  return project && (run.agentId === PROJECT_SEAT || agent) ? { project, agent } : null
}

/**
 * Stops the answer under way once its person leaves the project or the team, whichever server or
 * path took them out. A check that cannot be made changes nothing: the copy asks again.
 */
function watch(scope: TalkScope, run: TalkRunDoc, every = WATCH_MS) {
  const stop = new AbortController()
  const timer = setInterval(() => {
    standing(scope, run)
      .then((may) => {
        if (!may) stop.abort()
      })
      .catch((error: unknown) => {
        logError('mexerica.projects.talk_watch_failed', new Error((error as Error).name), {
          team_id: scope.teamId,
        })
      })
  }, every)

  return {
    signal: stop.signal,
    done: () => {
      clearInterval(timer)
    },
  }
}

async function copy(
  scope: TalkScope,
  run: TalkRunDoc,
  asked: TalkMessageDoc,
  answer: string,
  suspect: boolean,
) {
  const now = await standing(scope, run)
  const text = withoutImages(withoutPaths((await redactSecrets(answer)).redacted)).trim()

  if (!now || !text) return finish(run, 'failed')
  await withTransaction(async (session) => {
    const seq = await holdTalk(scope, session)
    const { matchedCount } = await talkRuns().updateOne(
      { _id: run._id, attempt: run.attempt, state: 'running' },
      { $set: { state: 'done', updatedAt: new Date() } },
      { session },
    )

    if (!matchedCount) return
    await talkMessages().insertOne(
      {
        _id: `${talkMessageId(scope.projectId, run.messageId)}:${scope.userId}:${run.agentId}`,
        teamId: scope.teamId,
        projectId: scope.projectId,
        seq,
        userId: scope.userId,
        name: asked.name,
        agentId: run.agentId,
        agentName: now.agent?.title ?? now.project.name,
        replyTo: run.messageId,
        text,
        ...(suspect ? { suspect: true as const } : {}),
        createdAt: new Date(),
      },
      { session },
    )
  })
}

async function answerRun(scope: TalkScope, run: TalkRunDoc, deps: TalkRunDeps, files: boolean) {
  const before = await standing(scope, run)
  const asked = await talkMessages().findOne({
    _id: talkMessageId(scope.projectId, run.messageId),
    userId: scope.userId,
  })

  if (!before || !asked) return finish(run, 'failed')
  const ai = await senderAi(scope, before.agent, deps)

  if ('state' in ai) return finish(run, ai.state)
  const sessionId = talkSessionId(run)
  const watched = watch(scope, run, deps.watchMs)
  let suspect = false
  const answer = await ownAiAnswerLater(
    {
      provider: ai.provider,
      endpoint: ai.endpoint,
      ...(ai.model ? { model: ai.model } : {}),
      system: await talkSystem(before.project, before.agent),
      files: files ? await filesFor(scope, run, before.project, before.agent) : undefined,
      scope: { teamId: scope.teamId, sessionId },
      about: before.agent?.sessionId,
      ready: async () => Boolean(await standing(scope, run)),
      text: async () => {
        const prompt = await talkPrompt(scope, before.project, asked)

        suspect = prompt.quoted
        // On record before any of it is handed over: without the mark, nothing is sent.
        if (suspect) await markSuspectTurn(sessionId)

        return prompt.text
      },
      maxChars: ANSWER_CHARS,
      timeoutMs: ANSWER_MS,
      signal: watched.signal,
    },
    deps.connect,
  ).finally(watched.done)

  if (answer === undefined) return finish(run, 'failed')
  await copy(scope, run, asked, answer, suspect)
}

export async function runTalk(scope: TalkScope, run: TalkRunDoc, deps: TalkRunDeps, files = true) {
  try {
    await answerRun(scope, run, deps, files)
  } catch (error) {
    // Only the kind of error: its message may quote the conversation.
    logError('mexerica.projects.talk_failed', new Error((error as Error).name), {
      team_id: scope.teamId,
    })
    await finish(run, 'failed')
  }
}

export const newAttempt = () => randomUUID()
