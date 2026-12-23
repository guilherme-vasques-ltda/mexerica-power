// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { Rejected } from './adapter'
import {
  connect,
  dispatch,
  idSchema,
  parse,
  requireId,
  state,
  summary,
  uuidSchema,
  validateInput,
  validateTarget,
} from './mcp-common'
import { createMcpTransport } from './mcp-transport'

import type { Adapter, Remote } from './adapter'
import type { McpTransport } from './mcp-transport'

const t3Run = z.object({
  threadId: idSchema,
  runId: idSchema.nullish(),
  status: z.string().nullable(),
})
const t3Read = z.object({
  thread: z.object({
    threadId: idSchema,
    projectId: idSchema,
    status: z.string(),
    latestRunId: idSchema.nullish(),
    pendingRequestCount: z.number().int().nonnegative().optional(),
  }),
  items: z.array(z.object({ type: z.string(), text: z.string().nullable() })),
})

function t3Remote(value: unknown, expectedId?: string): Remote {
  const row = parse(t3Run, value)

  if (expectedId && row.threadId !== expectedId) throw new Error('MCP thread mismatch')

  return { id: row.threadId, runId: row.runId ?? undefined, status: state(row.status) }
}

/** Server-only adapters: explicit tool names; no MCP tools are exposed to the assistant. */
export function createT3Adapter(transport: McpTransport = createMcpTransport()): Adapter {
  return {
    validate: (target) => {
      validateTarget(target, 't3')
    },
    async verify(target, token) {
      validateTarget(target, 't3')
      const client = await connect(target, token, transport)
      const project = parse(
        z.object({ id: idSchema }),
        await client.call('t3_project_read', { projectId: target.project }),
      )

      if (project.id !== target.project) throw new Rejected('T3 project not accessible')

      return `T3 Code: projeto ${target.project}; agente e permissões definidos no projeto.`
    },
    async launch(target, token, prompt, requestId) {
      validateInput(prompt, requestId)
      validateTarget(target, 't3')
      const client = await connect(target, token, transport)

      return await dispatch(
        client,
        't3_thread_launch',
        {
          projectId: target.project,
          title: `Mexerica ${requestId}`,
          message: prompt,
          clientRequestId: requestId,
          workspaceStrategy: {
            type: 'worktree',
            ...(target.branch ? { baseRef: target.branch } : {}),
          },
        },
        { id: requestId, status: 'unknown' },
        (value) => t3Remote(value),
      )
    },
    async status(target, token, remote, includeResult) {
      requireId(remote.id)
      validateTarget(target, 't3')
      const client = await connect(target, token, transport)
      const row = parse(
        t3Read,
        await client.call('t3_thread_read', { threadId: remote.id, limit: 20 }),
      )

      if (row.thread.threadId !== remote.id || row.thread.projectId !== target.project)
        throw new Error('MCP thread mismatch')

      return {
        id: remote.id,
        runId: row.thread.latestRunId ?? undefined,
        status: row.thread.pendingRequestCount ? 'waiting' : state(row.thread.status),
        ...(includeResult
          ? {
              summary: summary(
                row.items
                  .filter((item) => item.type === 'assistant_message')
                  .map((item) => item.text ?? '')
                  .join('\n'),
                token,
              ),
            }
          : {}),
      }
    },
    async followUp(target, token, remote, prompt, requestId) {
      requireId(remote.id)
      validateInput(prompt, requestId)
      validateTarget(target, 't3')
      const client = await connect(target, token, transport)

      return await dispatch(
        client,
        't3_thread_send',
        { threadId: remote.id, message: prompt, mode: 'auto', clientRequestId: requestId },
        remote,
        (value) => t3Remote(value, remote.id),
      )
    },
    async stop(target, token, remote) {
      requireId(remote.id)
      if (remote.runId) requireId(remote.runId)
      validateTarget(target, 't3')
      const client = await connect(target, token, transport)

      // Interrupt only this run; do not kill processes, cancel children, or drain queued work.
      return await dispatch(
        client,
        't3_thread_interrupt',
        { threadId: remote.id, ...(remote.runId ? { runId: remote.runId } : {}) },
        remote,
        (value) => t3Remote(value, remote.id),
      )
    },
  }
}

const hostLaunch = z.object({
  workspace: z.object({ id: uuidSchema }),
  agents: z
    .array(
      z.union([
        z.object({ ok: z.literal(true), kind: z.enum(['terminal', 'chat']), sessionId: idSchema }),
        z.object({ ok: z.literal(false) }),
      ]),
    )
    .optional(),
})
const cloudLaunch = z.object({ id: uuidSchema, status: z.string().optional() })
const workspace = z.object({
  id: uuidSchema,
  projectId: idSchema.optional(),
  environmentId: idSchema.nullish(),
  agentStatus: z.string().nullish(),
  status: z.string().optional(),
  description: z.string().nullish(),
})

export function createParadevAdapter(transport: McpTransport = createMcpTransport()): Adapter {
  return {
    validate: (target) => {
      validateTarget(target, 'paradev')
    },
    async verify(target, token) {
      validateTarget(target, 'paradev')
      const client = await connect(target, token, transport)
      const cloud = target.host === 'cloud'
      const rows = parse(
        z.union([
          z.array(z.object({ id: idSchema })),
          z
            .object({ result: z.array(z.object({ id: idSchema })) })
            .transform((value) => value.result),
        ]),
        await client.call(
          cloud ? 'environments_list' : 'projects_list',
          cloud ? {} : { hostId: target.host },
        ),
      )

      if (!rows.some((row) => row.id === target.project))
        throw new Rejected('Paradev target not accessible')

      return `Paradev: ${cloud ? 'ambiente cloud' : 'projeto no host'} ${target.project}; agente ${target.agent}.`
    },
    async launch(target, token, prompt, requestId) {
      validateInput(prompt, requestId)
      validateTarget(target, 'paradev')
      const client = await connect(target, token, transport)
      const cloud = target.host === 'cloud'

      return await dispatch(
        client,
        'workspaces_create',
        {
          ...(cloud
            ? { environment: target.project }
            : { hostId: target.host, projectId: target.project }),
          name: `Mexerica ${requestId}`,
          ...(target.branch ? { baseBranch: target.branch } : {}),
          agents: [{ agent: target.agent, prompt }],
        },
        { id: requestId, status: 'unknown' },
        (value) => {
          if (cloud) {
            const row = parse(cloudLaunch, value)

            return { id: row.id, status: state(row.status) }
          }
          const row = parse(hostLaunch, value)
          const agent = row.agents?.[0]

          if (!agent) return { id: row.workspace.id, status: 'unknown' }
          if (!agent.ok) return { id: row.workspace.id, status: 'failed' }

          return {
            id: row.workspace.id,
            runId: `${agent.kind}:${agent.sessionId}`,
            status: 'running',
          }
        },
      )
    },
    async status(target, token, remote, includeResult) {
      if (!uuidSchema.safeParse(remote.id).success)
        throw new Rejected('Invalid workspace identifier')
      validateTarget(target, 'paradev')
      const client = await connect(target, token, transport)
      const host = target.host === 'cloud' ? {} : { hostId: target.host }
      const row = parse(workspace, await client.call('workspaces_get', { ...host, id: remote.id }))

      if (
        row.id !== remote.id ||
        (row.projectId && row.projectId !== target.project) ||
        (row.environmentId && row.environmentId !== target.project)
      )
        throw new Error('MCP workspace mismatch')
      let status = state(row.agentStatus)
      let result: string | undefined

      if (remote.runId) {
        const match = /^(terminal|chat):([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/.exec(remote.runId)

        if (!match) throw new Rejected('Invalid agent session')
        const ref = {
          ...host,
          workspaceId: remote.id,
          [match[1] === 'chat' ? 'sessionId' : 'terminalId']: match[2],
        }

        try {
          const wait = parse(
            z.object({ state: z.string() }),
            await client.call('agents_wait', { ...ref, timeoutSeconds: 1 }),
          )

          status = state(wait.state)
        } catch {
          // The wait can fail while the agent works, so what the workspace itself says stands.
          // It does not say this agent finished, so anything else stays uncertain.
          if (status !== 'running' && status !== 'waiting') status = 'unknown'
        }
        if (includeResult && match[1] === 'terminal') {
          const transcript = parse(
            z.object({ text: z.string() }),
            await client.call('agents_read', ref),
          )

          result = summary(transcript.text, token)
        }
      }

      return {
        id: remote.id,
        runId: remote.runId,
        status,
        ...(includeResult && result ? { summary: result } : {}),
      }
    },
  }
}

export const paradev: Adapter = createParadevAdapter()
export const t3: Adapter = createT3Adapter()
