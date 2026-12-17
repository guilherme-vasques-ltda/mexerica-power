import { config } from '@/config'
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
import { executeReadDocument } from '@/mexerica/doctext/tool'
import { resolveChannelDocuments } from '@/mexerica/doctext/turn-attachments'

import { engineActions } from './actions'
import { checkTurn } from './turn-check'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'
import type { AuthVariables } from '@/middleware/auth'
import type { ChatGrant } from './actions'

export type ChatAuth = AuthVariables & { engineGrant?: ChatGrant }

export function chatTools(ctx: PreviewToolContext, payload: unknown, grant?: ChatGrant) {
  if (grant || ctx.agentRuntime === 'mexerica-engine')
    return engineChat(ctx, grant, calledToolName(payload))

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
): { surface: McpSurface; tools: Record<string, ToolHandler> } {
  const surface = {
    serverName: 'mexerica-engine',
    instructions: 'Use only the current chat.',
    toolDefinitions: [],
  }

  if (
    !config.mexericaEngineEnabled ||
    !grant ||
    ctx.agentRuntime !== 'mexerica-engine' ||
    ctx.turnKey !== grant.turn ||
    ctx.bergaRole
  )
    return { surface, tools: {} }
  // Only the host asks about the active turn. Keep it out of the model's four actions.
  if (call === 'engine_authorize')
    return { surface, tools: { engine_authorize: checkTurn(ctx, grant) } }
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
        (!privateOnly ||
          (ctx.userId === self.userId && channel.userId === self.userId && isBotChat(channel)))
      )
    },
    async read(id) {
      const { channel, self } = await memberChannel(ctx, id)
      const page = await readChannelMessages(channel, ctx.sessionId, self.userId, true, {
        limit: 20,
      })

      return Promise.all(
        page.messages.map(async (message) => {
          if (!message.uploads?.length) return message
          const documents = (
            await Promise.all(
              message.uploads.map((groupId) =>
                resolveChannelDocuments({
                  teamId: ctx.teamId,
                  sessionId: ctx.sessionId,
                  groupId,
                  channel,
                }).catch(() => []),
              ),
            )
          ).flat()

          return documents.length > 0 ? { ...message, documents } : message
        }),
      )
    },
    async post(id, text) {
      const { self } = await memberChannel(ctx, id)

      await postAsAgent(id, self, text, [], undefined, undefined, self.sessionId)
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
    ...(config.mexericaDoctext.enabled
      ? {
          readDocument: (raw) =>
            executeReadDocument(
              {
                teamId: ctx.teamId,
                sessionId: ctx.sessionId,
                userId: ctx.conversationOwnerUserId ?? ctx.userId,
                channelIds: grant.channels,
              },
              raw,
            ),
        }
      : {}),
  })

  return { surface, tools }
}
