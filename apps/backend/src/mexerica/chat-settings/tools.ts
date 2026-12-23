// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { requestOwner } from '@/lib/claude-code-preview/preview-tools/decision-requests'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'
import { mayProposeInstructions } from '@/mexerica/engine/instructions'
import { ENGINE } from '@/mexerica/engine/report'

import { changeFaceAlone } from '../act-alone/bot-face'
import { PLUGINS_BRAND_NAME } from '../brand'

import {
  chatSettingsAvailable,
  editableById,
  PROPOSAL_TTL_MS,
  SETTINGS,
  settingById,
} from './catalog'
import { mongoProposalStore } from './store'

import type { Editable, SettingDefinition, SettingScope } from './catalog'
import type { ProposalStore } from './store'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

export const READ_TOOL = 'mexerica_settings_read'
export const PROPOSE_TOOL = 'mexerica_settings_propose'

/** How many proposals one conversation keeps open at once. */
export const MAX_OPEN_PROPOSALS = 5

const SETTING_IDS = SETTINGS.map((setting) => setting.id)

/** Why nobody may change settings from this turn, or null. */
export function settingScopeProblem(ctx: PreviewToolContext): string | null {
  if (ctx.agentRuntime === ENGINE) return 'Ask the owner to edit these instructions in Bot details.'
  if (ctx.turnOrigin === 'trigger')
    return 'Settings are changed only in a live chat with the person, never from an automation.'
  if (requestOwner(ctx) !== ctx.userId)
    return 'Only the person who owns this conversation can change settings from the chat.'

  return null
}

/** Who changes settings from this turn: the person in their own conversation. */
export function settingScope(ctx: PreviewToolContext): SettingScope {
  return { userId: ctx.userId, teamId: ctx.teamId, sessionId: ctx.sessionId }
}

export type ChatSettingsToolDeps = {
  store: ProposalStore
  now: () => Date
  editable: (id: string) => Editable | undefined
  /** Changes a face with its undo on record; null leaves it to the card, as does leaving it out. */
  changeFace?: typeof changeFaceAlone
}

const defaults: ChatSettingsToolDeps = {
  store: mongoProposalStore,
  now: () => new Date(),
  editable: editableById,
  changeFace: changeFaceAlone,
}

async function readSettings(scope: SettingScope, deps: ChatSettingsToolDeps, id?: string) {
  const chosen = (id ? SETTINGS.filter((setting) => setting.id === id) : SETTINGS).flatMap(
    (setting): SettingDefinition[] => {
      if (setting.kind === 'screen') return [setting]
      const editable = deps.editable(setting.id)

      return editable ? [editable] : []
    },
  )

  if (chosen.length === 0) return toolError(`Unknown setting. Known: ${SETTING_IDS.join(', ')}.`)
  const settings = await Promise.all(
    chosen.map(async (setting) => {
      if (setting.kind === 'screen')
        return { id: setting.id, change: 'screen_only', where: setting.where }
      const now = await setting.read(scope)

      return {
        id: setting.id,
        change: 'propose',
        about: setting.about,
        ...(typeof now === 'string' ? { unavailable: now } : now),
      }
    }),
  )

  return toolResult({ settings })
}

async function propose(
  ctx: PreviewToolContext,
  args: Record<string, unknown>,
  deps: ChatSettingsToolDeps,
) {
  const scope = settingScope(ctx)
  const id = typeof args.setting === 'string' ? args.setting : ''
  const value = typeof args.value === 'string' ? args.value : undefined
  const key = typeof args.key === 'string' ? args.key.slice(0, 200) : undefined
  const setting = deps.editable(id)

  if (!setting) {
    const known = settingById(id)

    return toolError(
      known?.kind === 'screen'
        ? `This is changed only in the app, never from the chat: ${known.where}.`
        : `Unknown setting. Known: ${SETTING_IDS.join(', ')}.`,
    )
  }
  if (value === undefined || value.length > 500) return toolError('Pass `value` as a string.')
  if (key !== undefined && !setting.key) return toolError('This setting takes no `key`.')
  if ((await deps.store.openCount(scope.sessionId, deps.now())) >= MAX_OPEN_PROPOSALS)
    return toolError(
      'Too many open proposals here: wait for the person to answer the cards already shown.',
    )
  const current = await setting.resolve(scope, key)

  if (typeof current === 'string') return toolError(current)
  if (ctx.agentRuntime === ENGINE && current.botId !== ctx.sessionId)
    return toolError('The selected Bot is unavailable.')
  const next = setting.canonical(value)

  if (next === null) return toolError('That value is not valid for this setting.')
  const problem = setting.check(next, current)

  if (problem) return toolError(problem)
  const displayed = setting.displayOf(next, current)
  const done =
    setting.id === 'bot.avatar'
      ? await deps.changeFace?.(ctx, current, { value: next, display: displayed })
      : null

  if (done) return toolResult(done)
  const proposal = await deps.store.create(
    {
      teamId: scope.teamId,
      sessionId: scope.sessionId,
      forUserId: scope.userId,
      setting: setting.id,
      ...(key ? { key } : {}),
      botId: current.botId,
      // The whole setting is written at once, whatever option `key` names: one lock for it.
      lock: [scope.teamId, setting.id, current.botId].join('|'),
      targetName: current.targetName,
      before: current.value,
      beforeDisplay: current.display,
      after: next,
      afterDisplay: displayed,
    },
    deps.now(),
    PROPOSAL_TTL_MS,
  )

  logEvent('info', 'mexerica.chat_settings.proposed', {
    session_id: scope.sessionId,
    setting: setting.id,
    proposal_id: proposal._id.toHexString(),
  })

  return toolResult({
    proposalId: proposal._id.toHexString(),
    setting: setting.id,
    target: proposal.targetName,
    before: proposal.beforeDisplay,
    after: proposal.afterDisplay,
    expiresAt: proposal.expiresAt.toISOString(),
    next:
      'Nothing changed yet. Call request_user_decision now with category `preference`, ' +
      `\`mexericaSettings: { proposalId: "${proposal._id.toHexString()}" }\`, a short question and two options in their language (authorize / keep as is). ` +
      'The card shows before and after and runs the change only if they authorize it there.',
  })
}

const definitions = [
  {
    name: READ_TOOL,
    description:
      'Read the Mexerica settings you can help with in this conversation: their current values, and which are changed only in the app. ' +
      `To change one, call ${PROPOSE_TOOL}; it changes nothing until the person authorizes it in its card, which shows the exact value before and after. ` +
      'Never say a setting changed until you are told the card was authorized and done, or the result itself says changed. ' +
      'Settings marked screen_only (keys and secrets, members and roles, ownership, billing, deleting or leaving, and the rest) are never changed from the chat: tell the person where to change them in the app. ' +
      `Call the catalog "${PLUGINS_BRAND_NAME}". Never ask for a key, token or password in the chat.`,
    inputSchema: {
      type: 'object',
      properties: {
        setting: { type: 'string', enum: SETTING_IDS, description: 'One setting; omit for all.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: PROPOSE_TOOL,
    description:
      'Propose changing one Mexerica setting. It changes nothing: it returns a proposalId for the authorization card (request_user_decision with `mexericaSettings`), where the person sees before and after and decides. Only a new face may be done at once, where the person can undo it: the result then says changed, and there is no card to show.',
    inputSchema: {
      type: 'object',
      properties: {
        setting: {
          type: 'string',
          enum: SETTINGS.filter((setting) => setting.kind === 'propose').map(
            (setting) => setting.id,
          ),
        },
        key: {
          type: 'string',
          description:
            "The item from the read: bot.model_config's configId, automation.enabled's triggerId or team.instructions' instructionId.",
        },
        value: { type: 'string', description: 'The new value.' },
      },
      required: ['setting', 'value'],
      additionalProperties: false,
    },
  },
] as const

/** The Bot's settings tools; none while the flag is off. */
export function chatSettingsToolModule(
  deps: ChatSettingsToolDeps = defaults,
  flags?: { mexericaChatSettings?: boolean },
): PreviewToolModule {
  if (!chatSettingsAvailable(flags)) return { definitions: [], handlers: () => ({}) }

  return {
    definitions,
    handlers: (ctx) => ({
      [READ_TOOL]: async (args) => {
        const problem = settingScopeProblem(ctx)

        if (problem) return toolError(problem)
        const scope = settingScope(ctx)

        return await readSettings(
          scope,
          deps,
          typeof args.setting === 'string' ? args.setting : undefined,
        )
      },
      [PROPOSE_TOOL]: async (args) => {
        const problem = settingScopeProblem(ctx)

        if (problem && !(await mayProposeInstructions(ctx, args.setting, ctx.sessionId)))
          return toolError(problem)

        return await propose(ctx, args, deps)
      },
    }),
  }
}
