// Asks the server, right before a message or a step in Chrome goes out, which model will answer it.
import { MexericaApiError } from '../api/mexerica-client'
import { modelAllowed, runsOwnModels } from '../../../../packages/model-policy/src/model-policy'

import type { MexericaClient, RuntimeSummary, SessionConfigState } from '../api/mexerica-client'

/** `unknown`: it could not be confirmed, and may be one of those refused. */
export type ModelVerdict = 'allowed' | 'refused' | 'unknown'

type Client = Pick<
  MexericaClient,
  'getConversation' | 'getConversationModelConfig' | 'getRuntimeModelConfig' | 'listRuntimes'
>

/** What the Agent reads when a step does not go out. The server cuts it at 500 characters. */
export const REFUSED_CALL: Record<Exclude<ModelVerdict, 'allowed'>, string> = {
  refused:
    'Refused: this conversation runs on a free model that may use what it receives to improve or train, so it cannot use Chrome. Nothing was done. Tell the person, in their language, to choose another model for this conversation and ask again. Do not retry or look for another way into Chrome.',
  unknown:
    'Refused: the model of this conversation could not be confirmed, so it cannot use Chrome now. Nothing was done. Ask the person, in their language, to choose a model for this conversation and ask again. Do not look for another way into Chrome.',
}

const modelOption = ({ options }: SessionConfigState) =>
  options.find((option) => option.kind === 'model')

/** The model set there, or '' when only the agent knows its default. */
function modelIn(config: SessionConfigState): string {
  const value = modelOption(config)?.currentValue ?? ''

  return value === 'default' ? '' : value
}

const judge = (model: string): ModelVerdict => (modelAllowed(model) ? 'allowed' : 'refused')

async function checkRuntime(
  client: Client,
  teamId: string,
  { id, provider }: Pick<RuntimeSummary, 'id' | 'provider'>,
): Promise<ModelVerdict> {
  if (runsOwnModels(provider)) return 'allowed'
  const config = await client.getRuntimeModelConfig(teamId, id)
  const model = modelIn(config)

  if (model) return judge(model)
  const choices = modelOption(config)?.options ?? []

  // An agent the person set up by hand may list no models, and then there is nothing to choose.
  if (!choices.length) return provider === 'custom' ? 'allowed' : 'unknown'

  return choices.every(({ value }) => modelAllowed(value)) ? 'allowed' : 'unknown'
}

/** Before the server places a conversation, any of its agents may be the one that answers. */
async function checkEveryRuntime(client: Client, teamId: string): Promise<ModelVerdict> {
  const runtimes = await client.listRuntimes(teamId)
  const verdicts = await Promise.all(runtimes.map((rt) => checkRuntime(client, teamId, rt)))

  return verdicts.find((verdict) => verdict !== 'allowed') ?? 'allowed'
}

/** `written`: for a message of the panel, whose chat may have stopped before the server kept it. */
export async function checkConversation(
  client: Client,
  teamId: string,
  sessionId: string,
  written = false,
): Promise<ModelVerdict> {
  try {
    const { agentRuntime, runtimeId } = await client.getConversation(sessionId, teamId, {
      omitMessages: true,
    })

    if (runsOwnModels(agentRuntime)) {
      return runtimeId ? 'allowed' : await checkEveryRuntime(client, teamId)
    }
    const model = modelIn(await client.getConversationModelConfig(sessionId, teamId))

    if (model) return judge(model)
    if (!runtimeId) return 'unknown'

    return await checkRuntime(client, teamId, { id: runtimeId, provider: agentRuntime })
  } catch (error) {
    if (!written || !(error instanceof MexericaApiError) || error.status !== 404) return 'unknown'

    return checkEveryRuntime(client, teamId).catch(() => 'unknown')
  }
}

/**
 * For a chat the server does not know yet. `runtimeId` is the agent it has to start on: with none
 * chosen the server picks one itself, which is fine only while every one of them is allowed.
 */
export async function checkNewChat(
  client: Client,
  teamId: string,
  picked: { runtimeId?: string; model?: string },
): Promise<{ verdict: ModelVerdict; runtimeId?: string }> {
  try {
    const runtimes = await client.listRuntimes(teamId)
    const online = runtimes.filter((rt) => rt.online)
    // The models on screen are the ones of this agent, so a model picked there belongs to it.
    const shown = picked.runtimeId || (picked.model && (online[0] ?? runtimes[0])?.id)

    if (shown) {
      const runtime = runtimes.find((rt) => rt.id === shown)

      if (!runtime) return { verdict: 'unknown' }

      return {
        verdict:
          picked.model && picked.model !== 'default'
            ? judge(picked.model)
            : await checkRuntime(client, teamId, runtime),
        runtimeId: shown,
      }
    }
    const verdicts = new Map(
      await Promise.all(
        runtimes.map(
          async (rt) =>
            [rt, await checkRuntime(client, teamId, rt).catch(() => 'unknown' as const)] as const,
        ),
      ),
    )
    const all = [...verdicts.values()]

    if (all.every((verdict) => verdict === 'allowed')) return { verdict: 'allowed' }
    const safe = online.find((rt) => verdicts.get(rt) === 'allowed')

    if (safe) return { verdict: 'allowed', runtimeId: safe.id }

    return { verdict: all.includes('refused') ? 'refused' : 'unknown' }
  } catch {
    return { verdict: 'unknown' }
  }
}
