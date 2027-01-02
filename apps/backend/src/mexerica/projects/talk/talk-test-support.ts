// A team, projects, people with their own computers and a computer's ACP runtime that is not real,
// for the tests of a shared project's conversation (MEP-2716).
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { projects } from '../store'

import { createProjectTalkRoutes } from './routes'
import { sendToTalk } from './send'

import type { TalkRunDeps } from './run'
import type { TalkSend } from './send'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

export const oid = () => new ObjectId().toHexString()

type Runtime = {
  provider: string
  env: Record<string, string>
  defaults?: { model?: string }
}

export type Session = {
  runtimeId: string
  userId: string
  cwd: string
  mcpServers: unknown[]
  system: string
  runtime: Runtime
  prompt?: string
  permission?: unknown
  permit?: (request: unknown) => Promise<unknown>
  cancelled?: boolean
  /** Resolves once the server gives up on this session. */
  stopped: Promise<void>
}

export const MARK = 'claude-agent-acp@0.74.0+mexerica-toolless-turn.1'

export function fakeComputer() {
  const sessions: Session[] = []
  const state = {
    adapter: MARK,
    instances: new Map<string, LocalRuntimeInstance[]>(),
    answer: 'the answer',
    during: undefined as ((session: Session) => Promise<void>) | undefined,
    /** Runs once the session is open, before any text is handed over. */
    opened: undefined as (() => Promise<unknown>) | undefined,
  }
  const client = (runtimeId: string, userId: string) => {
    let session: Session | undefined
    let stop = () => {}

    return {
      initialize: () =>
        Promise.resolve({
          agentCapabilities: {
            mcpCapabilities: { http: true },
            _meta: {
              'dev.openab/adapterVersion': state.adapter,
              'dev.openab/permissionRelay': true,
              'dev.openab/sessionAuthority': 2,
            },
          },
        }),
      createSession: async (
        cwd: string,
        mcpServers: unknown[],
        system: string,
        runtime: Runtime,
      ) => {
        const stopped = new Promise<void>((resolve) => {
          stop = resolve
        })

        session = { runtimeId, userId, cwd, mcpServers, system, runtime, stopped }
        sessions.push(session)
        await state.opened?.()

        return { sessionId: randomUUID() }
      },
      prompt: async (
        _id: string,
        text: string,
        onText: (delta: string) => void,
        _update: unknown,
        onPermission: (request: unknown) => Promise<unknown>,
      ) => {
        const opened = session

        if (!opened) throw new Error('No session')
        opened.prompt = text
        opened.permit = onPermission
        await state.during?.(opened)
        opened.permission = await onPermission({
          sessionId: 'session',
          toolCall: { toolCallId: 'call', title: 'Bash' },
          options: [
            { kind: 'allow_once', optionId: 'yes' },
            { kind: 'reject_once', optionId: 'no' },
          ],
        })
        onText(state.answer)

        return { stopReason: 'end_turn' }
      },
      cancel: () => {
        if (session) session.cancelled = true
        stop()
      },
      closeSession: () => Promise.resolve(),
      close: () => null,
    }
  }
  const deps: TalkRunDeps = {
    runtimes: (_teamId, userId) => Promise.resolve(state.instances.get(userId) ?? []),
    endpoint: (_teamId, runtimeId, userId) =>
      Promise.resolve({
        url: `ws://${runtimeId}`,
        authKey: 'transport',
        runtimeId,
        local: { userId, deviceId: runtimeId },
      }),
    connect: (endpoint) =>
      Promise.resolve(
        client(endpoint.runtimeId ?? '', endpoint.local?.userId ?? '') as unknown as Awaited<
          ReturnType<TalkRunDeps['connect']>
        >,
      ),
  }

  return { deps, sessions, state }
}

export const instance = (
  userId: string,
  id: string,
  more: Partial<LocalRuntimeInstance['local']> = {},
  provider: LocalRuntimeInstance['provider'] = 'claude-code',
): LocalRuntimeInstance => ({
  id,
  provider,
  label: id,
  status: 'active',
  kind: 'local',
  createdAt: '',
  local: {
    ownerUserId: userId,
    deviceId: id,
    deviceLabel: id,
    online: true,
    signedIn: true,
    ...more,
  },
})

export async function makeTeam(teamId: string, userIds: string[]) {
  await teams().insertOne({
    _id: new ObjectId(teamId),
    name: 'Team',
    ownerID: new ObjectId(userIds[0]),
    createdAt: new Date(),
    updatedAt: new Date(),
    members: userIds.map((id) => ({
      userId: new ObjectId(id),
      role: 'EDITOR',
      joinedAt: new Date(),
    })),
  } as never)
}

export async function makeProject(
  teamId: string,
  createdBy: string,
  more: Record<string, unknown> = {},
) {
  const _id = randomUUID()

  await projects().insertOne({
    _id,
    teamId,
    name: 'Aurora Shop',
    folder: `aurora-${_id}`,
    repos: [],
    instructions: 'End every answer with the word tangerine.',
    visibility: 'team',
    memberIds: [],
    createdBy,
    revision: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...more,
  } as never)

  return _id
}

export async function makeAgent(
  teamId: string,
  userId: string,
  title: string,
  more: Record<string, unknown> = {},
) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title,
    avatar: '05-rembrandt',
    generalAccess: 'none',
    agentRuntime: 'claude-code',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...more,
  } as never)

  return sessionId
}

export async function ask(
  deps: TalkRunDeps,
  scope: { teamId: string; userId: string; projectId: string },
  send: Partial<TalkSend> = {},
) {
  const full = { messageId: randomUUID(), text: 'Go', agentIds: ['project'], ...send }

  await (
    await sendToTalk(scope, full, deps)
  ).done

  return full.messageId
}

/** The routes as the server mounts them, with what the sign-in would have said. */
export function request(
  deps: TalkRunDeps,
  marks: Record<string, unknown>,
  path: string,
  body?: unknown,
  on = true,
) {
  const app = new Hono<{ Variables: Record<string, unknown> }>()

  app.use('*', async (c, next) => {
    for (const [key, value] of Object.entries({ teamRole: 'EDITOR', ...marks })) c.set(key, value)
    await next()
  })
  app.route('/', createProjectTalkRoutes(() => on, deps) as never)
  app.onError((error, c) => c.text(error instanceof AppError ? error.code : String(error), 418))

  return app.request(
    path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
  )
}
