import {
  clearConversationPreviewTurn,
  getConversationBySessionId,
  setConversationPreviewContext,
} from '@/lib/agent/db'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { publicSearchNotice } from '@/mexerica/engine/public-search-notice'
import { publicSearchUnavailable } from '@/mexerica/engine/public-search-policy'
import { requestedPublicSearch } from '@/mexerica/engine/public-search'

import type { PreparedPreviewTurn } from './chat-preview-prepare'
import type { PreviewChatTurnArgs } from './chat-preview-turn'
import type { UIMessage } from 'ai'

export async function preparePublicSearch(
  args: PreviewChatTurnArgs,
  requestId: string,
  inputs: UIMessage[],
): Promise<PreparedPreviewTurn> {
  const { sessionId, teamId, userId, run, origin, endpoint } = args
  const notice = publicSearchNotice(parseMessageMetadata(inputs[0]?.metadata))
  const runtime = endpoint.runtimeId

  if (
    !notice ||
    inputs.length !== 1 ||
    inputs[0]?.id !== notice.messageId ||
    args.resume ||
    args.queued ||
    args.scheduledTriggerId ||
    origin !== 'trigger' ||
    args.actorUserId !== userId ||
    endpoint.provider !== 'mexerica-engine' ||
    !runtime ||
    run.channelIds?.length !== 1 ||
    run.channelIds[0] !== notice.channelId
  )
    throw publicSearchUnavailable()

  const clear = () => clearConversationPreviewTurn(sessionId, teamId, requestId).then(() => {})

  await setConversationPreviewContext(sessionId, teamId, {
    notebookSource: { ...notice, streamId: run.streamId },
    activeTurnKey: requestId,
    activeTurnOrigin: origin,
  })
  try {
    const revision = await requestedPublicSearch(await getConversationBySessionId(sessionId), {
      userId,
      teamId,
      turn: requestId,
      stream: run.streamId,
    })

    if (!revision) throw publicSearchUnavailable()

    return {
      publicSearchRevision: revision,
      memory: null,
      systemPrompt: undefined,
      accessOptions: {
        turnKey: requestId,
        turnOrigin: origin,
        agentRuntime: 'mexerica-engine',
        engine: { turn: requestId, runtime, channels: [notice.channelId], publicSearch: true },
      },
      message: '',
      text: 'Anthropic',
      attachments: [],
      freshSessionMessage: () => '',
      carried: [],
      clearActiveTurn: clear,
      openPromptSuggestion: async () => {},
    }
  } catch (error) {
    await clear().catch(() => {})
    throw error
  }
}
