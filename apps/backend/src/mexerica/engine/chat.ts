import { config } from '@/config'
import { recordNewsDelivery } from '@/mexerica/news-only/delivery'
import { postAsAgent } from '@/lib/agent/channel-chat'
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { readChannelMessages } from '@/lib/agent/db/channels'
import { nuphosToolsMcp, nuphosToolsSurface } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { memberChannel } from '@/lib/claude-code-preview/preview-tools/channel-members'
import { decisionToolModule } from '@/lib/claude-code-preview/preview-tools/decisions'
import { calledToolName, toolError, toolResult, usesTools } from '@/lib/mcp/protocol'
import { chatSettingsToolModule, PROPOSE_TOOL } from '@/mexerica/chat-settings/tools'
import { langOf } from '@/mexerica/chat-settings/words'

import { engineActions } from './actions'
import { ownTurn } from './direct-turn'
import { nativePlanTools } from './plan-turn'
import { authorizePublicSearch, consumePublicSearchPost } from './public-search'
import { publicSearchUnavailable } from './public-search-policy'
import { privateReplyOrigin } from './reply-origin'
import { scopedEngineChat } from './topic-actions'
import { validTopicGrant } from './topic-host'
import { checkTurn } from './turn-check'

import type { ChatGrant } from './actions'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'
import type { AuthVariables } from '@/middleware/auth'

export type ChatAuth = AuthVariables & { engineGrant?: ChatGrant }

export async function chatTools(ctx: PreviewToolContext, payload: unknown, grant?: ChatGrant) {
  if (ctx.botTopicAnswerOnly)
    return {
      surface: { serverName: 'nuphos-tools', instructions: '', toolDefinitions: [] },
      tools: {},
    }
  if (grant || ctx.agentRuntime === 'mexerica-engine') {
    const call = calledToolName(payload)

    if (grant && !validTopicGrant(grant)) return engineChat(ctx, undefined, call)
    if (grant?.publicSearch) return engineChat(ctx, grant.botTopicRelay ? undefined : grant, call)
    if (grant?.botTopicRelay && grant.botTopicRelay.scope !== 'root')
      return scopedEngineChat(ctx, grant, call, () => engineChat(ctx, undefined, call))

    const own =
      ctx.bergaRole === 'specialist' && call && grant && config.mexericaEngineEnabled
        ? await ownTurn(ctx, grant)
        : undefined

    const base = () => engineChat(ctx, grant, call, own === 'direct', payload, own === 'chat')

    return grant?.botTopicRelay ? scopedEngineChat(ctx, grant, call, base) : base()
  }

  return usesTools(payload)
    ? nuphosToolsMcp(ctx)
    : { surface: nuphosToolsSurface([], ctx.agentRuntime, ctx.bergaRole), tools: {} }
}

const approval = {
  en: ['Save these bot instructions?', 'Save', 'Keep current'],
  pt: ['Salvar estas instruções do bot?', 'Salvar', 'Manter atuais'],
  es: ['¿Guardar estas instrucciones del bot?', 'Guardar', 'Mantener las actuales'],
  fr: ['Enregistrer ces instructions du bot ?', 'Enregistrer', 'Garder les actuelles'],
  id: ['Simpan instruksi bot ini?', 'Simpan', 'Pertahankan yang lama'],
  ja: ['このボットの指示を保存しますか？', '保存', '変更しない'],
  ko: ['이 봇 지침을 저장할까요?', '저장', '기존 지침 유지'],
  th: ['บันทึกคำสั่งบอตนี้ไหม', 'บันทึก', 'เก็บค่าเดิม'],
  zhCN: ['保存这些机器人指令吗？', '保存', '保留原指令'],
  zhTW: ['儲存這些機器人指令嗎？', '儲存', '保留原指令'],
} as const

export function engineChat(
  ctx: PreviewToolContext,
  grant: ChatGrant | undefined,
  call?: string,
  direct = false,
  payload?: unknown,
  reply = false,
): { surface: McpSurface; tools: Record<string, ToolHandler> } {
  const surface = {
    serverName: 'mexerica-engine',
    instructions: 'Use only the current chat.',
    toolDefinitions: [],
  }
  const empty = { surface, tools: {} }

  if (
    !config.mexericaEngineEnabled ||
    !grant ||
    ctx.agentRuntime !== 'mexerica-engine' ||
    ctx.turnKey !== grant.turn
  )
    return empty
  if (grant.publicSearch === 'blocked') return empty
  const search = grant.publicSearch === true

  if (ctx.bergaRole && !direct && !reply && !(search && ctx.bergaRole === 'specialist'))
    return empty
  if (search && call === 'engine_public_search')
    return { surface, tools: { engine_public_search: authorizePublicSearch(ctx, grant) } }
  // Only the host asks about the active turn. Keep it out of the model's four actions.
  if (call === 'engine_authorize')
    return search ? empty : { surface, tools: { engine_authorize: checkTurn(ctx, grant) } }
  const plan =
    direct && !search && (!grant.botTopicRelay || grant.botTopicRelay.scope === 'root')
      ? nativePlanTools(ctx, grant, payload)
      : undefined

  if (plan) return { surface, tools: plan }
  const proposalCtx = {
    ...ctx,
    engineChannelId: grant.channels.length === 1 ? grant.channels[0] : undefined,
  }
  const ask = async (
    question: string,
    body: string,
    options: readonly string[],
    proposalId?: string,
  ) => {
    const handler = decisionToolModule().handlers(
      proposalId ? proposalCtx : ctx,
    ).request_user_decision

    if (!handler) return toolError('A decision cannot be requested here.')
    const result = await handler({
      category: 'preference',
      label: question,
      question,
      body,
      options,
      ...(proposalId ? { mexericaSettings: { proposalId } } : {}),
    })

    return result.isError
      ? toolError('The request could not be saved.')
      : toolResult({ asked: true, applied: false })
  }
  const tools = engineActions(grant, {
    async authorize(id, privateOnly) {
      if (search) return consumePublicSearchPost(ctx, grant, id)
      const { self, channel } = await memberChannel(ctx, id)

      return (
        isBot(self) &&
        !self.archivedAt &&
        !channel.archivedAt &&
        self.teamId === ctx.teamId &&
        self.userId === (ctx.conversationOwnerUserId ?? ctx.userId) &&
        self.agentRuntime === 'mexerica-engine' &&
        self.runtimeId === grant.runtime &&
        self.claudeCodePreviewContext?.activeTurnKey === grant.turn &&
        (!(privateOnly || reply) ||
          (ctx.userId === self.userId && channel.userId === self.userId && isBotChat(channel)))
      )
    },
    async read(id) {
      const { channel, self } = await memberChannel(ctx, id)

      return (await readChannelMessages(channel, ctx.sessionId, self.userId, true, { limit: 20 }))
        .messages
    },
    async post(id, text) {
      const { self, channel } = await memberChannel(ctx, id)
      const origin = await privateReplyOrigin(ctx, grant, self, channel).catch(() => undefined)
      const sent = await postAsAgent(
        id,
        self,
        text,
        [],
        undefined,
        undefined,
        self.sessionId,
        false,
        false,
        origin,
      )

      if (sent) await recordNewsDelivery(ctx, channel, sent).catch(() => {})
      if (search && !sent) throw publicSearchUnavailable()
    },
    ask: ({ title, body, options }) => ask(title, body, options),
    async propose(instructions) {
      const propose = chatSettingsToolModule().handlers(proposalCtx)[PROPOSE_TOOL]
      const result = await propose?.({ setting: 'bot.instructions', value: instructions })
      const proposalId = (result?.structuredContent as { proposalId?: unknown } | undefined)
        ?.proposalId

      if (typeof proposalId !== 'string')
        return toolError('Ask the owner to edit these instructions in Bot details.')
      const [question, ...options] = approval[langOf(ctx.locale)]

      return ask(question, instructions, options, proposalId)
    },
  })

  // The answer to a question card is not the owner's own post, so no card is offered here.
  if (reply) {
    const { channel_read, channel_post } = tools

    return { surface, tools: { channel_read, channel_post } as Record<string, ToolHandler> }
  }

  return { surface, tools }
}
