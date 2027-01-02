import { unavailable } from './bindings.ts'
import { callChat, chatMcpUrl, fields, toolText } from './chat-tools.ts'
import { planToolName } from './plan-tool.ts'

import type { EngineTool } from './turn.ts'

const capability = 'engine_plan_capabilities'
const names = new Set([
  'channel_read',
  'channel_post',
  'request_user_decision',
  'update_self',
  planToolName,
])

type Binding = { sessionId: string; turnKey: string; proposalId: string }
type Target = { id: string; project: string }
type Event = { seq: number; name: string }

export function planLedger(bound: Binding) {
  const events: Event[] = []
  let pending: string | undefined
  let valid = true
  let closed = false

  return {
    closed: () => closed,
    boundary(name: string, started: boolean) {
      if (closed) throw unavailable()
      if (started) {
        if (pending || events.length >= 128 || !names.has(name)) valid = false
        if (valid) events.push({ seq: events.length + 1, name })
        pending = name
      } else {
        if (pending !== name) valid = false
        pending = undefined
      }
    },
    executing(name: string) {
      if (closed) throw unavailable()
      if (name !== pending) valid = false
    },
    close(hasFollowers: boolean) {
      if (closed) throw unavailable()
      closed = true
      if (
        !valid ||
        hasFollowers ||
        pending !== planToolName ||
        events.at(-1)?.name !== planToolName
      )
        return

      return {
        ...bound,
        v: 1,
        events,
        end: { lastSeq: events.length, proposalId: bound.proposalId },
      }
    },
  }
}

export type PlanLedger = ReturnType<typeof planLedger>
export type SealedPlanTurn = ReturnType<PlanLedger['close']>

function options(value: unknown): Target[] {
  if (!Array.isArray(value) || !value.length || value.length > 100) throw unavailable()

  return value.map((item: unknown) => {
    const { id, project } = fields(item)

    if (
      typeof id !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(id) ||
      typeof project !== 'string' ||
      !project.trim() ||
      project.length > 200
    )
      throw unavailable()

    return { id, project }
  })
}

export async function negotiatePlan(
  server: string,
  env: Record<string, unknown>,
  token: () => string,
  signal: AbortSignal,
) {
  const url = chatMcpUrl(server, env)
  const credential = token()
  const { reply } = await callChat(url, credential, signal, capability, { versions: [1] }, 5000)
  const result = fields(fields(reply).result)

  token()
  const text = toolText(reply, credential, true)

  if (result.isError) {
    if (text === `Unknown tool: ${capability}`) return
    throw unavailable()
  }
  const { planTurn, sessionId, turnKey, proposalId, targets } = fields(result.structuredContent)

  if (planTurn !== 1) return
  if (
    typeof sessionId !== 'string' ||
    sessionId !== env.NUPHOS_SESSION_ID ||
    typeof turnKey !== 'string' ||
    !turnKey ||
    turnKey.length > 256 ||
    typeof proposalId !== 'string' ||
    !/^[a-f0-9-]{36}$/u.test(proposalId)
  )
    throw unavailable()
  if (Array.isArray(targets) && targets.length === 0) return
  const authorized = options(targets)
  const tool: EngineTool = {
    name: planToolName,
    description: `Prepare one plan in Mexerica Plugins only when the person asks. Use one project and its exact destination IDs: ${JSON.stringify(authorized)}. Keep each prompt limited to the task; never send credentials or chat history. This action ends the turn.`,
    parameters: {
      type: 'object',
      required: ['project', 'steps'],
      additionalProperties: false,
      properties: {
        label: { type: 'string', maxLength: 200 },
        project: { type: 'string', enum: [...new Set(authorized.map((item) => item.project))] },
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: {
            type: 'object',
            required: ['destination', 'prompt', 'result'],
            additionalProperties: false,
            properties: {
              destination: { type: 'string', enum: authorized.map((item) => item.id) },
              prompt: { type: 'string', minLength: 1, maxLength: 8000 },
              result: { type: 'boolean' },
              after: { type: 'integer', minimum: 0, maximum: 4 },
            },
          },
        },
      },
    },
    async run(input, cancel, evidence) {
      const live = token()
      const { reply: response } = await callChat(
        url,
        live,
        cancel,
        planToolName,
        input,
        30000,
        evidence,
      )

      token()

      return toolText(response, live)
    },
  }

  return { tool, ledger: planLedger({ sessionId, turnKey, proposalId }) }
}
