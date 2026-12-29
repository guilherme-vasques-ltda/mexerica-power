import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { runtimeCatalog, sessionConfigView } from '@/lib/claude-code-preview/session-config'
import { displayedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { requestClient } from '@/lib/request-origin'

import { botMentions } from '../channel-mentions'

import { OTHER_AI_CARD, modelVerdict, namedUnrestricted, needsList, openRouterList } from './models'

import type { AgentConversation } from '@/lib/agent/db'
import type { RuntimeLoginStatus } from '@/lib/claude-code-preview/runtime-login-store'
import type { SessionConfigOption } from '@/lib/claude-code-preview/session-config-options'
import type { Context } from 'hono'

type Header = Pick<Context, 'req'>

export const currentList = openRouterList()

/** On only for the iPhone and iPad app, and only on a server that turned it on. */
export const limitsModels = (c: Header) =>
  config.mexericaIosModelLimits && requestClient((name) => c.req.header(name)) === 'ios'

/** Announced so the app hides "Other compatible AI" before anyone picks it. */
export const iosModelLimitCapabilities = () =>
  config.mexericaIosModelLimits ? { iosModelLimits: 1 } : {}

const notHere = () =>
  new AppError(
    409,
    'model_not_on_ios',
    'This AI model is not available on iPhone and iPad. Choose another model, or continue on a computer.',
  )

export async function assertModel(c: Header, model: string | undefined, list = currentList) {
  if (!model || !limitsModels(c)) return
  if (modelVerdict(model, needsList(model) ? await list() : undefined) !== 'allowed')
    throw notHere()
}

/** The picker without the models that stay out. The one in use keeps its name. */
export async function limitedOptions<State extends { options: SessionConfigOption[] }>(
  c: Header,
  state: State,
  list = currentList,
): Promise<State> {
  if (!limitsModels(c)) return state
  const listed = state.options.some(
    ({ kind, options }) => kind === 'model' && options.some(({ value }) => needsList(value)),
  )
  const known = listed ? await list() : undefined

  return {
    ...state,
    options: state.options.map((option) =>
      option.kind === 'model'
        ? {
            ...option,
            options: option.options.filter(
              ({ value, name }) =>
                modelVerdict(value, known) === 'allowed' && !namedUnrestricted(name),
            ),
          }
        : option,
    ),
  }
}

/** The model the next turn would run on: the pick, else what its runtime uses by default. */
async function modelOf(conversation: AgentConversation, viewerUserId: string) {
  const attachment = conversation.claudeCodePreview
  const picked = attachment
    ? displayedPick(attachment, conversation.agentRuntime).model
    : conversation.initialSessionConfig?.model

  if (picked) return picked
  const { options } = await sessionConfigView({}, runtimeCatalog(conversation, viewerUserId))

  return options.find(({ kind }) => kind === 'model')?.currentValue
}

/** Before a message sent from the iPhone wakes an agent that runs on a model that stays out. */
export async function assertConversationModel(
  c: Header,
  conversation: AgentConversation | null | undefined,
  viewerUserId: string,
  read = modelOf,
  list = currentList,
) {
  if (!conversation || !limitsModels(c)) return
  await assertModel(c, await read(conversation, viewerUserId), list)
}

/** The same by the conversation's id: a call that reaches its Bot, an automation run by hand. */
export async function assertAgentModel(c: Header, id: string, viewerUserId: string) {
  if (!limitsModels(c)) return
  await assertConversationModel(c, await getConversationBySessionId(id), viewerUserId)
}

/**
 * The agents a post is for: the one of a private Bot chat, or the ones it wakes by name. In a group
 * where nobody is named, each agent decides whether to answer, and the group goes on.
 */
export async function assertChannelModels(
  c: Header,
  channel: Pick<AgentConversation, 'agentSessionIds'>,
  mentions: unknown,
  viewerUserId: string,
  check = assertAgentModel,
) {
  if (!limitsModels(c)) return
  const agents = channel.agentSessionIds ?? []
  const named = (botMentions(mentions, agents) ?? []).flatMap(({ id, mode }) =>
    mode === 'wake' ? [id] : [],
  )

  for (const id of agents.length === 1 ? agents : named) await check(c, id, viewerUserId)
}

const staysOut = (value: string, label?: string) =>
  value === OTHER_AI_CARD || namedUnrestricted(value, label)

/** The sign-in steps without "Other compatible AI" or a provider named as unrestricted, and its refusal from an app that still shows it. */
export function limitedLogin<Status extends Pick<RuntimeLoginStatus, 'step'>>(
  c: Header,
  status: Status,
): Status {
  if (status.step?.kind !== 'choose' || !limitsModels(c)) return status
  const options = status.step.options.filter(({ value, label }) => !staysOut(value, label))

  return { ...status, step: { ...status.step, options } }
}

export function assertLoginChoice(c: Header, answer: string) {
  if (staysOut(answer) && limitsModels(c)) throw notHere()
}
