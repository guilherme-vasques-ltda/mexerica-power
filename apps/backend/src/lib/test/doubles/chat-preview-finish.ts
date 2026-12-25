import { mock } from 'bun:test'

import * as actual from '@/routes/agent/chat-preview-finish'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/routes/agent/chat-preview-finish', actual)

await mock.module('@/routes/agent/chat-preview-finish', () => double)

export const useChatPreviewFinish = makeInstaller<typeof actual>(
  '@/routes/agent/chat-preview-finish',
)
