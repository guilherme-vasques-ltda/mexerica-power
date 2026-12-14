// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { config } from '@/config'
import { mayProposeInstructions } from '@/mexerica/engine/instructions'
import { ENGINE } from '@/mexerica/engine/report'

import { chatSettingsAvailable } from './catalog'
import { chatSettingsOf, chatSettingsRequest } from './request'
import { mongoProposalStore } from './store'
import { settingScope, settingScopeProblem } from './tools'

import type { ProposalStore } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export { chatSettingsOf, chatSettingsRequest } from './request'
export type { ChatSettingsRequest } from './request'

type Flags = { mexericaChatSettings?: boolean }

/** The request_user_decision field, only offered while chat settings are on. */
export function chatSettingsSchema(flags: Flags = config.byos) {
  const shape = { mexericaSettings: chatSettingsRequest.optional() }

  return (chatSettingsAvailable(flags) ? shape : {}) as typeof shape
}

const EXCLUSIVE = [
  'mexericaConnect',
  'providers',
  'credentials',
  'secretName',
  'fields',
  'site',
  'questions',
  'device',
]

/** Why a request cannot draw the settings card as it asks for it, or null. */
export async function chatSettingsProblem(
  ctx: PreviewToolContext,
  input: Record<string, unknown>,
  store: Pick<ProposalStore, 'get' | 'markCarded'> = mongoProposalStore,
  flags: Flags = config.byos,
  now: Date = new Date(),
): Promise<string | null> {
  if (input.mexericaSettings === undefined) return null
  if (!chatSettingsAvailable(flags)) return 'Settings cannot be changed from the chat here.'
  const parsed = chatSettingsRequest.safeParse(input.mexericaSettings)

  if (!parsed.success)
    return '`mexericaSettings` takes only `proposalId`, from mexerica_settings_propose.'
  if (input.category !== 'preference') return '`mexericaSettings` belongs to category `preference`.'
  const extra = EXCLUSIVE.find((field) => input[field] !== undefined)

  if (extra) return `Do not pass \`${extra}\` with \`mexericaSettings\`.`
  if (!Array.isArray(input.options) || input.options.length !== 2)
    return 'Pass two `options` with `mexericaSettings` (authorize / keep as is), for apps that ask it as a plain question.'
  if (input.multiSelect) return 'A settings card takes one answer: drop `multiSelect`.'
  const problem = settingScopeProblem(ctx)

  if (problem && ctx.agentRuntime !== ENGINE) return problem
  const scope = settingScope(ctx)
  const proposal = await store.get(parsed.data.proposalId)

  if (
    !proposal ||
    proposal.sessionId !== scope.sessionId ||
    proposal.forUserId !== scope.userId ||
    proposal.teamId !== scope.teamId
  )
    return 'No such proposal in this conversation: propose the change again.'
  if (proposal.status !== 'open' || proposal.expiresAt <= now)
    return 'That proposal is no longer open: propose the change again.'
  if (problem && !(await mayProposeInstructions(ctx, proposal.setting, proposal.botId)))
    return problem
  if (!(await store.markCarded(parsed.data.proposalId, now)))
    return 'A card already shows that proposal: propose the change again for a new card.'

  return null
}

export const CHAT_SETTINGS_INSTRUCTION =
  'The user sees an authorization card below your message, with the value before and after: point to it in one short sentence that refers to "the card below". ' +
  'Nothing changes unless they authorize it in the card; you are told in a new message whether it was done. ' +
  'If instead the answer is one of your options as text, their app cannot draw the card and nothing changed: tell them to open the Mexerica app (Desktop, iPhone or Android) to authorize it there. ' +
  'Never treat a text answer as authorization and never say the setting changed until you are told so.'

/** What the bot is told once the card is drawn; nothing for any other question. */
export function chatSettingsReply(input: Record<string, unknown>): { instruction?: string } {
  return chatSettingsOf(input).mexericaSettings ? { instruction: CHAT_SETTINGS_INSTRUCTION } : {}
}

/**
 * The decision tools with `mexericaSettings` added to request_user_decision while chat settings
 * are on. Its strict schema keeps refusing the field otherwise, and keeps its own refinements.
 */
export function withChatSettings<T extends Record<string, unknown>>(
  tools: T,
  flags: Flags = config.byos,
): T {
  const request = tools.request_user_decision as { inputSchema?: unknown } | undefined
  const schema = request?.inputSchema

  if (!chatSettingsAvailable(flags) || !(schema instanceof z.ZodEffects)) return tools
  const inner: unknown = schema.innerType()

  if (!(inner instanceof z.ZodObject)) return tools
  const extended = new z.ZodEffects({
    ...schema._def,
    schema: inner.extend(chatSettingsSchema(flags)),
  })

  return { ...tools, request_user_decision: { ...request, inputSchema: extended } }
}
