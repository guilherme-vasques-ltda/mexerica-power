import { getConversationBySessionId } from '@/lib/agent/db'
import { getTeamMembers } from '@/lib/identity'

import { connectionPolicyRevisions } from '../connection-policy-store'
import { botOfConversation } from '../bot-storage/bots'
import { activeAudience } from '../plugins/runtime'

import { digest } from './ledger'
import { pluginPlanStatusApproval } from './plugin-adapter'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Owner = { teamId: string; userId: string }
export type StatusCall = { ctx: PreviewToolContext; call: string; planId: string }

/** Who owns the Bot since when, and what its connections allow; undefined for anyone else. */
async function manages({ teamId, userId }: Owner, botId: string) {
  const bot = await botOfConversation(botId, teamId)

  if (bot?.sessionId !== botId || bot.userId !== userId) return
  const [members, policies] = await Promise.all([
    getTeamMembers(teamId),
    connectionPolicyRevisions(teamId, [botId]),
  ])
  const member = members.find(({ id }) => id === userId)

  if (!member) return

  return {
    ownerRevision: digest([userId, member.joinedAt]),
    policyRevision: digest(
      policies.map(({ connection, revision }) => JSON.stringify([connection, revision])),
    ),
  }
}

/** The turn as the server knows it: started by the owner's own message, in their private chat. */
export async function statusTurn(ctx: PreviewToolContext) {
  const { wake, ...who } = await activeAudience(ctx)

  if (wake || !ctx.turnKey) return

  return { ...who, execution: ctx.turnKey }
}

export const planStatus = pluginPlanStatusApproval<StatusCall>({
  enabled: true,
  manages,
  async current({ ctx, call, planId }) {
    const turn = await statusTurn(ctx)
    const [management, bot] = turn
      ? await Promise.all([manages(turn, turn.botId), getConversationBySessionId(turn.botId)])
      : []

    if (!turn || !management || !bot) return

    return {
      ...turn,
      ...management,
      call,
      args: { planId },
      tool: 'plugin_status',
      root: true,
      origin: 'owner-private-app',
      individuallyRestricted: false,
      botName: bot.title,
    }
  },
})
