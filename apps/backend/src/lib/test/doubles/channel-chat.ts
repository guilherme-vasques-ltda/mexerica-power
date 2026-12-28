import { mock } from 'bun:test'

import * as actual from '@/lib/agent/channel-chat'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/channel-chat', actual)

await mock.module('@/lib/agent/channel-chat', () => double)

export const useChannelChat = makeInstaller<typeof actual>('@/lib/agent/channel-chat')
