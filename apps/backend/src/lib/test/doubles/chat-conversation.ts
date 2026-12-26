import { mock } from 'bun:test'

import * as actual from '@/routes/agent/chat-conversation'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/routes/agent/chat-conversation', actual)

await mock.module('@/routes/agent/chat-conversation', () => double)

export const useChatConversation = makeInstaller<typeof actual>('@/routes/agent/chat-conversation')
