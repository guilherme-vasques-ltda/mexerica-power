import { randomUUID } from 'node:crypto'

import { resolveInputRequestRecord } from '@/lib/agent/db/pending-decision'
import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-system-sender'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { keepWaitingAnswer } from '@/lib/agent/waiting-answers'
import { turnFailureCause } from '@/lib/claude-code-preview/openab-acp-errors'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { chatConnectOf } from './chat-connect'
import { releaseSettingsCard } from './chat-settings/release'
import { say } from './chat-settings/words'
import { withAskedBy } from './own-request/mark'

import type { ChatAnswerDeps } from './chat-connect-answer'
import type * as ConversationTurn from '@/lib/agent/conversation-turn'
import type { AgentConversation } from '@/lib/agent/db'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type {
  InputRequest,
  ResolveInputRequestOptions,
  SlackDecisionMessageRef,
} from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'
import type { WaitingAnswer } from '@/lib/agent/waiting-answers'

/** The answer a concluded card leaves for its bot, written together with the card's conclusion. */
export type PendingAnswer = WaitingAnswer['message']

/** The server's conclusion of a card it checked: it closes it, or null. */
export type VerifiedChatConnect = (
  pending: (text: string) => PendingAnswer,
) => Promise<DecisionAnswer | null>

type Publish = ChatAnswerDeps['publish']

export { releaseSettingsCard }

export function channelAnswer(
  request: InputRequest,
  answer: DecisionAnswer,
  locale?: string,
): DecisionAnswer {
  const card = chatConnectOf(request).mexericaConnect

  if (!card || card.service) return answer

  return {
    text: say(
      {
        en: 'Selection saved. Access to the MCP server has not been verified yet.',
        pt: 'Escolha registrada. O acesso ao servidor MCP ainda não foi verificado.',
        es: 'Selección guardada. Aún no se ha verificado el acceso al servidor MCP.',
        fr: 'Choix enregistré. L’accès au serveur MCP n’a pas encore été vérifié.',
        id: 'Pilihan disimpan. Akses ke server MCP belum diverifikasi.',
        ja: '選択を保存しました。MCP サーバーへのアクセスはまだ確認されていません。',
        ko: '선택을 저장했습니다. MCP 서버 접근은 아직 확인되지 않았습니다.',
        th: 'บันทึกตัวเลือกแล้ว ยังไม่ได้ตรวจสอบการเข้าถึงเซิร์ฟเวอร์ MCP',
        zhCN: '已保存选择，尚未验证 MCP 服务器访问权限。',
        zhTW: '已儲存選擇，尚未驗證 MCP 伺服器存取權限。',
      },
      locale,
    ),
  }
}

let publisher: Publish | null = null

/**
 * Set where decisions are answered, so a Mexerica Plugins card's verified answer goes through the
 * same answer as any other card without these routes importing it.
 */
export function setChatConnectPublisher(publish: Publish | null): void {
  publisher = publish
}

export function chatConnectPublisher(): Publish | null {
  return publisher
}

/**
 * A Mexerica Plugins card takes words only from the server, once it checked them; an older app
 * still answers it by picking one of its options. A settings card so answered first takes its
 * proposal down, and is refused while an authorized change runs.
 */
export async function chatConnectAnswerRefused(
  request: { mexericaConnect?: unknown; mexericaSettings?: unknown; options?: string[] },
  answer: DecisionAnswer,
  verified?: unknown,
): Promise<boolean> {
  if ((request.mexericaConnect === undefined && request.mexericaSettings === undefined) || verified)
    return false
  const picked = answer.choices ?? []
  const choice = picked[0]

  return (
    answer.text !== undefined ||
    answer.questions !== undefined ||
    picked.length !== 1 ||
    choice === undefined ||
    !request.options?.includes(choice) ||
    !(await releaseSettingsCard(request))
  )
}

/**
 * Closes an answered question. A Mexerica Plugins card answered by the server is closed by its own
 * conclusion, together with what it grants and the answer its bot is woken with; any other, as
 * before. Refused once it is not open.
 */
export async function closeAnswer(
  args: {
    conversation: AgentConversation
    requestId: string
    answer: DecisionAnswer
    actor: { id: string }
    verifiedChatConnect?: VerifiedChatConnect
    expectedRevision?: number
    requireUnarchived?: boolean
    privateTeamId?: string
    privateAnswerFilesTeamId?: string
    activeTopic?: NonNullable<ResolveInputRequestOptions['activeTopic']>
    resolution?: DecisionClosureMeta
  },
  asked: InputRequest,
  notice: (said: DecisionAnswer) => string,
): Promise<{ answer: DecisionAnswer; slackMessages?: SlackDecisionMessageRef[] }> {
  const { sessionId, userId } = args.conversation
  const pending = (text: string): PendingAnswer => ({
    ...buildPendingUserMessage({
      renderedText: notice({ text }),
      source: 'agent.resource',
      actorUserId: args.actor.id,
      metadata: withAskedBy(systemSender('nuphos:decision', 'Nuphos'), args.actor.id),
    }),
    answers: asked,
  })

  if (args.verifiedChatConnect) {
    const answer = await args.verifiedChatConnect(pending)

    if (!answer)
      throw new AppError(409, 'decision_already_answered', 'This question is no longer open')

    return { answer }
  }
  const closed = await resolveInputRequestRecord(sessionId, userId, args.requestId, {
    expectedRevision: args.expectedRevision,
    requireUnarchived: args.requireUnarchived,
    privateTeamId: args.privateTeamId,
    ...(args.privateAnswerFilesTeamId
      ? { privateAnswerFilesTeamId: args.privateAnswerFilesTeamId }
      : {}),
    activeTopic: args.activeTopic,
    resolution: args.resolution ?? { source: 'mexerica', kind: 'answered' },
    skipSlackReconcile: true,
  })

  if (!closed)
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')

  return { answer: args.answer, slackMessages: closed.slackMessages }
}

/**
 * Wakes the bot with a concluded Mexerica Plugins card's answer, taken from where its conclusion
 * left it: whoever takes it delivers it, once, so the bot's next turn finds nothing more. A turn
 * that cannot start puts it back for that next turn; the card never opens again.
 */
export async function deliver(
  args: { conversation: AgentConversation; requestId: string; teamId: string },
  turn: () => Promise<Pick<typeof ConversationTurn, 'startConversationTurn'>>,
): Promise<void> {
  const { conversation, requestId, teamId } = args
  const { sessionId } = conversation
  const taken = await agentConversations().findOneAndUpdate(
    { sessionId, teamId, userId: conversation.userId, 'waitingAnswers.requestId': requestId },
    { $pull: { waitingAnswers: { requestId } } },
    { projection: { waitingAnswers: { $elemMatch: { requestId } } } },
  )
  const message = taken?.waitingAnswers?.[0]?.message

  if (!message) return
  const { startConversationTurn } = await turn()
  const { run } = await startConversationTurn(
    {
      userId: conversation.userId,
      actorUserId: message.actorUserId,
      teamId,
      targetSessionId: sessionId,
      messageId: randomUUID(),
      locale: conversation.metadata?.locale ?? 'en-US',
      answers: message.answers,
    },
    conversation,
    message.renderedText,
    'agent.resource',
    message.metadata ?? systemSender('nuphos:decision', 'Nuphos'),
  ).catch(async (error: unknown) => {
    const cause = turnFailureCause(error)

    await keepWaitingAnswer(sessionId, message, cause === 'other' ? 'offline' : cause)

    return { run: Promise.resolve(undefined) }
  })

  run.catch((error: unknown) => {
    logError('agent.decision.answer_turn_failed', error, { session_id: sessionId })
  })
}
