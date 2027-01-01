import { modelAllowed } from '../../../../../packages/model-policy/src/model-policy.ts'

import { agentConversations } from '@/lib/agent/db/shared'
import { modelPrice } from '@/lib/agent/model-pricing'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { ENGINE } from '@/mexerica/engine/report'
import { keyReady, ownKey } from '@/mexerica/next-prompt/replies/models'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'
import { reserveKeyCheck } from '@/mexerica/voice/key-store'

import type { Owner } from './settings'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

/** Companies whose terms say they do not train on what their API receives unless the customer agrees. */
const COMPANIES = new Set([
  'amazon-bedrock',
  'anthropic',
  'azure',
  'fireworks',
  'groq',
  'openai',
  'openrouter',
  'xai',
])
/** OpenRouter passes the request on, so there the maker of the model counts. */
const MAKERS = new Set(['anthropic', 'google', 'meta', 'openai', 'x-ai'])
/** US dollars per million tokens written. Above it, a cheaper model of the same company answers. */
const DEAR = 5
const TIMEOUT_MS = 5000
const PER_DAY = 100
const DAY_MS = 24 * 60 * 60 * 1000

export type OwnPick = { runtimeId: string; model: string }
export type OwnConnection = {
  runtimeId: string
  label: string
  company: string
  /** False also while the key is not ready, so that its place never goes to another company. */
  online: boolean
  models: string[]
  /** What helps when the person leaves the choice to Mexerica. */
  model: string
  /** The model of this connection, when a cheaper one helps in its place. */
  insteadOf?: string
  /** The one the person used last in a conversation: its company already receives what they write. */
  inUse?: true
}

const makerOf = (model: string) => model.split('/')[0]?.toLowerCase() ?? ''

function lighter(model: string, models: readonly string[], company: string) {
  const own = modelPrice(model)

  if (!own || own.output <= DEAR) return model
  const others = models.flatMap((id) => {
    const price = company !== 'openrouter' || makerOf(id) === makerOf(model) ? modelPrice(id) : null

    return price && price.output < own.output ? [{ id, output: price.output }] : []
  })

  return others.toSorted((a, b) => a.output - b.output)[0]?.id ?? model
}

export function ownConnection(
  instance: LocalRuntimeInstance,
  userId: string,
): OwnConnection | undefined {
  const { engine, deviceLabel, agentLabel, online } = instance.local
  const company = engine?.company

  if (!ownKey(instance, userId) || !company || !COMPANIES.has(company)) return
  const models = (engine.models ?? (engine.model ? [engine.model] : [])).filter(
    (id) => modelAllowed(id) && (company !== 'openrouter' || MAKERS.has(makerOf(id))),
  )
  const chosen = engine.model && models.includes(engine.model) ? engine.model : models[0]

  if (!chosen) return
  const model = lighter(chosen, models, company)

  return {
    runtimeId: instance.id,
    label: [agentLabel, deviceLabel].filter(Boolean).join(' · ') || instance.label,
    company,
    online: online && keyReady(instance),
    models,
    model,
    ...(model !== chosen && { insteadOf: chosen }),
  }
}

export async function ownConnections(
  { userId, teamId }: Owner,
  list = listOwnLocalRuntimes,
): Promise<OwnConnection[]> {
  const found = (await list(teamId, userId)).flatMap((one) => ownConnection(one, userId) ?? [])

  if (!found.length) return []
  const last = await agentConversations().findOne(
    {
      userId,
      teamId,
      agentRuntime: ENGINE,
      runtimeId: { $in: found.map(({ runtimeId }) => runtimeId) },
      messageCount: { $gt: 0 },
    },
    { sort: { lastActiveAt: -1 }, projection: { runtimeId: 1 }, maxTimeMS: 1000 },
  )

  return found.map((one) =>
    one.runtimeId === last?.runtimeId ? { ...one, inUse: true as const } : one,
  )
}

/** One short answer on the person's own key, in a session with no tools; nothing when it takes long. */
export async function askOwnConnection(
  { userId, teamId }: Owner,
  sessionId: string,
  { runtimeId, model }: OwnPick,
  system: string,
  text: string,
  allowed: () => Promise<boolean>,
): Promise<string | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const late = new Promise<null>((resolve) => {
    signal.addEventListener('abort', () => resolve(null), { once: true })
  })
  const answer = async () => {
    const endpoint = await resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'transport')

    return (
      (await ownAiAnswer({
        provider: ENGINE,
        endpoint,
        model,
        system,
        text,
        scope: { teamId, sessionId },
        maxChars: 200,
        timeoutMs: TIMEOUT_MS,
        signal,
        ready: async () =>
          (await allowed()) &&
          (await reserveKeyCheck(`memory-search:${userId}`, PER_DAY, DAY_MS)) &&
          !signal.aborted,
      })) ?? null
    )
  }

  return Promise.race([answer().catch(() => null), late])
}
